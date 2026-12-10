'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';

import type { IsocTreatment, SecurityTable } from '@/components/security-tables';
import { securityTables } from '@/components/security-tables-data';
import {
    COMMITMENT_TIERS,
    DAYS_PER_MONTH,
    E5_GRANT_GB_PER_USER,
    ISOC_PER_GB,
    P2_GRANT_GB_PER_MACHINE,
    PAYG_PER_GB,
    PRICING_CHECKED,
    PRICING_REGION,
    PROMO_NOTE,
    tierCost,
    type CommitmentTier,
} from '@/lib/sentinel-pricing';

const USAGE_QUERY = `// Average GB per day for each table over the last 30 days
Usage
| where TimeGenerated > ago(30d)
| summarize GBPerDay = round(sum(Quantity) / 1000 / 30, 3) by DataType, IsBillable
| order by GBPerDay desc`;

const EXAMPLE = `DataType\tIsBillable\tGBPerDay
SecurityEvent\ttrue\t46.5
CommonSecurityLog\ttrue\t38.2
DeviceNetworkEvents\ttrue\t24.6
DeviceProcessEvents\ttrue\t19.8
AADNonInteractiveUserSignInLogs\ttrue\t12.4
DeviceImageLoadEvents\ttrue\t11.2
DeviceFileEvents\ttrue\t9.7
DeviceEvents\ttrue\t8.1
Syslog\ttrue\t7.9
AzureDiagnostics\ttrue\t6.3
FirewallLogs_CL\ttrue\t4.5
DeviceRegistryEvents\ttrue\t4.4
SigninLogs\ttrue\t3.8
CloudAppEvents\ttrue\t3.6
AADServicePrincipalSignInLogs\ttrue\t2.1
DeviceLogonEvents\ttrue\t1.9
OfficeActivity\tfalse\t1.6
DeviceNetworkInfo\ttrue\t1.4
IdentityLogonEvents\ttrue\t1.2
EmailEvents\ttrue\t1.1
DeviceInfo\ttrue\t0.9
AuditLogs\ttrue\t0.8
ThreatIntelIndicators\ttrue\t0.7
EmailUrlInfo\ttrue\t0.6
AzureActivity\tfalse\t0.3
SecurityAlert\tfalse\t0.2
SecurityIncident\tfalse\t0.1`;

const BY_NAME = new Map(securityTables.map((t) => [t.table.toLowerCase(), t]));

interface UsageRow {
    table: string;
    billableGb: number;
    freeGb: number;
    known?: SecurityTable;
}

// ---------------------------------------------------------------- parsing

function splitLine(line: string, delimiter: string | RegExp): string[] {
    if (delimiter !== ',') return line.split(delimiter).map((c) => c.trim());
    const cells: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted;
        } else if (ch === ',' && !quoted) {
            cells.push(cur.trim());
            cur = '';
        } else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
}

