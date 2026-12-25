// Whether an analytics rule misses late events or counts them twice, and the settings that stop it:
// scheduled rules first, near-real-time (NRT) rules at the end. No imports, so it runs under node --test. Every time is in whole minutes.
//
// A run at time T reads the events created in (T - lookback, T] that have arrived by T. So an event
// has lookback - delay minutes in which a run can see it, and there is a run every frequency minutes.
//
// Sentinel starts a scheduled rule five minutes after its scheduled time. Whether the lookback is
// counted back from the scheduled time or from the start is not documented, so those five minutes
// are left out. If it is the scheduled time, a rule survives five more minutes of delay than this
// says, and the ingestion_time() filter can let two runs count an event that arrives in the wait.

const HOUR = 60;
const DAY = 24 * HOUR;

/** What Sentinel waits before each run. https://learn.microsoft.com/en-us/azure/sentinel/scheduled-rules-overview#query-scheduling */
export const RUN_WAIT = 5;

/** Frequency and lookback. https://learn.microsoft.com/en-us/azure/sentinel/scheduled-rules-overview#query-scheduling */
export const MIN_SPAN = 5;
export const MAX_SPAN = 14 * DAY;
/** From this lookback up, the frequency is an hour or more: FrequencyLimitationForLongPeriodQuery.cs in Azure/Azure-Sentinel. */
export const LONG_LOOKBACK = 2 * DAY;
export const LONG_LOOKBACK_FREQUENCY = HOUR;
/** "Stop running query for". https://learn.microsoft.com/en-us/azure/sentinel/scheduled-rules-overview#suppression */
export const MAX_SUPPRESSION = DAY;
/** NRT rules need less delay than this. https://learn.microsoft.com/en-us/azure/sentinel/near-real-time-rules#considerations */
export const NRT_DELAY = 12 * HOUR;
/** What Sentinel waits before each NRT run, and how often there is one.
 *  https://learn.microsoft.com/en-us/azure/sentinel/near-real-time-rules#how-nrt-rules-work */
export const NRT_WAIT = 2;
export const NRT_FREQUENCY = 1;
/** Azure Monitor replaces an older TimeGenerated with the time it received the record.
 *  https://learn.microsoft.com/en-us/azure/azure-monitor/logs/data-ingestion-time#check-ingestion-time */
export const MAX_DELAY = 2 * DAY;

const UNITS: Record<string, number> = { s: 1 / 60, m: 1, h: HOUR, d: DAY };

/** Minutes in "5m", "1h 30m", "2 days", "PT1H", "P1DT12H" or "00:05:00", which is how KQL prints a timespan.
 *  null when it is none of those. Part of a minute is null too, or a whole one with `roundUp`. */
export function parseSpan(text: string, roundUp = false): number | null {
    const raw = text.trim();
    if (raw === '0') return 0;
    const parts = raw.match(/^P(?=[\dT])(?:(\d{1,9})D)?(?:T(?=\d)(?:(\d{1,9})H)?(?:(\d{1,9})M)?(?:(\d{1,9}(?:\.\d+)?)S)?)?$/i)
        ?? raw.match(/^(?:(\d{1,9})\.)?(\d{1,2}):(\d{2}):(\d{2}(?:\.\d+)?)$/);
    let total = 0;
    if (parts) {
        const [d, h, m, s] = parts.slice(1).map((n) => Number(n ?? 0));
        total = d * DAY + h * HOUR + m + s / 60;
    } else {
        const part = '(\\d{1,9}(?:\\.\\d+)?)\\s*(s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)';
        if (!new RegExp(`^(?:${part}\\s*)+$`, 'i').test(raw)) return null;
        for (const [, n, unit] of raw.matchAll(new RegExp(part, 'gi'))) total += Number(n) * UNITS[unit[0].toLowerCase()];
    }
    total = Math.round(total * 1e6) / 1e6; // 1.1 hours is 66 minutes, whatever the floating point says
    if (Number.isInteger(total)) return total;
    return roundUp ? Math.ceil(total) : null;
}

const count = (n: number, noun: string) => `${n.toLocaleString('en-GB')} ${noun}${n === 1 ? '' : 's'}`;

/** One number and one unit, which is how the rule wizard and KQL take it. */
function single(minutes: number): [number, 'minute' | 'hour' | 'day'] {
    if (minutes > 0 && minutes % DAY === 0) return [minutes / DAY, 'day'];
    if (minutes > 0 && minutes % HOUR === 0) return [minutes / HOUR, 'hour'];
    return [minutes, 'minute'];
}
export const toPortal = (minutes: number) => { const [n, unit] = single(minutes); return `${n} ${unit}${n === 1 ? '' : 's'}`; };
export const toKql = (minutes: number) => { const [n, unit] = single(minutes); return `${n}${unit[0]}`; };

