// The ISOC cost estimator's arithmetic: reading the pasted Usage results and costing them under
// Sentinel today and under ISOC. It is kept apart from the React component so `npm test` can run
// it: nothing here is imported at run time (the imports below are types only), so Node loads the
// file as it is. The prices come in through the settings; lib/sentinel-pricing.ts holds them.

import type { IsocTreatment, SecurityTable } from '../components/security-tables';

/** Microsoft 365 E5/E7 (and Defender Suite) data grant in Sentinel, per licensed user per day. It does not apply under ISOC. */
export const E5_GRANT_GB_PER_USER = 0.005;

/** Defender for Servers Plan 2 data grant, per protected machine per day, pooled across machines. */
export const P2_GRANT_GB_PER_MACHINE = 0.5;

export const DAYS_PER_MONTH = 365 / 12;

export interface CommitmentTier {
    gbPerDay: number;
    perDay: number;
    promo?: boolean;
}

/** Daily cost of `gb` billable GB on a commitment tier: usage above the tier is charged at the tier's effective per-GB rate. */
export function tierCost(tier: CommitmentTier, gb: number): number {
    if (gb <= tier.gbPerDay) return tier.perDay;
    return tier.perDay + (gb - tier.gbPerDay) * (tier.perDay / tier.gbPerDay);
}

export interface UsageRow {
    table: string;
    billableGb: number;
    freeGb: number;
    known?: SecurityTable;
}