const toNumber = (s: string) => {
    const n = Number(s.replace(/[",\s]/g, ''));
    return Number.isFinite(n) ? n : NaN;
};

/** Reads the Usage query output pasted as TSV (Log Analytics copy), CSV (export) or space-separated text. */
function parseUsage(text: string): { rows: UsageRow[]; skipped: number } {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return { rows: [], skipped: 0 };
    const delimiter: string | RegExp = lines.some((l) => l.includes('\t')) ? '\t' : lines.some((l) => l.includes(',')) ? ',' : /\s+/;

    let nameCol = 0;
    let gbCol = -1;
    let billCol = -1;
    let start = 0;
    const header = splitLine(lines[0], delimiter).map((c) => c.replace(/"/g, '').toLowerCase());
    if (header.some((c) => /^(datatype|table|tablename|type)$/.test(c) || c.includes('gb'))) {
        nameCol = Math.max(0, header.findIndex((c) => /^(datatype|table|tablename|type)$/.test(c)));
        gbCol = header.findIndex((c) => c.includes('gb'));
        billCol = header.findIndex((c) => c === 'isbillable' || c === 'billable');
        start = 1;
    }

    const merged = new Map<string, UsageRow>();
    let skipped = 0;
    for (const line of lines.slice(start)) {
        const cells = splitLine(line, delimiter).map((c) => c.replace(/^"|"$/g, ''));
        const name = cells[nameCol];
        let gb = gbCol >= 0 ? toNumber(cells[gbCol] ?? '') : NaN;
        if (gbCol < 0) {
            const firstNumber = cells.find((c, i) => i !== nameCol && !Number.isNaN(toNumber(c)) && c !== '');
            gb = firstNumber === undefined ? NaN : toNumber(firstNumber);
        }
        let billable: boolean | null = null;
        const billCell = billCol >= 0 ? cells[billCol] : cells.find((c) => /^(true|false)$/i.test(c));
        if (billCell && /^(true|false)$/i.test(billCell)) billable = billCell.toLowerCase() === 'true';
        if (!name || Number.isNaN(gb) || gb < 0 || !/^[A-Za-z][\w.]*$/.test(name)) {
            skipped++;
            continue;
        }
        const key = name.toLowerCase();
        const row = merged.get(key) ?? { table: name, billableGb: 0, freeGb: 0, known: BY_NAME.get(key) };
        if (billable === false) row.freeGb += gb;
        else row.billableGb += gb;
        merged.set(key, row);
    }
    return { rows: [...merged.values()], skipped };
}

// ---------------------------------------------------------------- costing

type PlanChoice = 'auto' | 'payg' | `tier-${number}`;

interface PlanResult {
    label: string;
    perDay: number;
}

function planCost(gb: number, choice: PlanChoice, tiers: CommitmentTier[], paygPerGb: number): PlanResult {
    const payg = { label: 'pay-as-you-go', perDay: gb * paygPerGb };
    const tierResults = tiers.map((t) => ({
        label: `${t.gbPerDay.toLocaleString('en-GB')} GB/day commitment tier${t.promo ? ' (promotional)' : ''}`,
        perDay: tierCost(t, gb),
        gb: t.gbPerDay,
    }));
    if (choice === 'payg') return payg;
    if (choice.startsWith('tier-')) {
        const gbTier = Number(choice.slice(5));
        return tierResults.find((t) => t.gb === gbTier) ?? payg;
    }
    return [payg, ...tierResults].reduce((best, p) => (p.perDay < best.perDay ? p : best));
}

type TodayTreatment = 'Free' | 'E5/E7 grant' | 'Servers P2 grant' | 'Billable' | 'Unknown table, billable';

interface RowResult {
    table: string;
    gb: number;
    today: TodayTreatment;
    todayBilledGb: number;
    todayCost: number;
    isoc: IsocTreatment | 'Unknown table, billed';
    isocLow: number;
    isocHigh: number;
}

interface Settings {
    users: number;
    machines: number;
    plan: PlanChoice;
    promo: boolean;
    discount: number;
    /** Unit prices, defaulting to Microsoft's; editable for regional or negotiated prices. */
    paygPrice: number;
    tierPrices: Record<number, number>;
    isocPrice: number;
    dropDefenderNative: boolean;
}

const MICROSOFT_TIER_PRICES: Record<number, number> = Object.fromEntries(COMMITMENT_TIERS.map((t) => [t.gbPerDay, t.perDay]));

const pricesEdited = (s: Settings) =>
    s.paygPrice !== PAYG_PER_GB ||
    s.isocPrice !== ISOC_PER_GB ||
    COMMITMENT_TIERS.some((t) => s.tierPrices[t.gbPerDay] !== t.perDay);

/** Commitment tiers on offer, at the prices in the settings. */
const tiersFor = (s: Settings): CommitmentTier[] =>
    COMMITMENT_TIERS.filter((t) => s.promo || !t.promo).map((t) => ({ ...t, perDay: s.tierPrices[t.gbPerDay] ?? t.perDay }));

function estimate(rows: UsageRow[], s: Settings) {
    const todayOf = (r: UsageRow): TodayTreatment => {
        if (!r.known) return 'Unknown table, billable';
        if (r.known.cost === 'Free') return 'Free';
        if (r.known.cost === 'E5/E7 grant' || r.known.cost === 'Servers P2 grant') return r.known.cost;
        return 'Billable';
    };

    // Grants are pooled: the allowance covers eligible tables together, and only the overflow is billed.
    const eligible = (t: TodayTreatment) => rows.filter((r) => todayOf(r) === t).reduce((a, r) => a + r.billableGb, 0);
    const e5Eligible = eligible('E5/E7 grant');
    const p2Eligible = eligible('Servers P2 grant');
    const e5Pool = s.users * E5_GRANT_GB_PER_USER;
    const p2Pool = s.machines * P2_GRANT_GB_PER_MACHINE;
    const e5Overflow = e5Eligible > 0 ? Math.max(0, e5Eligible - e5Pool) / e5Eligible : 0;
    const p2Overflow = p2Eligible > 0 ? Math.max(0, p2Eligible - p2Pool) / p2Eligible : 0;

    const billedToday = (r: UsageRow) => {
        const t = todayOf(r);
        if (t === 'Free') return 0;
        if (t === 'E5/E7 grant') return r.billableGb * e5Overflow;
        if (t === 'Servers P2 grant') return r.billableGb * p2Overflow;
        return r.billableGb;
    };
    const totalBilledToday = rows.reduce((a, r) => a + billedToday(r), 0);
    const tiers = tiersFor(s);
    const plan = planCost(totalBilledToday, s.plan, tiers, s.paygPrice);
    const cheapest = planCost(totalBilledToday, 'auto', tiers, s.paygPrice);
    const discount = 1 - Math.min(100, Math.max(0, s.discount)) / 100;
    const todayPerDay = totalBilledToday > 0 ? plan.perDay * discount : 0;
    const effectiveRate = totalBilledToday > 0 ? todayPerDay / totalBilledToday : 0;

    const results: RowResult[] = rows.map((r) => {
        const gb = r.billableGb + r.freeGb;
        const todayBilledGb = billedToday(r);
        const isoc: RowResult['isoc'] = r.known?.isoc ?? (r.billableGb > 0 ? 'Unknown table, billed' : 'Not stated');
        let low = 0;
        let high = 0;
        if (isoc === 'Billed' || isoc === 'Unknown table, billed') {
            low = r.billableGb * s.isocPrice;
            high = gb * s.isocPrice;
        } else if (isoc === '30 days in Defender') {
            low = high = s.dropDefenderNative ? 0 : gb * s.isocPrice;
        } else if (isoc === 'Not stated') {
            high = gb * s.isocPrice;
        }
        return { table: r.table, gb, today: todayOf(r), todayBilledGb, todayCost: todayBilledGb * effectiveRate, isoc, isocLow: low, isocHigh: high };
    });
    results.sort((a, b) => b.gb - a.gb);

    const isocLow = results.reduce((a, r) => a + r.isocLow, 0);
    const isocHigh = results.reduce((a, r) => a + r.isocHigh, 0);
    return {
        results,
        totalGb: results.reduce((a, r) => a + r.gb, 0),
        unknown: results.filter((r) => r.today === 'Unknown table, billable').length,
        e5: { eligible: e5Eligible, pool: e5Pool },
        p2: { eligible: p2Eligible, pool: p2Pool },
        totalBilledToday,
        plan,
        cheapest,
        todayPerDay,
        isocLow,
        isocHigh,
    };
}

// ---------------------------------------------------------------- formatting

const money = (n: number) =>
    n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n >= 1000 ? 0 : 2 });
const gbFmt = (n: number) => `${n.toLocaleString('en-GB', { maximumFractionDigits: n >= 100 ? 0 : 1 })} GB`;
const range = (lo: number, hi: number, f = money) => (Math.abs(hi - lo) < 0.005 ? f(lo) : `${f(lo)} - ${f(hi)}`);

function CopyQuery() {
    const [copied, setCopied] = useState(false);
    return (
        <div className="module-snippet">
            <pre><code>{USAGE_QUERY}</code></pre>
            <button
                type="button"
                className="module-snippet-copy"
                aria-label={copied ? 'Copied' : 'Copy the Usage query'}
                onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(USAGE_QUERY);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                    } catch { /* clipboard unavailable */ }
                }}
            >
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            </button>
        </div>
    );
}

