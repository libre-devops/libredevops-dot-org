import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
    ACTION_TYPES, applyFix, COLUMN_RENAMES, distance, EXAMPLE, fits, KUSTO_FILES, KUSTO_VERSION, nearest, nearValue, TABLE_RENAMES, VALUE_RENAMES,
} from '../../lib/query-check.ts';
import { EXAMPLE_FILE, kqlBlocks, loadChecker } from '../check-kql.mjs';
import { columns } from '../fetch-hunting-schema.mjs';

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const schema = json('../../lib/generated/hunting-schema.json');
const has = (place, table, column) => schema[place][table]?.split(' ').some((c) => c.split(':')[0] === column);

const DETAILS = 'DeviceEvents | extend A = AdditionalFields';

// The real parser and the real schema, as the page has them.
const check = loadChecker();
const titles = (query, target = 'defender') => check(query, target).findings.map((f) => `${f.lines.join()} ${f.kind} ${f.title}`);
const fixed = (query, target = 'defender') => check(query, target).findings.reduceRight((text, f) => (f.fix ? applyFix(text, f.fix.edits) : text), query);

test('a good query has no findings, and says which tables it read', () => {
    const query = 'DeviceProcessEvents\n| where Timestamp > ago(1d) and ActionType == "ProcessCreated"\n| summarize Runs = count() by DeviceName\n| where Runs > 5';
    assert.deepEqual(check(query, 'defender'), { findings: [], tables: ['DeviceProcessEvents'], unchecked: [] });
});

test('a bad query: the table and the column are found on their lines, with the nearest names', () => {
    const query = 'DeviceProcesEvents\n| take 1;\nDeviceEvents\n| where FileNme == "a"\n| project FileNme';
    assert.deepEqual(titles(query), ['1 warn Table DeviceProcesEvents not found', '4,5 warn Column FileNme not found']);
    assert.equal(fixed(query), 'DeviceProcessEvents\n| take 1;\nDeviceEvents\n| where FileName == "a"\n| project FileName');
});

test('columns are followed through let, union, join, materialize and functions', () => {
    const good = [
        'let t = materialize(DeviceEvents | project DeviceId, N = 1);\nunion t, (DeviceInfo | project DeviceId) | where N == 1 and DeviceId != ""',
        'DeviceEvents | join kind=inner (DeviceInfo | project DeviceId, OSPlatform) on DeviceId | where OSPlatform == "Linux" and DeviceId1 != ""',
        'let f = (T:(FileName:string)) { T | where FileName != "" };\nDeviceEvents | invoke f() | invoke FileProfile("SHA1") | where GlobalPrevalence < 5',
        'union withsource=Source Device* | summarize arg_max(Timestamp, *) by DeviceId | project Source, Timestamp',
    ];
    for (const query of good) assert.deepEqual(titles(query), [], query);
    assert.deepEqual(titles('DeviceEvents | join DeviceInfo on $left.DeviceId == $right.DeviceID'), ['1 warn Column DeviceID not found']);
});

test('a column that an earlier step dropped is not called missing', () => {
    const [finding, ...more] = check('DeviceEvents\n| project FileName\n| where DeviceId == "x"', 'defender').findings;
    assert.equal(more.length, 0);
    assert.equal(finding.title, 'Column DeviceId is not available here');
    assert.equal(finding.fix, undefined);
});

test('the two references: a workspace name in advanced hunting, and the other way round', () => {
    const query = 'IdentityInfo | where TimeGenerated > ago(1d) | project AccountUPN';
    assert.deepEqual(titles(query, 'sentinel'), []);
    assert.ok(titles(query).includes('1 info AccountUPN is a workspace column'));
    assert.match(fixed(query), /project AccountUpn$/);
    assert.equal(fixed('DeviceEvents | where TimeGenerated > ago(1d)'), 'DeviceEvents | where Timestamp > ago(1d)');
    // A streamed Defender table has Timestamp in the workspace too. Another workspace table has not.
    assert.deepEqual(titles('DeviceEvents | where Timestamp > ago(1d)', 'sentinel'), []);
    assert.equal(fixed('SigninLogs | where Timestamp > ago(1d)', 'sentinel'), 'SigninLogs | where TimeGenerated > ago(1d)');
    assert.deepEqual(titles('SigninLogs | take 1'), ['1 info SigninLogs is a workspace table']);
    assert.deepEqual(titles('ExposureGraphNodes | take 1', 'sentinel'), ['1 warn Table ExposureGraphNodes not found for a workspace']);
});

