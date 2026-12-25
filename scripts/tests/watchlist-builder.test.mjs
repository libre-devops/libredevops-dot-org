// Tests for lib/watchlist-builder.ts: what a CSV is read as, what is left out, and what goes into the KQL and Terraform.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    address, aliasError, build, decode, delimiterOf, EXAMPLE, hclString, isWorkbook, kqlName, kqlString, lineList, MAX_ROW, MODULE, nameError, readCsv, toCsv, toKql, toTerraform,
} from '../../lib/watchlist-builder.ts';

const cells = (text, delimiter = ',') => readCsv(text, delimiter).rows.map((r) => r.cells);
const kql = (text, use, key) => toKql(build(text, key), use, 'wl-test', 'SigninLogs', 'IPAddress');
const csv = (list) => toCsv(list.columns.map((c) => c.name), list.rows);

test('the example has two faults, and the rest goes in the list', () => {
    const list = build(EXAMPLE);
    assert.equal(list.key, 'Address');
    assert.equal(list.read, 5);
    assert.deepEqual(list.faults.map((f) => f.line), [3, 5]);
    assert.match(list.faults[0].text, /^4 cells, and the header has 3\. Put double quotes round the cell that holds a comma/);
    assert.match(list.faults[1].text, /192\.0\.2\.300 is not an IP address/);
    assert.equal(csv(list), 'Address,Owner,Note\n203.0.113.10,Security,Weekly scan\n198.51.100.0/24,Platform,Cloud scanner\n192.0.2.25,Audit,Yearly test\n');
    assert.deepEqual(list.changes, []);
    assert.deepEqual(list.findings, []);
});

test('quotes, separators and line breaks', () => {
    assert.deepEqual(cells('a,b\n"x, y","say ""hi"""\n'), [['a', 'b'], ['x, y', 'say "hi"']]);
    assert.deepEqual(cells('a,b\r\n"one\r\ntwo",2\r\n3,4'), [['a', 'b'], ['one\ntwo', '2'], ['3', '4']]);
    assert.deepEqual(cells('a\rb'), [['a'], ['b']]);
    assert.deepEqual(cells('5" disk,x'), [['5" disk', 'x']]);
    assert.deepEqual(cells('a, "b, c"'), [['a', ' b, c']]);
    assert.deepEqual(readCsv('a,b\n"one\ntwo",2\nx,y', ',').rows.map((r) => r.line), [1, 2, 4]);
    assert.equal(readCsv('a,b\n1,"x\ny', ',').open, 2);
    assert.equal(delimiterOf('a;b;"c,d,e,f"\n1;2;3'), ';');
    assert.equal(delimiterOf('a\tb\n1\t2'), '\t');
    assert.equal(delimiterOf('address\n1'), ',');
    // A spreadsheet pastes tabs and does not quote a comma in a cell.
    assert.equal(delimiterOf('Cost, GBP, net\tHost\n1\tweb-1'), '\t');
});

test('everything changed is listed', () => {
    const list = build('\uFEFFupn;tier;;\r\n Ada@contoso.com ;1;;\r\n\r\nbob@contoso.com;2;;\r\nbob@contoso.com;2;;\r\n;;;\r\n');
    assert.equal(csv(list), 'upn,tier\nAda@contoso.com,1\nbob@contoso.com,2\n');
    assert.deepEqual(list.changes, [
        'Byte order mark removed.', 'Separator changed from semicolons to commas.', 'Windows line endings changed to line feeds.',
        '2 empty rows dropped.', '2 empty columns at the end dropped.', '1 repeated row dropped. Line 5.', 'Spaces round a value removed. Line 2.',
    ]);
    assert.deepEqual(build('a,b\n1,2,,\n').changes, ['Empty cells after the last column dropped. Line 2.']);
    assert.deepEqual(build('a,b\n1,2\n').changes, []);
});

