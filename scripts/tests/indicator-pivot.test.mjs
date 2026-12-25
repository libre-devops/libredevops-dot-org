// Tests for lib/indicator-pivot.ts: what a paste is read as, and what goes into the query.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    countKinds, FILE_ENDINGS, HOST, kqlString, MAX_INDICATORS, pivotQuery, PLACES, RANGES, readPaste, searched,
} from '../../lib/indicator-pivot.ts';

// The time and indicator columns of each table, read on 25 December 2026 from
// https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-<table>-table
const SCHEMA = {
    AlertEvidence: 'Timestamp SHA1 SHA256 RemoteIP RemoteUrl AccountDomain AccountUpn LocalIP',
    CloudAppEvents: 'Timestamp IPAddress',
    CloudAuditEvents: 'Timestamp IPAddress',
    CloudDnsEvents: 'Timestamp DnsQuery',
    DeviceEvents: 'Timestamp SHA1 SHA256 MD5 AccountDomain RemoteUrl RemoteIP LocalIP FileOriginUrl FileOriginIP InitiatingProcessSHA1 InitiatingProcessSHA256 InitiatingProcessMD5 InitiatingProcessAccountDomain InitiatingProcessAccountUpn InitiatingProcessRemoteSessionIP ProcessRemoteSessionIP',
    DeviceFileEvents: 'Timestamp SHA1 SHA256 MD5 FileOriginUrl FileOriginReferrerUrl FileOriginIP InitiatingProcessAccountDomain InitiatingProcessAccountUpn InitiatingProcessMD5 InitiatingProcessSHA1 InitiatingProcessSHA256 RequestSourceIP RequestAccountDomain InitiatingProcessRemoteSessionIP',
    DeviceImageLoadEvents: 'Timestamp SHA1 SHA256 MD5 InitiatingProcessAccountDomain InitiatingProcessAccountUpn InitiatingProcessSHA1 InitiatingProcessSHA256 InitiatingProcessMD5 InitiatingProcessRemoteSessionIP',
    DeviceInfo: 'Timestamp PublicIP',
    DeviceLogonEvents: 'Timestamp AccountDomain RemoteIP InitiatingProcessAccountDomain InitiatingProcessAccountUpn InitiatingProcessSHA1 InitiatingProcessSHA256 InitiatingProcessMD5 InitiatingProcessRemoteSessionIP',
    DeviceNetworkEvents: 'Timestamp RemoteIP RemoteUrl LocalIP InitiatingProcessSHA1 InitiatingProcessSHA256 InitiatingProcessMD5 InitiatingProcessAccountDomain InitiatingProcessAccountUpn InitiatingProcessRemoteSessionIP',
    DeviceProcessEvents: 'Timestamp SHA1 SHA256 MD5 AccountDomain AccountUpn InitiatingProcessAccountDomain InitiatingProcessAccountUpn InitiatingProcessSHA1 InitiatingProcessSHA256 InitiatingProcessMD5 InitiatingProcessRemoteSessionIP ProcessRemoteSessionIP',
    DeviceRegistryEvents: 'Timestamp InitiatingProcessAccountDomain InitiatingProcessAccountUpn InitiatingProcessSHA1 InitiatingProcessSHA256 InitiatingProcessMD5 InitiatingProcessRemoteSessionIP',
    DeviceTvmSoftwareVulnerabilities: 'CveId',
    EmailAttachmentInfo: 'Timestamp SenderFromAddress RecipientEmailAddress SHA256',
    EmailEvents: 'Timestamp SenderMailFromAddress SenderFromAddress SenderMailFromDomain SenderFromDomain SenderIPv4 SenderIPv6 RecipientEmailAddress RecipientDomain',
    EmailUrlInfo: 'Timestamp Url UrlDomain',
    EntraIdSignInEvents: 'Timestamp AccountUpn IPAddress',
    EntraIdSpnSignInEvents: 'Timestamp IPAddress',
    FileMaliciousContentInfo: 'Timestamp SHA256 FileOwnerUpn LastModifyingAccountUpn',
    GraphAPIAuditEvents: 'Timestamp IpAddress',
    IdentityDirectoryEvents: 'Timestamp TargetAccountUpn DestinationIPAddress AccountDomain AccountUpn IPAddress',
    IdentityLogonEvents: 'Timestamp AccountDomain AccountUpn IPAddress DestinationIPAddress',
    IdentityQueryEvents: 'Timestamp AccountDomain AccountUpn IPAddress DestinationIPAddress TargetAccountUpn',
    MessageEvents: 'Timestamp SenderEmailAddress',
    MessageUrlInfo: 'Timestamp Url UrlDomain',
    UrlClickEvents: 'Timestamp Url AccountUpn IPAddress',
};

