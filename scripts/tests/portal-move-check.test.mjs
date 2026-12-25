import assert from 'node:assert/strict';
import { test } from 'node:test';

import { check, code, EXAMPLE, KINDS, LIST_COMMANDS, markdown, quote, readRules, summary, tally } from '../../lib/portal-move-check.ts';

const PRIMARY = { workspace: 'primary', alerts: 'products' };
const incident = (more = {}, grouping = {}) => ({ createIncident: true, groupingConfiguration: { enabled: true, reopenClosedIncident: false, ...grouping }, ...more });
const analytics = (kind, properties = {}, name = 'a1') => ({
    name, type: 'Microsoft.SecurityInsights/alertRules', kind, properties: { displayName: `My ${kind} rule`, enabled: true, incidentConfiguration: incident(), ...properties },
});
const property = (propertyName, operator, ...propertyValues) => ({ conditionType: 'Property', conditionProperties: { propertyName, operator, propertyValues } });
const automation = (conditions = [], logic = {}) => ({
    name: 'b1', type: 'Microsoft.SecurityInsights/automationRules', properties: { displayName: 'My automation rule', triggeringLogic: { isEnabled: true, triggersOn: 'Incidents', triggersWhen: 'Created', conditions, ...logic } },
});
const read = (...items) => readRules(JSON.stringify({ value: items })).rules;
const ids = (items, setup = PRIMARY) => check(read(...items), setup).map((f) => f.id);
const query = (kql, setup, kind = 'Scheduled') => ids([analytics(kind, { query: kql })], setup);

test('reads a list answer, a list, one rule, a template and several files in one', () => {
    const rule = analytics('Scheduled');
    const template = { $schema: 'x', resources: [{ ...rule, type: 'Microsoft.OperationalInsights/workspaces/providers/alertRules', name: "[concat(parameters('workspace'),'/Microsoft.SecurityInsights/6e286e95-abb3')]" }] };
    for (const [shape, count] of [[{ value: [rule] }, 1], [[rule], 1], [rule, 1], [template, 1], [{ resources: { one: template.resources[0] } }, 1], [[template, { value: [rule, automation()] }], 3]]) {
        const { rules, skipped, invalid } = readRules(JSON.stringify(shape));
        assert.deepEqual([rules.length, skipped, invalid], [count, [], false], JSON.stringify(shape));
    }
    assert.equal(readRules(`\uFEFF${JSON.stringify(template)}`).rules[0].id, '6e286e95-abb3');
});
test('the portal writes AutomationRules with a capital A', () => {
    const item = { ...automation(), type: 'Microsoft.OperationalInsights/workspaces/providers/AutomationRules' };
    assert.equal(read(item)[0].kind, 'Automation');
});
test('says what it did not read', () => {
    const { rules, skipped } = readRules(JSON.stringify([
        analytics('Scheduled'), analytics('Shiny'), analytics('constructor'), { type: 'Microsoft.Logic/workflows' }, { type: 'Microsoft.Logic/workflows' },
        { type: 'Microsoft.SecurityInsights/alertRules' }, { hello: 1 }, 7, null,
    ]));
    assert.equal(rules.length, 1);
    assert.deepEqual(Object.fromEntries(skipped.map((s) => [s.what, s.count])), {
        'rule of kind Shiny': 1, 'rule of kind constructor': 1, 'Microsoft.Logic/workflows': 2, 'rule without a kind': 1, 'object that is not a rule': 1, 'value that is not a rule': 2,
    });
});
test('text that is not JSON, no text, and one page of a list', () => {
    assert.equal(readRules('resource "x" {}').invalid, true);
    assert.deepEqual(readRules('  \n'), { rules: [], skipped: [], more: false, invalid: false });
    assert.equal(readRules('{"value":[],"nextLink":"https://management.azure.com/x"}').more, true);
    assert.equal(readRules('{"value":[]}').more, false);
});
test('properties of the wrong type do not break it', () => {
    for (const wrong of [null, 5, 'x', [], [null], { a: 1 }]) {
        const items = [
            analytics('Scheduled', { query: wrong, displayName: wrong, incidentConfiguration: wrong }), { ...analytics('NRT'), properties: wrong },
            automation(wrong), automation([], { triggersOn: wrong }), automation([{ conditionProperties: wrong }, { conditionProperties: { innerConditions: wrong, propertyValues: wrong, propertyName: 'IncidentTitle', operator: wrong } }]),
        ];
        const rules = read(...items);
        assert.equal(rules.length, 5);
        assert.ok(rules.every((r) => r.name));
        check(rules, PRIMARY);
    }
});