const split = (minutes: number) => [Math.floor(minutes / DAY), Math.floor((minutes % DAY) / HOUR), minutes % HOUR];

export function toIso(minutes: number): string {
    const [d, h, m] = split(minutes);
    if (minutes === 0) return 'PT0M';
    return `P${d ? `${d}D` : ''}${h || m ? 'T' : ''}${h ? `${h}H` : ''}${m ? `${m}M` : ''}`;
}

/** "1 day 2 hours", for a sentence. */
export function toWords(minutes: number): string {
    const [d, h, m] = split(minutes);
    return [d && count(d, 'day'), h && count(h, 'hour'), m && count(m, 'minute')].filter(Boolean).join(' ') || '0 minutes';
}

export interface Schedule {
    frequency: number;
    lookback: number;
    /** The latest an event reaches the table after it was created. */
    delay: number;
    /** "Stop running query for", or 0 when suppression is off. */
    suppression: number;
    /** The query keeps only what arrived since the run before: ingestion_time() > ago(frequency). */
    filter: boolean;
}

export type Field = 'frequency' | 'lookback' | 'delay' | 'suppression';

/** What Sentinel or Azure Monitor does not take, by field. Empty when the schedule is allowed. */
export function faults({ frequency, lookback, delay, suppression }: Schedule): Partial<Record<Field, string>> {
    const out: Partial<Record<Field, string>> = {};
    const outside = (n: number) => n < MIN_SPAN || n > MAX_SPAN;
    if (outside(frequency)) out.frequency = 'Out of range. Use 5 minutes to 14 days.';
    else if (lookback >= LONG_LOOKBACK && frequency < LONG_LOOKBACK_FREQUENCY) out.frequency = 'Too often for this lookback. From 2 days up, run it every hour or less often.';
    if (outside(lookback)) out.lookback = 'Out of range. Use 5 minutes to 14 days.';
    else if (lookback < frequency) out.lookback = `Shorter than the frequency. Use ${toWords(Math.min(frequency, MAX_SPAN))} or more.`;
    if (delay > MAX_DELAY) out.delay = 'Out of range. Use 2 days or less: past that, Azure Monitor replaces TimeGenerated with the time it received the record.';
    if (suppression > MAX_SUPPRESSION) out.suppression = 'Out of range. Use 24 hours or less.';
    return out;
}

/** Share of the events with this delay that no run sees, 0 to 1. */
export const missedShare = ({ frequency, lookback, delay }: Schedule) =>
    Math.min(1, Math.max(0, (delay - (lookback - frequency)) / frequency));

/** Fewest and most runs that see an event which arrives at once. */
export const runsPerEvent = ({ frequency, lookback, filter }: Schedule): [number, number] =>
    filter ? [1, 1] : [Math.floor(lookback / frequency), Math.ceil(lookback / frequency)];

/** Most minutes no run checks after an alert, because the query was stopped and then looks back too short a way.
 *  The clock starts at the alert, just after a run, so suppression as long as the frequency stops the next run.
 *  https://github.com/hashicorp/terraform-provider-azurerm/blob/main/website/docs/r/sentinel_alert_rule_scheduled.html.markdown */
export function suppressionGap({ frequency, lookback, suppression, filter }: Schedule): number {
    if (suppression < frequency) return 0;
    const next = (Math.floor(suppression / frequency) + 1) * frequency;
    return Math.max(0, next - (filter ? frequency : lookback));
}

export interface Fix extends Schedule {
    /** False when the settings and the query are right as they stand. */
    changed: boolean;
}

/** The nearest allowed schedule that sees every event once. It never shortens a lookback, and it turns
 *  suppression off where that would leave events unchecked. */
export function fix(now: Schedule): Fix {
    const delay = Math.min(now.delay, MAX_DELAY);
    let frequency = Math.min(Math.max(now.frequency, MIN_SPAN), MAX_SPAN - delay);
    let lookback = Math.max(Math.min(now.lookback, MAX_SPAN), delay + frequency);
    if (lookback >= LONG_LOOKBACK && frequency < LONG_LOOKBACK_FREQUENCY) {
        frequency = LONG_LOOKBACK_FREQUENCY;
        lookback = Math.max(lookback, delay + frequency);
    }
    const filter = now.filter || lookback > frequency;
    const kept = Math.min(now.suppression, MAX_SUPPRESSION);
    const suppression = suppressionGap({ frequency, lookback, delay, suppression: kept, filter }) > 0 ? 0 : kept;
    const changed = frequency !== now.frequency || lookback !== now.lookback || suppression !== now.suppression || filter !== now.filter;
    return { frequency, lookback, delay, suppression, filter, changed };
}

export interface Finding {
    kind: 'good' | 'warn' | 'bad';
    title: string;
    text: string;
}

