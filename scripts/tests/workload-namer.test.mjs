// Tests for lib/workload-namer.ts. Run with `npm test`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { addRow, canBeParent, EXAMPLE, findResources, isParent, markdownTable, nameWorkload, ownTokens, printRow, readRows, terraformLocals } = await import(join(ROOT, 'lib', 'workload-namer.ts'));
const { fitsRule, nameRule, refusedCharacters, azureRule, lengthRange, resolveName, tokenPatterns } = await import(join(ROOT, 'lib', 'naming.ts'));
const { azurermData, namingRegions, namingTokens } = await import(join(ROOT, 'components', 'azure-naming-data.ts'));

const rules = JSON.parse(readFileSync(join(ROOT, 'lib', 'generated', 'azure-name-rules.json'), 'utf8')).types;
const resources = azurermData.filter((r) => !r.retired);
const convention = { resources, tokens: namingTokens, rules };
const patterns = tokenPatterns(namingTokens);
const W = EXAMPLE.workload;
const run = (rows, workload = {}) => nameWorkload({ ...W, ...workload }, rows, convention);
const row = (id, type, values = {}) => ({ id: String(id), type, values });

/** One of every type in the convention, with the rows they are named after. */
function everything() {
    const base = [row('vm', 'Virtual Machine (Linux)', { vm_purpose: 'app' }), row('kv', 'Key Vault')];
    const rows = [...resources].filter((r) => !base.some((b) => b.type === r.asset)).map((r, i) => row(i + 1, r.asset));
    const all = [...base, ...rows];
    for (const { type, values } of rows) {
        const resource = resources.find((r) => r.asset === type);
        for (const token of ownTokens(resource)) {
            values[token] = token === 'resource_name' ? 'kv'
                : isParent(token) ? all.find((o) => canBeParent(token, resources.find((r) => r.asset === o.type), resources)).id
                    : token === 'dns_zone_name' ? 'privatelink.vaultcore.azure.net' : namingTokens[token]?.values?.[1] ?? 'orders';
        }
    }
    // The Linux and Windows entries of one Azure type share a pattern, so the second takes another number.
    const seen = new Set();
    for (const r of all) {
        const { namespace, construct } = resources.find((entry) => entry.asset === r.type);
        if (seen.has(namespace + construct) && construct.includes('${numbering}')) r.values.numbering = '2';
        seen.add(namespace + construct);
    }
    return all;
}

/** Works the locals out as Terraform does, from the text alone. */
function evaluate(text, workload) {
    const known = { 'var.short': workload.short, 'var.loc': workload.region, 'terraform.workspace': workload.environment };
    const lines = text.split('\n').slice(1, -1).map((line) => /^ {2}([a-z][a-z0-9_]*) += "([^"\\]*)"$/.exec(line).slice(1));
    const out = new Map(lines);
    assert.equal(out.size, lines.length, 'two locals share a name');
    const fill = (value) => value.replace(/\$\{([^}]+)\}/g, (_, ref) => known[ref] ?? fill(out.get(ref.replace('local.', ''))));
    return [...out.values()].map(fill);
}

test('the example gives the names on the page', () => {
    const named = run(EXAMPLE.rows);
    assert.deepEqual(named.map((n) => n.name), [
        'rg-ldo-uks-prd-001', 'vnet-ldo-uks-prd-001', 'snet-app-vnet-ldo-uks-prd-001', 'snet-pe-vnet-ldo-uks-prd-001', 'kv-ldo-uks-prd-001',
        'pep-vault-kv-ldo-uks-prd-001', 'saldouksprd001', 'log-ldo-uks-prd-001', 'func-ldo-uks-prd-001',
    ]);
    assert.deepEqual(named.flatMap((n) => n.problems), []);
});

test('the locals are written the way the module examples write them', () => {
    assert.equal(terraformLocals(run(EXAMPLE.rows)), `locals {
  rg_name           = "rg-\${var.short}-\${var.loc}-\${terraform.workspace}-001"
  vnet_name         = "vnet-\${var.short}-\${var.loc}-\${terraform.workspace}-001"
  snet_app_name     = "snet-app-\${local.vnet_name}"
  snet_pe_name      = "snet-pe-\${local.vnet_name}"
  kv_name           = "kv-\${var.short}-\${var.loc}-\${terraform.workspace}-001"
  pep_vault_kv_name = "pep-vault-\${local.kv_name}"
  sa_name           = "sa\${var.short}\${var.loc}\${terraform.workspace}001"
  log_name          = "log-\${var.short}-\${var.loc}-\${terraform.workspace}-001"
  func_name         = "func-\${var.short}-\${var.loc}-\${terraform.workspace}-001"
}`);
});

