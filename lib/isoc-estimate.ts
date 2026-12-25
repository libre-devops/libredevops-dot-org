// The ISOC cost estimator's arithmetic: reading the pasted Usage results and costing them under
// Sentinel today and under ISOC. It is kept apart from the React component so `npm test` can run
// it: nothing here is imported at run time (the imports below are types only), so Node loads the
// file as it is. The prices come in through the settings; lib/sentinel-pricing.ts holds them.

import type { IsocTreatment, SecurityTable } from './security-tables';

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

/** The made-up tenant the page opens with: its users and machines, and a month of Usage as the query returns it. */
export const EXAMPLE_USERS = 3000;
export const EXAMPLE_MACHINES = 250;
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

type Delimiter = '\t' | ';' | ',' | RegExp;

/**
 * What separates the columns: a tab (copied from Log Analytics), a semicolon (CSV from Excel where
 * the comma is the decimal point), a comma, or spaces. A comma inside quotes, or between two
 * digits ("3,8"), is part of a number, so it does not make the paste comma-separated.
 */
function delimiterOf(lines: string[]): Delimiter {
    if (lines.some((l) => l.includes('\t'))) return '\t';
    const unquoted = lines.map((l) => l.replace(/"[^"]*"/g, '""'));
    if (unquoted.some((l) => l.includes(';'))) return ';';
    if (unquoted.some((l) => /(^|\D),|,(\D|$)/.test(l))) return ',';
    return /\s+/;
}

function splitLine(line: string, delimiter: Delimiter): string[] {
    if (delimiter !== ',' && delimiter !== ';') return line.split(delimiter).map((c) => c.trim());
    const cells: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted;
        } else if (ch === delimiter && !quoted) {
            cells.push(cur.trim());
            cur = '';
        } else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
}

type Separator = ',' | '.';

/** Digits grouped in threes by `sep`, as a thousands separator groups them: 1,234 or 1.234.567. */
const grouped = (text: string, sep: Separator) =>
    (sep === ',' ? /^[1-9]\d{0,2}(,\d{3})+$/ : /^[1-9]\d{0,2}(\.\d{3})+$/).test(text);

/** The number in `text`, with `decimal` as its decimal point and the other separator grouping thousands. */
function numberWith(text: string, decimal: Separator): number {
    const thousands: Separator = decimal === ',' ? '.' : ',';
    const [whole, ...fraction] = text.split(decimal);
    if (text === '' || fraction.length > 1) return NaN;
    if (whole.includes(thousands) && !grouped(whole, thousands)) return NaN;
    const n = Number([whole.split(thousands).join(''), ...fraction].join('.'));
    return Number.isFinite(n) ? n : NaN;
}

/** A pasted number, and what its own separators say before the rest of the paste is looked at. */
interface PastedNumber {
    text: string;
    /** The separator it can only be using as its decimal point: "3,8", "0,812", "1.234,5", "46.5". */
    decimal?: Separator;
    /** The separator of a number such as "1,234", which reads as thousands or as a decimal point. */
    open?: Separator;
}