/** What happens to the events under an allowed schedule, worst first. */
export function findings(s: Schedule): Finding[] {
    const out: Finding[] = [];
    const missed = missedShare(s);
    const spare = s.lookback - s.frequency;
    if (missed > 0) {
        const percent = Math.min(99, Math.max(1, Math.round(missed * 100)));
        out.push({
            kind: 'bad',
            title: missed === 1
                ? `The rule misses every event that arrives ${toWords(s.delay)} late`
                : `The rule misses ${percent}% of events that arrive ${toWords(s.delay)} late`,
            text: (spare === 0
                ? 'Each event is in the lookback of one run only. If it arrives after that run, the next run filters it out by TimeGenerated. Nothing reports an error.'
                : `Events up to ${toWords(spare)} late are always seen. A later one can arrive after the last run that looks back far enough. Nothing reports an error.`)
                + (s.delay - spare <= RUN_WAIT ? ' Sentinel waits five minutes before each run, which may be enough to catch these, but do not rely on it.' : ''),
        });
    }
    const [low, high] = runsPerEvent(s);
    if (high > 1) {
        out.push({
            kind: 'warn',
            title: `An event that arrives on time is counted by ${low === high ? '' : `${low.toLocaleString('en-GB')} or `}${count(high, 'run')}`,
            text: `${missed > 0 ? '' : `No event up to ${toWords(spare)} late is missed. `}The lookback is longer than the frequency, so the runs overlap. A count or a baseline over the whole lookback needs that. A rule that alerts on single events raises the same alert again.`,
        });
    }
    if (out.length === 0) {
        out.push({
            kind: 'good',
            title: 'Every event is counted once',
            text: s.delay === 0
                ? 'That holds only if nothing arrives late. Measure the delay of the table before you rely on it.'
                : `It holds for events up to ${toWords(spare)} late.`,
        });
    }
    const gap = suppressionGap(s);
    if (gap > 0) {
        out.push({
            kind: 'warn',
            title: `Suppression leaves up to ${toWords(gap)} unchecked after each alert`,
            text: `The query stops for ${toWords(s.suppression)}, and the next run ${s.filter ? `reads only what arrived in the last ${toWords(s.frequency)}` : `looks back ${toWords(s.lookback)}`}. To get fewer incidents and still check every event, turn suppression off and group the alerts into one incident.`,
        });
    } else if (s.suppression > 0 && s.suppression < s.frequency) {
        out.push({
            kind: 'warn',
            title: 'Suppression has no effect',
            text: `It ends before the next run. Use ${toWords(s.frequency)} or more, or turn it off.`,
        });
    }
    return out;
}

/** The lines for one rule in scheduled_alert_rules. `turnedOff` when the rule has suppression today and should not. */
export function terraform(s: Schedule, turnedOff = false): string {
    const lines = [['query_frequency', `"${toIso(s.frequency)}"`], ['query_period', `"${toIso(s.lookback)}"`]];
    if (s.suppression) lines.push(['suppression_enabled', 'true'], ['suppression_duration', `"${toIso(s.suppression)}"`]);
    else if (turnedOff) lines.push(['suppression_enabled', 'false']);
    const width = Math.max(...lines.map(([name]) => name.length));
    return lines.map(([name, value]) => `${name.padEnd(width)} = ${value}`).join('\n');
}

/** The top of the query. The second filter is what stops a longer lookback counting an event twice. */
export function queryLines(s: Schedule): string {
    return [
        'CommonSecurityLog // your table',
        `| where TimeGenerated >= ago(${toKql(s.lookback)})`,
        ...(s.filter ? [`| where ingestion_time() > ago(${toKql(s.frequency)})`] : []),
    ].join('\n');
}

export const DELAY_QUERY = `CommonSecurityLog // your table
| where TimeGenerated > ago(7d)
| extend Delay = ingestion_time() - TimeGenerated
| summarize Events = count(), percentiles(Delay, 50, 95, 99), Longest = max(Delay)`;

export interface Run {
    at: number;
    status: 'waiting' | 'seen' | 'repeat' | 'filtered' | 'outside';
    /** Runs with the same answer left out after this one. */
    more: number;
}

/** One event and the runs after it. Minute 0 is a run. The event is a missed one when the schedule misses any. */
export function example(s: Schedule): { created: number; arrives: number; runs: Run[] } {
    const { frequency, lookback, delay, filter } = s;
    // Minutes between a run and an arrival that comes too late for the next run to see it.
    const late = Math.min(frequency, frequency + delay - lookback);
    const created = late > 0
        ? (((Math.max(1, Math.floor(late / 2)) - delay - 1) % frequency) + frequency) % frequency + 1
        : Math.max(1, Math.floor(frequency / 2));
    const arrives = created + delay;
    const runs: Run[] = [];
    let seen = 0;
    for (let at = frequency; ; at += frequency) {
        const outside = created <= at - lookback;
        let status: Run['status'] = 'seen';
        if (at < arrives) status = 'waiting';
        else if (outside) status = 'outside';
        else if (seen) status = filter ? 'filtered' : 'repeat';
        if (status === 'outside' && seen) break;
        if (status === 'seen') seen++;
        const same = runs.filter((r) => r.status === status);
        if (same.length < 2) runs.push({ at, status, more: 0 });
        else same[1].more++;
        if (status === 'outside') break;
    }
    return { created, arrives, runs };
}