test('every type gets the name the generator gives, and it passes the published rule and the characters Azure takes', () => {
    const workloads = [{}, { short: 'hw', region: 'eus2', environment: 'dev', number: '12' }, ...namingRegions.map((r) => ({ region: r.code }))];
    const tooLong = new Set();
    for (const change of workloads) {
        const workload = { ...W, ...change };
        const named = run(everything(), workload);
        assert.equal(named.length, resources.length);
        for (const { row: r, resource, name, problems } of named) {
            const extra = { vm_purpose: 'app', ...Object.fromEntries(Object.entries(r.values).filter(([token]) => !isParent(token))), resource_name: named.find((n) => n.row.id === 'kv').name };
            const parts = { infix: workload.short, outfix: workload.region, suffix: workload.environment, optional: '', number: Number(r.values.numbering ?? workload.number), extra };
            assert.deepEqual(resolveName(resource.construct, parts, resources), { name, missing: [] }, resource.asset);
            const limit = lengthRange(resource.length).max;
            if (name.length > limit) {
                assert.deepEqual(problems, [`${name.length} characters. The limit is ${limit}: shorten a part.`]);
                tooLong.add(resource.asset);
                continue;
            }
            assert.deepEqual(problems, [], `${resource.asset}: ${name}`);
            assert.ok(fitsRule(name, nameRule(resource.construct, resource.length, patterns)), `${resource.asset}: ${name}`);
            assert.deepEqual(refusedCharacters(name, azureRule(resource, rules)), [], `${resource.asset}: ${name}`);
        }
    }
    // The types with room for a two-letter code or a three-letter region only.
    assert.deepEqual([...tooLong].sort(), ['Cloud Service', 'Machine Learning Service Workspace Compute (attached)']);
});

test('the locals of every type come out as the literal names', () => {
    const workload = { ...W, short: 'hw' };
    const named = run(everything(), workload);
    const literal = evaluate(terraformLocals(named, true), workload);
    assert.equal(literal.length, resources.length);
    assert.deepEqual(evaluate(terraformLocals(named), workload), literal);
    assert.deepEqual(literal, named.map((n) => n.name));
});

test('names stay inside the tight limits at their longest', () => {
    const longest = { short: 'abcd', region: 'abcd2', environment: 'prd', number: '999' };
    const tight = { 'Key Vault': 24, 'Storage Account': 24, 'Container Registry': 50, 'Container App': 32, 'Synapse Spark Pool': 15 };
    const named = run(Object.keys(tight).map((type, i) => row(i, type)), longest);
    for (const { resource, name, problems } of named) {
        assert.ok(name.length <= tight[resource.asset], `${name} is ${name.length}`);
        assert.deepEqual(problems, []);
    }
    assert.match(named[1].name, /^[a-z0-9]{3,24}$/);
    assert.match(named[2].name, /^[a-zA-Z0-9]{5,50}$/);
});

test('a name that is too long says its length and the limit, and is left out of the output', () => {
    const named = run([row(1, 'Key Vault'), row(2, 'Private Endpoint', { subresource: 'a'.repeat(50), resource_name: '1' })]);
    assert.deepEqual(named[1].problems, ['73 characters. The limit is 64: shorten a part.']);
    assert.doesNotMatch(terraformLocals(named), /pep/);
    assert.doesNotMatch(markdownTable(named), /pep/);
    assert.match(markdownTable(named), /\| Key Vault \| `kv-ldo-uks-prd-001` \| `Microsoft.KeyVault\/vaults` \|/);
});

test('a name that must be unique across Azure says so and what to change', () => {
    const facts = (type) => run([row(1, type)])[0].facts.join(' ');
    for (const type of ['Key Vault', 'Storage Account', 'Container Registry']) assert.match(facts(type), /unique across Azure: check it is free before you deploy\. If it is taken, change its number\./, type);
    assert.match(facts('Function App'), /App Service Environment/);
    assert.doesNotMatch(facts('Resource Group'), /unique/);
});

test('a code that breaks its rule is named on each row that uses it, and on what is built from it', () => {
    const named = run(EXAMPLE.rows, { region: 'uksouth' });
    assert.deepEqual(named[0].problems, ['Correct Region code.']);
    assert.deepEqual(named[2].problems, ['Correct Virtual Network first: this name is built from it.']);
    assert.equal(named.filter((n) => n.problems.length).length, named.length);
    // A flat name fits its pattern with one letter, so the pattern alone would let it through.
    assert.deepEqual(run([row(1, 'Storage Account')], { short: 'l' })[0].problems, ['Correct Short code.']);
    assert.deepEqual(run([row(1, 'Storage Account')], { number: '0' })[0].problems, ['Correct Number.']);
});