/** What "Load example data" pastes: a month of Usage for a made-up tenant, as the query returns it. */
export const EXAMPLE_USAGE = `DataType\tIsBillable\tGBPerDay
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

/**
 * Reads the Usage query output pasted as TSV (Log Analytics copy), CSV (export) or space-separated
 * text. `tables` is the tables reference by lower-case name, which says what each table is.
 */
export function parseUsage(text: string, tables: Map<string, SecurityTable>): { rows: UsageRow[]; skipped: number } {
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
        const row = merged.get(key) ?? { table: name, billableGb: 0, freeGb: 0, known: tables.get(key) };
        if (billable === false) row.freeGb += gb;
        else row.billableGb += gb;
        merged.set(key, row);
    }
    return { rows: [...merged.values()], skipped };
}

// ---------------------------------------------------------------- costing

export type PlanChoice = 'auto' | 'payg' | `tier-${number}`;

export interface PlanResult {
    label: string;
    perDay: number;
}

/** What `gb` billable GB a day costs on the plan chosen, or on the cheapest plan for `auto`. */
export function planCost(gb: number, choice: PlanChoice, tiers: CommitmentTier[], paygPerGb: number): PlanResult {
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

export type TodayTreatment = 'Free' | 'E5/E7 grant' | 'Servers P2 grant' | 'Billable' | 'Unknown table, billable';

export type IsocRowTreatment = IsocTreatment | 'Unknown table, billed';

export interface RowResult {
    table: string;
    gb: number;
    today: TodayTreatment;
    todayBilledGb: number;
    todayCost: number;
    isoc: IsocRowTreatment;
    /** Native Defender data kept streaming to the workspace, so billed at the Defender extended retention price. */
    streamed: boolean;
    /** GB a day that ISOC bills, at the low and the high end of the range. */
    isocLowGb: number;
    isocHighGb: number;
    isocLow: number;
    isocHigh: number;
}

export interface EstimateSettings {
    users: number;
    machines: number;
    plan: PlanChoice;
    /** The commitment tiers on offer, at the prices to use. */
    tiers: CommitmentTier[];
    paygPrice: number;
    /** Percentage off Sentinel's price. It does not carry over to ISOC. */
    discount: number;
    /** ISOC's pay-as-you-go price per GB. */
    isocPrice: number;
    /** ISOC's price per GB for Defender data streamed to the workspace for longer retention. */
    isocRetentionPrice: number;
    /** Percentage off ISOC's prices, where one has been agreed. */
    isocDiscount: number;
    /** Under ISOC, keep streaming the native Defender tables to the workspace for retention past what is included. */
    keepDefenderStreaming: boolean;
    /**
     * Assume what Microsoft has indicated but its ISOC documentation does not yet say: data sources
     * that are free in Sentinel stay free, and the Defender for Servers Plan 2 grant still applies.
     */
    assumeFreeAndServersGrant: boolean;
}

const NATIVE_DEFENDER: ReadonlySet<IsocRowTreatment> = new Set(['90 days included', '90 days by workload', '30 days in Defender']);

/** A percentage as the share left to pay: 15 gives 0.85. Anything outside 0 to 100 is brought inside. */
const afterDiscount = (percent: number) => 1 - Math.min(100, Math.max(0, percent || 0)) / 100;

function todayOf(r: UsageRow): TodayTreatment {
    if (!r.known) return 'Unknown table, billable';
    if (r.known.cost === 'Free') return 'Free';
    if (r.known.cost === 'E5/E7 grant' || r.known.cost === 'Servers P2 grant') return r.known.cost;
    return 'Billable';
}

/** How ISOC treats a row. A table the reference does not know is billed, unless Usage says none of it is billable. */
function isocOf(r: UsageRow): IsocRowTreatment {
    return r.known?.isoc ?? (r.billableGb > 0 ? 'Unknown table, billed' : 'Expected free');
}

/** The GB a day that ISOC bills for one row, at the low and the high end, and whether at the retention price. */
function isocBilled(r: UsageRow, isoc: IsocRowTreatment, p2Overflow: number, s: EstimateSettings) {
    const gb = r.billableGb + r.freeGb;
    if (NATIVE_DEFENDER.has(isoc)) {
        // Included in Defender: it costs something only when it is still streamed to the workspace.
        const streamed = s.keepDefenderStreaming ? gb : 0;
        return { low: streamed, high: streamed, streamed: s.keepDefenderStreaming };
    }
    if (isoc === 'Free (threat intel)') return { low: 0, high: 0, streamed: false };
    // What Usage calls not billable is free today. Whether it stays free is the undocumented part.
    const ifNothingStaysFree = s.assumeFreeAndServersGrant ? 0 : r.freeGb;
    if (isoc === 'Expected free') return { low: 0, high: s.assumeFreeAndServersGrant ? 0 : gb, streamed: false };
    if (isoc === 'Expected Servers P2 grant') {
        // With the grant, only what overflows the pooled allowance is billed, as today.
        const overflow = r.billableGb * p2Overflow;
        return { low: overflow, high: s.assumeFreeAndServersGrant ? overflow : gb, streamed: false };
    }
    return { low: r.billableGb, high: r.billableGb + ifNothingStaysFree, streamed: false };
}

/** Costs the rows under Sentinel today and under ISOC, table by table and in total, per day. */
export function estimate(rows: UsageRow[], s: EstimateSettings) {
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
    const plan = planCost(totalBilledToday, s.plan, s.tiers, s.paygPrice);
    const cheapest = planCost(totalBilledToday, 'auto', s.tiers, s.paygPrice);
    const todayPerDay = totalBilledToday > 0 ? plan.perDay * afterDiscount(s.discount) : 0;
    const effectiveRate = totalBilledToday > 0 ? todayPerDay / totalBilledToday : 0;

    const isocShare = afterDiscount(s.isocDiscount);
    const results: RowResult[] = rows.map((r) => {
        const todayBilledGb = billedToday(r);
        const isoc = isocOf(r);
        const billed = isocBilled(r, isoc, p2Overflow, s);
        const price = (billed.streamed ? s.isocRetentionPrice : s.isocPrice) * isocShare;
        return {
            table: r.table,
            gb: r.billableGb + r.freeGb,
            today: todayOf(r),
            todayBilledGb,
            todayCost: todayBilledGb * effectiveRate,
            isoc,
            streamed: billed.streamed,
            isocLowGb: billed.low,
            isocHighGb: billed.high,
            isocLow: billed.low * price,
            isocHigh: billed.high * price,
        };
    });
    results.sort((a, b) => b.gb - a.gb);

    const sum = (pick: (r: RowResult) => number) => results.reduce((a, r) => a + pick(r), 0);
    return {
        results,
        totalGb: sum((r) => r.gb),
        unknown: results.filter((r) => r.today === 'Unknown table, billable').length,
        e5: { eligible: e5Eligible, pool: e5Pool },
        p2: { eligible: p2Eligible, pool: p2Pool },
        totalBilledToday,
        plan,
        cheapest,
        todayPerDay,
        isocLow: sum((r) => r.isocLow),
        isocHigh: sum((r) => r.isocHigh),
        isocLowGb: sum((r) => r.isocLowGb),
        isocHighGb: sum((r) => r.isocHighGb),
        /** GB a day of Defender data billed at the retention price: part of both ends of the range. */
        isocStreamedGb: sum((r) => (r.streamed ? r.isocLowGb : 0)),
    };
}

export type Estimate = ReturnType<typeof estimate>;