const read = (paste) => readPaste(paste).indicators.map((i) => `${i.kind} ${i.value}`);
const one = (paste) => {
    const { indicators, refused } = readPaste(paste);
    assert.equal(refused.length, 0, `${paste}: ${JSON.stringify(refused)}`);
    assert.equal(indicators.length, 1, paste);
    return `${indicators[0].kind} ${indicators[0].value}`;
};
const refusal = (paste) => {
    const { indicators, refused } = readPaste(paste);
    assert.deepEqual(indicators, [], paste);
    assert.equal(refused.length, 1, paste);
    return refused[0].reason;
};
const query = (paste, range = '7d') => pivotQuery(readPaste(paste).indicators, range);
/** The part of the query for one table and kind of match. */
const parts = (kql, table) => kql.split('\n    (').filter((p) => p.startsWith(`${table}\n`));

test('each kind is told apart', () => {
    for (const [paste, want] of Object.entries({
        '203.0.113.7': 'ip 203.0.113.7',
        '2001:0DB8:0:0::0007': 'ip 2001:db8::7',
        '::ffff:203.0.113.7': 'ip 203.0.113.7',
        '[2001:db8::7]:443': 'ip 2001:db8::7',
        '203.0.113.7:8080': 'ip 203.0.113.7',
        '203.0.113.7/32': 'ip 203.0.113.7',
        '2001:db8::7/128': 'ip 2001:db8::7',
        'http://203.0.113.7/': 'ip 203.0.113.7',
        'Login.Evil.Example.': 'domain login.evil.example',
        'https://evil.example/': 'domain evil.example',
        'evil.example:8443': 'domain evil.example',
        '*.evil.example': 'domain evil.example',
        'evil\u200b.example\u200b': 'domain evil.example',
        'https://evil.example/a?b=1': 'url evil.example/a?b=1',
        'http://203.0.113.7/a.exe': 'url 203.0.113.7/a.exe',
        'https://evil.example?b=1': 'url evil.example/?b=1',
        'evil.example/Path': 'url evil.example/Path',
        'mailto:Billing+1@Evil.Example': 'email billing+1@evil.example',
        ['A'.repeat(32)]: `md5 ${'a'.repeat(32)}`,
        [`SHA1:${'b'.repeat(40)}`]: `sha1 ${'b'.repeat(40)}`,
        ['c'.repeat(64)]: `sha256 ${'c'.repeat(64)}`,
        'cve-2021-44228': 'cve CVE-2021-44228',
    })) assert.equal(one(paste), want);
});

test('defanged text is put back', () => {
    for (const [paste, want] of Object.entries({
        '203.0.113[.]7': 'ip 203.0.113.7',
        '203[dot]0(dot)113{.}7': 'ip 203.0.113.7',
        '203\\.0\\.113\\.7': 'ip 203.0.113.7',
        'evil [.] example': 'domain evil.example',
        'hxxps://evil[.]example/a': 'url evil.example/a',
        'hXXp[://]evil[.]example/a': 'url evil.example/a',
        'h**p[:]//evil[.]example/a': 'url evil.example/a',
        'a[@]evil[.]example': 'email a@evil.example',
        'a(at)evil(dot)example': 'email a@evil.example',
        '2001[:]db8[:][:]7': 'ip 2001:db8::7',
    })) assert.equal(one(paste), want);
});

test('an indicator comes out of the sentence, the CSV and the header round it', () => {
    assert.deepEqual(read('We saw (evil.example), then 203.0.113.7. Next: "a@evil.example"!'), ['domain evil.example', 'ip 203.0.113.7', 'email a@evil.example']);
    assert.deepEqual(read('ip,"203.0.113.7",domain,\'evil.example\';x.example'), ['ip 203.0.113.7', 'domain evil.example', 'domain x.example']);
    assert.deepEqual(read('From: Billing <billing@evil.example>\r\n<a href="https://evil.example/a_(b)">'), ['email billing@evil.example', 'url evil.example/a_(b)']);
    assert.deepEqual(read('fe80::'), ['ip fe80::']);
});

