// Tests for components/security-tables-data.ts (its shape, and what it says happens to each table
// under ISOC, which the tables reference shows and the ISOC cost estimator prices), for
// lib/security-tables.ts and for scripts/check-security-tables.mjs. Nothing here goes to the
// network. Run with `npm test`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { securityTables } = await import(join(ROOT, 'components', 'security-tables-data.ts'));

const {
    ISOC_TREATMENTS, NO_FILTERS, applyFilters, costQuery, filterValues, matchesInView, readFilters, referencePage, rowFromHash, writeFilters,
} = await import(join(ROOT, 'lib', 'security-tables.ts'));
const { differences, isocFrom, plansFrom, schemaFrom } = await import(join(ROOT, 'scripts', 'check-security-tables.mjs'));

const byName = new Map(securityTables.map((t) => [t.table, t]));
const isoc = (table) => byName.get(table).isoc;
const retention = (table) => byName.get(table).retention;
const withTreatment = (treatment) => securityTables.filter((t) => t.isoc === treatment).map((t) => t.table);

// ---------------------------------------------------------------- shape

const GROUPS = [
    'Defender for Endpoint', 'Vulnerability Management', 'Defender for Office 365', 'Teams (Defender for Office 365)',
    'Defender for Identity', 'Defender for Cloud Apps', 'Defender for Cloud', 'Entra ID', 'Entra ID diagnostic settings',
    'Global Secure Access', 'Intune', 'Alerts and incidents', 'Purview', 'Exposure Management', 'Microsoft 365',
    'Azure platform', 'Hosts (Azure Monitor Agent)', 'ASIM normalised', 'Sentinel', 'Log Analytics', 'Other clouds',
    'Entra Domain Services', 'Power Platform', 'SAP', 'Third-party connectors', 'Custom tables (_CL)',
];

test('every table is there once, whatever the case of its name', () => {
    const seen = new Set();
    for (const { table } of securityTables) {
        assert.match(table, /^[A-Za-z][A-Za-z0-9_]*$/);
        assert.ok(!seen.has(table.toLowerCase()), `${table} is there twice`);
        seen.add(table.toLowerCase());
    }
});

test('every row uses the known groups and values', () => {
    const allowed = {
        group: GROUPS,
        home: ['Defender XDR', 'Log Analytics', 'Both'],
        cost: ['Free', 'E5/E7 grant', 'Servers P2 grant', 'Billable', 'Not exportable'],
        plans: ['Analytics, Basic, Lake', 'Analytics, Basic', 'Analytics, Lake', 'Analytics only', undefined],
        status: ['Preview', 'Deprecated', 'Legacy', undefined],
        isoc: ISOC_TREATMENTS,
    };
    for (const row of securityTables) {
        for (const [field, known] of Object.entries(allowed)) assert.ok(known.includes(row[field]), `${row.table}: ${field} is ${row[field]}`);
        for (const field of ['description', 'source', 'licence']) assert.ok(row[field]?.trim(), `${row.table} has no ${field}`);
        assert.equal(row.group === 'Custom tables (_CL)', row.table.endsWith('_CL') && row.addOn, `${row.table} is in ${row.group}`);
        if (row.cost === 'Not exportable') assert.deepEqual([row.home, row.plans], ['Defender XDR', undefined], row.table);
    }
    assert.deepEqual([...new Set(securityTables.map((r) => r.group))].sort(), [...GROUPS].sort());
});

test('the counts on the page and in the document list are the counts in the data', () => {
    const page = readFileSync(join(ROOT, 'content', 'docs', 'documents', 'defender-xdr-sentinel-tables.mdx'), 'utf8');
    const catalog = readFileSync(join(ROOT, 'lib', 'catalog.ts'), 'utf8');
    const custom = securityTables.filter((r) => r.group === 'Custom tables (_CL)').length;
    const hunting = securityTables.filter((r) => r.home !== 'Log Analytics').length;
    assert.ok(page.includes(`${securityTables.length} tables:`), `${securityTables.length} tables`);
    assert.ok(page.includes(`All ${hunting} Defender XDR advanced hunting tables`), `${hunting} advanced hunting tables`);
    assert.ok(page.includes(`${custom} of the most common`), `${custom} custom tables`);
    assert.ok(catalog.includes(`All ${securityTables.length - custom} Defender XDR and Sentinel security tables plus ${custom} common`), 'lib/catalog.ts');
});

// ---------------------------------------------------------------- what the page does with the rows