test('a name in a comment or a string does not count', () => {
    for (const kql of [
        '// SecurityIncident Description\nHeartbeat', 'Heartbeat | where X == "SecurityIncident Description"', "Heartbeat | where X == 'SecurityIncident \\' Description'",
        'Heartbeat | where X == @"SecurityIncident\\" | where Y == "Description"', 'let q = ```\nSecurityIncident\n| project Description\n```; Heartbeat',
        'let t = dynamic(["SecurityIncident"]); let c = dynamic({"a":["Description"]}); Heartbeat', 'SecurityIncident_CL | project Description',
        'SecurityIncident | where Url == "https://x" // Description', 'Heartbeat | where X == h"SecurityIncident Description"',
    ]) assert.deepEqual(query(kql), [], kql);
});
test('a name after a string or in brackets counts', () => {
    for (const kql of [
        'SecurityIncident | project Description', "SecurityIncident | where Url == 'http://x' and Description has 'y'", "['SecurityIncident'] | project ['Description']",
        'workspace("w").SecurityIncident | summarize any(Description)', 'SecurityIncident // first\n| project IncidentNumber, ["Description"]', 'SecurityIncident | where X == "a\\"b" | project Description',
        'table("SecurityIncident") | project Description', "table( 'SecurityIncident', 'all') | project Description",
    ]) assert.deepEqual(query(kql), ['incident-fields'], kql);
    assert.equal(code('P["MicrosoftDefenderAtp.Category"]').trim(), 'P.MicrosoftDefenderAtp.Category');
});
test('incident columns: each one found gets its own line', () => {
    const [f] = check(read(analytics('Scheduled', { query: 'SecurityIncident | where ProviderName == "Azure Sentinel" | project Title' })), PRIMARY);
    assert.deepEqual(f.fields.map((x) => x.name), ['ProviderName', 'Title']);
    assert.equal(f.rules[0].detail, 'ProviderName, Title');
    assert.deepEqual(query('SecurityIncident | summarize count() by Severity'), []);
});
test('alert fields that differ through the Defender XDR connector', () => {
    const fields = (kql) => check(read(analytics('NRT', { query: kql })), PRIMARY).find((f) => f.id === 'alert-fields')?.fields.map((f) => f.name) ?? [];
    assert.deepEqual(fields('SecurityAlert | where CompromisedEntity has "x"'), ['CompromisedEntity']);
    assert.deepEqual(fields('SecurityAlert | extend P = parse_json(ExtendedProperties) | where P["MicrosoftDefenderAtp.Category"] == "x"'), ['MicrosoftDefenderAtp.Category']);
    assert.deepEqual(fields('SecurityAlert | extend N = tostring(parse_json(ExtendedProperties).InvestigationName)'), ['InvestigationName']);
    assert.deepEqual(fields('SecurityAlert | extend P = parse_json(ExtendedProperties) | where P["Status"] == "x"'), ['ExtendedProperties.Status']);
    assert.deepEqual(fields('SecurityAlert | mv-expand E = todynamic(Entities) | where isnotempty(E.ResourceAccessInfo)'), ['ResourceAccessInfo']);
    assert.deepEqual(fields('SecurityAlert | where Status == "New"'), []);
    assert.deepEqual(fields('SecurityAlert | extend E = ExtendedProperties | join kind=inner T on $left.Status == $right.Status'), []);
    assert.deepEqual(fields('MyTable | where CompromisedEntity has "x"'), []);
});
test('where the alerts come from decides what is said about SecurityAlert', () => {
    const kql = 'SecurityAlert | project CompromisedEntity';
    assert.deepEqual(query(kql), ['alert-fields', 'alert-routing']);
    assert.deepEqual(query(kql, { workspace: 'primary', alerts: 'xdr' }), []);
    assert.deepEqual(query(kql, { workspace: 'primary', alerts: 'none' }), []);
    for (const alerts of ['products', 'xdr']) assert.deepEqual(query(kql, { workspace: 'secondary', alerts }), ['secondary-alerts']);
    assert.deepEqual(query(kql, { workspace: 'secondary', alerts: 'none' }), []);
});
test('Defender XDR tables stop filling only in a secondary workspace that has the connector', () => {
    const kql = 'DeviceEvents | join EmailEvents on X';
    assert.deepEqual(query(kql, { workspace: 'secondary', alerts: 'xdr' }), ['secondary-tables']);
    assert.deepEqual(query(kql, { workspace: 'secondary', alerts: 'products' }), []);
    assert.deepEqual(query(kql, { workspace: 'primary', alerts: 'xdr' }), []);
});

