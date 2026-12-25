import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    clock, example, faults, findings, fix, missedShare, nrtFaults, nrtFindings, parseSpan, queryLines, runsPerEvent, scheduledFor, suppressionGap,
    terraform, toIso, toKql, toPortal, toWords,
} from '../../lib/rule-schedule-check.ts';

const H = 60;
const D = 24 * H;
const S = (frequency, lookback, delay = 0, more = {}) => ({ frequency, lookback, delay, suppression: 0, filter: false, ...more });

/** Every run that sees an event, found by trying each run in turn. */
function runsThatSee({ frequency, lookback, delay, filter }, created) {
    const runs = [];
    for (let at = -frequency; at <= created + lookback + delay + frequency; at += frequency) {
        const arrived = created + delay;
        if (created > at - lookback && created <= at && arrived <= at && (!filter || arrived > at - frequency)) runs.push(at);
    }
    return runs;
}
const GRID = [];
for (const frequency of [5, 7, 15, 60]) for (const lookback of [5, 7, 12, 15, 40, 60, 90, 180]) for (const delay of [0, 1, 2, 5, 12, 40, 100, 200])
    if (lookback >= frequency) for (const filter of [false, true]) GRID.push(S(frequency, lookback, delay, { filter }));

test('reads the forms Terraform, KQL and people use', () => {
    const cases = { '5m': 5, ' 1H ': 60, '1h 30m': 90, '1.5h': 90, '2 days': 2 * D, '1 minute': 1, '90 mins': 90, 0: 0, PT5M: 5, PT1H30M: 90, P1D: D, P1DT12H: 36 * H, pt20m: 20, '00:05:00': 5, '1.02:00:00.0000000': 26 * H, '1.1h': 66, '60s': 1, PT120S: 2, '5m\r\n': 5 };
    for (const [text, minutes] of Object.entries(cases)) assert.equal(parseSpan(text), minutes, text);
    for (const text of ['', '5', 'P', 'PT', 'P1DT', '-5m', '5x', '1.3m', 'PT30S', '5m later', '1 month', 'P1M', '30s', '00:01:37', '5:00', '9'.repeat(400) + 'm', `P${'9'.repeat(400)}D`, '<b>5m</b>']) assert.equal(parseSpan(text), null, text);
});
test('a measured delay is rounded up to the minute', () => {
    const cases = { '00:01:37.4530000': 2, '00:00:00.5': 1, '1.00:00:01': D + 1, '90s': 2, PT30S: 1, '1.3m': 2, '2m': 2, 0: 0 };
    for (const [text, minutes] of Object.entries(cases)) assert.equal(parseSpan(text, true), minutes, text);
    assert.equal(parseSpan('-00:00:01', true), null);
});
test('writes ISO 8601, KQL, the wizard form and words', () => {
    assert.deepEqual([5, 90, D, 36 * H, 14 * D].map(toIso), ['PT5M', 'PT1H30M', 'P1D', 'P1DT12H', 'P14D']);
    assert.deepEqual([7, 90, 2 * H, D].map(toKql), ['7m', '90m', '2h', '1d']);
    assert.deepEqual([1, 90, H, 1445, 14 * D].map(toPortal), ['1 minute', '90 minutes', '1 hour', '1445 minutes', '14 days']);
    assert.deepEqual([0, 90, D + 5].map(toWords), ['0 minutes', '1 hour 30 minutes', '1 day 5 minutes']);
    for (let m = 1; m <= 14 * D; m += 7) assert.equal(parseSpan(toIso(m)), m);
});

test('frequency and lookback run from 5 minutes to 14 days', () => {
    assert.deepEqual(faults(S(5, 5)), {});
    assert.deepEqual(faults(S(14 * D, 14 * D)), {});
    assert.ok(faults(S(4, 5)).frequency);
    assert.ok(faults(S(5, 4)).lookback);
    assert.ok(faults(S(H, 14 * D + 1)).lookback);
    assert.ok(faults(S(14 * D + 1, 14 * D)).frequency);
});
test('the lookback is never shorter than the frequency', () => {
    assert.match(faults(S(H, 59)).lookback, /1 hour or more/);
    assert.deepEqual(faults(S(H, H)), {});
});
test('a lookback of 2 days or more needs an hourly rule or slower', () => {
    assert.ok(faults(S(59, 2 * D)).frequency);
    assert.deepEqual(faults(S(H, 2 * D)), {});
    assert.deepEqual(faults(S(5, 2 * D - 1)), {});
});
test('suppression stops at 24 hours, and a delay at 2 days', () => {
    assert.ok(faults(S(H, H, 0, { suppression: D + 1 })).suppression);
    assert.deepEqual(faults(S(H, H, 2 * D, { suppression: D })), {});
    assert.ok(faults(S(H, H, 2 * D + 1)).delay);
});