const names = (filters) => applyFilters(securityTables, { ...NO_FILTERS, ...filters }).map((r) => r.table);

test('search finds a table by its name, its source, its licence and what its badges say', () => {
    assert.ok(names({ q: 'signinlogs' }).includes('SigninLogs'));
    for (const q of ['90 days by workload', 'Not exportable', 'Deprecated', 'E5/E7 grant']) assert.ok(names({ q }).length, q);
    // Retention says "up to 90 free" on most rows, so it is not searched.
    assert.ok(names({ q: 'free' }).includes('SecurityAlert') && !names({ q: 'free' }).includes('SigninLogs'));
    const byLicence = applyFilters(securityTables, { ...NO_FILTERS, q: 'netweaver' })[0];
    assert.equal(matchesInView(byLicence, 'netweaver'), false); // so its details open
    assert.deepEqual(names({ q: 'no such table' }), []);
});

test('a table written in both places is in each of them, and the status filter hides what is old', () => {
    for (const home of ['Defender XDR', 'Log Analytics', 'Both']) assert.ok(names({ home }).includes('IdentityInfo'), home);
    const current = names({ status: 'current' });
    assert.ok(!current.includes('ThreatIntelligenceIndicator') && current.includes('SigninLogs'));
});

test('a link carries the filters, and one made before a value was renamed still works', () => {
    const f = { ...NO_FILTERS, q: 'sign in', isoc: 'Servers P2 grant', status: 'current' };
    assert.deepEqual(readFilters(writeFilters(f), securityTables), { filters: f, dropped: [], shared: true });
    assert.equal(writeFilters(NO_FILTERS), '');
    assert.equal(readFilters('?isoc=Expected+Servers+P2+grant', securityTables).filters.isoc, 'Servers P2 grant');
    assert.equal(readFilters('?hide=1', securityTables).filters.status, 'current');
    assert.equal(readFilters('?utm_source=x', securityTables).shared, false);
});

test('a filter value that no longer exists is dropped and named', () => {
    const { filters, dropped } = readFilters('?q=Okta&source=Old+group&cost=Free', securityTables);
    assert.deepEqual(filters, { ...NO_FILTERS, q: 'Okta', cost: 'Free' });
    assert.deepEqual(dropped, ['Source: Old group']);
});

test('every filter value finds something', () => {
    for (const [key, values] of Object.entries(filterValues(securityTables))) {
        for (const value of values) assert.ok(names({ [key]: value }).length, `${key}: ${value}`);
    }
});

test('a row link finds its row whatever the case, and a broken one finds nothing', () => {
    assert.equal(rowFromHash('#table-signinlogs', securityTables).table, 'SigninLogs');
    for (const hash of ['', '#custom-tables', '#table-', '#table-%E0%A4%A', '#table-NoSuchTable']) assert.equal(rowFromHash(hash, securityTables), undefined, hash);
});

test('each table links to its own reference page, and a custom table to none', () => {
    const page = (table) => referencePage(byName.get(table))?.replace('https://learn.microsoft.com/en-us/', '');
    assert.equal(page('SigninLogs'), 'azure/azure-monitor/reference/tables/signinlogs');
    assert.equal(page('DeviceEvents'), 'defender-xdr/advanced-hunting-deviceevents-table');
    assert.equal(page('ThreatIntelEntities'), 'defender-xdr/query-threat-intelligence');
    assert.equal(page('Okta_CL'), undefined);
    assert.match(costQuery('SigninLogs'), /where DataType == "SigninLogs"/);
});

// ---------------------------------------------------------------- the check against public pages

test('the check reads the public pages as they are laid out', () => {
    const yes = '![Supported](x.svg)';
    assert.deepEqual([...plansFrom(`| Table | Basic | Aux |\n| [A\\_CL](tables/a_cl) | ${yes} | ${yes} | |\n| [B](tables/b) |  |  | ${yes} |\n| [C](tables/c) |  | ${yes} | |`)],
        [['A_CL', 'Analytics, Basic, Lake'], ['B', 'Analytics only'], ['C', 'Analytics, Lake']]);
    assert.deepEqual([...schemaFrom('| **[A](a)** | x |\n| **[B](b)** (Preview) | y |')], [['A', false], ['B', true]]);
    assert.deepEqual([...isocFrom('### Other\n`No`\n### 90-day retention\n- `Yes`\n    - `YesToo` (Preview)\n### After\n`Nor`')], ['Yes', 'YesToo']);
});

