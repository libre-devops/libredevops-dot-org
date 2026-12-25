// How the ISOC cost estimator writes its numbers and its result, on screen, read out and as copied
// text. The imports are types only, so `npm test` loads the file as it is.

import type { AmbiguousNumber, Estimate, RowResult } from './isoc-estimate';

/** Dollars: $5,548, and $182.40 under a thousand. */
export const money = (n: number) =>
    n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n >= 1000 ? 0 : 2 });

/** A list price, never rounded away: $4.30, $1,037.33, $177.375. */
export const price = (n: number) =>
    n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 });

export const gb = (n: number) => `${n.toLocaleString('en-GB', { maximumFractionDigits: n >= 100 ? 0 : 2 })} GB`;

/** "$40 to $60", or one figure when both ends read the same. */
export const range = (low: number, high: number, format = money) => {
    const [from, to] = [format(low), format(high)];
    return from === to ? from : `${from} to ${to}`;
};

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

export interface Verdict { outcome: 'isoc' | 'sentinel' | 'same' | 'depends'; title: string; detail: string }

/** Which side costs less, by how much a month. */
export function verdictOf({ perMonth: m }: Estimate): Verdict {
    const low = m.isocLow - m.today;
    const high = m.isocHigh - m.today;
    if (Math.abs(low) < 0.005 && Math.abs(high) < 0.005) return { outcome: 'same', title: 'Both cost the same', detail: 'No difference a month' };
    if (high <= 0) return { outcome: 'isoc', title: 'ISOC is cheaper', detail: `${range(-high, -low)} a month less` };
    if (low >= 0) return { outcome: 'sentinel', title: 'Staying on Sentinel is cheaper', detail: `ISOC would cost ${range(low, high)} a month more` };
    return { outcome: 'depends', title: 'Depends on what stays free', detail: `From ${money(-low)} a month less to ${money(high)} a month more under ISOC` };
}

/** The result in one sentence, for a screen reader. */
export function spoken(est: Estimate, example: boolean): string {
    const { today, isocLow, isocHigh } = est.perMonth;
    const { title } = verdictOf(est);
    return `${example ? 'Example data. ' : ''}${title}: ${range(isocLow, isocHigh)} a month under ISOC, ${money(today)} a month in Sentinel today.`;
}

/** Part of a table is billed: more than none, less than all. */
const partly = (billed: number, r: RowResult) => billed > 0.0005 && billed + 0.0005 < r.gb;

export const todayText = (r: RowResult) =>
    r.today !== 'Free' && partly(r.todayBilledGb, r) ? `${r.today}, ${gb(r.todayBilledGb)} billed` : r.today;

export function isocText(r: RowResult): string {
    if (r.streamed) return `${r.isoc}, streamed`;
    const settled = Math.abs(r.isocHighGb - r.isocLowGb) < 0.0005;
    return settled && partly(r.isocLowGb, r) ? `${r.isoc}, ${gb(r.isocLowGb)} billed` : r.isoc;
}

/** What to say under the paste box about numbers read as thousands that could be decimals. */
export function ambiguousText(numbers: AmbiguousNumber[]): string {
    const named = numbers.slice(0, 10).map((n) => `${n.table} (${n.text})`);
    if (numbers.length > named.length) named.push(`${numbers.length - named.length} more`);
    const list = named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}` : named[0];
    const { text } = numbers[0];
    return `The comma in ${list} could be a thousands separator or a decimal point, and nothing else in the paste says which. `
        + `It was read as a thousands separator, so ${text} is ${text.replace(',', '')} GB a day, not ${text.replace(',', '.')}. `
        + 'If it is a decimal point, change it to a dot.';
}

export interface SummaryInputs {
    example: boolean;
    region: string;
    users: number;
    machines: number;
    /** Percent. */
    discount: number;
    isocDiscount: number;
    paygPrice: number;
    isocPrice: number;
    isocRetentionPrice: number;
    /** The prices are not the list prices of `pricesChecked`. */
    edited: boolean;
    pricesChecked: string;
    planChosen: boolean;
    keepDefenderStreaming: boolean;
    assumeFreeStaysFree: boolean;
    page: string;
}

/** The whole result as plain text, with what it assumes, to paste into a ticket or a mail. */
export function summaryText(est: Estimate, s: SummaryInputs): string {
    const { today, isocLow, isocHigh } = est.perMonth;
    const { title, detail } = verdictOf(est);
    const off = (percent: number) => (percent > 0 ? `, less ${percent}%` : '');
    return [
        `ISOC cost estimate${s.example ? ' (example data, not a real tenant)' : ''}`,
        '',
        `Sentinel today: ${money(today)} a month (${gb(est.totalBilledToday)} a day billed after grants)`,
        `Under ISOC: ${range(isocLow, isocHigh)} a month (${range(est.isocLowGb, est.isocHighGb, gb)} a day billed)`,
        `${title}: ${detail}`,
        '',
        'Assumptions',
        `- Region: ${s.region}`,
        s.edited
            ? `- Prices: entered by hand, in US dollars unless you changed the currency`
            : `- Prices: list prices in US dollars, read on ${s.pricesChecked}`,
        `- Sentinel plan: ${est.plan.label}${s.planChosen ? '' : ', the cheapest for this volume'}${est.plan.promo ? '' : off(s.discount)}`,
        `- Sentinel pay-as-you-go: ${price(s.paygPrice)}/GB`,
        `- ISOC pay-as-you-go: ${price(s.isocPrice)}/GB${off(s.isocDiscount)}`,
        `- Users with the Sentinel data grant: ${s.users.toLocaleString('en-GB')}`,
        `- Defender for Servers Plan 2 machines: ${s.machines.toLocaleString('en-GB')}`,
        s.keepDefenderStreaming
            ? `- Defender tables still streamed to the workspace, at ${price(s.isocRetentionPrice)}/GB${off(s.isocDiscount)}`
            : '- Defender tables no longer streamed to the workspace',
        s.assumeFreeStaysFree
            ? '- Tables free in Sentinel today stay free under ISOC (assumed, not documented)'
            : '- The high end bills the tables that are free in Sentinel today',
        '- Ingestion only: no retention, licences or data lake',
        '',
        'Table | GB a day | Today | Today, $ a day | Under ISOC | ISOC, $ a day',
        ...est.results.map((r) =>
            [r.table, gb(r.gb), todayText(r), money(r.todayCost), isocText(r), range(r.isocLow, r.isocHigh)].join(' | ')),
        '',
        s.page,
    ].join('\n');
}
