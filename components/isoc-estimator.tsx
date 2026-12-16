'use client';

import Link from 'next/link';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { Check, Copy } from 'lucide-react';

import type { SecurityTable } from '@/components/security-tables';
import { securityTables } from '@/components/security-tables-data';
import {
    DAYS_PER_MONTH,
    E5_GRANT_GB_PER_USER,
    EXAMPLE_USAGE,
    P2_GRANT_GB_PER_MACHINE,
    estimate,
    parseUsage,
    type AmbiguousNumber,
    type CommitmentTier,
    type EstimateSettings,
    type PlanChoice,
    type RowResult,
} from '@/lib/isoc-estimate';
import {
    BANDS,
    DEFAULT_REGION,
    PRICING_CHECKED,
    REGIONS,
    commitmentTiers,
    pricesFor,
} from '@/lib/sentinel-pricing';
import { PROMO_DATES, promoDate, promoStage, type PromoStage } from '@/lib/sentinel-promo';

const USAGE_QUERY = `// Average GB per day for each table over the last 30 days
Usage
| where TimeGenerated > ago(30d)
| summarize GBPerDay = round(sum(Quantity) / 1000 / 30, 3) by DataType, IsBillable
| order by GBPerDay desc`;

const BY_NAME = new Map<string, SecurityTable>(securityTables.map((t) => [t.table.toLowerCase(), t]));

// ---------------------------------------------------------------- settings

/** What the form holds: the estimate's settings, with the region and the prices as edited. */
interface Settings extends Omit<EstimateSettings, 'tiers'> {
    region: string;
    /** The promotional tier's tick box, or null while it is as the promotion's dates leave it. */
    promo: boolean | null;
    /** Unit prices, starting at Microsoft's for the region; editable for another currency or an agreement. */
    tierPrices: Record<number, number>;
}

/** Microsoft's list prices for a region, as the form's price fields. */
function listPrices(region: string) {
    const prices = pricesFor(region);
    return {
        paygPrice: prices.payg,
        tierPrices: Object.fromEntries(commitmentTiers(prices).map((t) => [t.gbPerDay, t.perDay])) as Record<number, number>,
        isocPrice: prices.isoc,
        isocRetentionPrice: prices.isocRetention,
    };
}

function pricesEdited(s: Settings): boolean {
    const list = listPrices(s.region);
    return s.paygPrice !== list.paygPrice ||
        s.isocPrice !== list.isocPrice ||
        s.isocRetentionPrice !== list.isocRetentionPrice ||
        Object.entries(list.tierPrices).some(([gb, price]) => s.tierPrices[Number(gb)] !== price);
}

/** Commitment tiers on offer in the region, at the prices in the form, with the promotional tier if it counts. */
const tiersFor = (s: Settings, promo: boolean): CommitmentTier[] =>
    commitmentTiers(pricesFor(s.region))
        .filter((t) => promo || !t.promo)
        .map((t) => ({ ...t, perDay: s.tierPrices[t.gbPerDay] ?? t.perDay }));

// ---------------------------------------------------------------- promotional tier

const PROMO_SIGN_UP_BY = promoDate(PROMO_DATES.signUpBy);
const PROMO_PRICE_HELD_TO = promoDate(PROMO_DATES.priceHeldTo);

// Where today falls among the promotion's dates, by the visitor's clock. The page is built once, so
// the build and the hydration render cannot know the day: until the browser says, it is null and
// the tier is left out. The day only changes at midnight, so there is nothing to subscribe to.
const noopSubscribe = () => () => {};
const promoStageNow = (): PromoStage | null => promoStage(new Date());
const promoStageUnknown = (): PromoStage | null => null;

// ---------------------------------------------------------------- paste warning