test('the share missed is what trying every run gives', () => {
    for (const s of GRID) {
        let missed = 0;
        for (let created = 1; created <= s.frequency; created++) if (runsThatSee(s, created).length === 0) missed++;
        assert.ok(Math.abs(missedShare(s) - missed / s.frequency) < 1e-9, JSON.stringify(s));
    }
});
test('runs for one event are what trying every run gives', () => {
    for (const s of GRID.filter((g) => g.delay === 0)) {
        const counts = Array.from({ length: s.frequency }, (_, i) => runsThatSee(s, i + 1).length);
        assert.deepEqual(runsPerEvent(s), [Math.min(...counts), Math.max(...counts)], JSON.stringify(s));
    }
    assert.deepEqual(runsPerEvent(S(H, 14 * D)), [336, 336]);
});
test('the documented example: 5 and 5 with 2 minutes of delay becomes 7', () => {
    const now = S(5, 5, 2);
    assert.equal(missedShare(now), 0.4);
    const after = fix(now);
    assert.deepEqual([after.frequency, after.lookback, after.filter, after.changed], [5, 7, true, true]);
    assert.equal(terraform(after), 'query_frequency = "PT5M"\nquery_period    = "PT7M"');
    assert.match(queryLines(after), /TimeGenerated >= ago\(7m\)\n\| where ingestion_time\(\) > ago\(5m\)$/);
});
test('the fix is allowed and every event up to the delay is seen by exactly one run', () => {
    for (const s of [...GRID, S(1, 1, 3), S(H, 5, 10)]) {
        const after = fix(s);
        assert.deepEqual(faults(after), {}, JSON.stringify(s));
        for (const delay of [0, Math.floor(after.delay / 2), after.delay]) for (let created = 1; created <= after.frequency; created++)
            assert.equal(runsThatSee({ ...after, delay }, created).length, 1, JSON.stringify({ s, delay, created }));
        assert.equal(fix(after).changed, false);
    }
});
test('the fix holds at the edges', () => {
    for (const s of [S(5, 5, 2 * D), S(5, 2 * D), S(14 * D, 14 * D, D), S(20 * D, 30 * D, 3 * D, { suppression: 3 * D })]) {
        const after = fix(s);
        assert.deepEqual(faults(after), {}, JSON.stringify(s));
        assert.ok(after.lookback >= after.delay + after.frequency);
    }
    assert.equal(fix(S(5, 5, 2 * D)).frequency, H);
    assert.equal(fix(S(H, H)).changed, false);
});

test('the gap after suppression is what trying every minute gives', () => {
    for (const s of GRID.filter((g) => g.delay === 0)) for (const suppression of [0, 5, 60, 100, 300]) {
        const now = { ...s, suppression };
        let next = s.frequency;
        while (suppression >= s.frequency && next <= suppression) next += s.frequency; // the alert comes just after a run
        let unchecked = 0;
        for (let created = 1; created <= next; created++) if (created <= next - (s.filter ? s.frequency : s.lookback)) unchecked++;
        assert.equal(suppressionGap(now), unchecked, JSON.stringify(now));
    }
    assert.equal(suppressionGap(S(H, H, 0, { suppression: 5 * H })), 5 * H);
    assert.equal(suppressionGap(S(H, H, 0, { suppression: H })), H);
    assert.equal(suppressionGap(S(H, H, 0, { suppression: 59 })), 0);
});

test('says what is wrong, and nothing else', () => {
    const titles = (s) => findings(s).map((f) => f.title);
    assert.deepEqual(titles(S(5, 5, 2)), ['The rule misses 40% of events that arrive 2 minutes late']);
    assert.deepEqual(titles(S(5, 5, 12)), ['The rule misses every event that arrives 12 minutes late']);
    assert.deepEqual(titles(S(H, 90)), ['An event that arrives on time is counted by 1 or 2 runs']);
    assert.deepEqual(titles(S(H, 14 * D)), ['An event that arrives on time is counted by 336 runs']);
    assert.deepEqual(titles(S(5, 7, 2, { filter: true })), ['Every event is counted once']);
    assert.deepEqual(titles(S(H, H, 0, { suppression: 5 * H })), ['Every event is counted once', 'Suppression leaves up to 5 hours unchecked after each alert']);
    assert.deepEqual(titles(S(H, H, 0, { suppression: 30 })), ['Every event is counted once', 'Suppression has no effect']);
    assert.match(titles(S(H, H, 1))[0], / 2% /);
    assert.match(titles(S(5 * H, 5 * H, 1))[0], / 1% /);
});