test('tables, columns and values that were renamed, with the page that says so', () => {
    const query = 'AADSignInEventsBeta | where AadDeviceId != "";\nEmailEvents | where FinalEmailAction == "x";\nDeviceEvents | where ActionType in ("UsbDriveMount", "UsbDriveMounted")';
    const { findings } = check(query, 'defender');
    assert.equal(findings.length, 4);
    for (const f of findings) assert.match(f.source.url, /advanced-hunting-schema-changes$/, f.title);
    assert.equal(fixed(query), 'EntraIdSignInEvents | where EntraIdDeviceId != "";\nEmailEvents | where EmailAction == "x";\nDeviceEvents | where ActionType in ("UsbDriveMounted", "UsbDriveMounted")');
});

test('every rename leads to a name the schema has', () => {
    for (const { now } of TABLE_RENAMES) for (const table of now) assert.ok(schema.defender[table], table);
    for (const { tables, now, old } of COLUMN_RENAMES) {
        assert.ok(tables.some((table) => has('defender', table, now[0])), `${old} to ${now[0]}`);
    }
    for (const now of Object.values(VALUE_RENAMES)) assert.ok(ACTION_TYPES.DeviceEvents.includes(now), now);
    for (const table of Object.keys(ACTION_TYPES)) assert.ok(has('defender', table, 'ActionType'), table);
});

test('an ActionType that is nearly right is reported, and one that is only unknown is not', () => {
    const one = (query) => check(query, 'defender').findings.map((f) => f.fix?.text);
    assert.deepEqual(one('DeviceProcessEvents | where ActionType == "ProcessCreate"'), ['ProcessCreated']);
    assert.deepEqual(one('IdentityDirectoryEvents | where ActionType == @"SID History changed"'), ['SID-History changed']);
    assert.deepEqual(one('DeviceNetworkEvents | where ActionType in ("ConnectionSuccess", "ConnectionSucess")'), ['ConnectionSuccess']);
    assert.deepEqual(one('DeviceNetworkEvents | where ActionType == "connectionsuccess"'), ['ConnectionSuccess']);
    assert.deepEqual(one('DeviceNetworkEvents | where ActionType =~ "connectionsuccess"'), []);
    assert.deepEqual(one('DeviceNetworkEvents | where ActionType == "SomethingElseEntirely" or RemoteUrl == "ConnectionSucess"'), []);
    // Joined or unioned with a table whose values are not held: the value could be from there.
    assert.deepEqual(one('union DeviceProcessEvents, CloudAppEvents | where ActionType == "ProcessCreate"'), []);
    assert.deepEqual(one('DeviceInfo | join DeviceProcessEvents on DeviceId | extend A = 1 | where ActionType == "ProcessCreate"'), ['ProcessCreated']);
});

test('text from a query is never taken for a property of an object', () => {
    assert.deepEqual(titles('constructor | take 1'), ['1 warn Table constructor not found']);
    assert.deepEqual(titles('DeviceEvents | where toString == 1'), ['1 warn Column toString not found']);
    assert.deepEqual(titles('DeviceEvents | where ActionType in ("constructor", "__proto__")'), []);
});

test('a name on its own is a table, in a query or in a let', () => {
    assert.equal(fixed('DeviceProcesEvents'), 'DeviceProcessEvents');
    assert.deepEqual(titles('let a = DeviceProcesEvents;\na | project Anything'), ['1 warn Table DeviceProcesEvents not found']);
    assert.deepEqual(check('MyApp_CL', 'sentinel'), { findings: [], tables: [], unchecked: ['MyApp_CL'] });
});

test('a name in brackets is the name, and the change replaces the brackets', () => {
    assert.equal(fixed('["DeviceEvnts"] | take 1'), 'DeviceEvents | take 1');
    assert.equal(fixed("DeviceEvents | project ['FileNme']"), 'DeviceEvents | project FileName');
});

test('names that are not columns of the rows are left alone', () => {
    // A key inside a value, whatever type the reference gives the column.
    assert.deepEqual(titles(`${DETAILS}.Name, B = AdditionalFields["x"].y`), []);
    // The column FileProfile() reads, with quotes or without.
    for (const id of ['SHA1', '"SHA1"', 'InitiatingProcessSHA1']) assert.deepEqual(titles(`DeviceFileEvents | invoke FileProfile(${id}, 1000) | where GlobalPrevalence < 5`), [], id);
    // A pattern may match nothing.
    assert.deepEqual(titles('DeviceEvents | project-away Nothing*'), []);
    // A join plugin with an unknown table on one side.
    assert.deepEqual(titles('let nets = _GetWatchlist("nets");\nSigninLogs | evaluate ipv4_lookup(nets, IPAddress, Network) | where Network != ""', 'sentinel'), []);
});