test('a row is left out when it cannot go in, and says why', () => {
    const list = build('Host,Site\nweb-1,A\nweb-2\n,B\nweb-3,A,extra\nweb-4,"A"\n');
    assert.deepEqual(list.faults.map((f) => [f.line, f.text.split('.')[0]]), [[3, '1 cell, and the header has 2'], [4, 'No Host'], [5, '3 cells, and the header has 2']]);
    assert.deepEqual(list.rows, [['web-1', 'A'], ['web-4', 'A']]);
    const long = (n) => build(`Host,Note\nweb-1,${'x'.repeat(n)}\n`).faults.length;
    const frame = JSON.stringify({ Host: 'web-1', Note: '' }).length;
    assert.deepEqual([long(MAX_ROW - frame), long(MAX_ROW - frame + 1)], [0, 1]);
    // Never a silent "Big John": the quotes would be lost.
    assert.deepEqual(build('Name,Tier\n"Big" John,1\n"ann" ,2\n""x,3\n').faults.map((f) => [f.line, f.text.split('.')[0]]), [[2, 'Text follows a closing quote'], [4, 'Text follows a closing quote']]);
    assert.equal(build('My scanners\nAddress,Owner\n192.0.2.1,A\n192.0.2.2,B').findings[0].title, 'Most rows do not fit the header');
});

test('a header that cannot be used stops the list', () => {
    const title = (text) => build(text).stop?.title;
    for (const nothing of ['', ' \n', ',', ',,\n,,\n', '""', ';']) assert.equal(title(nothing), 'The list is empty', nothing);
    assert.equal(title('Host,,Site\na,b,c'), 'Column 2 has no name');
    assert.equal(title('Host, Host\na,b'), 'Two columns are called Host');
    assert.equal(title('192.0.2.1,A\n192.0.2.2,B'), 'Line 1 looks like data');
    assert.equal(title('Host,Site\n'), 'There are no rows under the header');
    assert.equal(title('Host,Site\n"web-1,A\nweb-2,B'), 'Line 2: a quote is opened and never closed');
    assert.equal(title('"Host" name,Site\nweb-1,A'), 'Line 1: text follows a closing quote');
    assert.equal(title('Host,Site\nweb-1,A'), undefined);
});

test('the search key offered is the column that tells rows apart', () => {
    assert.equal(build('Tier,UPN,Note\n1,ada@contoso.com,x\n1,bob@contoso.com,y\n').key, 'UPN');
    assert.equal(build('Ref,UPN\n1,ada@contoso.com\n2,bob@contoso.com\n3,\n').key, 'UPN');
    assert.equal(build('Host,Owner\nweb-1,ada@contoso.com\nweb-2,ada@contoso.com\nweb-3,ada@contoso.com\n').key, 'Host');
    assert.equal(build('Site,Host\nA,web-1\nA,web-2\nA,web-3\n').key, 'Host');
    assert.equal(build('Host,Ref\nweb-1,1\nweb-2,2\n').key, 'Host');
    assert.equal(build('Host,Ref\nweb-1,1\nweb-2,2\n', 'Ref').key, 'Ref');
    assert.equal(build('Host,Ref\nweb-1,1\nweb-2,2\n', 'Gone').key, 'Host');
    const [upn] = build('UPN,Tier\nada@contoso.com,1\nADA@contoso.com,2\n,3\n').columns;
    assert.deepEqual(upn, { name: 'UPN', values: 2, blanks: 1, repeats: 1, kind: 'email' });
});

test('things to check', () => {
    const titles = (text) => build(text).findings.map((f) => f.title);
    assert.deepEqual(titles('Host,Tier\nweb-1,1\nWEB-1,2\nweb-3,1\nweb-4,1\nweb-5,1\n'), ['1 value of Host is on more than one row']);
    assert.deepEqual(titles('Host,Cost/centre\nweb-1,1\n'), ['1 column name KQL does not allow']);
    assert.deepEqual(titles('Host,Cost centre,a.b-c_d\nweb-1,1,2\n'), []);
    assert.deepEqual(titles('Host,Note\nweb-1,=1+1\nweb-2,@x\nweb-3,a=b\n'), ['2 rows have a cell that Excel can read as a formula']);
    assert.deepEqual(titles('Host,Note\nweb-1,"a\nb"\n'), ['1 row holds a line break inside a cell']);
    assert.deepEqual(titles('SearchKey,Note\nweb-1,a\n'), ['A column is called SearchKey']);
    assert.deepEqual(titles('Asset,Tier\nweb-1,1\nweb-2,2\n10.0.0.0/8,3\n'), ['1 range in a key that is matched as text']);
    assert.equal(lineList([4]), 'Line 4');
    assert.equal(lineList(Array.from({ length: 12 }, (_, i) => i + 1)), 'Lines 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 and 2 more');
});

