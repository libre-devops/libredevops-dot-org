// Tests for lib/isoc-estimate.ts, the ISOC cost estimator's arithmetic, against the tables
// reference and the committed price list. Run with `npm test`.
//
// Every expected figure is worked out by hand in the comment beside it, from the example data and
// the list prices, never copied from what the function returned.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { EXAMPLE_USAGE, estimate, parseUsage, planCost, readNumber, tierCost } = await import(join(ROOT, 'lib', 'isoc-estimate.ts'));
const { ambiguousText, gb, money, price, range, spoken, summaryText, verdictOf } = await import(join(ROOT, 'lib', 'isoc-text.ts'));
const { securityTables } = await import(join(ROOT, 'components', 'security-tables-data.ts'));
const prices = JSON.parse(readFileSync(join(ROOT, 'lib', 'generated', 'sentinel-prices.json'), 'utf8'));

const TABLES = new Map(securityTables.map((t) => [t.table.toLowerCase(), t]));
const EXAMPLE = parseUsage(EXAMPLE_USAGE, TABLES).rows;

/** The estimator's settings as the form starts, for a region, with anything in `changes` on top. */
function settings(region, changes = {}) {
    const found = prices.regions.find((r) => r.region === region);
    assert.ok(found, `no prices for ${region}`);
    return {
        users: 3000,
        machines: 250,
        plan: 'auto',
        tiers: prices.tiers.map((gbPerDay, i) => ({ gbPerDay, perDay: found.tiers[i], ...(gbPerDay === 50 ? { promo: true } : {}) })),
        paygPrice: found.payg,
        discount: 0,
        isocPrice: found.isoc,
        isocRetentionPrice: found.isocRetention,
        isocDiscount: 0,
        keepDefenderStreaming: false,
        assumeFreeStaysFree: true,
        ...changes,
    };
}