test('the check names each thing that differs', () => {
    const rows = [
        { table: 'Same', home: 'Defender XDR', cost: 'Billable', plans: 'Analytics only', isoc: '90 days included' },
        { table: 'Wrongcase', home: 'Log Analytics', cost: 'Billable' },
        { table: 'Off', home: 'Defender XDR', cost: 'Billable', plans: 'Analytics, Lake', status: 'Preview', isoc: 'Billed' },
    ];
    const found = differences(rows, {
        category: ['WrongCase', 'New'], plans: new Map([['Same', 'Analytics only'], ['Off', 'Analytics only']]),
        schema: new Map([['Same', false], ['Off', false]]), isoc: new Set(['Same', 'Off']),
    });
    assert.deepEqual(found.map((d) => d.what), ['spelt differently: Wrongcase', 'not here: New', 'plans: Off', 'preview: Off', 'ISOC 90 days: Off']);
});

// ---------------------------------------------------------------- ISOC

test('the 38 Defender tables on the ISOC list are included for 90 days', () => {
    assert.equal(withTreatment('90 days included').filter((t) => byName.get(t).home !== 'Log Analytics').length, 38);
    for (const table of ['DeviceProcessEvents', 'EmailEvents', 'IdentityLogonEvents', 'CloudAppEvents', 'AlertInfo', 'EntraIdSignInEvents']) {
        assert.equal(isoc(table), '90 days included', table);
        assert.equal(retention(table), '30 days; 90 under ISOC', table);
    }
});

test('Azure Activity and Office 365 Activity data is included too, as the workspace tables they are', () => {
    assert.deepEqual(withTreatment('90 days included').filter((t) => byName.get(t).home === 'Log Analytics').sort(),
        ['AzureActivity', 'OfficeActivity']);
    for (const table of ['AzureActivity', 'OfficeActivity']) assert.equal(byName.get(table).cost, 'Free', table);
    assert.equal(retention('AzureActivity'), '90 days (free)');
});

test('an unnamed table of a listed workload gets the 90 days by workload', () => {
    for (const table of ['DeviceInfo', 'DeviceNetworkInfo', 'DeviceFileCertificateInfo', 'IdentityInfo']) {
        assert.equal(isoc(table), '90 days by workload', table);
        assert.equal(retention(table), '30 days; 90 under ISOC by workload', table);
    }
});

test('the two named exceptions, and workloads that are not on the list, stay at 30 days', () => {
    assert.deepEqual([isoc('AgentsInfo'), retention('AgentsInfo')], ['30 days in Defender', '30 days, also under ISOC']);
    assert.deepEqual([isoc('IdentityAccountInfo'), retention('IdentityAccountInfo')], ['30 days in Defender', '30 days, also under ISOC']);
    for (const table of ['DeviceTvmSoftwareVulnerabilities', 'ExposureGraphNodes', 'DataSecurityEvents']) {
        assert.equal(isoc(table), '30 days in Defender', table);
        assert.equal(retention(table), '30 days (advanced hunting)', table);
    }
});

test('threat intelligence is free, and the built-in table is native to Defender', () => {
    assert.deepEqual(withTreatment('Free (threat intel)').sort(),
        ['ThreatIntelEntities', 'ThreatIntelIndicators', 'ThreatIntelObjects', 'ThreatIntelligenceIndicator']);
    const own = byName.get('ThreatIntelEntities');
    assert.deepEqual([own.home, own.cost, own.retention], ['Defender XDR', 'Not exportable', 'Not stated']);
});

test('what else is free is expected to stay so and says so, and the Servers P2 grant carries on', () => {
    assert.deepEqual(withTreatment('Expected free').sort(),
        ['Heartbeat', 'Operation', 'SecurityAlert', 'SecurityIncident', 'SentinelHealth', 'Usage']);
    for (const table of withTreatment('Expected free')) assert.equal(byName.get(table).cost, 'Free', table);
    assert.equal(withTreatment('Servers P2 grant').length, 13);
    for (const table of withTreatment('Servers P2 grant')) assert.equal(byName.get(table).cost, 'Servers P2 grant', table);
    assert.equal(isoc('SecurityEvent'), 'Servers P2 grant');
});

test('the Entra logs the E5/E7 grant covers today are billed under ISOC', () => {
    for (const table of ['SigninLogs', 'AuditLogs', 'AADNonInteractiveUserSignInLogs']) {
        assert.equal(byName.get(table).cost, 'E5/E7 grant', table);
        assert.equal(isoc(table), 'Billed', table);
    }
});
