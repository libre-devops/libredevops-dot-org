// Tests for what components/security-tables-data.ts says happens to each table under ISOC, which
// the tables reference shows and the ISOC cost estimator prices. Run with `npm test`.
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { securityTables } = await import(join(ROOT, 'components', 'security-tables-data.ts'));

const byName = new Map(securityTables.map((t) => [t.table, t]));
const isoc = (table) => byName.get(table).isoc;
const retention = (table) => byName.get(table).retention;
const withTreatment = (treatment) => securityTables.filter((t) => t.isoc === treatment).map((t) => t.table);

test('the reference has every table once', () => {
    assert.equal(securityTables.length, 372);
    assert.equal(byName.size, securityTables.length);
});

test('the 38 Defender tables Microsoft names are included for 90 days', () => {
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

test('the two named exceptions, and workloads Microsoft does not list, stay at 30 days', () => {
    assert.deepEqual([isoc('AgentsInfo'), retention('AgentsInfo')], ['30 days in Defender', '30 days, also under ISOC']);
    assert.deepEqual([isoc('IdentityAccountInfo'), retention('IdentityAccountInfo')], ['30 days in Defender', '30 days, also under ISOC']);
    for (const table of ['DeviceTvmSoftwareVulnerabilities', 'ExposureGraphNodes', 'DataSecurityEvents']) {
        assert.equal(isoc(table), '30 days in Defender', table);
        assert.equal(retention(table), '30 days (advanced hunting)', table);
    }
});

test('threat intelligence is free, and Microsoft\'s own table is native to Defender', () => {
    assert.deepEqual(withTreatment('Free (threat intel)').sort(),
        ['ThreatIntelEntities', 'ThreatIntelIndicators', 'ThreatIntelObjects', 'ThreatIntelligenceIndicator']);
    const own = byName.get('ThreatIntelEntities');
    assert.deepEqual([own.home, own.cost, own.retention], ['Defender XDR', 'Not exportable', 'Not stated']);
});

test('what else is free or granted in Sentinel today is expected to stay so, and says it is only expected', () => {
    assert.deepEqual(withTreatment('Expected free').sort(),
        ['Heartbeat', 'Operation', 'SecurityAlert', 'SecurityIncident', 'SentinelHealth', 'Usage']);
    for (const table of withTreatment('Expected free')) assert.equal(byName.get(table).cost, 'Free', table);
    assert.equal(withTreatment('Expected Servers P2 grant').length, 13);
    for (const table of withTreatment('Expected Servers P2 grant')) assert.equal(byName.get(table).cost, 'Servers P2 grant', table);
    assert.equal(isoc('SecurityEvent'), 'Expected Servers P2 grant');
});

test('the Entra logs the E5/E7 grant covers today are billed under ISOC', () => {
    for (const table of ['SigninLogs', 'AuditLogs', 'AADNonInteractiveUserSignInLogs']) {
        assert.equal(byName.get(table).cost, 'E5/E7 grant', table);
        assert.equal(isoc(table), 'Billed', table);
    }
});