test('a wildcard and a search read tables whose columns are not held', () => {
    for (const [query, name] of [['union * | where Zed == 1', '*'], ['union App* | where Zed == 1', 'App*'], ['search "a" | where Zed == 1', 'search']]) {
        assert.deepEqual(check(query, 'sentinel'), { findings: [], tables: [], unchecked: [name] }, query);
    }
    assert.deepEqual(titles('union Device* | where FileNme == ""'), ['1 warn Column FileNme not found']);
    assert.deepEqual(titles('search in (SigninLogs) "a" | where Zed == 1', 'sentinel'), ['1 warn Column Zed not found']);
});

test('tables from another place, and text that only looks like one', () => {
    for (const from of ['cluster("x").database("y")', 'database("y")', 'app("x")', 'arg("")']) {
        assert.deepEqual(check(`${from}.requests | where Zed == 1`, 'sentinel'), { findings: [], tables: [], unchecked: ['requests'] }, from);
    }
    assert.deepEqual(check('DeviceEvents // app("x").requests\n| where FileName == "app(1).exe"', 'defender').unchecked, []);
});

test('a real column of the other reference is not swapped for one that is only spelled like it', () => {
    const [finding] = check('MessageEvents | where ThreadType == "chat"', 'defender').findings;
    assert.equal(finding.title, 'ThreadType is a workspace column');
    assert.equal(finding.fix, undefined);
});

test('a column is only called dropped when a table behind these rows has it', () => {
    assert.deepEqual(titles('DeviceInfo | where DeviceId == "";\nSigninLogs | project OSPlatform', 'sentinel'), ['2 warn Column OSPlatform not found']);
});

test('one button makes one kind of change', () => {
    const { findings } = check('DeviceEvents | where FileNme == "a" | project X = FileNme, FileNam2 = 1 | where FileNme == ""', 'defender');
    for (const { fix } of findings) if (fix) assert.deepEqual([...new Set(fix.edits.map((e) => e.text))], [fix.text]);
    assert.equal(findings.length, 2);
});

test('Windows line endings keep the lines and the changes right', () => {
    const query = 'DeviceEvents\r\n| take 1\r\n\r\nDeviceInfo\r\n| project DeviceNme';
    assert.deepEqual(titles(query), ['5 warn Column DeviceNme not found']);
    assert.equal(fixed(query), query.replace('DeviceNme', 'DeviceName'));
});

test('no value on the lists is taken for a near miss of another', () => {
    for (const [table, values] of Object.entries(ACTION_TYPES)) {
        for (const value of values) {
            const others = values.filter((v) => v !== value);
            const near = nearValue(value, others);
            // Both spellings of these are in use. AsrSafeModeReboot is written three ways by Microsoft.
            if (near) assert.match(value, /^(LDAP query|LdapQuery|Directory Services? replication|UsbDrive(Un)?mounted)$/i, `${table}: ${value} and ${near}`);
        }
    }
});

test('names that cannot be known are listed, not reported', () => {
    const { findings, unchecked } = check('_GetWatchlist("vip") | where SearchKey == "a"\n| join kind=inner (MyApp_CL | where Level_s == "x") on $left.SearchKey == $right.User_s', 'sentinel');
    assert.deepEqual(findings, []);
    assert.deepEqual(unchecked, ['_GetWatchlist', 'MyApp_CL']);
    // One unknown side of a union must not turn its columns into findings.
    assert.deepEqual(titles('union imDns, SigninLogs | where DnsQuery != ""', 'sentinel'), []);
    assert.deepEqual(titles('AzureDiagnostics | project requestUri_s', 'sentinel'), []);
    assert.deepEqual(titles('union workspace("soc").SigninLogs, SigninLogs | project UserPrincipalNam', 'sentinel'), ['1 warn Column UserPrincipalNam not found']);
    assert.deepEqual(check('adx("https://x.kusto.windows.net/db").Things | where A == 1', 'defender'), { findings: [], tables: [], unchecked: ['Things'] });
});