const close = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual}, expected ${expected}`);
const row = (est, table) => est.results.find((r) => r.table === table);

// The example, by hand. GB a day:
//   E5/E7 grant tables  107.6  (the eleven Defender event tables 86.2, DeviceNetworkInfo and
//                               DeviceInfo 2.3, and the Entra logs 12.4 + 3.8 + 2.1 + 0.8 = 19.1)
//   Servers P2 grant     46.5  (SecurityEvent)
//   Billable             53.1  (CommonSecurityLog 38.2, Syslog 7.9, AzureDiagnostics 6.3,
//                               ThreatIntelIndicators 0.7)
//   Unknown               4.5  (FirewallLogs_CL)
//   Free                  2.2  (OfficeActivity 1.6, AzureActivity 0.3, SecurityAlert 0.2,
//                               SecurityIncident 0.1). Under ISOC the first two, 1.9 GB, are
//                               documented as included; the other two, 0.3 GB, are only expected
//                               to stay free.
// With 3,000 users the E5/E7 pool is 15 GB, so 92.6 GB overflows; with 250 machines the Servers P2
// pool is 125 GB, so SecurityEvent is covered. Billed today: 92.6 + 53.1 + 4.5 = 150.2 GB.
// Under ISOC the Defender tables cost nothing and the E5/E7 grant is gone, so what is billed is
// CommonSecurityLog, Syslog, AzureDiagnostics, the Entra logs and FirewallLogs_CL:
// 38.2 + 7.9 + 6.3 + 19.1 + 4.5 = 76.0 GB.

test('the example is read as 27 tables with nothing skipped', () => {
    const parsed = parseUsage(EXAMPLE_USAGE, TABLES);
    assert.equal(parsed.rows.length, 27);
    assert.equal(parsed.skipped, 0);
    const office = parsed.rows.find((r) => r.table === 'OfficeActivity');
    assert.deepEqual([office.billableGb, office.freeGb], [0, 1.6]);
    assert.equal(parsed.rows.find((r) => r.table === 'FirewallLogs_CL').known, undefined);
});

test('East US: the example today, on the cheapest plan', () => {
    const est = estimate(EXAMPLE, settings('eastus'));
    close(est.e5.eligible, 107.6, 'E5/E7 eligible');
    close(est.e5.pool, 15, 'E5/E7 pool');
    close(est.p2.eligible, 46.5, 'Servers P2 eligible');
    close(est.p2.pool, 125, 'Servers P2 pool');
    close(est.totalBilledToday, 150.2, 'billed today');
    // Pay-as-you-go 150.2 x 4.30 = 645.86; the 50 GB tier 161.25 + 100.2 x 3.225 = 484.395; the
    // 100 GB tier 296 + 50.2 x 2.96 = 444.592; the 200 GB tier 548. The 100 GB tier is cheapest.
    assert.equal(est.plan.label, '100 GB/day commitment tier');
    close(est.todayPerDay, 444.592, 'today per day');
});

test('East US: the example under ISOC is 76 GB at $2.40', () => {
    const est = estimate(EXAMPLE, settings('eastus'));
    close(est.isocLowGb, 76, 'ISOC GB billed');
    close(est.isocLow, 182.4, 'ISOC per day'); // 76.0 x 2.40
    close(est.isocHigh, 182.4, 'ISOC per day, high end');
    assert.equal(est.isocStreamedGb, 0);
    // A month is 365 / 12 days: 182.4 x 365 / 12 = 5,548.
    close(est.isocLow * 365 / 12, 5548, 'ISOC per month');
});

test('what each kind of table costs under ISOC', () => {
    const est = estimate(EXAMPLE, settings('eastus'));
    const cost = (table) => [row(est, table).isoc, row(est, table).isocLow];
    assert.deepEqual(cost('DeviceNetworkEvents'), ['90 days included', 0]);
    assert.deepEqual(cost('DeviceInfo'), ['90 days by workload', 0]);
    assert.deepEqual(cost('ThreatIntelIndicators'), ['Free (threat intel)', 0]);
    assert.deepEqual(cost('OfficeActivity'), ['90 days included', 0]);
    assert.deepEqual(cost('AzureActivity'), ['90 days included', 0]);
    assert.deepEqual(cost('SecurityAlert'), ['Expected free', 0]);
    assert.deepEqual(cost('SecurityIncident'), ['Expected free', 0]);
    assert.deepEqual(cost('SecurityEvent'), ['Servers P2 grant', 0]);
    assert.equal(row(est, 'SigninLogs').isoc, 'Billed'); // the E5/E7 grant does not apply under ISOC
    close(row(est, 'SigninLogs').isocLow, 9.12, 'SigninLogs'); // 3.8 x 2.40
    assert.equal(row(est, 'FirewallLogs_CL').isoc, 'Unknown table, billed');
    close(row(est, 'FirewallLogs_CL').isocLow, 10.8, 'FirewallLogs_CL'); // 4.5 x 2.40
});

test('a European region uses its own prices on both sides', () => {
    const uk = prices.regions.find((r) => r.region === 'uksouth');
    assert.deepEqual([uk.payg, uk.tiers[1], uk.isoc, uk.isocRetention], [5.38, 370, 2.88, 1.44]);
    const est = estimate(EXAMPLE, settings('uksouth'));
    // Pay-as-you-go 150.2 x 5.38 = 808.076; the 50 GB tier 201.5625 + 100.2 x 4.03125 = 605.49375;
    // the 100 GB tier 370 + 50.2 x 3.70 = 555.74; the 200 GB tier 685.
    assert.equal(est.plan.label, '100 GB/day commitment tier');
    close(est.todayPerDay, 555.74, 'today per day');
    close(est.isocLow, 218.88, 'ISOC per day'); // 76.0 x 2.88
});

test('the E5/E7 grant covers everything eligible when there are enough users', () => {
    // 30,000 users give 150 GB, more than the 107.6 GB eligible, so only 53.1 + 4.5 = 57.6 GB is
    // billed. Pay-as-you-go 57.6 x 4.30 = 247.68; the 50 GB tier 161.25 + 7.6 x 3.225 = 185.76.
    const est = estimate(EXAMPLE, settings('eastus', { users: 30000 }));
    close(est.totalBilledToday, 57.6, 'billed today');
    assert.equal(est.plan.label, '50 GB/day commitment tier (promotional)');
    close(est.todayPerDay, 185.76, 'today per day');
    assert.equal(row(est, 'DeviceNetworkEvents').todayBilledGb, 0);
    // The grant is Sentinel's alone: ISOC still bills the Entra logs, so nothing changes there.
    close(est.isocLow, 182.4, 'ISOC per day');
});

test('without the promotional tier the same volume is cheapest on pay-as-you-go', () => {
    const all = settings('eastus', { users: 30000 });
    const est = estimate(EXAMPLE, { ...all, tiers: all.tiers.filter((t) => !t.promo) });
    assert.equal(est.plan.label, 'pay-as-you-go'); // 247.68 against 296 for the 100 GB tier
    close(est.todayPerDay, 247.68, 'today per day');
});

test('the Servers P2 grant is pooled, and only its overflow is billed, today and under ISOC', () => {
    // 50 machines give 25 GB, so 21.5 GB of SecurityEvent's 46.5 overflows.
    const est = estimate(EXAMPLE, settings('eastus', { machines: 50 }));
    close(est.totalBilledToday, 171.7, 'billed today'); // 150.2 + 21.5
    close(row(est, 'SecurityEvent').todayBilledGb, 21.5, 'SecurityEvent billed today');
    close(row(est, 'SecurityEvent').isocLowGb, 21.5, 'SecurityEvent billed under ISOC');
    close(row(est, 'SecurityEvent').isocLow, 51.6, 'SecurityEvent under ISOC'); // 21.5 x 2.40
    close(est.isocLow, 234, 'ISOC per day'); // (76.0 + 21.5) x 2.40
    close(est.isocHigh, 234, 'ISOC per day, high end');
});

test('with the assumption off, the free data is a range and the Servers P2 grant still applies', () => {
    const est = estimate(EXAMPLE, settings('eastus', { assumeFreeStaysFree: false }));
    close(est.isocLow, 182.4, 'low end'); // as assumed: 76.0 x 2.40
    // The high end bills SecurityAlert and SecurityIncident too: 76.0 + 0.2 + 0.1 = 76.3 GB, x 2.40.
    close(est.isocHighGb, 76.3, 'high end GB');
    close(est.isocHigh, 183.12, 'high end');
    assert.equal(row(est, 'SecurityAlert').isocLow, 0);
    close(row(est, 'SecurityAlert').isocHigh, 0.48, 'SecurityAlert high end'); // 0.2 x 2.40
    // SecurityEvent is covered by the grant, which is documented, so it is nothing at either end.
    assert.deepEqual([row(est, 'SecurityEvent').isocLow, row(est, 'SecurityEvent').isocHigh], [0, 0]);
});

test('Azure Activity and Office 365 Activity data is included, whatever is assumed or streamed', () => {
    for (const changes of [{}, { assumeFreeStaysFree: false }, { keepDefenderStreaming: true }]) {
        const est = estimate(EXAMPLE, settings('eastus', changes));
        for (const table of ['AzureActivity', 'OfficeActivity']) {
            const r = row(est, table);
            assert.deepEqual([r.isoc, r.isocLow, r.isocHigh, r.streamed], ['90 days included', 0, 0, false], table);
        }
    }
    // UK South with the assumption off: 76.0 x 2.88 = 218.88 to 76.3 x 2.88 = 219.744.
    const uk = estimate(EXAMPLE, settings('uksouth', { assumeFreeStaysFree: false }));
    close(uk.isocLow, 218.88, 'UK South low end');
    close(uk.isocHigh, 219.744, 'UK South high end');
});

test('with the assumption off, both ends bill what overflows the Servers P2 grant', () => {
    const est = estimate(EXAMPLE, settings('eastus', { machines: 50, assumeFreeStaysFree: false }));
    close(est.isocLow, 234, 'low end'); // (76.0 + 21.5) x 2.40
    close(est.isocHigh, 234.72, 'high end'); // (76.3 + 21.5) x 2.40
});

test('Defender tables kept streaming are billed at the extended retention price', () => {
    // The Defender tables are 86.2 + 2.3 = 88.5 GB, at $1.20: 106.2 a day on top of the 182.4.
    const est = estimate(EXAMPLE, settings('eastus', { keepDefenderStreaming: true }));
    close(est.isocStreamedGb, 88.5, 'streamed GB');
    close(est.isocLow, 288.6, 'ISOC per day');
    close(est.isocHigh, 288.6, 'ISOC per day, high end');
    assert.equal(row(est, 'DeviceInfo').streamed, true);
    close(row(est, 'DeviceInfo').isocLow, 1.08, 'DeviceInfo'); // 0.9 x 1.20
    assert.equal(row(est, 'SigninLogs').streamed, false);
    // In a European region the same data is 88.5 x 1.44 = 127.44, on top of 76.0 x 2.88 = 218.88.
    close(estimate(EXAMPLE, settings('uksouth', { keepDefenderStreaming: true })).isocLow, 346.32, 'UK South');
});

test('an ISOC discount comes off everything ISOC bills, and a Sentinel discount off Sentinel alone', () => {
    const isoc = estimate(EXAMPLE, settings('eastus', { isocDiscount: 25, keepDefenderStreaming: true }));
    close(isoc.isocLow, 216.45, 'ISOC with a discount'); // 288.6 x 0.75
    close(isoc.todayPerDay, 444.592, 'Sentinel is untouched');
    const sentinel = estimate(EXAMPLE, settings('eastus', { discount: 10 }));
    close(sentinel.todayPerDay, 400.1328, 'Sentinel with a discount'); // 444.592 x 0.90
    close(sentinel.isocLow, 182.4, 'ISOC is untouched');
});

test('a discount does not come off the promotional tier, and the cheapest plan allows for it', () => {
    // 60 GB with 15% off. Pay-as-you-go 60 x 4.30 x 0.85 = 219.30; the 100 GB tier 296 x 0.85 =
    // 251.60; the 50 GB promotional tier at its own price, 161.25 + 10 x 3.225 = 193.50.
    const rows = parseUsage('CommonSecurityLog true 60', TABLES).rows;
    const s = settings('eastus', { discount: 15 });
    const promo = estimate(rows, s);
    assert.equal(promo.plan.label, '50 GB/day commitment tier (promotional)');
    close(promo.todayPerDay, 193.5, 'promotional tier');
    close(estimate(rows, { ...s, plan: 'payg' }).todayPerDay, 219.3, 'pay-as-you-go');
    // With 30% off, pay-as-you-go is 180.60 and wins.
    assert.equal(estimate(rows, { ...s, discount: 30 }).plan.label, 'pay-as-you-go');
});

test('a discount outside 0 to 100 is brought inside', () => {
    close(estimate(EXAMPLE, settings('eastus', { isocDiscount: 150 })).isocLow, 0, 'over 100');
    close(estimate(EXAMPLE, settings('eastus', { isocDiscount: -20 })).isocLow, 182.4, 'under 0');
});

test('a table Usage calls not billable, that is billed by kind, is free only while free data stays free', () => {
    const rows = parseUsage('DataType,IsBillable,GBPerDay\nSyslog,true,10\nSyslog,false,2\nMystery_CL,false,3', TABLES).rows;
    assert.deepEqual(rows.map((r) => [r.table, r.billableGb, r.freeGb]), [['Syslog', 10, 2], ['Mystery_CL', 0, 3]]);
    const assumed = estimate(rows, settings('eastus'));
    close(assumed.isocLow, 24, 'assumed'); // 10 x 2.40
    close(assumed.isocHigh, 24, 'assumed, high end');
    assert.equal(row(assumed, 'Mystery_CL').isoc, 'Expected free');
    const open = estimate(rows, settings('eastus', { assumeFreeStaysFree: false }));
    close(open.isocLow, 24, 'not assumed, low end');
    close(open.isocHigh, 36, 'not assumed, high end'); // (10 + 2 + 3) x 2.40
});

test('a tier charges its own rate above the tier', () => {
    const tier = { gbPerDay: 100, perDay: 296 };
    assert.equal(tierCost(tier, 60), 296);
    close(tierCost(tier, 150), 444, '150 GB on the 100 GB tier'); // 296 + 50 x 2.96
});

test('a plan chosen is used as chosen, and one that is not on offer falls back to pay-as-you-go', () => {
    const tiers = [{ gbPerDay: 100, perDay: 296 }, { gbPerDay: 200, perDay: 548 }];
    assert.deepEqual(planCost(150, 'payg', tiers, 4.3), { label: 'pay-as-you-go', perDay: 645 });
    assert.equal(planCost(150, 'tier-200', tiers, 4.3).perDay, 548);
    assert.equal(planCost(150, 'tier-50', tiers, 4.3).label, 'pay-as-you-go');
    assert.equal(planCost(150, 'auto', tiers, 4.3).label, '100 GB/day commitment tier');
});

test('pasted results are read as tabs, commas or plain columns', () => {
    const tabs = parseUsage('DataType\tIsBillable\tGBPerDay\nSyslog\ttrue\t1.5', TABLES);
    const commas = parseUsage('"DataType","GBPerDay","IsBillable"\n"Syslog","1,234.5","true"', TABLES);
    const plain = parseUsage('Syslog true 1.5\nnot a row\n', TABLES);
    assert.deepEqual(tabs.rows.map((r) => [r.table, r.billableGb]), [['Syslog', 1.5]]);
    assert.deepEqual(commas.rows.map((r) => [r.table, r.billableGb]), [['Syslog', 1234.5]]);
    assert.deepEqual(plain.rows.map((r) => [r.table, r.billableGb]), [['Syslog', 1.5]]);
    assert.equal(plain.skipped, 1);
    assert.equal(tabs.rows[0].known.table, 'Syslog');
});

// ---------------------------------------------------------------- numbers as pasted

/** What a paste was read as: each table with its billable and free GB a day. */
const read = (text) => parseUsage(text, TABLES).rows.map((r) => [r.table, r.billableGb, r.freeGb]);
/** The tables a paste was flagged for, with the number as pasted. */
const flagged = (text) => parseUsage(text, TABLES).ambiguous.map((a) => [a.table, a.text]);

test('an empty first column, Windows line endings and a byte order mark do not move the columns', () => {
    const rows = [['Syslog', 1.5, 0], ['SecurityAlert', 0, 2]];
    assert.deepEqual(read('\tDataType\tIsBillable\tGBPerDay\r\n1\tSyslog\ttrue\t1.5\r\n2\tSecurityAlert\tfalse\t2\r\n'), rows);
    assert.deepEqual(read('\uFEFF"DataType","IsBillable","GBPerDay"\r\n"Syslog","True","1.5"\r\n"SecurityAlert","False","2"\r\n'), rows);
    assert.deepEqual(read('Syslog\ttrue\t1.5\rSecurityAlert\tfalse\t2'), rows);
});

test('a decimal comma in quoted CSV is a decimal point, not a thousands separator', () => {
    // The report: de-DE and fr-FR show 3.8 as "3,8", which used to be read as 38.
    assert.deepEqual(read('"SigninLogs","True","3,8"'), [['SigninLogs', 3.8, 0]]);
    assert.deepEqual(flagged('"SigninLogs","True","3,8"'), []);
    assert.deepEqual(read('"DataType","IsBillable","GBPerDay"\n"SigninLogs","True","3,8"\n"Syslog","True","12,35"'),
        [['SigninLogs', 3.8, 0], ['Syslog', 12.35, 0]]);
});

test('tab-separated results take a dot or a comma as the decimal point', () => {
    assert.deepEqual(read('DataType\tIsBillable\tGBPerDay\nSecurityEvent\ttrue\t46.5\nSigninLogs\ttrue\t3.8'),
        [['SecurityEvent', 46.5, 0], ['SigninLogs', 3.8, 0]]);
    assert.deepEqual(read('DataType\tIsBillable\tGBPerDay\nSecurityEvent\ttrue\t46,5\nSigninLogs\ttrue\t3,8'),
        [['SecurityEvent', 46.5, 0], ['SigninLogs', 3.8, 0]]);
});

test('semicolon-separated CSV is read, quoted or not, with decimal commas', () => {
    assert.deepEqual(read('DataType;IsBillable;GBPerDay\nSigninLogs;True;3,8\nOfficeActivity;False;1,6'),
        [['SigninLogs', 3.8, 0], ['OfficeActivity', 0, 1.6]]);
    assert.deepEqual(read('"DataType";"IsBillable";"GBPerDay"\n"SigninLogs";"True";"3,8"\n"Syslog";"True";"1.234,5"'),
        [['SigninLogs', 3.8, 0], ['Syslog', 1234.5, 0]]);
    assert.deepEqual(read('SigninLogs;true;3.8'), [['SigninLogs', 3.8, 0]]);
});

test('True, False, true and false all say whether a row is billable', () => {
    // Syslog is 1 + 4 = 5 billable and 2 + 8 = 10 free.
    assert.deepEqual(read('DataType\tIsBillable\tGBPerDay\nSyslog\tTrue\t1\nSyslog\tFalse\t2\nSyslog\ttrue\t4\nSyslog\tfalse\t8'),
        [['Syslog', 5, 10]]);
    assert.deepEqual(read('"Syslog","True","1"\n"AuditLogs","False","2"\n"SigninLogs","true","4"\n"Heartbeat","false","8"'),
        [['Syslog', 1, 0], ['AuditLogs', 0, 2], ['SigninLogs', 4, 0], ['Heartbeat', 0, 8]]);
});

test('with a comma and a dot, the last one is the decimal point', () => {
    assert.deepEqual(read('"Syslog","true","1,234.5"'), [['Syslog', 1234.5, 0]]);
    assert.deepEqual(read('"Syslog","true","1.234,5"'), [['Syslog', 1234.5, 0]]);
    assert.deepEqual(read('Syslog\ttrue\t1,234,567.25'), [['Syslog', 1234567.25, 0]]);
    assert.deepEqual(read('Syslog\ttrue\t1.234.567,25'), [['Syslog', 1234567.25, 0]]);
    assert.deepEqual(flagged('"Syslog","true","1,234.5"\n"AuditLogs","true","1.234,5"'), []);
});

test('a space grouping thousands, as fr-FR writes them, is dropped', () => {
    // French groups with a narrow no-break space (U+202F), or a no-break space (U+00A0) in older exports.
    assert.deepEqual(read('Syslog\ttrue\t1\u202F234,5\nAuditLogs\ttrue\t2\u00A0500'), [['Syslog', 1234.5, 0], ['AuditLogs', 2500, 0]]);
});

test('one decimal comma makes every comma in the paste a decimal point', () => {
    // "1,234" alone could be 1234 or 1.234, but "3,8" can only be 3.8, and the paste has one locale.
    const mixed = 'DataType\tIsBillable\tGBPerDay\nSigninLogs\ttrue\t3,8\nSyslog\ttrue\t1,234';
    assert.deepEqual(read(mixed), [['SigninLogs', 3.8, 0], ['Syslog', 1.234, 0]]);
    assert.deepEqual(flagged(mixed), []);
    // It does not matter which row comes first.
    assert.deepEqual(read('Syslog\ttrue\t1,234\nSigninLogs\ttrue\t3,8'), [['Syslog', 1.234, 0], ['SigninLogs', 3.8, 0]]);
    // A comma after a 0, or after more than three digits, cannot be grouping thousands either.
    assert.deepEqual(read('AuditLogs\ttrue\t0,812\nSyslog\ttrue\t1,234'), [['AuditLogs', 0.812, 0], ['Syslog', 1.234, 0]]);
    assert.deepEqual(read('SecurityEvent\ttrue\t1234,567\nSyslog\ttrue\t1,234'), [['SecurityEvent', 1234.567, 0], ['Syslog', 1.234, 0]]);
});

test('in a paste with decimal commas, a dot before three digits groups thousands', () => {
    // As de-DE shows 1234 and 3.8: "1.234" and "3,8".
    assert.deepEqual(read('SecurityEvent\ttrue\t1.234\nSigninLogs\ttrue\t3,8'), [['SecurityEvent', 1234, 0], ['SigninLogs', 3.8, 0]]);
    // Unless the paste shows decimal dots as well: then a dot stays a decimal point.
    assert.deepEqual(read('SecurityEvent\ttrue\t1.234\nSigninLogs\ttrue\t3,8\nSyslog\ttrue\t46.5'),
        [['SecurityEvent', 1.234, 0], ['SigninLogs', 3.8, 0], ['Syslog', 46.5, 0]]);
    // With no comma anywhere, a dot is the decimal point: this is what the query returns.
    assert.deepEqual(read('SecurityEvent\ttrue\t1.234\nSyslog\ttrue\t12.345'), [['SecurityEvent', 1.234, 0], ['Syslog', 12.345, 0]]);
    assert.deepEqual(flagged('SecurityEvent\ttrue\t1.234\nSyslog\ttrue\t12.345'), []);
});

test('a paste whose only commas come before exactly three digits is read as thousands, and flagged', () => {
    const paste = 'DataType\tIsBillable\tGBPerDay\nSecurityEvent\ttrue\t1,234\nSyslog\ttrue\t12\nAuditLogs\tfalse\t2,500';
    assert.deepEqual(read(paste), [['SecurityEvent', 1234, 0], ['Syslog', 12, 0], ['AuditLogs', 0, 2500]]);
    assert.deepEqual(flagged(paste), [['SecurityEvent', '1,234'], ['AuditLogs', '2,500']]);
    assert.deepEqual(flagged('"SecurityEvent","True","1,234"'), [['SecurityEvent', '1,234']]);
    // A decimal dot elsewhere settles it: the paste writes decimals with a dot, so the comma groups.
    const settled = 'SecurityEvent\ttrue\t1,234\nSyslog\ttrue\t46.5';
    assert.deepEqual(read(settled), [['SecurityEvent', 1234, 0], ['Syslog', 46.5, 0]]);
    assert.deepEqual(flagged(settled), []);
    // Several commas can only be grouping, so there is nothing to flag.
    assert.deepEqual(read('SecurityEvent\ttrue\t1,234,567'), [['SecurityEvent', 1234567, 0]]);
    assert.deepEqual(flagged('SecurityEvent\ttrue\t1,234,567'), []);
});

test('plain columns keep a comma inside a number', () => {
    assert.deepEqual(read('SigninLogs true 3,8\nSyslog false 12,35'), [['SigninLogs', 3.8, 0], ['Syslog', 0, 12.35]]);
    assert.deepEqual(read('Syslog true 1,234.5'), [['Syslog', 1234.5, 0]]);
});

test('a line with no number, or with one that is not a number, is skipped', () => {
    const parsed = parseUsage('DataType\tIsBillable\tGBPerDay\nSyslog\ttrue\t\nAuditLogs\ttrue\t1,2,3\nSigninLogs\ttrue\t3.8', TABLES);
    assert.deepEqual(parsed.rows.map((r) => [r.table, r.billableGb]), [['SigninLogs', 3.8]]);
    assert.equal(parsed.skipped, 2);
});

test('the example has nothing to flag', () => {
    assert.deepEqual(parseUsage(EXAMPLE_USAGE, TABLES).ambiguous, []);
});

// ---------------------------------------------------------------- the form's numbers, and the result in words

test('a form field that is empty or wrong says so and is not read as a number', () => {
    const ask = 'Enter a price above 0.';
    for (const text of ['', ' ', 'abc', '-3', '1,2,3', '0']) {
        assert.equal(readNumber(text, ask, { above: 0 }).error, ask, JSON.stringify(text));
    }
    assert.equal(readNumber('101', 'x', { max: 100 }).error, 'x');
    assert.deepEqual(readNumber('0', ask), { value: 0 });
    // Either decimal separator, and thousands as they are written.
    for (const [text, value] of [['4.30', 4.3], ['4,30', 4.3], ['3000', 3000], ['3,000', 3000], ['1.234', 1.234], ['1,037.33', 1037.33]]) {
        assert.deepEqual(readNumber(text, ask), { value }, text);
    }
});

test('numbers are written one way', () => {
    assert.deepEqual([money(182.4), money(5548), money(0)], ['$182.40', '$5,548', '$0.00']);
    assert.deepEqual([price(4.3), price(177.375)], ['$4.30', '$177.375']);
    assert.deepEqual([gb(76), gb(1234.5), gb(0.125)], ['76 GB', '1,235 GB', '0.13 GB']);
    assert.deepEqual([range(1, 1), range(1, 2)], ['$1.00', '$1.00 to $2.00']);
    // Both ends read 165 GB, so there is no range to show.
    assert.equal(range(164.6, 165.1, gb), '165 GB');
});

test('the result says which side is cheaper, or that it depends', () => {
    // Months are 365 / 12 days: 444.592 x 365 / 12 = 13,523.01 and 182.40 x 365 / 12 = 5,548.
    const est = estimate(EXAMPLE, settings('eastus'));
    assert.deepEqual(verdictOf(est), { outcome: 'isoc', title: 'ISOC is cheaper', detail: '$7,975 a month less' });
    assert.equal(spoken(est, true), 'Example data. ISOC is cheaper: $5,548 a month under ISOC, $13,523 a month in Sentinel today.');
    const syslog = parseUsage('Syslog true 1', TABLES).rows;
    const cheap = settings('eastus', { paygPrice: 2, tiers: [] });
    // 1 GB at 2.40 against 2.00: 0.40 a day more, 12.17 a month.
    assert.deepEqual(verdictOf(estimate(syslog, cheap)), { outcome: 'sentinel', title: 'Staying on Sentinel is cheaper', detail: 'ISOC would cost $12.17 a month more' });
    assert.equal(verdictOf(estimate(syslog, { ...cheap, paygPrice: 2.4 })).outcome, 'same');
    // 1 GB of Syslog and 1 GB of SecurityAlert: 2.40 to 4.80 under ISOC, against 3.00 today.
    const mixed = parseUsage('Syslog true 1\nSecurityAlert false 1', TABLES).rows;
    assert.equal(verdictOf(estimate(mixed, { ...cheap, paygPrice: 3, assumeFreeStaysFree: false })).outcome, 'depends');
});

test('the copied summary carries the result, what it assumes and the date of the prices', () => {
    const est = estimate(EXAMPLE, settings('eastus', { discount: 10 }));
    const inputs = {
        example: true, region: 'East US', users: 3000, machines: 250, discount: 10, isocDiscount: 0, paygPrice: 4.3, isocPrice: 2.4,
        isocRetentionPrice: 0, edited: false, pricesChecked: '25 December 2026', planChosen: false,
        keepDefenderStreaming: false, assumeFreeStaysFree: true, page: 'https://example.com/estimator',
    };
    const text = summaryText(est, inputs);
    for (const part of [
        'example data, not a real tenant', 'Under ISOC: $5,548 a month (76 GB a day billed)', 'Region: East US',
        'read on 25 December 2026', '100 GB/day commitment tier, the cheapest for this volume, less 10%', 'ISOC pay-as-you-go: $2.40/GB',
        'grant: 3,000', 'machines: 250', 'assumed, not documented', 'SigninLogs | 3.8 GB | E5/E7 grant', 'https://example.com/estimator',
    ]) assert.ok(text.includes(part), `${part}\n${text}`);
    // The heading and a row for each table, with the same columns.
    assert.equal(text.split('\n').filter((line) => line.split(' | ').length === 6).length, EXAMPLE.length + 1);
    const own = summaryText(est, { ...inputs, example: false, edited: true });
    assert.ok(!own.includes('example data') && !own.includes('25 December 2026') && own.includes('entered by hand'), own);
});

test('a comma that could be either is named, with how it was read', () => {
    assert.match(ambiguousText([{ table: 'Syslog', text: '1,234' }]), /comma in Syslog \(1,234\).* so 1,234 is 1234 GB a day, not 1\.234/);
    const many = Array.from({ length: 12 }, (_, i) => ({ table: `T${i}`, text: '1,234' }));
    assert.match(ambiguousText(many), /T9 \(1,234\) and 2 more could be/);
});