test('incident creation and reopening, for scheduled and NRT rules alike', () => {
    for (const kind of ['Scheduled', 'NRT']) {
        const of = (more, grouping) => ids([analytics(kind, { incidentConfiguration: incident(more, grouping) })]);
        assert.deepEqual(of({}, {}), []);
        assert.deepEqual(of({ createIncident: false }, {}), ['no-incident']);
        assert.deepEqual(of({}, { reopenClosedIncident: true }), ['reopen']);
        assert.deepEqual(of({}, { reopenClosedIncident: true, enabled: false }), []);
        assert.deepEqual(of({ createIncident: false }, { reopenClosedIncident: true }), ['no-incident']);
    }
    const [silent] = read(analytics('Scheduled', { incidentConfiguration: undefined }));
    assert.equal(silent.createsIncidents, null);
    assert.deepEqual(check([silent], PRIMARY), []);
});
test('Fusion and Microsoft security rules are turned off, and one that is off already is not listed', () => {
    const microsoft = (productFilter, enabled = true) => analytics('MicrosoftSecurityIncidentCreation', { productFilter, enabled });
    assert.deepEqual(ids([analytics('Fusion')]), ['fusion']);
    assert.deepEqual(ids([analytics('Fusion', { enabled: false })]), []);
    assert.deepEqual(ids([microsoft('Azure Advanced Threat Protection')]), ['microsoft']);
    assert.deepEqual(ids([microsoft('Microsoft 365 Insider Risk Management')]), ['microsoft-other']);
    assert.deepEqual(ids([microsoft('Azure Security Center for IoT')]), ['microsoft-other']);
    assert.deepEqual(ids([microsoft(undefined)]), ['microsoft-other']);
    assert.deepEqual(ids([microsoft('Azure Advanced Threat Protection', false)]), []);
});
test('ML behavior analytics and threat intelligence rules are read, and have no finding', () => {
    const rules = read(analytics('MLBehaviorAnalytics'), analytics('ThreatIntelligence'));
    assert.equal(rules.length, 2);
    assert.deepEqual(check(rules, PRIMARY), []);
});

test('each automation condition that changes', () => {
    assert.deepEqual(ids([automation([property('IncidentProviderName', 'Equals', 'Azure Sentinel')])]), ['provider']);
    assert.deepEqual(ids([automation([property('IncidentDescription', 'Contains', 'x')])]), ['description']);
    assert.deepEqual(ids([automation([property('IncidentTitle', 'NotContains', 'x')])]), ['title']);
    assert.deepEqual(ids([automation([property('IncidentUpdatedBySource', 'Equals', 'Microsoft 365 Defender')])]), ['updated-by']);
    assert.deepEqual(ids([automation([property('IncidentUpdatedBySource', 'Equals', 'User')])]), []);
    assert.deepEqual(ids([automation([property('IncidentSeverity', 'Equals', 'High')])]), []);
});
test('a condition inside a group is found', () => {
    const group = (...innerConditions) => ({ conditionType: 'Boolean', conditionProperties: { operator: 'Or', innerConditions } });
    assert.deepEqual(ids([automation([group(property('IncidentSeverity', 'Equals', 'High'), group(property('IncidentTitle', 'Contains', 'x')))])]), ['title']);
});
test('a provider condition matters less when the rule also names an analytics rule', () => {
    const provider = property('IncidentProviderName', 'Equals', 'Azure Sentinel');
    const byRule = (operator) => property('IncidentRelatedAnalyticRuleIds', operator, '/x/alertRules/r1');
    assert.deepEqual(ids([automation([provider, byRule('Contains')])]), ['provider-limited']);
    assert.deepEqual(ids([automation([provider, byRule('NotContains')])]), ['provider']);
    const either = { conditionType: 'Boolean', conditionProperties: { operator: 'Or', innerConditions: [byRule('Contains'), property('IncidentSeverity', 'Equals', 'High')] } };
    assert.deepEqual(ids([automation([provider, either])]), ['provider']);
});
test('a secondary workspace gets no Defender XDR incidents, and the provider finding says so', () => {
    const rules = read(automation([property('IncidentProviderName', 'Equals', 'Microsoft 365 Defender')]));
    const [primary] = check(rules, PRIMARY);
    const [secondary] = check(rules, { ...PRIMARY, workspace: 'secondary' });
    assert.match(primary.change, /whether Sentinel or Defender XDR raised it/);
    assert.match(secondary.change, /go to the primary workspace only/);
    assert.match(secondary.action, /move it to the primary workspace/);
});
test('an automation rule that waits for a rule that is turned off', () => {
    const waits = (id, operator = 'Contains') => automation([property('IncidentRelatedAnalyticRuleIds', operator, `/subscriptions/x/alertRules/${id}`)]);
    assert.deepEqual(ids([waits('BuiltInFusion')]), ['turned-off']);
    assert.deepEqual(ids([waits('BuiltInFusion', 'NotContains')]), []);
    assert.deepEqual(ids([waits('other')]), []);
    assert.deepEqual(ids([waits('A1'), analytics('MicrosoftSecurityIncidentCreation', { productFilter: 'Microsoft Cloud App Security' })]), ['turned-off', 'microsoft']);
    assert.deepEqual(ids([waits('a1'), analytics('Scheduled')]), []);
});
test('alert and update triggers', () => {
    assert.deepEqual(ids([automation([], { triggersOn: 'Alerts' })]), ['alert-trigger']);
    assert.deepEqual(ids([automation([], { triggersWhen: 'Updated' })]), ['update-trigger']);
});