test('a row with a part missing says which', () => {
    const vnet = row(1, 'Virtual Network');
    assert.deepEqual(run([vnet, row(2, 'Subnet', { vnet_name: '1' })])[1].problems, ['Fill in Subnet purpose.']);
    assert.deepEqual(run([vnet, row(2, 'Subnet', { subnet_purpose: 'app', vnet_name: '9' })])[1].problems, ['Choose a value for Virtual network.']);
    assert.deepEqual(run([row(2, 'Subnet', { subnet_purpose: 'app' })])[0].problems, ['Add the resource it is named after to the list (Virtual network).']);
    // A key vault is not a virtual network.
    assert.equal(run([row(1, 'Key Vault'), row(2, 'Subnet', { subnet_purpose: 'app', vnet_name: '1' })])[1].problems.length, 1);
});

test('a row can come before the one it is named after, and the order is kept', () => {
    const named = run([row(1, 'Diagnostic Setting', { resource_name: '2' }), row(2, 'Network Interface', { vm_name: '3' }), row(3, 'Virtual Machine (Windows)', { vm_purpose: 'web' })]);
    assert.deepEqual(named.map((n) => n.name), ['diag-nic-vm-web-ldo-uks-prd-001', 'nic-vm-web-ldo-uks-prd-001', 'vm-web-ldo-uks-prd-001']);
    assert.deepEqual(named.map((n) => n.local), ['diag_nic_vm_web_name', 'nic_vm_web_name', 'vm_web_name']);
});

test('two rows cannot be named after each other', () => {
    const named = run([row(1, 'Private Endpoint', { subresource: 'a', resource_name: '2' }), row(2, 'Diagnostic Setting', { resource_name: '1' })]);
    assert.ok(named.every((n) => n.problems.length === 1));
});

test('a second row of a type takes the next number, and a number can be used once', () => {
    let rows = addRow(addRow([], 'Storage Account', W, convention), 'Storage Account', W, convention);
    rows = addRow(rows, 'Storage Account', W, convention);
    assert.deepEqual(run(rows).map((n) => n.name), ['saldouksprd001', 'saldouksprd002', 'saldouksprd003']);
    assert.deepEqual(run(rows).map((n) => n.local), ['sa_name', 'sa_2_name', 'sa_3_name']);
    rows[1].values.numbering = '1';
    assert.deepEqual(run(rows)[1].problems, ['Another row has this name. Change its number.']);
    const machines = ['Linux', 'Windows'].reduce((list, os) => addRow(list, `Virtual Machine (${os})`, W, convention), []);
    assert.deepEqual(run(machines).map((n) => n.name), ['vm-app-ldo-uks-prd-001', 'vm-app-ldo-uks-prd-002']);
});

test('the same rule name on two queues is not a clash', () => {
    const rows = [1, 2].map((id) => row(id, 'Service Bus Queue Authorization Rule', { purpose: 'listen' }));
    assert.deepEqual(run(rows).flatMap((n) => n.problems), []);
    const vnet = row(3, 'Virtual Network');
    const subnets = [4, 5].map((id) => row(id, 'Subnet', { subnet_purpose: 'app', vnet_name: '3' }));
    assert.deepEqual(run([vnet, ...subnets])[2].problems, ['Another row has this name. Change one of its parts.']);
});

test('a new row is named after the last resource it can be', () => {
    const rows = addRow(addRow(EXAMPLE.rows, 'Subnet', W, convention), 'Diagnostic Setting', W, convention);
    assert.deepEqual(rows.at(-2), { id: '10', type: 'Subnet', values: { vnet_name: '2' } });
    assert.equal(rows.at(-1).values.resource_name, '10');
    assert.equal(addRow([], 'Virtual Machine (Linux)', W, convention)[0].values.vm_purpose, 'app');
});

test('nothing typed can break out of the Terraform or the table', () => {
    for (const purpose of ['a"b', '${var.x}', 'a\\', 'a|b', 'a\nb', 'a b']) {
        const named = run([row(1, 'Virtual Network'), row(2, 'Subnet', { subnet_purpose: purpose, vnet_name: '1' })]);
        assert.equal(named[1].problems.length > 0, true, purpose);
        assert.equal(terraformLocals(named).split('\n').length, 3);
    }
});

test('rows survive a link, and a broken one is left out', () => {
    const rows = [...EXAMPLE.rows, row(10, 'Subnet', { subnet_purpose: 'a&b=c,d %', vnet_name: '2' })];
    assert.deepEqual(readRows(rows.map(printRow)), rows);
    assert.deepEqual(readRows(['', 'id=1', 'type=Subnet', 'id=1&type=Key+Vault', 'id=1&type=Subnet']), [row(1, 'Key Vault')]);
    assert.deepEqual(run([row(1, 'Blockchain Member'), row(2, 'Key Vault')]).map((n) => n.row.id), ['2']);
});

test('a filter puts the prefix, then the name, first', () => {
    assert.equal(findResources(resources, 'sa')[0].asset, 'Storage Account');
    assert.equal(findResources(resources, 'key vault')[0].asset, 'Key Vault');
    assert.equal(findResources(resources, 'azurerm_private_endpoint')[0].asset, 'Private Endpoint');
    assert.deepEqual(findResources(resources, ' '), []);
});
