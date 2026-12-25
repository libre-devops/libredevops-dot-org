// Tests for the module catalogue: how the Registry and GitHub are merged, and what the page works
// out from the list. Run with `npm test`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { matchesWords } from '../../lib/filter.ts';
import { CATEGORIES, categoryOf, moduleBlock, moduleId, moduleText, providersOf } from '../../lib/terraform-modules.ts';
import { mergeModules } from '../fetch-terraform-modules.mjs';

const repo = (name, extra = {}) => ({ name, html_url: `https://github.com/libre-devops/${name}`, description: '', archived: false, pushed_at: '2026-12-01T00:00:00Z', ...extra });
const published = (name, provider, version = '5.1.0') => ({ name, provider, version, published_at: '2026-12-01T00:00:00Z', downloads: 1, description: 'From the Registry', source: '' });

test('a module is matched by name and provider together', () => {
    const modules = mergeModules(
        [repo('terraform-azurerm-role-assignment'), repo('terraform-azuread-role-assignment')],
        [published('role-assignment', 'azuread')],
    );
    assert.deepEqual(modules.map((m) => [m.name, m.provider, m.source]), [
        ['role-assignment', 'azuread', 'libre-devops/role-assignment/azuread'],
        ['role-assignment', 'azurerm', undefined],
    ]);
});

test('the old name of a renamed repository is left out', () => {
    const modules = mergeModules([repo('terraform-azurerm-event-hubs')], [published('eventhub', 'azurerm', '2.0.1')]);
    assert.deepEqual(modules.map((m) => [m.name, m.version]), [['event-hubs', undefined]]);
});

test("the repository's description wins, and the Registry's fills a gap", () => {
    const [a, b] = mergeModules(
        [repo('terraform-azapi-a', { description: ' From GitHub ' }), repo('terraform-azapi-b')],
        [published('a', 'azapi'), published('b', 'azapi')],
    );
    assert.deepEqual([a.description, b.description], ['From GitHub', 'From the Registry']);
});

test('the committed snapshot lists each repository once, and every category is a known one', () => {
    const { modules } = JSON.parse(readFileSync(new URL('../../lib/generated/terraform-modules.json', import.meta.url), 'utf8'));
    assert.equal(new Set(modules.map((m) => m.repo)).size, modules.length);
    assert.equal(new Set(modules.map(moduleId)).size, modules.length);
    assert.deepEqual(providersOf(modules).sort(), ['azapi', 'azuread', 'azuredevops', 'azurerm', 'msgraph']);
    for (const m of modules) {
        assert.equal(m.repo, `terraform-${m.provider}-${m.name}`);
        assert.ok(CATEGORIES.includes(categoryOf(m)), m.repo);
    }
});

test('Defender XDR and Sentinel modules are under Security, whatever their provider', () => {
    for (const [provider, name] of [['msgraph', 'xdr-workbooks'], ['azapi', 'sentinel-watchlist'], ['azurerm', 'sentinel-workbook'], ['msgraph', 'defender-for-cloud-zones']]) {
        assert.equal(categoryOf({ name, provider }), 'Security', name);
    }
    assert.equal(categoryOf({ name: 'project', provider: 'azuredevops' }), 'DevOps');
});

test('the module block pins to the minor version', () => {
    assert.equal(
        moduleBlock({ name: 'key-vault', version: '5.3.2', source: 'libre-devops/key-vault/azurerm' }),
        'module "key_vault" {\n  source  = "libre-devops/key-vault/azurerm"\n  version = "~> 5.3.0"\n}',
    );
});

test('a filter matches every word, in any order', () => {
    assert.ok(matchesWords('key-vault Azure Key Vault with private endpoints', 'private  KEY'));
    assert.ok(!matchesWords('key-vault', 'key bastion'));
    assert.ok(matchesWords('anything', ''));
});

test('a module is found by the name an engineer has to hand', () => {
    const text = moduleText({ name: 'event-hubs', provider: 'azurerm', repo: 'terraform-azurerm-event-hubs', source: 'libre-devops/event-hubs/azurerm', description: 'Streams' });
    for (const query of ['eventhub', 'event hub', 'terraform-azurerm-event-hubs', 'libre-devops/event-hubs/azurerm', 'STREAMS azurerm']) {
        assert.ok(matchesWords(text, query), query);
    }
    assert.ok(!matchesWords(text, 'event-hubs azapi'));
});