test('text that does not parse, and queries with a blank line between them', () => {
    assert.deepEqual(titles('DeviceEvents\n| whre FileName == "a"'), ['2 bad The parser stops here']);
    // As pasted from a page that changed the quotes.
    assert.match(check('DeviceEvents | where FileName == \u201ca\u201d', 'defender').findings[0].text, /^Missing expression\. It has curly quotes/);
    assert.deepEqual(titles('DeviceEvents\n| take 1\n\nDeviceInfo\n| project Nothing'), ['5 warn Column Nothing not found']);
    assert.deepEqual(titles('let since = ago(1d);\n\nDeviceEvents\n\n| where Timestamp > since'), []);
    for (const empty of ['', '  \n', '// a comment']) assert.deepEqual(check(empty, 'defender').findings, [], JSON.stringify(empty));
});

test('nearest name', () => {
    assert.equal(distance('kitten', 'sitting'), 3);
    assert.equal(distance('FileNmae', 'FileName'), 1);
    assert.equal(nearest('devicename', ['DeviceNames', 'DeviceName']), 'DeviceName');
    assert.equal(nearest('Foo', ['Bar', 'Fob']), undefined);
});

test('the result the page opens with is what the check gives', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(check(EXAMPLE, 'defender'))), json(EXAMPLE_FILE), 'run npm run kql -- --write-example');
});

test('the parser is the pinned version, and the build copies the files the worker loads', () => {
    assert.equal(json('../../package.json').dependencies['@kusto/language-service-next'], KUSTO_VERSION);
    assert.equal(json('../../node_modules/@kusto/language-service-next/package.json').version, KUSTO_VERSION);
    const copy = readFileSync(new URL('../copy-kusto.mjs', import.meta.url), 'utf8');
    for (const file of KUSTO_FILES) assert.ok(copy.includes(`'${file}'`), file);
    assert.ok(readFileSync(new URL('../../THIRD-PARTY-NOTICES.md', import.meta.url), 'utf8').includes(`version ${KUSTO_VERSION}`));
});

test('the schema has the tables and is small', () => {
    assert.ok(Object.keys(schema.defender).length >= 60);
    assert.ok(Object.keys(schema.sentinel).length >= 200);
    assert.ok(has('defender', 'DeviceEvents', 'Timestamp') && has('sentinel', 'DeviceEvents', 'TimeGenerated'));
    // Two that Microsoft's own indexes leave out.
    assert.ok(has('defender', 'ThreatIntelEntities', 'ObservableValue') && has('sentinel', 'SecurityIncident', 'IncidentNumber'));
});

test('a table page is read, and a row that cannot be read stops the script', () => {
    const head = ['Column name', 'Data type'];
    const page = (row) => `Text\n\n| Column name | Data type | Description |\n| --- | --- | --- |\n| \`Timestamp\` | \`datetime\` | When |\n${row}\n\n| Value | Data type |\n| --- | --- |\n| Other | table |\n`;
    assert.equal(columns('T', page('| **`IsOn`** (Preview) | `boolean` | A or B |\n| \\_ItemId | String | Id |'), head), 'Timestamp:datetime IsOn:bool _ItemId');
    assert.throws(() => columns('T', page('| `X` | `matrix` | What |'), head), /T: cannot read the row/);
});

test('kql blocks in a page, with their lines', () => {
    assert.deepEqual(kqlBlocks('# A\n\n```kql\nT\n| take 1\n```\n\n```bash\nls\n```\n  ```kusto copy\n  T\n  ```\n'), [
        { line: 4, query: 'T\n| take 1\n' }, { line: 12, query: '  T\n' },
    ]);
});

test('a pattern in union reads the tables it names', () => {
    for (const [pattern, name] of [['Device*', 'DeviceEvents'], ['*Events', 'DeviceEvents'], ['*', 'AppTraces'], ['App*s', 'AppTraces'], ['A*T*s', 'AppTraces'], ['AppTraces', 'AppTraces'], ['AppTraces*', 'AppTraces']]) assert.ok(fits(pattern, name), `${pattern} ${name}`);
    for (const [pattern, name] of [['Device*', 'AppDevice'], ['App*App', 'App'], ['A*T*T*s', 'AppTraces'], ['app*', 'AppTraces'], ['AppTrace', 'AppTraces'], ['App*T*T*s', 'AppTs']]) assert.ok(!fits(pattern, name), `${pattern} ${name}`);
});
