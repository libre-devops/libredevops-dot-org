import assert from 'node:assert/strict';
import { test } from 'node:test';

import { azurermData, namingRegions, namingTokens } from '../../components/azure-naming-data.ts';
import {
    endOf, ENVIRONMENTS, EXAMPLE_ROWS, EXAMPLE_SPACE, freeText, GROUP_CONSTRUCT, INFIX, inOrder, markdown, newRow, parseCidr, place, plan, readRow, readSpaces,
    REGIONS, SERVICES, serviceById, sizeFor, sizeOf, subnetName, terraform, toCidr, toIp, VNET_CONSTRUCT, writeRow,
} from '../../lib/subnet-planner.ts';
import { fillName } from '../../lib/naming.ts';

const VNET = 'vnet-ldo-uks-dev-001';
const spacesOf = (text) => {
    const { spaces, errors } = readSpaces(text);
    assert.deepEqual(errors, [], text);
    return spaces;
};
const planOf = (space, ...rows) => plan(spacesOf(space), rows.map(readRow), VNET);
const ranges = (p) => p.subnets.map((s) => (s.block ? toCidr(s.block) : 'none'));
const free = (p) => p.free.map(freeText);

// A small generator with a seed, so that a failure happens again.
function random(seed) {
    let state = seed;
    return (below) => {
        state = (state * 1103515245 + 12345) % 2 ** 31;
        return Math.floor((state / 2 ** 31) * below);
    };
}

test('an address is unsigned to the end of the range', () => {
    assert.deepEqual(parseCidr('192.168.0.0/16'), { start: 3232235520, prefix: 16 });
    assert.deepEqual(parseCidr('255.255.255.255/32'), { start: 4294967295, prefix: 32 });
    assert.deepEqual(parseCidr('0.0.0.0/0'), { start: 0, prefix: 0 });
    assert.equal(toIp(4294967295), '255.255.255.255');
    assert.equal(toIp(endOf(parseCidr('128.0.0.0/1'))), '255.255.255.255');
});

test('a range that cannot be used says what is wrong and what to enter', () => {
    const cases = {
        '10.20.1.5/22': /does not start on a \/22 boundary\. Use 10\.20\.0\.0\/22\./,
        '200.1.2.3/1': /Use 128\.0\.0\.0\/1\./,
        '10.20.0.0': /has no size\. Add one, such as 10\.20\.0\.0\/22/,
        '10.20.0.0/33': /up to 32/,
        '10.20.0.256/24': /not an IPv4 range/,
        '10.020.0.0/16': /not an IPv4 range/,
        '10.20.0/16': /not an IPv4 range/,
        'fd00::/64': /IPv6/,
        '10.20.0.0/22/1': /not an IPv4 range/,
    };
    for (const [text, message] of Object.entries(cases)) assert.match(parseCidr(text), message, text);
});

test('an address space refuses what Azure refuses', () => {
    const first = (text) => readSpaces(text).errors[0];
    assert.match(first('0.0.0.0/0'), /Azure does not allow/);
    assert.match(first('224.0.0.0/8'), /multicast/);
    assert.match(first('255.255.255.255/32'), /224\.0\.0\.0\/4|broadcast/);
    assert.match(first('127.0.0.0/16'), /loopback/);
    assert.match(first('169.254.10.0/24'), /link local/);
    assert.match(first('168.63.129.0/24'), /Azure DNS/);
    assert.equal(first('168.63.128.0/24'), undefined);
    for (const small of ['10.0.0.0/30', '10.0.0.0/31', '10.0.0.1/32']) assert.match(first(small), /too small.*\/29/);
    assert.equal(first('10.0.0.0/29'), undefined);
    assert.match(first(' , '), /Enter a range/);
    assert.match(first('10.0.0.0/16, 10.0.4.0/24'), /10\.0\.4\.0\/24 overlaps 10\.0\.0\.0\/16/);
    assert.match(first('10.0.4.0/24\n10.0.0.0/16'), /10\.0\.0\.0\/16 overlaps 10\.0\.4\.0\/24/);
    for (const two of ['10.0.0.0/24, 10.0.1.0/24', '10.0.0.0/24\r\n10.0.1.0/24\r\n', '["10.0.0.0/24", "10.0.1.0/24"]']) {
        assert.deepEqual(readSpaces(two).spaces.map(toCidr), ['10.0.0.0/24', '10.0.1.0/24'], two);
    }
    // A wrong paste is not printed back in full.
    assert.ok(first('1'.repeat(5000)).length < 120);
});