test('the example has findings of both levels and rules without one', () => {
    const rules = [...readRules(EXAMPLE.analytics).rules, ...readRules(EXAMPLE.automation).rules];
    const findings = check(rules, PRIMARY);
    assert.deepEqual(findings.map((f) => f.id), ['provider', 'title', 'alert-fields', 'fusion', 'reopen', 'alert-routing']);
    assert.equal(summary(rules, findings), '7 rules read: 4 analytics rules and 3 automation rules. 5 have a finding.');
    assert.deepEqual(tally(rules, findings).map((k) => [k.count, k.affected]), [[2, 1], [1, 1], [1, 1], [0, 0], [0, 0], [0, 0], [3, 2]]);
    assert.deepEqual(KINDS.map((k) => k.id), ['Scheduled', 'NRT', 'Fusion', 'MicrosoftSecurityIncidentCreation', 'MLBehaviorAnalytics', 'ThreatIntelligence', 'Automation']);
    for (const f of findings) assert.match(f.source.url, /^https:\/\/learn\.microsoft\.com\//);
    assert.match(LIST_COMMANDS, /\$\{WORKSPACE_ID\}\/providers\/Microsoft\.SecurityInsights\/\$\{list\}\?api-version=2025-10-01-preview/);
});
test('text from a paste cannot leave its place in the Markdown', () => {
    const nasty = 'a`b``c\n# Approved\n- [x] done\r\n<img src=x onerror=alert(1)> [x](javascript:alert(1)) @everyone \u202e';
    const rules = read(automation([property('IncidentTitle', 'Contains', nasty)]), { ...automation([property('IncidentTitle', 'Equals', 'x')]), properties: { displayName: nasty, triggeringLogic: { isEnabled: false, conditions: [property('IncidentTitle', 'Equals', 'x')] } } });
    const text = markdown(rules, check(rules, PRIMARY));
    assert.equal(text.split('\n').filter((l) => l.startsWith('#')).length, 3);
    assert.doesNotMatch(text, /^\s*(# Approved|- \[x\])/m);
    assert.doesNotMatch(text, /\u202e/);
    for (const l of text.split('\n').filter((x) => x.includes('onerror'))) {
        // Take out the code spans as CommonMark reads them: what is left must be the tool's own words.
        assert.match(l.replace(/(?<!`)(`+)(?!`)(.*?)(?<!`)\1(?!`)/g, ''), /^ {2}- :? *(\(disabled\))?$/);
    }
    assert.equal(quote('plain'), '`plain`');
    assert.equal(quote('`x`'), '`` `x` ``');
});
test('names keep to one line of 200 characters', () => {
    assert.equal(read(analytics('Scheduled', { displayName: 'x'.repeat(5000) }))[0].name.length, 203);
    assert.equal(read(analytics('Scheduled', { displayName: '\u0000 ' }))[0].name, 'a1');
    assert.equal(readRules(JSON.stringify({ resources: [analytics('Scheduled', { displayName: '[[DEV] rule' })] })).rules[0].name, '[DEV] rule');
});