test('a label in front does not change what is read', () => {
    assert.equal(one('From:billing@evil.example'), 'email billing@evil.example');
    assert.equal(one('sip:a@evil.example'), 'email a@evil.example');
    assert.equal(one('srcip=203.0.113.7'), 'ip 203.0.113.7');
    assert.equal(one('url=hxxps://evil[.]example/a'), 'url evil.example/a');
    assert.match(refusal(`IMPHASH=${'a'.repeat(32)}`), /Not an indicator/);
});

test('a Markdown link is its text and its address', () => {
    assert.deepEqual(read('[https://evil.example/a](https://evil.example/a)'), ['url evil.example/a']);
    assert.deepEqual(read('[the page](https://evil.example/a_(b))'), ['url evil.example/a_(b)']);
});

test('what is not searched is listed with the reason', () => {
    assert.match(refusal('203.0.113.0/24'), /range/);
    assert.match(refusal('2001:db8::/32'), /range/);
    assert.match(refusal('update.exe'), /file name/);
    assert.match(refusal('d1'.repeat(64)), /32, 40 or 64/);
    for (const text of ['WKS-042', '999.1.1.1', '10:24:33', 'C:\\Temp\\a.exe', 'a@localhost', 'T1566']) assert.match(refusal(text), /Not an indicator/);
    assert.equal(one('http://evil.zip'), 'domain evil.zip');
    assert.ok(!FILE_ENDINGS.has('zip') && !FILE_ENDINGS.has('com'), 'also top level domains');
});

test('repeats are dropped and plain words are counted', () => {
    const r = readPaste('Seen 24 times: evil.example EVIL[.]example hxxp://evil.example/ update.exe update.exe and/or -');
    assert.deepEqual(r.indicators, [{ kind: 'domain', value: 'evil.example' }]);
    assert.equal(r.refused.length, 1);
    assert.equal(r.repeats, 3);
    assert.equal(r.words, 5);
    assert.deepEqual(readPaste(''), { indicators: [], refused: [], repeats: 0, words: 0 });
    assert.equal(countKinds(readPaste('1.1.1.1 1.0.0.1 evil.example').indicators), '2 IP addresses, 1 domain');
});

test('every column searched is in its table', () => {
    for (const { table, columns } of PLACES) {
        const has = SCHEMA[table]?.split(' ');
        assert.ok(has, table);
        for (const name of Object.values(columns).flat()) assert.ok(has.includes(name), `${table}.${name}`);
        assert.equal(has.includes('Timestamp'), !columns.cve, `${table} has no Timestamp`);
    }
    assert.equal(new Set(PLACES.map((p) => p.table)).size, PLACES.length);
});

test('a column is searched for the kind it holds', () => {
    const holds = { ip: /(?:IP|IPv[46]|I[Pp]Address)$/, sha256: /SHA256$/, sha1: /SHA1$/, md5: /MD5$/, email: /(?:Upn|Address)$/, web: /(?:Url|Domain|DnsQuery)$/, cve: /^CveId$/ };
    for (const { table, columns } of PLACES) {
        for (const [kind, names] of Object.entries(columns)) for (const name of names) assert.match(name, holds[kind], `${table} ${kind}`);
    }
});

test('each table is asked by the names it uses', () => {
    const kql = query('203.0.113.7 evil.example');
    assert.match(parts(kql, 'GraphAPIAuditEvents')[0], /column_ifexists\("IpAddress", ""\) in~ \(exact\)/);
    assert.match(parts(kql, 'EntraIdSignInEvents')[0], /column_ifexists\("IPAddress", ""\) in~ \(exact\)/);
    const email = parts(kql, 'EmailEvents');
    assert.equal(email.length, 3);
    assert.match(email[0], /SenderIPv4[^]*SenderIPv6/);
    assert.match(email[1], /"SenderFromDomain", ""\) has_any \(web\)/);
    for (const { table, exact, web } of searched(['ip', 'domain'])) {
        assert.equal(parts(kql, table).length, (exact.length ? 1 : 0) + web.length, table);
        for (const p of parts(kql, table)) assert.match(p, /\n    \| where Timestamp > ago\(7d\)\n/, table);
    }
});