test('an overlap that misses nothing says so', () => {
    assert.match(findings(S(5, 20, 10))[0].text, /^No event up to 15 minutes late is missed\. /);
    assert.doesNotMatch(findings(S(5, 7, 4))[1].text, /is missed/);
});
test('the five minutes Sentinel waits are mentioned only where they could matter', () => {
    const says = (s) => /waits five minutes/.test(findings(s)[0].text);
    assert.deepEqual([S(5, 5, 2), S(5, 5, 5), S(5, 5, 6), S(5, 10, 10), S(5, 10, 11), S(5, 5)].map(says), [true, true, false, true, false, false]);
});
test('the fix turns suppression off where it would leave events unchecked', () => {
    const off = fix(S(H, D, 0, { suppression: 5 * H })); // covered today, but not with the filter
    assert.deepEqual([off.suppression, off.filter, off.changed], [0, true, true]);
    assert.match(terraform(off, true), /\nsuppression_enabled = false$/);
    assert.equal(fix(S(H, H, 0, { suppression: 5 * H })).suppression, 0);
    assert.equal(fix(S(H, H, 0, { suppression: 30 })).suppression, 30);
    for (const s of GRID) for (const suppression of [5, 60, 300, 2 * D]) assert.equal(suppressionGap(fix({ ...s, suppression })), 0);
});
test('the example event is a missed one whenever any are missed', () => {
    for (const s of GRID) {
        const e = example(s);
        const saw = runsThatSee(s, e.created);
        assert.ok(e.created >= 1 && e.created <= s.frequency, JSON.stringify({ s, e }));
        assert.equal(saw.length === 0, missedShare(s) > 0, JSON.stringify({ s, e }));
        const shown = e.runs.filter((r) => r.status === 'seen' || r.status === 'repeat');
        assert.equal(shown.reduce((n, r) => n + 1 + r.more, 0), saw.length, JSON.stringify({ s, e }));
        assert.ok(e.runs.length <= 7);
    }
    const doc = example(S(5, 5, 2));
    assert.deepEqual([clock(doc.created, false), clock(doc.arrives, false)], ['10:04', '10:06']);
    assert.deepEqual(doc.runs.map((r) => [clock(r.at, false), r.status]), [['10:05', 'waiting'], ['10:10', 'outside']]);
});
test('the clock goes past midnight', () => assert.equal(clock(15 * H, true), '01:00 on day 2'));
test('suppression goes into the Terraform lines', () => {
    assert.equal(terraform(S(H, H, 0, { suppression: 2 * H })),
        'query_frequency      = "PT1H"\nquery_period         = "PT1H"\nsuppression_enabled  = true\nsuppression_duration = "PT2H"');
});

const N = (delay, more = {}) => ({ delay, suppression: 0, window: 0, ago: 0, ...more });
const nrtTitles = (rule) => nrtFindings(rule).map((f) => f.title);

test('an NRT rule suits single events that arrive in less than 12 hours', () => {
    assert.deepEqual(nrtTitles(N(2)), ['An NRT rule reads every event once']);
    assert.deepEqual(nrtTitles(N(12 * H - 1, { window: 1 })), ['An NRT rule reads every event once']);
    assert.deepEqual(nrtTitles(N(12 * H)), ['The events arrive too late for an NRT rule']);
});
test('an NRT rule cannot count over more than its one minute', () => {
    assert.deepEqual(nrtTitles(N(2, { window: 10 })), ['An NRT rule cannot count over 10 minutes']);
});
test('a time filter in an NRT query drops an event by the time the rule reads it', () => {
    assert.deepEqual(nrtTitles(N(2, { ago: 4 })), ['ago(4m) in the query drops late events']);
    assert.deepEqual(nrtTitles(N(2, { ago: 5 })), ['An NRT rule reads every event once']);
    assert.deepEqual(nrtTitles(N(30, { ago: 5, suppression: H })), ['ago(5m) in the query drops late events', 'Suppression leaves up to 1 hour unchecked after each alert']);
});
test('NRT entries out of range are refused', () => {
    assert.deepEqual(nrtFaults(N(2)), {});
    assert.deepEqual(Object.keys(nrtFaults(N(2 * D + 1, { suppression: D + 1, window: 14 * D }))), ['delay', 'suppression', 'window']);
});
test('the scheduled rule offered instead is allowed, and one run holds every event of a count', () => {
    for (const delay of [0, 2, 30, 12 * H, 2 * D]) for (const window of [0, 1, 2, 10, H, D, 11 * D]) {
        const s = scheduledFor(N(delay, { window }));
        assert.deepEqual(faults(s), {}, JSON.stringify({ delay, window }));
        if (window <= 1) { assert.equal(missedShare(s), 0); continue; }
        for (let first = 1; first <= s.frequency; first++) { // the first event of the count, its last one a whole window later
            const run = Math.ceil((first + window + delay) / s.frequency) * s.frequency;
            assert.ok(first > run - s.lookback, JSON.stringify({ delay, window, first }));
        }
    }
});