test('a range outside the private ones is allowed and pointed out', () => {
    const outside = (text) => readSpaces(text).outside.map(toCidr);
    assert.deepEqual(outside('10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10'), []);
    assert.deepEqual(outside('10.0.0.0/16, 20.0.0.0/16'), ['20.0.0.0/16']);
    assert.deepEqual(outside('172.32.0.0/16'), ['172.32.0.0/16']);
    assert.deepEqual(outside('172.0.0.0/8'), ['172.0.0.0/8']);
});

test('a number of addresses becomes the smallest size that holds them after the five Azure keeps', () => {
    const vm = serviceById('vm');
    for (const [wanted, prefix] of [['1', 29], ['3', 29], ['4', 28], ['11', 28], ['12', 27], ['27', 27], ['28', 26], ['251', 24], ['252', 23], ['1,000', 22]]) {
        assert.equal(sizeFor(wanted, vm), prefix, wanted);
    }
    assert.equal(sizeFor('/29', vm), 29);
    assert.equal(sizeFor(' /2 ', vm), 2);
    assert.match(sizeFor('/30', vm), /smallest is \/29/);
    assert.match(sizeFor('/1', vm), /largest is \/2/);
    assert.match(sizeFor('/0', vm), /largest is \/2/);
    assert.match(sizeFor('99999999999999999999', vm), /largest is \/2/);
    assert.match(sizeFor('0', vm), /at least one/);
    for (const text of ['', 'big', '/', '-4', '26/', '1.5']) assert.match(sizeFor(text, vm), /Enter a size/, text);
});

test('a service holds a subnet to its own limits', () => {
    const bastion = serviceById('bastion');
    assert.equal(sizeFor('2', bastion), 26);
    assert.equal(sizeFor('100', bastion), 25);
    assert.match(sizeFor('/27', bastion), /smallest is \/26/);
    assert.match(sizeFor('/23', serviceById('dns-resolver')), /largest is \/24/);
    // The Container Apps page says it takes 12 addresses, and its size table takes off 9. The larger is used, so that a size is never too small.
    const apps = serviceById('container-apps');
    for (const [wanted, prefix] of [['15', 27], ['16', 26], ['47', 26], ['48', 25], ['495', 23], ['496', 22]]) assert.equal(sizeFor(wanted, apps), prefix, wanted);
});

test('random plans never overlap, leave a boundary, leave the space or lose an address', () => {
    const next = random(20261225);
    let short = 0;
    for (let round = 0; round < 3000; round++) {
        const spaces = [];
        for (let n = 1 + next(3); n > 0; n--) {
            const prefix = 16 + next(14);
            // The upper half of the range too, where signed arithmetic goes wrong.
            const block = { start: (next(2) ? 0x0a000000 : 0xc0a80000) + next(2 ** (prefix - 16)) * sizeOf(prefix), prefix };
            if (spaces.every((s) => endOf(s) < block.start || endOf(block) < s.start)) spaces.push(block);
        }
        const prefixes = Array.from({ length: next(12) }, () => 18 + next(12));
        const { placed, free: left } = place(spaces, prefixes);
        const blocks = [...placed.filter(Boolean), ...left].sort((a, b) => a.start - b.start);
        blocks.forEach((b, i) => {
            assert.equal(b.start % sizeOf(b.prefix), 0, `${toCidr(b)} is off its boundary`);
            assert.ok(spaces.some((s) => b.start >= s.start && endOf(b) <= endOf(s)), `${toCidr(b)} is outside`);
            if (i) assert.ok(endOf(blocks[i - 1]) < b.start, `${toCidr(b)} overlaps ${toCidr(blocks[i - 1])}`);
        });
        placed.forEach((b, i) => { if (b) assert.equal(b.prefix, prefixes[i]); });
        const total = (list) => list.reduce((sum, b) => sum + sizeOf(b.prefix), 0);
        assert.equal(total(blocks), total(spaces), 'an address is lost');

        // Nothing is turned away while it would fit, and the range the message asks for is enough.
        const homeless = prefixes.filter((_, i) => !placed[i]);
        if (!homeless.length) continue;
        short++;
        for (const prefix of homeless) assert.ok(left.every((b) => b.prefix > prefix), 'room was left for it');
        const missing = homeless.reduce((sum, p) => sum + sizeOf(p), 0);
        const extra = 32 - Math.ceil(Math.log2(missing));
        assert.ok(place([...spaces, { start: 0x40000000, prefix: extra }], prefixes).placed.every(Boolean), `/${extra} is not enough`);
    }
    assert.ok(short > 300, `only ${short} plans ran out of room`);
});

