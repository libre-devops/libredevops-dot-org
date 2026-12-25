// Holds the naming convention to Azure's own rules, in lib/generated/azure-name-rules.json, and tests the
// script that writes that file. Run with `npm test`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { charactersOf, lengthOf, nameRules, rulesFile } from '../fetch-azure-name-rules.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { azureRule, lengthRange, refusedCharacters, tokensOf } = await import(join(ROOT, 'lib', 'naming.ts'));
const { azurermData } = await import(join(ROOT, 'components', 'azure-naming-data.ts'));
const rules = JSON.parse(readFileSync(join(ROOT, 'lib', 'generated', 'azure-name-rules.json'), 'utf8')).types;

const rows = azurermData.map((row) => ({ row, azure: azureRule(row, rules) })).filter(({ azure }) => azure);
/** A name of several parts with nothing between them. */
const flat = (construct) => !construct.includes('-') && tokensOf(construct).length > 1;

test('most of the convention has a row on the Azure page', () => {
    assert.ok(rules.length > 300, `${rules.length} types`);
    assert.ok(rows.length > 280, `${rows.length} of ${azurermData.length} rows`);
});

test('every example is made of characters Azure takes', () => {
    for (const { row, azure } of rows) assert.deepEqual(refusedCharacters(row.example, azure), [], `${row.asset}: ${row.example}`);
});

test('no construct has a hyphen where Azure takes none', () => {
    for (const { row, azure } of rows) {
        if (azure.hyphens === false) assert.ok(!row.construct.includes('-'), `${row.asset}: ${row.construct}`);
    }
});

test("a row has Azure's own length, or says why it is stricter", () => {
    for (const { row, azure } of rows) {
        if (azure.longest === null) continue;
        const { min, max } = lengthRange(row.length);
        const shortest = azure.shortest ?? 1;
        assert.ok(min >= shortest && max <= azure.longest, `${row.asset}: ${row.length}, Azure takes ${shortest}-${azure.longest}`);
        if (min !== shortest || max !== azure.longest) assert.ok(row.stricter, `${row.asset}: ${row.length}, Azure takes ${shortest}-${azure.longest}`);
    }
});

test('a row that leaves out hyphens Azure would take says so', () => {
    for (const { row, azure } of rows) {
        if (azure.hyphens && flat(row.construct)) assert.ok(row.stricter, `${row.asset}: ${row.construct}`);
    }
});

test('a row gives a scope of its own only where the Azure page has none', () => {
    for (const { row } of rows) assert.equal(row.scope, undefined, row.asset);
});

test('the lengths on the page are read as their widest range', () => {
    assert.deepEqual(lengthOf('3-24'), { shortest: 3, longest: 24 });
    assert.deepEqual(lengthOf('1-15 (Windows) 1-64 (Linux) See note below.'), { shortest: 1, longest: 64 });
    assert.deepEqual(lengthOf('1-128 display name 1-64 resource name'), { shortest: 1, longest: 64 });
    assert.deepEqual(lengthOf('90'), { shortest: null, longest: 90 });
    assert.deepEqual(lengthOf('see value'), { shortest: null, longest: null });
});

test('the characters are read from a list of what is allowed and a list of what is not', () => {
    const read = (text) => Object.entries(charactersOf(text)).filter(([, allowed]) => allowed).map(([kind]) => kind);
    assert.deepEqual(read('Lowercase letters and numbers'), []);
    assert.deepEqual(read('Alphanumerics'), ['capitals']);
    assert.deepEqual(read('Alphanumerics, underscores, and hyphens Start and end with alphanumeric.'), ['hyphens', 'capitals', 'underscores']);
    assert.deepEqual(read("Alphanumerics and hyphens Can't use underscores."), ['hyphens', 'capitals']);
    assert.deepEqual(read("Lowercase letters, hyphens, and numbers Start and end with letter or number. Can't contain `-ondemand`."), ['hyphens']);
    assert.deepEqual(read("Can't use: `<>*#.%&:\\\\+?/-` or control characters Start with alphanumeric."), ['capitals', 'underscores']);
    assert.deepEqual(read("Display name can contain any characters. Resource name can't use: `#<>%&:\\?/` or control characters."), ['hyphens', 'capitals', 'underscores', 'periods']);
    assert.deepEqual(charactersOf('Must be `default`.'), { hyphens: null, capitals: null, underscores: null, periods: null });
});

test('the tables are read with their provider, entity path and escaped pipes', () => {
    const page = [
        'ms.date: 12/07/2026',
        '| not | in | a | provider |',
        '## Microsoft.Compute',
        '> | Entity | Scope | Length | Valid Characters |',
        '> | --- | --- | --- | --- |',
        "> | virtualMachines | resource group | 1-15 (Windows)<br>1-64 (Linux) | Can't use spaces, control characters, or these characters:<br> `~ _ { } \\| ; : .` |",
        '> | sites | Global or per domain; see note below. | 2-60 | Alphanumeric, hyphens |',
        '> | accounts | resource group & region <br>(See note below) | 6-50 | Alphanumerics and hyphens |',
        '> | /galleries / images | gallery | 1-80 | Alphanumerics, underscores, hyphens, and periods |',
    ].join('\n');
    assert.deepEqual(nameRules(page), [
        { type: 'Microsoft.Compute/virtualMachines', scope: 'resource group', shortest: 1, longest: 64, length: '1-15 (Windows) 1-64 (Linux)', hyphens: true, capitals: true, underscores: false, periods: false },
        { type: 'Microsoft.Compute/sites', scope: 'global or per domain', shortest: 2, longest: 60, hyphens: true, capitals: true, underscores: false, periods: false },
        { type: 'Microsoft.Compute/accounts', scope: 'resource group & region', shortest: 6, longest: 50, hyphens: true, capitals: true, underscores: false, periods: false },
        { type: 'Microsoft.Compute/galleries/images', scope: 'gallery', shortest: 1, longest: 80, hyphens: true, capitals: true, underscores: true, periods: true },
    ]);
    const file = JSON.parse(rulesFile(page, '2026-12-25'));
    assert.equal(file.page_date, '2026-12-07');
    assert.equal(file.types.length, 4);
});