function NumberField({ label, value, onChange, min = 0, max, step = 1, hint }: {
    label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; hint?: string;
}) {
    return (
        <label className="tool-field">
            <span>{label}</span>
            <input
                type="number"
                inputMode="decimal"
                min={min}
                max={max}
                step={step}
                value={Number.isFinite(value) ? value : ''}
                onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
            />
            {hint && <small className="tool-hint">{hint}</small>}
        </label>
    );
}

// ---------------------------------------------------------------- component

export function IsocEstimator() {
    const [text, setText] = useState('');
    const [s, setS] = useState<Settings>({
        users: 3000,
        machines: 250,
        plan: 'auto',
        promo: true,
        discount: 0,
        paygPrice: PAYG_PER_GB,
        tierPrices: MICROSOFT_TIER_PRICES,
        isocPrice: ISOC_PER_GB,
        dropDefenderNative: false,
    });
    const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((p) => ({ ...p, [k]: v }));
    const setTierPrice = (gb: number, price: number) => setS((p) => ({ ...p, tierPrices: { ...p.tierPrices, [gb]: price } }));
    const resetPrices = () => setS((p) => ({ ...p, paygPrice: PAYG_PER_GB, tierPrices: MICROSOFT_TIER_PRICES, isocPrice: ISOC_PER_GB }));
    const edited = pricesEdited(s);
    const msHint = (microsoft: string, current: number, base: number) =>
        current === base ? `Microsoft: ${microsoft}` : `Edited - Microsoft: ${microsoft}`;

    const parsed = useMemo(() => parseUsage(text), [text]);
    const est = useMemo(() => (parsed.rows.length ? estimate(parsed.rows, s) : null), [parsed, s]);

    // ISOC minus today, per month. A range when some tables' ISOC treatment is not stated.
    const diffLow = est ? (est.isocLow - est.todayPerDay) * DAYS_PER_MONTH : 0;
    const diffHigh = est ? (est.isocHigh - est.todayPerDay) * DAYS_PER_MONTH : 0;
    const outcome = diffHigh < 0 ? 'isoc' : diffLow > 0 ? 'sentinel' : 'depends';
    const verdict = {
        isoc: { title: 'ISOC is cheaper', detail: `${range(-diffHigh, -diffLow)} a month less`, tone: 'isoc-est-card--good' },
        sentinel: { title: 'Staying on Sentinel is cheaper', detail: `ISOC would cost ${range(diffLow, diffHigh)} a month more`, tone: 'isoc-est-card--bad' },
        depends: {
            title: 'Depends on the unstated tables',
            detail: `From ${money(-diffLow)} a month less to ${money(diffHigh)} more under ISOC`,
            tone: '',
        },
    }[outcome];

    return (
        <div className="isoc-est">
            <section className="isoc-est-step">
                <h3>1. Measure what you ingest</h3>
                <p>Run this in the Sentinel workspace (Logs, or advanced hunting in the Defender portal) and copy the results.</p>
                <CopyQuery />
            </section>

            <section className="isoc-est-step">
                <h3>2. Paste the results</h3>
                <textarea
                    className="isoc-est-paste"
                    rows={8}
                    spellCheck={false}
                    placeholder={'DataType\tIsBillable\tGBPerDay\nSecurityEvent\ttrue\t46.5\n...'}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    aria-label="Usage query results"
                />
                <div className="isoc-est-paste-bar">
                    <button type="button" className="security-tables-reset" onClick={() => setText(EXAMPLE)}>Load example data</button>
                    {text && <button type="button" className="security-tables-reset" onClick={() => setText('')}>Clear</button>}
                    <span className="tool-hint" aria-live="polite">
                        {parsed.rows.length
                            ? `Read ${parsed.rows.length} tables, ${gbFmt(est?.totalGb ?? 0)} per day${parsed.skipped ? `; skipped ${parsed.skipped} line${parsed.skipped === 1 ? '' : 's'} that had no table name and number` : ''}.`
                            : 'Tab-separated, CSV or plain columns all work. Nothing you paste leaves your browser.'}
                    </span>
                </div>
            </section>

            <section className="isoc-est-step">
                <h3>3. Your licences and pricing</h3>
                <div className="tool-grid tool-grid--wide">
                    <NumberField label="Microsoft 365 E5/E7 users" value={s.users} onChange={(n) => set('users', n)}
                        hint={`${gbFmt(s.users * E5_GRANT_GB_PER_USER)}/day grant`} />
                    <NumberField label="Servers P2 machines" value={s.machines} onChange={(n) => set('machines', n)}
                        hint={`Defender for Servers Plan 2: ${gbFmt(s.machines * P2_GRANT_GB_PER_MACHINE)}/day grant`} />
                    <label className="tool-field">
                        <span>Sentinel plan today</span>
                        <select value={s.plan} onChange={(e) => set('plan', e.target.value as PlanChoice)}>
                            <option value="auto">Cheapest for this volume</option>
                            <option value="payg">Pay-as-you-go (${s.paygPrice.toFixed(2)}/GB)</option>
                            {tiersFor(s).map((t) => (
                                <option key={t.gbPerDay} value={`tier-${t.gbPerDay}`}>
                                    {t.gbPerDay.toLocaleString('en-GB')} GB/day tier (${t.perDay.toLocaleString('en-US')}/day){t.promo ? ' promo' : ''}
                                </option>
                            ))}
                        </select>
                    </label>
                    <NumberField label="Discount on Sentinel (%)" value={s.discount} max={100} onChange={(n) => set('discount', n)}
                        hint="EA or negotiated, on top of the prices below; ISOC removes it" />
                </div>

                <div className="isoc-est-prices">
                    <div className="isoc-est-prices-head">
                        <h4>Unit prices</h4>
                        <span className="tool-hint">
                            Microsoft&apos;s list prices ({PRICING_REGION}, {PRICING_CHECKED}). Change them for your region, currency or agreement.
                        </span>
                        {edited && (
                            <button type="button" className="security-tables-reset" onClick={resetPrices}>Reset to Microsoft prices</button>
                        )}
                    </div>
                    <div className="tool-grid tool-grid--wide">
                        <NumberField label="Sentinel pay-as-you-go ($/GB)" value={s.paygPrice} step={0.01} onChange={(n) => set('paygPrice', n)}
                            hint={msHint(`$${PAYG_PER_GB.toFixed(2)}`, s.paygPrice, PAYG_PER_GB)} />
                        <NumberField label="ISOC ($/GB)" value={s.isocPrice} step={0.01} onChange={(n) => set('isocPrice', n)}
                            hint={msHint(`$${ISOC_PER_GB.toFixed(2)}, as announced`, s.isocPrice, ISOC_PER_GB)} />
                    </div>
                    <details className="isoc-est-tiers">
                        <summary>Commitment tier prices ($ per day)</summary>
                        <div className="tool-grid">
                            {COMMITMENT_TIERS.map((t) => {
                                const price = s.tierPrices[t.gbPerDay] ?? t.perDay;
                                return (
                                    <NumberField
                                        key={t.gbPerDay}
                                        label={`${t.gbPerDay.toLocaleString('en-GB')} GB/day${t.promo ? ' (promo)' : ''}`}
                                        value={price}
                                        step={1}
                                        onChange={(n) => setTierPrice(t.gbPerDay, n)}
                                        hint={`$${(price / t.gbPerDay).toFixed(2)}/GB${price === t.perDay ? '' : ` - Microsoft: $${t.perDay.toLocaleString('en-US')}`}`}
                                    />
                                );
                            })}
                        </div>
                    </details>
                </div>
                <div className="isoc-est-checks">
                    <label className="tool-inline">
                        <input type="checkbox" checked={s.promo} onChange={(e) => set('promo', e.target.checked)} />
                        Include the 50 GB/day promotional tier ({PROMO_NOTE})
                    </label>
                    <label className="tool-inline">
                        <input type="checkbox" checked={s.dropDefenderNative} onChange={(e) => set('dropDefenderNative', e.target.checked)} />
                        Under ISOC, stop streaming the Defender tables it doesn&apos;t include (DeviceInfo and similar) and rely on their 30 days in advanced hunting
                    </label>
                </div>
            </section>

            {est && (
                <section className="isoc-est-result" aria-live="polite">
                    <div className="isoc-est-cards">
                        <div className="isoc-est-card">
                            <span className="isoc-est-card-label">Sentinel today</span>
                            <strong>{money(est.todayPerDay * DAYS_PER_MONTH)}<small>/month</small></strong>
                            <span>{money(est.todayPerDay)} a day, {est.plan.label}{s.discount > 0 ? `, less ${s.discount}%` : ''}</span>
                            <span>{gbFmt(est.totalBilledToday)}/day billable after grants</span>
                        </div>
                        <div className="isoc-est-card">
                            <span className="isoc-est-card-label">Under ISOC</span>
                            <strong>{range(est.isocLow * DAYS_PER_MONTH, est.isocHigh * DAYS_PER_MONTH)}<small>/month</small></strong>
                            <span>{range(est.isocLow, est.isocHigh)} a day at ${s.isocPrice.toFixed(2)}/GB</span>
                            <span>{range(est.isocLow / (s.isocPrice || 1), est.isocHigh / (s.isocPrice || 1), gbFmt)}/day billed</span>
                        </div>
                        <div className={`isoc-est-card ${verdict.tone}`}>
                            <span className="isoc-est-card-label">Difference</span>
                            <strong className="isoc-est-verdict">{verdict.title}</strong>
                            <span>{verdict.detail}</span>
                        </div>
                    </div>

                    <ul className="isoc-est-notes">
                        <li>
                            E5/E7 grant: {gbFmt(est.e5.pool)}/day for {gbFmt(est.e5.eligible)}/day of eligible data
                            {est.e5.eligible > est.e5.pool ? ` - ${gbFmt(est.e5.eligible - est.e5.pool)}/day overflows and is billed` : ' - fully covered'}.
                            {' '}Servers P2 grant: {gbFmt(est.p2.pool)}/day for {gbFmt(est.p2.eligible)}/day
                            {est.p2.eligible > est.p2.pool ? ` - ${gbFmt(est.p2.eligible - est.p2.pool)}/day overflows` : ' - fully covered'}.
                        </li>
                        {s.plan !== 'auto' && est.cheapest.perDay < est.plan.perDay - 0.005 && (
                            <li>The {est.cheapest.label} would cost {money((est.plan.perDay - est.cheapest.perDay) * (1 - s.discount / 100) * DAYS_PER_MONTH)} a month less than your current plan for this volume.</li>
                        )}
                        {est.isocHigh > est.isocLow && (
                            <li>The ISOC range comes from tables Microsoft has not said how ISOC treats: free data sources today (such as <code>AzureActivity</code> and <code>SecurityAlert</code>) and Servers P2 grant tables (such as <code>SecurityEvent</code>). The low end assumes they stay free; the high end bills them at ${s.isocPrice.toFixed(2)}/GB.</li>
                        )}
                        {est.unknown > 0 && (
                            <li>{est.unknown} table{est.unknown === 1 ? ' is' : 's are'} not in the <Link href="/docs/documents/defender-xdr-sentinel-tables">tables reference</Link> (custom <code>_CL</code> tables, for example) and {est.unknown === 1 ? 'is' : 'are'} treated as billable both ways.</li>
                        )}
                    </ul>

                    <div className="name-gen-all-table isoc-est-table">
                        <table>
                            <thead>
                                <tr>
                                    <th>Table</th>
                                    <th className="num">GB/day</th>
                                    <th>Today</th>
                                    <th className="num">Today $/day</th>
                                    <th>Under ISOC</th>
                                    <th className="num">ISOC $/day</th>
                                </tr>
                            </thead>
                            <tbody>
                                {est.results.map((r) => (
                                    <tr key={r.table}>
                                        <td>
                                            {r.today.startsWith('Unknown')
                                                ? <code>{r.table}</code>
                                                : <Link href={`/docs/documents/defender-xdr-sentinel-tables/#table-${r.table}`}><code>{r.table}</code></Link>}
                                        </td>
                                        <td className="num">{r.gb.toFixed(r.gb >= 100 ? 0 : 2)}</td>
                                        <td>{r.today}{r.today !== 'Free' && r.todayBilledGb + 0.0005 < r.gb && r.todayBilledGb > 0.0005 ? ` (${r.todayBilledGb.toFixed(2)} GB billed)` : ''}</td>
                                        <td className="num">{money(r.todayCost)}</td>
                                        <td>{r.isoc}</td>
                                        <td className="num">{range(r.isocLow, r.isocHigh)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="tool-hint isoc-est-footnote">
                        {edited ? 'Prices: your edited unit prices.' : `Prices: Microsoft's list prices, ${PRICING_REGION}, checked ${PRICING_CHECKED}.`} Today&apos;s per-table cost spreads the plan&apos;s cost
                        over the billed GB, so it shows each table&apos;s share rather than a price Microsoft would quote.
                    </p>
                </section>
            )}
        </div>
    );
}