test('the example places the largest first and joins the space that is left', () => {
    const p = planOf(EXAMPLE_SPACE, ...EXAMPLE_ROWS);
    assert.ok(p.ready);
    assert.deepEqual(p.findings, []);
    assert.deepEqual(p.subnets.map((s) => [s.name, toCidr(s.block), s.usable]), [
        [`snet-agw-${VNET}`, '10.20.0.0/24', 251],
        ['AzureBastionSubnet', '10.20.1.0/26', 59],
        [`snet-func-${VNET}`, '10.20.1.64/27', 27],
        [`snet-pe-${VNET}`, '10.20.1.96/28', 11],
    ]);
    assert.deepEqual(free(p), ['10.20.1.112 to 10.20.3.255, largest block 10.20.2.0/23']);
    assert.deepEqual([p.used, p.total], [368, 1024]);
    // The order of the rows does not matter.
    assert.deepEqual(planOf(EXAMPLE_SPACE, ...EXAMPLE_ROWS.toReversed()).subnets, p.subnets);
    assert.equal(p.free[0].end - p.free[0].start + 1, 1024 - 368);
});

test('several address spaces are filled, smallest that fits first, and stay apart in the free space', () => {
    const p = planOf('10.0.1.0/24, 10.0.0.0/24', 'vm|/25|a');
    assert.deepEqual(ranges(p), ['10.0.0.0/25']);
    assert.deepEqual(free(p), ['10.0.0.128/25', '10.0.1.0/24']);
    assert.deepEqual(ranges(planOf('10.0.0.0/16, 192.168.0.0/27', 'vm|/27|a')), ['192.168.0.0/27']);
});

test('a space that is too small says how much is missing', () => {
    const p = planOf('10.20.0.0/24', 'agw|/24|agw', 'bastion|/26|bastion', 'vm|/27|vm');
    assert.equal(p.ready, false);
    assert.deepEqual(ranges(p), ['10.20.0.0/24', 'none', 'none']);
    assert.equal(p.findings[0].title, 'The address space is 96 addresses short');
    assert.match(p.findings[0].text, /AzureBastionSubnet \(\/26\), snet-vm-vnet-ldo-uks-dev-001 \(\/27\)\. Add a range of \/25 or larger/);
    assert.equal(p.used, 256);
});

test('rows that cannot stand together are marked, and nothing is written for them', () => {
    const errors = (...rows) => planOf('10.0.0.0/16', ...rows).errors;
    assert.match(errors('bastion|/26|bastion', 'bastion|/26|bastion')[1].purpose, /one AzureBastionSubnet/);
    assert.match(errors('vm|/27|app', 'app-service|/26|app')[1].purpose, /Another subnet has this name/);
    for (const purpose of ['', 'App', 'a b', '-a', 'a-', 'a"b']) assert.match(errors(`vm|/27|${purpose}`)[0].purpose, /lower-case/, purpose);
    assert.equal(errors(`vm|/27|${'a'.repeat(54)}`)[0].purpose, undefined);
    assert.match(errors(`vm|/27|${'a'.repeat(55)}`)[0].purpose, /81 characters/);
    assert.equal(planOf('10.0.0.0/16', 'bastion|/27|bastion').ready, false);
    assert.equal(planOf('10.0.0.0/16').ready, false);
    const two = planOf('10.0.0.0/16', 'netapp|/26|anf', 'netapp|/26|anf-2');
    assert.equal(two.ready, false);
    assert.match(two.findings[0].title, /one subnet for Azure NetApp Files/);
});

test('a Container Apps subnet stays out of the ranges reserved for it', () => {
    assert.equal(planOf('172.31.0.0/24', 'container-apps|/27|aca').ready, false);
    assert.match(planOf('172.30.8.0/24', 'container-apps|/27|aca').findings[0].text, /172\.30\.8\.0\/27 is in 172\.30\.0\.0\/16/);
    assert.ok(planOf('172.31.0.0/24', 'vm|/27|vm').ready);
    assert.ok(planOf('172.29.0.0/24', 'container-apps|/27|aca').ready);
});

test('a size under the recommended one is a warning, and a required security group is named', () => {
    const small = planOf('10.0.0.0/16', 'agw|/26|agw');
    assert.ok(small.ready);
    assert.equal(small.findings[0].kind, 'warn');
    assert.match(small.findings[0].text, /\/26 here, \/24 recommended/);
    const sql = planOf('10.0.0.0/16', 'sql-mi|/27|sqlmi');
    assert.match(sql.findings[0].title, /must have a network security group and a route table/);
    assert.ok(sql.ready);
    // The route table is for the managed instance alone.
    assert.deepEqual(planOf('10.0.0.0/16', 'sql-mi|/27|sqlmi', 'apim|/27|apim').findings.map((f) => f.title), [
        `snet-apim-${VNET} must have a network security group`, `snet-sqlmi-${VNET} must have a network security group and a route table`,
    ]);
});