/** What to say under the paste box about numbers read as thousands that could be decimals. */
function ambiguousNote(numbers: AmbiguousNumber[]): string {
    const named = numbers.slice(0, 10).map((n) => `${n.table} (${n.text})`);
    if (numbers.length > named.length) named.push(`${numbers.length - named.length} more`);
    const list = named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}` : named[0];
    const { text } = numbers[0];
    return `Check the comma in ${list}: it could be a thousands separator or a decimal point, and nothing else in the paste says which. `
        + `It was read as a thousands separator, so ${text} is ${text.replace(',', '')} GB a day, not ${text.replace(',', '.')}. `
        + 'If it is a decimal point, change it to a dot.';
}

/** How a row's ISOC treatment reads in the table, with what is billed where that is only part of it. */
function isocLabel(r: RowResult): string {
    if (r.streamed) return `${r.isoc}, streamed`;
    const part = r.isocLowGb > 0.0005 && r.isocLowGb + 0.0005 < r.gb && Math.abs(r.isocHighGb - r.isocLowGb) < 0.0005;
    return part ? `${r.isoc} (${r.isocLowGb.toFixed(2)} GB billed)` : r.isoc;
}

// ---------------------------------------------------------------- formatting

const money = (n: number) =>
    n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n >= 1000 ? 0 : 2 });
const gbFmt = (n: number) => `${n.toLocaleString('en-GB', { maximumFractionDigits: n >= 100 ? 0 : 1 })} GB`;
const range = (lo: number, hi: number, f = money) => (Math.abs(hi - lo) < 0.005 ? f(lo) : `${f(lo)} - ${f(hi)}`);
/** A price with no currency sign, to the cent at most: 1,037.33. */
const dollars = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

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
    label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number | 'any'; hint?: string;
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
        region: DEFAULT_REGION,
        users: 3000,
        machines: 250,
        plan: 'auto',
        promo: null,
        discount: 0,
        isocDiscount: 0,
        ...listPrices(DEFAULT_REGION),
        keepDefenderStreaming: false,
        assumeFreeAndServersGrant: true,
    });
    const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((p) => ({ ...p, [k]: v }));
    const setTierPrice = (gb: number, price: number) => setS((p) => ({ ...p, tierPrices: { ...p.tierPrices, [gb]: price } }));
    // Choosing a region takes its list prices, replacing any that were edited.
    const setRegion = (region: string) => setS((p) => ({ ...p, region, ...listPrices(region) }));
    const resetPrices = () => setS((p) => ({ ...p, ...listPrices(p.region) }));
    const region = pricesFor(s.region);
    const list = listPrices(s.region);
    const edited = pricesEdited(s);
    const msHint = (microsoft: string, current: number, base: number) =>
        current === base ? `Microsoft: ${microsoft}` : `Edited - Microsoft: ${microsoft}`;

    // While sign-up is open the promotional tier counts unless unticked; once it has closed, only
    // if ticked; and once the price is no longer held, it is not on offer at all.
    const stage = useSyncExternalStore(noopSubscribe, promoStageNow, promoStageUnknown);
    const promoOffered = stage === 'open' || stage === 'closed';
    const promoOn = promoOffered && (s.promo ?? stage === 'open');

    const parsed = useMemo(() => parseUsage(text, BY_NAME), [text]);
    const est = useMemo(
        () => (parsed.rows.length ? estimate(parsed.rows, { ...s, tiers: tiersFor(s, promoOn) }) : null),
        [parsed, s, promoOn],
    );

    // ISOC minus today, per month. A range when some tables' ISOC treatment is not assumed.
    const diffLow = est ? (est.isocLow - est.todayPerDay) * DAYS_PER_MONTH : 0;
    const diffHigh = est ? (est.isocHigh - est.todayPerDay) * DAYS_PER_MONTH : 0;
    const outcome = diffHigh < 0 ? 'isoc' : diffLow > 0 ? 'sentinel' : 'depends';
    const verdict = {
        isoc: { title: 'ISOC is cheaper', detail: `${range(-diffHigh, -diffLow)} a month less`, tone: 'isoc-est-card--good' },
        sentinel: { title: 'Staying on Sentinel is cheaper', detail: `ISOC would cost ${range(diffLow, diffHigh)} a month more`, tone: 'isoc-est-card--bad' },
        depends: {
            title: 'Depends on the undocumented tables',
            detail: `From ${money(-diffLow)} a month less to ${money(diffHigh)} more under ISOC`,
            tone: '',
        },
    }[outcome];
    const expected = est ? est.results.some((r) => r.isoc === 'Expected free' || r.isoc === 'Expected Servers P2 grant') : false;
    const isocOff = s.isocDiscount > 0 ? `, less ${s.isocDiscount}%` : '';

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
                    <button type="button" className="security-tables-reset" onClick={() => setText(EXAMPLE_USAGE)}>Load example data</button>
                    {text && <button type="button" className="security-tables-reset" onClick={() => setText('')}>Clear</button>}
                    <span className="tool-hint" aria-live="polite">
                        {parsed.rows.length
                            ? `Read ${parsed.rows.length} tables, ${gbFmt(est?.totalGb ?? 0)} per day${parsed.skipped ? `; skipped ${parsed.skipped} line${parsed.skipped === 1 ? '' : 's'} that had no table name and number` : ''}.`
                            : 'Tab-separated, CSV (commas or semicolons) or plain columns all work, with a dot or a comma as the decimal point. Nothing you paste leaves your browser.'}
                    </span>
                </div>
                {parsed.ambiguous.length > 0 && (
                    <p className="isoc-est-warning" role="status">{ambiguousNote(parsed.ambiguous)}</p>
                )}
            </section>

            <section className="isoc-est-step">
                <h3>3. Your region, licences and pricing</h3>
                <div className="tool-grid tool-grid--wide">
                    <label className="tool-field">
                        <span>Azure region of the workspace</span>
                        <select value={s.region} onChange={(e) => setRegion(e.target.value)}>
                            {BANDS.filter((b) => REGIONS.some((r) => r.band === b.band)).map((b) => (
                                <optgroup key={b.band} label={b.label}>
                                    {REGIONS.filter((r) => r.band === b.band).map((r) => (
                                        <option key={r.region} value={r.region}>{r.name}</option>
                                    ))}
                                </optgroup>
                            ))}
                        </select>
                        <small className="tool-hint">List prices: ISOC ${region.isoc.toFixed(2)}/GB, Sentinel ${region.payg.toFixed(2)}/GB</small>
                    </label>
                    <NumberField label="Microsoft 365 E5/E7 users" value={s.users} onChange={(n) => set('users', n)}
                        hint={`${gbFmt(s.users * E5_GRANT_GB_PER_USER)}/day grant in Sentinel; none under ISOC`} />
                    <NumberField label="Servers P2 machines" value={s.machines} onChange={(n) => set('machines', n)}
                        hint={`Defender for Servers Plan 2: ${gbFmt(s.machines * P2_GRANT_GB_PER_MACHINE)}/day grant`} />
                    <label className="tool-field">
                        <span>Sentinel plan today</span>
                        <select value={s.plan} onChange={(e) => set('plan', e.target.value as PlanChoice)}>
                            <option value="auto">Cheapest for this volume</option>
                            <option value="payg">Pay-as-you-go (${s.paygPrice.toFixed(2)}/GB)</option>
                            {tiersFor(s, promoOn).map((t) => (
                                <option key={t.gbPerDay} value={`tier-${t.gbPerDay}`}>
                                    {t.gbPerDay.toLocaleString('en-GB')} GB/day tier (${dollars(t.perDay)}/day){t.promo ? ' promo' : ''}
                                </option>
                            ))}
                        </select>
                    </label>
                    <NumberField label="Discount on Sentinel (%)" value={s.discount} max={100} onChange={(n) => set('discount', n)}
                        hint="EA or negotiated, on top of the prices below; it does not carry over to ISOC" />
                    <NumberField label="Discount on ISOC (%)" value={s.isocDiscount} max={100} onChange={(n) => set('isocDiscount', n)}
                        hint="Only one agreed with Microsoft for ISOC; leave at 0 if none is" />
                </div>

                <div className="isoc-est-prices">
                    <div className="isoc-est-prices-head">
                        <h4>Unit prices</h4>
                        <span className="tool-hint">
                            Microsoft&apos;s list prices for {region.name}, in US dollars ({PRICING_CHECKED}). Change them for your currency or agreement.
                        </span>
                        {edited && (
                            <button type="button" className="security-tables-reset" onClick={resetPrices}>Reset to Microsoft prices</button>
                        )}
                    </div>
                    <div className="tool-grid tool-grid--wide">
                        <NumberField label="Sentinel pay-as-you-go ($/GB)" value={s.paygPrice} step={0.01} onChange={(n) => set('paygPrice', n)}
                            hint={msHint(`$${list.paygPrice.toFixed(2)}`, s.paygPrice, list.paygPrice)} />
                        <NumberField label="ISOC pay-as-you-go ($/GB)" value={s.isocPrice} step={0.01} onChange={(n) => set('isocPrice', n)}
                            hint={msHint(`$${list.isocPrice.toFixed(2)}`, s.isocPrice, list.isocPrice)} />
                        <NumberField label="ISOC Defender extended retention ($/GB)" value={s.isocRetentionPrice} step={0.01}
                            onChange={(n) => set('isocRetentionPrice', n)}
                            hint={msHint(`$${list.isocRetentionPrice.toFixed(2)}`, s.isocRetentionPrice, list.isocRetentionPrice)} />
                    </div>
                    <details className="isoc-est-tiers">
                        <summary>Commitment tier prices ($ per day)</summary>
                        <div className="tool-grid">
                            {commitmentTiers(region).filter((t) => promoOffered || !t.promo).map((t) => {
                                const price = s.tierPrices[t.gbPerDay] ?? t.perDay;
                                return (
                                    <NumberField
                                        key={t.gbPerDay}
                                        label={`${t.gbPerDay.toLocaleString('en-GB')} GB/day${t.promo ? ' (promo)' : ''}`}
                                        value={price}
                                        step="any"
                                        onChange={(n) => setTierPrice(t.gbPerDay, n)}
                                        hint={`$${(price / t.gbPerDay).toFixed(2)}/GB${price === t.perDay ? '' : ` - Microsoft: $${dollars(t.perDay)}`}`}
                                    />
                                );
                            })}
                        </div>
                    </details>
                </div>
                <div className="isoc-est-checks">
                    {promoOffered && (
                        <label className="tool-inline">
                            <input type="checkbox" checked={promoOn} onChange={(e) => set('promo', e.target.checked)} />
                            {stage === 'open'
                                ? `Include the 50 GB/day promotional tier (sign up by ${PROMO_SIGN_UP_BY}; the price is held to ${PROMO_PRICE_HELD_TO})`
                                : `Include the 50 GB/day promotional tier: sign-up closed on ${PROMO_SIGN_UP_BY}, so tick this only if you are already on the tier (the price is held to ${PROMO_PRICE_HELD_TO})`}
                        </label>
                    )}
                    <label className="tool-inline">
                        <input type="checkbox" checked={s.assumeFreeAndServersGrant} onChange={(e) => set('assumeFreeAndServersGrant', e.target.checked)} />
                        Under ISOC, assume the tables that are free today but not yet documented as included (SecurityAlert, SecurityIncident and the rest) stay free, and the Defender for Servers P2 grant still applies (Microsoft has indicated both, but its ISOC documentation does not yet say so)
                    </label>
                    <label className="tool-inline">
                        <input type="checkbox" checked={s.keepDefenderStreaming} onChange={(e) => set('keepDefenderStreaming', e.target.checked)} />
                        Under ISOC, keep streaming the Defender tables to the workspace to retain them for longer than Defender includes, at the Defender extended retention price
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
                            <span>
                                {range(est.isocLow, est.isocHigh)} a day at ${s.isocPrice.toFixed(2)}/GB
                                {est.isocStreamedGb > 0 ? `, Defender data at $${s.isocRetentionPrice.toFixed(2)}/GB` : ''}{isocOff}
                            </span>
                            <span>
                                {range(est.isocLowGb, est.isocHighGb, gbFmt)}/day billed
                                {est.isocStreamedGb > 0 ? `, ${gbFmt(est.isocStreamedGb)} of it Defender data` : ''}
                            </span>
                        </div>
                        <div className={`isoc-est-card ${verdict.tone}`}>
                            <span className="isoc-est-card-label">Difference</span>
                            <strong className="isoc-est-verdict">{verdict.title}</strong>
                            <span>{verdict.detail}</span>
                        </div>
                    </div>

                    <ul className="isoc-est-notes">
                        <li>
                            E5/E7 grant (Sentinel only): {gbFmt(est.e5.pool)}/day for {gbFmt(est.e5.eligible)}/day of eligible data
                            {est.e5.eligible > est.e5.pool ? ` - ${gbFmt(est.e5.eligible - est.e5.pool)}/day overflows and is billed` : ' - fully covered'}.
                            {' '}Servers P2 grant: {gbFmt(est.p2.pool)}/day for {gbFmt(est.p2.eligible)}/day
                            {est.p2.eligible > est.p2.pool ? ` - ${gbFmt(est.p2.eligible - est.p2.pool)}/day overflows` : ' - fully covered'}.
                        </li>
                        {s.plan !== 'auto' && est.cheapest.perDay < est.plan.perDay - 0.005 && (
                            <li>The {est.cheapest.label} would cost {money((est.plan.perDay - est.cheapest.perDay) * (1 - s.discount / 100) * DAYS_PER_MONTH)} a month less than your current plan for this volume.</li>
                        )}
                        {expected && s.assumeFreeAndServersGrant && (
                            <li>The ISOC figure assumes that tables free today but not yet documented as included (such as <code>SecurityAlert</code> and <code>SecurityIncident</code>) stay free and that the Servers P2 grant still covers its tables (such as <code>SecurityEvent</code>). Microsoft has indicated both, but its ISOC documentation does not yet say so: untick the box above to see the range without them.</li>
                        )}
                        {est.isocHigh > est.isocLow && (
                            <li>The ISOC range comes from what Microsoft&apos;s ISOC documentation does not yet say: whether tables free today that it does not name as included (such as <code>SecurityAlert</code> and <code>SecurityIncident</code>) stay free, and whether the Servers P2 grant still applies. The low end assumes both; the high end bills all of that data at ${s.isocPrice.toFixed(2)}/GB{isocOff}.</li>
                        )}
                        {est.isocStreamedGb > 0 && (
                            <li>Defender tables kept streaming to the workspace are billed at ISOC&apos;s Defender extended retention price, ${s.isocRetentionPrice.toFixed(2)}/GB{isocOff}. Untick the box above to hunt in Defender with the retention it includes, which costs nothing.</li>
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
                                        <td>{isocLabel(r)}</td>
                                        <td className="num">{range(r.isocLow, r.isocHigh)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="tool-hint isoc-est-footnote">
                        {edited ? 'Prices: your edited unit prices.' : `Prices: Microsoft's list prices for ${region.name}, in US dollars, checked ${PRICING_CHECKED}.`} Today&apos;s per-table cost spreads the plan&apos;s cost
                        over the billed GB, so it shows each table&apos;s share rather than a price Microsoft would quote.
                    </p>
                </section>
            )}
        </div>
    );
}