function pastedNumber(cell: string): PastedNumber {
    const text = cell.replace(/["\s]/g, '');
    // Anything but digits and separators (1e3, a name, true) is left for Number to accept or refuse.
    if (!/^[\d.,]*\d[\d.,]*$/.test(text)) return { text };
    const comma = text.lastIndexOf(',');
    const dot = text.lastIndexOf('.');
    if (comma < 0 && dot < 0) return { text };
    let decimal: Separator;
    if (comma >= 0 && dot >= 0) {
        // Both: the last one is the decimal point, and the other groups thousands.
        decimal = comma > dot ? ',' : '.';
    } else {
        const sep: Separator = comma >= 0 ? ',' : '.';
        const single = text.indexOf(sep) === text.lastIndexOf(sep);
        // One separator with three digits after it, and up to three before: thousands or a decimal.
        if (single && grouped(text, sep)) return { text, open: sep };
        // Several of the one separator can only be grouping (1,234,567). One with anything other
        // than three digits after it, or with a 0 or four digits before, can only be a decimal point.
        decimal = single ? sep : sep === ',' ? '.' : ',';
    }
    return Number.isNaN(numberWith(text, decimal)) ? { text } : { text, decimal };
}

/** A number the paste leaves open: its table, and the number as it was pasted. */
export interface AmbiguousNumber {
    table: string;
    text: string;
}

export interface ParsedUsage {
    rows: UsageRow[];
    skipped: number;
    /**
     * Numbers such as "1,234" in a paste that never shows which of the comma and the dot is its
     * decimal point. They are read as thousands (1234), and the estimator says so under the box.
     */
    ambiguous: AmbiguousNumber[];
}

/**
 * Reads the Usage query output pasted as TSV (Log Analytics copy), CSV with commas or semicolons
 * (export) or space-separated text. `tables` is the tables reference by lower-case name, which says
 * what each table is.
 *
 * Numbers may use a comma as the decimal point, as German and French locales show them. A number
 * with both separators has the last one as its decimal point: "1,234.5" and "1.234,5" are both
 * 1234.5. For the rest, the paste is read as a whole, since the query rounds to three decimals and
 * so "1,234" alone could be either: if any number can only be using a decimal comma ("3,8"), every
 * comma in the paste is a decimal point, and a dot before exactly three digits groups thousands
 * unless a number such as "46.5" shows the paste uses decimal dots too. With no decimal comma
 * anywhere, "1,234" is read as thousands, and reported as ambiguous unless a decimal dot elsewhere
 * settles it.
 */
export function parseUsage(text: string, tables: Map<string, SecurityTable>): ParsedUsage {
    // Only spaces come off the ends: a tab there is an empty column, such as the row numbers of a grid.
    const lines = text.split(/\r\n|\n|\r/).map((l) => l.replace(/^[^\S\t]+|[^\S\t]+$/g, '')).filter((l) => l.trim());
    if (!lines.length) return { rows: [], skipped: 0, ambiguous: [] };
    const delimiter = delimiterOf(lines);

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

    const isNumber = (cell: string) => {
        const n = pastedNumber(cell);
        return !Number.isNaN(numberWith(n.text, n.decimal ?? n.open ?? '.'));
    };
    const read = lines.slice(start).map((line) => {
        const cells = splitLine(line, delimiter).map((c) => c.replace(/^"|"$/g, ''));
        const gbCell = gbCol >= 0 ? cells[gbCol] : cells.find((c, i) => i !== nameCol && isNumber(c));
        const billCell = billCol >= 0 ? cells[billCol] : cells.find((c) => /^(true|false)$/i.test(c));
        const billable = billCell && /^(true|false)$/i.test(billCell) ? billCell.toLowerCase() === 'true' : null;
        return { name: cells[nameCol], number: pastedNumber(gbCell ?? ''), billable };
    });

    // The paste decides, not the cell: one decimal comma anywhere makes every comma a decimal point.
    const decimalComma = read.some((r) => r.number.decimal === ',');
    const decimalDot = read.some((r) => r.number.decimal === '.');
    const valueOf = (n: PastedNumber) => {
        if (n.open === ',') return numberWith(n.text, decimalComma ? ',' : '.');
        if (n.open === '.') return numberWith(n.text, decimalComma && !decimalDot ? ',' : '.');
        return numberWith(n.text, n.decimal ?? '.');
    };

    const merged = new Map<string, UsageRow>();
    const ambiguous: AmbiguousNumber[] = [];
    let skipped = 0;
    for (const { name, number, billable } of read) {
        const gb = valueOf(number);
        if (!name || Number.isNaN(gb) || gb < 0 || !/^[A-Za-z][\w.]*$/.test(name)) {
            skipped++;
            continue;
        }
        if (number.open === ',' && !decimalComma && !decimalDot) ambiguous.push({ table: name, text: number.text });
        const key = name.toLowerCase();
        const row = merged.get(key) ?? { table: name, billableGb: 0, freeGb: 0, known: tables.get(key) };
        if (billable === false) row.freeGb += gb;
        else row.billableGb += gb;
        merged.set(key, row);
    }
    return { rows: [...merged.values()], skipped, ambiguous };
}

/** A number typed into a form field, or what is wrong with it: `ask` says what to enter. */
export function readNumber(text: string, ask: string, { above = -1, max = Infinity } = {}): { value: number; error?: string } {
    const n = pastedNumber(text);
    // As in a paste: "4,30" is 4.3, "3,000" is 3000 and "1.234" is 1.234.
    const value = numberWith(n.text, n.decimal ?? '.');
    const ok = n.text !== '' && Number.isFinite(value) && value >= 0 && value > above && value <= max;
    return ok ? { value } : { value: 0, error: ask };
}

// ---------------------------------------------------------------- costing

export type PlanChoice = 'auto' | 'payg' | `tier-${number}`;

export interface PlanResult {
    label: string;
    /** After any discount. */
    perDay: number;
    /** The promotional tier, which no other discount comes off. */
    promo?: boolean;
}

/**
 * What `gb` billable GB a day costs on the plan chosen, or on the cheapest plan for `auto`, with
 * `discount` percent off. The promotional tier cannot be combined with another discount, so it is
 * always at its own price.
 */
export function planCost(gb: number, choice: PlanChoice, tiers: CommitmentTier[], paygPerGb: number, discount = 0): PlanResult {
    const share = afterDiscount(discount);
    const payg = { label: 'pay-as-you-go', perDay: gb * paygPerGb * share };
    const tierResults = tiers.map((t) => ({
        label: `${t.gbPerDay.toLocaleString('en-GB')} GB/day commitment tier${t.promo ? ' (promotional)' : ''}`,
        perDay: tierCost(t, gb) * (t.promo ? 1 : share),
        promo: t.promo,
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
     * Assume that the data sources that are free in Sentinel, and that the ISOC documentation does
     * not name as included (SecurityAlert, SecurityIncident and the rest), stay free. No public page
     * says either way.
     */
    assumeFreeStaysFree: boolean;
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
    // Azure Activity and Office 365 Activity data is included too, in the workspace it already lands
    // in: there is nothing to stream, so nothing to bill either way.
    if (isoc === '90 days included' && r.known?.home === 'Log Analytics') return { low: 0, high: 0, streamed: false };
    if (NATIVE_DEFENDER.has(isoc)) {
        // Included in Defender: it costs something only when it is still streamed to the workspace.
        const streamed = s.keepDefenderStreaming ? gb : 0;
        return { low: streamed, high: streamed, streamed: s.keepDefenderStreaming };
    }
    if (isoc === 'Free (threat intel)') return { low: 0, high: 0, streamed: false };
    // What Usage calls not billable is free today. Whether it stays free is the undocumented part.
    const ifNothingStaysFree = s.assumeFreeStaysFree ? 0 : r.freeGb;
    if (isoc === 'Expected free') return { low: 0, high: s.assumeFreeStaysFree ? 0 : gb, streamed: false };
    // The Servers P2 grant carries on under ISOC: only what overflows the pooled allowance is billed.
    const billable = isoc === 'Servers P2 grant' ? r.billableGb * p2Overflow : r.billableGb;
    return { low: billable, high: billable + ifNothingStaysFree, streamed: false };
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
    const plan = planCost(totalBilledToday, s.plan, s.tiers, s.paygPrice, s.discount);
    const cheapest = planCost(totalBilledToday, 'auto', s.tiers, s.paygPrice, s.discount);
    const todayPerDay = totalBilledToday > 0 ? plan.perDay : 0;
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
    const isocLow = sum((r) => r.isocLow);
    const isocHigh = sum((r) => r.isocHigh);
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
        isocLow,
        isocHigh,
        perMonth: { today: todayPerDay * DAYS_PER_MONTH, isocLow: isocLow * DAYS_PER_MONTH, isocHigh: isocHigh * DAYS_PER_MONTH },
        isocLowGb: sum((r) => r.isocLowGb),
        isocHighGb: sum((r) => r.isocHighGb),
        /** GB a day of Defender data billed at the retention price: part of both ends of the range. */
        isocStreamedGb: sum((r) => (r.streamed ? r.isocLowGb : 0)),
    };
}

export type Estimate = ReturnType<typeof estimate>;