/** "10:05", or "10:05 on day 2" once the example is longer than a day. Minute 0 is 10:00 on day 1. */
export function clock(minute: number, days: boolean): string {
    const total = 10 * HOUR + minute;
    const [d, h, m] = split(total);
    const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    return days ? `${time} on day ${d + 1}` : time;
}

/** The longest from an event's arrival to the run that reads it, for a scheduled rule and for an NRT rule. */
export const alertWait = (frequency: number) => frequency + RUN_WAIT;
export const NRT_ALERT_WAIT = NRT_FREQUENCY + NRT_WAIT;

/** A rule that runs every minute on the events that arrived in the minute before. */
export interface NrtRule {
    delay: number;
    suppression: number;
    /** What the query counts over, or 0 when one event is enough. */
    window: number;
    /** The ago() on TimeGenerated in the query itself, or 0 when it has none. */
    ago: number;
}

export type NrtField = 'delay' | 'suppression' | 'window' | 'ago';

export function nrtFaults({ delay, suppression, window }: NrtRule): Partial<Record<NrtField, string>> {
    const out: Partial<Record<NrtField, string>> = {};
    const { delay: late, suppression: stop } = faults({ frequency: HOUR, lookback: HOUR, delay, suppression, filter: false });
    if (late) out.delay = late;
    if (stop) out.suppression = stop;
    if (window + Math.min(delay, MAX_DELAY) + LONG_LOOKBACK_FREQUENCY > MAX_SPAN) out.window = 'Out of range. The longest lookback is 14 days, and it has to cover the delay as well.';
    return out;
}

/** The scheduled rule that does the same job and misses nothing. A count has every event of its window in one run. */
export function scheduledFor({ delay, window }: NrtRule): Schedule {
    if (window <= NRT_FREQUENCY) return fix({ frequency: MIN_SPAN, lookback: MIN_SPAN, delay, suppression: 0, filter: false });
    const frequency = window + delay + MIN_SPAN >= LONG_LOOKBACK ? LONG_LOOKBACK_FREQUENCY : MIN_SPAN;
    return { frequency, lookback: window + delay + frequency, delay, suppression: 0, filter: false };
}

export function nrtFindings({ delay, suppression, window, ago }: NrtRule): Finding[] {
    const out: Finding[] = [];
    if (delay >= NRT_DELAY) {
        out.push({ kind: 'bad', title: 'The events arrive too late for an NRT rule', text: 'An NRT rule needs them in less than 12 hours. Use a scheduled rule.' });
    }
    if (window > NRT_FREQUENCY) {
        out.push({
            kind: 'bad',
            title: `An NRT rule cannot count over ${toWords(window)}`,
            text: 'Each run reads only the events that arrived in the minute before, so the count starts again every minute. Nothing reports an error. Use a scheduled rule.',
        });
    }
    if (ago > 0 && ago < delay + NRT_ALERT_WAIT) {
        out.push({
            kind: 'bad',
            title: `ago(${toKql(ago)}) in the query drops late events`,
            text: `The rule reads an event up to ${toWords(NRT_ALERT_WAIT)} after it arrives. By then, one that was ${toWords(delay)} late is older than the filter allows. Take the filter out: the rule already reads each event once.`,
        });
    }
    if (out.length === 0) {
        out.push({ kind: 'good', title: 'An NRT rule reads every event once', text: 'It goes by when an event arrived, so a late one is not missed.' });
    }
    if (suppression > 0) {
        out.push({
            kind: 'warn',
            title: `Suppression leaves up to ${toWords(suppression)} unchecked after each alert`,
            text: 'The query stops, and the next run reads only the minute before it. To get fewer incidents and still check every event, turn suppression off and group the alerts into one incident.',
        });
    }
    return out;
}

/** One rule for nrt_alert_rules. The module takes no frequency or lookback, because there is none to set. */
export const NRT_TERRAFORM = `nrt_alert_rules = {
  "break-glass-sign-in" = {
    query    = file("\${path.module}/break-glass-sign-in.kql")
    severity = "High"

    # One alert for each event, up to 30 a run. SingleAlert puts them all in one.
    event_grouping = { aggregation_method = "AlertPerResult" }
  }
}`;