test('every service rule holds together', () => {
    assert.equal(new Set(SERVICES.map((s) => s.id)).size, SERVICES.length);
    for (const s of SERVICES) {
        assert.ok(s.pages.length && s.pages.every((p) => p.url.startsWith('https://learn.microsoft.com/en-us/azure/')), s.id);
        assert.ok((s.max ?? 0) <= (s.recommended ?? s.min ?? 32) && (s.recommended ?? 0) <= (s.min ?? 32), s.id);
        const start = newRow(s, []);
        if (start.size) assert.equal(typeof sizeFor(start.size, s), 'number', s.id);
        assert.ok(s.nsg && s.routes && s.note.endsWith('.'), s.id);
    }
    // Azure takes these names and no others.
    assert.deepEqual(SERVICES.filter((s) => s.name).map((s) => [s.name, s.min]), [
        ['AzureBastionSubnet', 26], ['GatewaySubnet', 27], ['AzureFirewallSubnet', 26], ['AzureFirewallManagementSubnet', 26],
    ]);
    // Flex Consumption is delegated like Container Apps, and Elastic Premium like App Service.
    assert.deepEqual(['functions-flex', 'functions-premium-linux', 'functions-premium-windows', 'app-service', 'ase'].map((id) => serviceById(id).delegation), [
        'Microsoft.App/environments', 'Microsoft.Web/serverFarms', 'Microsoft.Web/serverFarms', 'Microsoft.Web/serverFarms', 'Microsoft.Web/hostingEnvironments',
    ]);
    assert.equal(serviceById('apim').delegation, undefined);
    assert.equal(serviceById('private-endpoints').delegation, undefined);
});

test('names follow the naming convention', () => {
    const construct = (asset) => azurermData.find((r) => r.asset === asset).construct;
    assert.equal(VNET_CONSTRUCT, construct('Virtual Network'));
    assert.equal(GROUP_CONSTRUCT, azurermData.find((r) => r.azurerm?.includes('azurerm_resource_group')).construct);
    assert.equal(INFIX.pattern, namingTokens.infix.pattern);
    assert.deepEqual(ENVIRONMENTS, [...namingTokens.suffix.values]);
    assert.deepEqual(REGIONS, namingRegions);
    const parts = { infix: '', outfix: '', suffix: '', optional: '', number: null, extra: { subnet_purpose: 'app', vnet_name: VNET } };
    assert.equal(subnetName(serviceById('vm'), 'app', VNET), fillName(construct('Subnet'), parts).name);
});

test('a row survives a link, and a changed link gives a row that can be used', () => {
    for (const row of [{ service: 'agw', size: '/24', purpose: 'agw' }, { service: 'vm', size: '', purpose: 'a|b' }]) assert.deepEqual(readRow(writeRow(row)), row);
    assert.deepEqual(readRow(''), { service: 'vm', size: '', purpose: '' });
    assert.deepEqual(readRow('nothing|/26'), { service: 'vm', size: '/26', purpose: '' });
    assert.equal(newRow(serviceById('vm'), ['vm', 'vm-2']).purpose, 'vm-3');
});

test('the output has every subnet once, with its delegation', () => {
    const spaces = spacesOf('10.20.0.0/22, 10.30.0.0/24');
    const p = plan(spaces, ['bastion|/26|bastion', 'postgresql|/28|psql', 'functions-flex|/27|func', 'private-endpoints|/28|pe', 'vm|/28|1-a', 'vm|/28|1-a-2'].map(readRow), VNET);
    assert.ok(p.ready);
    const net = { vnet: VNET, resourceGroup: 'rg-ldo-uks-dev-001', location: 'uksouth', spaces };
    const block = terraform(net, p.subnets);
    assert.match(block, /address_space = \["10\.20\.0\.0\/22", "10\.30\.0\.0\/24"\]/);
    assert.match(block, /"AzureBastionSubnet" = \{\n {6}address_prefixes = \["10\.30\.0\.0\/26"\]\n {4}\}/);
    assert.match(block, /"snet-func-\$\{local\.vnet_name\}" = \{\n {6}address_prefixes = \["10\.30\.0\.64\/27"\]\n {6}delegations {6}= \["Microsoft\.App\/environments"\]/);
    assert.equal([...block.matchAll(/^ {4}"/gm)].length, p.subnets.length);
    // The module makes the resources, so none is written beside it, and every local is declared.
    assert.doesNotMatch(block, /^resource /m);
    for (const [, name] of block.matchAll(/local\.(\w+)/g)) assert.ok(block.split('\n').some((line) => line.startsWith(`  ${name} `) && line.includes(' = ')), name);
    const table = markdown(net, p);
    assert.equal(table.split('\n').filter((l) => l.startsWith('| ')).length, 1 + inOrder(p).length);
    assert.match(table, /\| `AzureBastionSubnet` \| Azure Bastion \| `10\.30\.0\.0\/26` \| 59 \| None \|/);
});