test('addresses and ranges', () => {
    for (const ok of ['192.0.2.7', '10.0.0.0/8', '0.0.0.0/0']) assert.equal(address(ok)?.v6, false, ok);
    for (const ok of ['2001:db8::1', '2001:DB8::/32', '::1', '::ffff:192.0.2.1']) assert.equal(address(ok)?.v6, true, ok);
    for (const no of ['192.0.2.300', '192.0.2', '192.0.2.0/33', '192.0.2.0/', '192.0.2.0/8/8', '010.0.0.1', '2001:db8::/129', '2001:db8', ':::', '1:2]/:', 'web-1', '192.0.2.1-9', '']) assert.equal(address(no), undefined, no);
});

test('single IPv4 addresses are compared as text, ranges and IPv6 as addresses', () => {
    const single = 'Address,Owner\n192.0.2.1,A\n192.0.2.2,B\n';
    assert.match(kql(single, 'keep'), /\| where IPAddress in \(Keys\)/);
    assert.match(kql(single, 'leave-out'), /\| where IPAddress !in \(Keys\)/);
    assert.match(kql(single, 'look-up'), /\| lookup kind=inner List on \$left\.IPAddress == \$right\.SearchKey/);

    const ranges = 'Address,Owner\n192.0.2.0/24,A\n198.51.100.2,B\n';
    assert.match(kql(ranges, 'keep'), /\| where ipv4_is_in_any_range\(IPAddress, Ranges\)/);
    // Without coalesce an event with an IPv6 address would be left out as well.
    assert.match(kql(ranges, 'leave-out'), /\| where not\(coalesce\(ipv4_is_in_any_range\(IPAddress, Ranges\), false\)\)/);
    assert.match(kql(ranges, 'look-up'), /\| evaluate ipv4_lookup\(List, IPAddress, SearchKey\)/);

    const v6 = 'Address,Owner\n2001:db8::1,A\n';
    assert.match(kql(v6, 'keep'), /ipv6_is_in_any_range\(IPAddress, Ranges\)/);
    assert.doesNotMatch(kql(v6, 'keep'), /ipv4/);
    const both = 'Address,Owner\n2001:db8::1,A\n192.0.2.1,B\n';
    assert.match(kql(both, 'keep'), /ipv4_is_in_any_range\(IPAddress, Ranges4\) or ipv6_is_in_any_range\(IPAddress, Ranges6\)/);
    assert.equal(kql(both, 'leave-out').match(/where not\(coalesce/g).length, 2);
    assert.match(kql(both, 'look-up'), /ipv4_lookup\(List4[\s\S]*ipv6_lookup\(List6/);
});

test('people are compared without case', () => {
    const upns = 'UPN,Tier\nAda@contoso.com,1\nbob@contoso.com,2\n';
    assert.match(kql(upns, 'keep'), /\| where IPAddress in~ \(Keys\)/);
    assert.match(kql(upns, 'leave-out'), /\| where IPAddress !in~ \(Keys\)/);
    assert.match(kql(upns, 'look-up'), /ListKey = tolower\(SearchKey\), Tier;[\s\S]*ListKey = tolower\(IPAddress\)[\s\S]*on ListKey/);
    // in~ ignores case for ASCII only.
    assert.match(kql('Name,Tier\nZoë,1\n', 'leave-out'), /tolower\(IPAddress\) !in \(Keys\)/);
});

test('a look-up brings back the other columns, without the empty ones', () => {
    assert.match(kql('Address,cost centre,owner,Tier,Spare\n192.0.2.1,1,A,1,\n', 'look-up'), /\| project SearchKey, \['cost centre'\], \['owner'\], Tier;/);
    assert.match(kql('Host,ListKey\nweb-1,1\n', 'look-up'), /project ListKey_ = tolower\(SearchKey\), ListKey;[\s\S]*on ListKey_/);
});

test('text from the paste cannot break out', () => {
    for (const evil of ["x'] | take 1 //", "\\'] | x", '\\', "a'b", 'a"b', 'a\nb', '${file("/etc/passwd")}', '%{ if true }', '$${x}', '\u2028', '\t', '\u0000', "''", '\\u0027']) {
        // Undo the escapes: the text comes back whole, and no quote or line break is left bare.
        const back = (s, q) => {
            const inner = s.slice(1, -1);
            assert.equal(s[0] + s.at(-1), q + q);
            assert.match(inner, new RegExp(`^(?:\\\\(?:[\\\\"']|u[0-9a-f]{4})|[^\\\\${q}\\p{Cc}\\u2028\\u2029])*$`, 'u'));
            return inner.replace(/\\(?:u([0-9a-f]{4})|(.))/g, (_, hex, c) => (hex ? String.fromCharCode(parseInt(hex, 16)) : c));
        };
        assert.equal(back(kqlString(evil), "'"), evil);
        assert.equal(kqlName(evil), `[${kqlString(evil)}]`);
        const hcl = hclString(evil);
        assert.doesNotMatch(hcl.replaceAll('$${', '').replaceAll('%%{', ''), /[$%]\{/);
        assert.equal(back(hcl, '"').replace(/\$\$\{/g, '${').replace(/%%\{/g, '%{'), evil);
    }
    assert.equal(hclString('${x}'), '"$${x}"');
    const quote = 'Host,"a\'] | take 1 //"\nweb-1,x\n';
    assert.match(kql(quote, 'look-up'), /ListKey = tolower\(SearchKey\), \['a\\'\] \| take 1 \/\/'\];/);
    // Values are never written in the query or the Terraform at all.
    const list = build("Host,Note\nweb-9'] | take 1 //,${x}\n");
    for (const use of ['keep', 'leave-out', 'look-up']) assert.doesNotMatch(toKql(list, use, 'wl-a', 'T', 'C'), /web-9|\$\{/);
    // A cell goes back into the file as the same cell.
    for (const cell of ['a"b', 'a,b', 'a\nb', '"', '",x', '=1+1', "'"]) assert.deepEqual(cells(toCsv(['h', 'i'], [[cell, 'z']])), [['h', 'i'], [cell, 'z']]);
});

test('only a capital letter first, or after one underscore, makes a name safe without brackets', () => {
    assert.equal(kqlName('Owner'), 'Owner');
    assert.equal(kqlName('_Im_Dns'), '_Im_Dns');
    assert.equal(kqlName('__Own'), "['__Own']");
    assert.equal(kqlName('kind'), "['kind']");
    assert.equal(kqlName('1day'), "['1day']");
    assert.equal(kqlName('Cost centre'), "['Cost centre']");
});

test('alias and names', () => {
    for (const ok of ['wl-scanners', 'abc', 'A_1', 'a'.repeat(64)]) assert.equal(aliasError(ok), undefined, ok);
    assert.match(aliasError('ab'), /3 to 64/);
    assert.match(aliasError('a'.repeat(65)), /3 to 64/);
    assert.match(aliasError('SAP - Networks'), /no spaces/);
    assert.match(aliasError("wl'); x"), /letters, digits/);
    for (const no of ['-abc', 'abc_', '_ab']) assert.match(aliasError(no), /Start and end/);
    assert.equal(nameError('SigninLogs'), undefined);
    for (const no of ['', 'a b', "x') | y", '1a', 'a.b']) assert.ok(nameError(no), no);
});

test('the encodings Excel saves', () => {
    const utf16 = new Uint8Array([0xff, 0xfe, ...Buffer.from('é;b', 'utf16le')]);
    assert.deepEqual(decode(utf16), { text: 'é;b', encoding: 'UTF-16' });
    assert.deepEqual(decode(new Uint8Array([0x5a, 0x6f, 0xeb])), { text: 'Zoë', encoding: 'Windows-1252' });
    assert.deepEqual(decode(new TextEncoder().encode('\uFEFFZoë')), { text: '\uFEFFZoë', encoding: 'UTF-8' });
});

test('the Terraform names the alias, the search key and the file', () => {
    const code = toTerraform('wl-scanners', 'Cost "centre"');
    assert.match(code, /"wl-scanners" = \{\n {6}item_search_key = "Cost \\"centre\\""\n {6}csv_content {5}= file\("\$\{path\.module\}\/data\/wl-scanners\.csv"\)/);
    assert.match(code, new RegExp(`source {2}= "${MODULE.source}"\\n {2}version = "${MODULE.version}"`));
});

test('an Excel workbook is known by its first bytes', () => {
    assert.equal(isWorkbook(new Uint8Array([0x50, 0x4b, 3, 4, 20])), true);
    assert.equal(isWorkbook(new TextEncoder().encode('PK,Owner')), false);
});