test('only the kinds pasted are searched', () => {
    const kql = query('d'.repeat(32));
    assert.match(kql, /MD5/);
    assert.doesNotMatch(kql, /SHA1|SHA256|RemoteIP|let web|trim_start/);
    assert.deepEqual(searched(['cve']), [{ table: 'DeviceTvmSoftwareVulnerabilities', exact: ['CveId'], web: [] }]);
});

test('a CVE is looked for without a window, in a table that has no time', () => {
    const kql = query('CVE-2021-44228');
    assert.doesNotMatch(kql, /Timestamp/);
    // summarize takes aggregates, so the empty dates are added after it.
    assert.match(kql, /summarize Records = count\(\) by [^|]*\n    \| extend FirstSeen = datetime\(null\), LastSeen = datetime\(null\)/);
});

test('an IPv4 address is also looked for as IPv6 writes it, and counted as one', () => {
    const kql = query('203.0.113.7');
    assert.match(kql, /"203\.0\.113\.7",\n    "::ffff:203\.0\.113\.7"/);
    assert.match(kql, /trim_start\("::ffff:", Indicator\)\n\| summarize Records = sum\(Records\)/);
});

test('only a range from the list reaches the query', () => {
    for (const { value } of RANGES) assert.ok(query('1.1.1.1', value).includes(`ago(${value})`));
    const kql = query('1.1.1.1', '1d) | take 1 //');
    assert.ok(kql.includes('ago(7d)') && !kql.includes('take'));
});

/** Reads a KQL string literal the way the language does: a backslash escapes, a bare quote ends it. */
function endOfLiteral(kql, start) {
    assert.equal(kql[start], '"');
    for (let i = start + 1; i < kql.length; i++) {
        if (kql[i] === '\\') i++;
        else if (kql[i] === '"') return i;
    }
    return -1;
}

test('a quote or a backslash cannot leave its string', () => {
    for (const value of ['a"b', 'a\\', '\\"', 'x"]); DeviceInfo | take 1 //', 'line\nbreak\r', 'sep\u2028\u2029', "a'b", 'caf\u00e9', '\\\\"']) {
        const literal = kqlString(value);
        assert.equal(endOfLiteral(literal, 0), literal.length - 1, literal);
        assert.match(literal, /^[\x20-\x7e]+$/);
        assert.equal(JSON.parse(literal), value);
    }
    const url = "evil.example/a'b\\c)//";
    const kql = pivotQuery([{ kind: 'url', value: url }, { kind: 'url', value: 'evil.example/"]); DeviceInfo //' }], '7d');
    assert.ok(kql.startsWith('let web = dynamic([\n    "evil.example/a\'b\\\\c)//",\n    "evil.example/\\"]); DeviceInfo //"\n]);\nunion'), kql.slice(0, 200));
});

test('the host is taken out of what the tables hold', () => {
    const host = (text) => text.match(new RegExp(HOST))[1];
    for (const text of ['evil.example', 'evil.example:443', 'evil.example/a', 'https://evil.example/a?u=http://good.example', 'https://good.example@evil.example/', 'https://evil.example?a@b', 'evil.example#x']) {
        assert.equal(host(text), 'evil.example', text);
    }
});

test('too many indicators give no query, and the most allowed do', () => {
    const list = (n) => Array.from({ length: n }, (_, i) => `10.0.${i >> 8}.${i & 255}`).join('\n');
    assert.ok(query(list(MAX_INDICATORS)));
    assert.equal(query(list(MAX_INDICATORS + 1)), '');
    assert.equal(query('nothing here'), '');
    // One row for each indicator and column: a full list stays inside the 100,000 rows a query returns.
    for (const { kind } of [{ kind: 'ip' }, { kind: 'domain' }, { kind: 'email' }]) {
        const columns = searched([kind]).reduce((n, p) => n + p.exact.length + p.web.length, 0);
        assert.ok(columns * MAX_INDICATORS <= 100_000, `${kind}: ${columns} columns`);
    }
});
