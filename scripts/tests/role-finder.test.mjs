import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { buildFile, documentedRoles, fileText, operationNames, problems } from '../fetch-azure-roles.mjs';
import {
    WAYS, asText, azureCli, covers, expand, findRoles, grants, packNames, readPaste, readRoleFile, scopeLevel, shortList, terraform, unpackNames, waysOf,
} from '../../lib/role-finder.ts';

const FILE = JSON.parse(readFileSync(new URL('../../public/data/azure-roles.json', import.meta.url), 'utf8'));
const DATA = readRoleFile(FILE);
const control = (name) => ({ name, data: false });
const data = (name) => ({ name, data: true });
const set = (lists) => ({ actions: [], notActions: [], dataActions: [], notDataActions: [], condition: false, ...lists });
// The names come out in the case Azure publishes them in, which is not the same for every provider.
const names = (text) => readPaste(text, DATA).operations.map((o) => o.name.toLowerCase());

const RG = '/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-ldo-uks-dev-001';
const CLIENT = "The client '11111111-1111-1111-1111-111111111111' with object id '22222222-2222-2222-2222-222222222222'";

// Real roles, copied from the dataset on 25 December 2026, so a refresh cannot change what these tests prove.
const contributor = { sets: [set({ actions: ['*'], notActions: ['Microsoft.Authorization/*/Delete', 'Microsoft.Authorization/*/Write', 'Microsoft.Authorization/elevateAccess/Action'] })] };
const blobOwner = { sets: [set({ actions: ['Microsoft.Storage/storageAccounts/blobServices/containers/*'], dataActions: ['Microsoft.Storage/storageAccounts/blobServices/containers/blobs/*'] })] };
const visionReader = { sets: [set({ actions: ['Microsoft.CognitiveServices/*/read'], dataActions: ['Microsoft.CognitiveServices/accounts/CustomVision/*/read'], notDataActions: ['Microsoft.CognitiveServices/accounts/CustomVision/projects/export/read'] })] };
const sphereOwner = { sets: [
    set({ actions: ['Microsoft.AzureSphere/*', 'Microsoft.Authorization/*/read'] }),
    set({ actions: ['Microsoft.Authorization/roleAssignments/write'], condition: true }),
] };
// Service Group Administrator: the second set grants what the first takes off.
const serviceGroupAdmin = { sets: [
    set({ actions: ['*'], notActions: ['Microsoft.Authorization/roleAssignments/write'] }),
    set({ actions: ['Microsoft.Authorization/roleAssignments/write'], condition: true }),
] };

test('a wildcard matches across slashes, and case does not count', () => {
    assert.ok(covers('Microsoft.Web/*/read', 'microsoft.web/sites/config/READ'));
    assert.ok(!covers('Microsoft.Web/*/read', 'Microsoft.Web/sites/write'));
    assert.ok(!covers('Microsoft.Web/sites/read', 'Microsoft.Web/sites/readall'));
    assert.ok(!covers('Microsoft.Web/sites/read', 'MicrosoftXWeb/sites/read'));
});
test('only a wildcard takes in a wildcard', () => {
    assert.ok(covers('Microsoft.Web/*', 'Microsoft.Web/sites/*'));
    assert.ok(!covers('Microsoft.Web/sites/read', 'Microsoft.Web/sites/*'));
});
test('Contributor: NotActions come off, whatever their case', () => {
    assert.equal(grants(contributor, control('Microsoft.Compute/virtualMachines/write')), 'yes');
    assert.equal(grants(contributor, control('microsoft.authorization/roleassignments/write')), 'no');
    assert.equal(grants(contributor, control('Microsoft.Authorization/roleAssignments/read')), 'yes');
    for (const wild of ['Microsoft.Authorization/*', 'Microsoft.Authorization/roleAssignments/*', '*/write', 'Microsoft.Auth*/write']) {
        assert.equal(grants(contributor, control(wild)), 'no', `NotActions cut into ${wild}`);
    }
    for (const wild of ['Microsoft.Compute/*', '*/read', 'Microsoft.Authorization/*/read']) assert.equal(grants(contributor, control(wild)), 'yes', wild);
});
test('Contributor and Blob Data Owner: actions never grant a data operation', () => {
    const read = 'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read';
    assert.equal(grants(contributor, data(read)), 'no');
    assert.equal(grants(blobOwner, data(read)), 'yes');
    assert.equal(grants({ sets: [{ ...blobOwner.sets[0], dataActions: [] }] }, data(read)), 'no');
});
test('Custom Vision Reader: NotDataActions come off', () => {
    assert.equal(grants(visionReader, data('Microsoft.CognitiveServices/accounts/CustomVision/projects/read')), 'yes');
    assert.equal(grants(visionReader, data('Microsoft.CognitiveServices/accounts/CustomVision/projects/export/read')), 'no');
});
test('two permission sets: each keeps its own NotActions and its own condition', () => {
    const write = control('Microsoft.Authorization/roleAssignments/write');
    assert.equal(grants(sphereOwner, control('Microsoft.AzureSphere/catalogs/read')), 'yes');
    assert.equal(grants(sphereOwner, write), 'part');
    assert.equal(grants(serviceGroupAdmin, write), 'part', 'NotActions of the first set do not reach the second');
});

test('names pack and unpack to the same list', () => {
    const list = ['Microsoft.A/b/c/read', 'Microsoft.A/b/c/write', 'Microsoft.A/b/read', 'Microsoft.a/2fa/read', 'Microsoft.B/b/c/read'];
    assert.deepEqual(unpackNames(packNames(list)), list);
});

const role = (roleName, name, actions, extra = {}) => ({
    roleName, name, description: `${roleName}\u2019s work \u2013 done`,
    permissions: [{ actions, notActions: [], dataActions: [], notDataActions: [], condition: null, ...extra }],
});
const op = (name, isDataAction = false) => ({ name, isDataAction });
const PROVIDERS = [{ operations: [op('Contoso.Web/register/action')], resourceTypes: [{ operations: [op('Contoso.Web/sites/read'), op('Contoso.Web/sites/listKeys/action'), op('Contoso.Web/sites/files/read', true)] }] }];
const PAGE = `# Azure built-in roles for Web and Mobile\n\n\`\`\`json\n${JSON.stringify(role('Site Reader', 'id-1', ['Contoso.Web/sites/*']), null, 2)}\n\`\`\`\n`;
const build = () => buildFile(
    [role('Site Reader', 'id-1', ['Contoso.Web/sites/read ']), role('Everything', 'id-2', ['*'], { condition: 'x' })],
    PROVIDERS, documentedRoles(PAGE), [], '2026-12-25',
);

test('the file: counts, privileged, ways, category and what differs from the pages', () => {
    const file = JSON.parse(fileText(build()));
    const { roles, operations } = readRoleFile(file);
    const [everything, reader] = roles;
    assert.deepEqual([reader.category, reader.grants, reader.privileged, reader.ways], ['Web and Mobile', 1, false, []]);
    assert.deepEqual(reader.sets, [set({ actions: ['Contoso.Web/sites/read'] })]);
    assert.equal(reader.description, "Site Reader's work - done");
    assert.deepEqual([everything.category, everything.grants, everything.privileged, everything.ways], ['', 3, true, ['keys']]);
    assert.ok(everything.sets[0].condition);
    assert.deepEqual(operations.get('contoso.web/sites/files/read'), data('Contoso.Web/sites/files/read'));
    assert.deepEqual(file.documented, { roles: 1, differ: 1, missing: [] });
    assert.deepEqual(operationNames(PROVIDERS)[1], ['Contoso.Web/sites/files/read']);
});
test('a source that shrank, or a name a shell would read, stops the refresh', () => {
    assert.deepEqual(problems(build()), []);
    assert.match(problems(build(), FILE)[0], /2 roles, and the last file has/);
    const file = build();
    file.roles[0][0] = 'Reader"; rm -rf ~ #';
    assert.match(problems(file).join(), /the role name/);
});

test('the shipped file holds up', () => {
    assert.deepEqual(problems(FILE), []);
    for (const name of ['Owner', 'Contributor', 'User Access Administrator', 'Role Based Access Control Administrator']) {
        const found = DATA.roles.find((r) => r.name === name);
        assert.ok(found.privileged && found.category === 'Privileged', name);
    }
    assert.ok(!DATA.roles.find((r) => r.name === 'Reader').privileged);
    for (const name of DATA.operations.keys()) if (name.includes('$')) assert.ok(expand([control(name)], control(name)).length === 1, name);
});
test('every operation is read whole out of an error', () => {
    const all = [...DATA.operations.values()].map((o) => o.name);
    assert.deepEqual(names(all.map((n) => `action '${n}' over`).join('\n')), all.map((n) => n.toLowerCase()));
});

test('Key Vault secret read: fewest other operations first', () => {
    const found = findRoles(DATA, [data('Microsoft.KeyVault/vaults/secrets/getSecret/action')]);
    assert.deepEqual(found.slice(0, 1).map((m) => [m.role.name, m.others]), [['Key Vault Secrets User', 1]]);
    assert.ok(!found.some((m) => ['Owner', 'Contributor', 'Reader'].includes(m.role.name)));
    const documented = found.filter((m) => m.role.category).map((m) => m.others);
    assert.deepEqual(documented, documented.toSorted((a, b) => a - b));
});
test('role assignment write: a role that grants it only under a condition comes after Owner', () => {
    const found = findRoles(DATA, [control('Microsoft.Authorization/roleAssignments/write')]);
    const at = (name) => found.findIndex((m) => m.role.name === name);
    assert.equal(at('Contributor'), -1);
    assert.ok(found[at('Azure Sphere Owner')].conditional && at('Azure Sphere Owner') > at('Owner'));
    assert.ok(found.every((m) => m.role.privileged));
});
test('no single built-in role reads a blob and writes to a key vault', () => {
    assert.deepEqual(findRoles(DATA, [data('Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read'), data('Microsoft.KeyVault/vaults/secrets/setSecret/action')]), []);
    assert.deepEqual(findRoles(DATA, []), []);
});
test('documented roles come first, and the general roles are always on the short list', () => {
    const found = findRoles(DATA, [control('Microsoft.Resources/subscriptions/resourceGroups/read')]);
    const first = found.findIndex((m) => !m.role.category);
    assert.ok(first > 100 && found.slice(0, first).every((m) => !m.conditional));
    const short = shortList(found, 10).map((m) => m.role.name);
    assert.equal(short.length, 13);
    assert.deepEqual(short.slice(-3), ['Reader', 'Contributor', 'Owner']);
    assert.equal(shortList(found.slice(0, 4), 10).length, 4);
});
test('a wildcard counts everything it means', () => {
    const wanted = readPaste('Microsoft.Storage/storageAccounts/*/read', DATA).operations;
    assert.deepEqual(wanted, [control('Microsoft.Storage/storageAccounts/*/read')]);
    const found = findRoles(DATA, wanted);
    const owner = found.find((m) => m.role.name === 'Owner');
    assert.equal(owner.others, owner.role.grants - expand(DATA.operations.values(), wanted[0]).length);
    assert.ok(!found.some((m) => m.role.name === 'Storage Blob Data Reader'));
});

test('ways to more access', () => {
    const way = (name) => waysOf(DATA, control(name)).map((w) => w.id).join();
    assert.equal(way('Microsoft.Authorization/roleAssignments/write'), 'grant');
    assert.equal(way('Microsoft.Authorization/roleAssignments/read'), '');
    assert.equal(way('Microsoft.Authorization/locks/write'), '');
    assert.equal(way('Microsoft.ManagedIdentity/userAssignedIdentities/assign/action'), 'identity');
    assert.equal(way('Microsoft.Compute/virtualMachines/runCommand/action'), 'code');
    assert.equal(way('Microsoft.Storage/storageAccounts/listKeys/action'), 'keys');
    assert.equal(way('Microsoft.Storage/storageAccounts/blobServices/generateUserDelegationKey/action'), '');
    assert.equal(way('Microsoft.Authorization/*'), 'grant');
    assert.deepEqual(waysOf(DATA, data('Microsoft.KeyVault/vaults/secrets/getSecret/action')), []);
    for (const w of WAYS) assert.ok([...DATA.operations.keys()].some((n) => w.test.test(n)), w.id);
});

// The errors, as the pages in lib/tools.ts, the Key Vault and storage services and azurerm's issues print them.
test('Resource Manager, from the portal and the CLI', () => {
    const text = `(AuthorizationFailed) ${CLIENT} does not have authorization to perform action 'Microsoft.Resources/subscriptions/resourceGroups/write' over scope '${RG}' or the scope is invalid. If access was recently granted, please refresh your credentials.\nCode: AuthorizationFailed`;
    const read = readPaste(text, DATA);
    assert.deepEqual(read.operations, [control('Microsoft.Resources/subscriptions/resourceGroups/write')]);
    assert.deepEqual(read.scopes, ['a resource group']);
    assert.ok(!JSON.stringify(read).includes('0000'), 'no id is kept');
});
test('a role assignment that an ABAC condition may block', () => {
    const read = readPaste(`${CLIENT} does not have authorization or an ABAC condition not fulfilled to perform action 'Microsoft.Authorization/roleAssignments/write' over scope '${RG}/providers/Microsoft.Authorization/roleAssignments/33333333' or the scope is invalid.`, DATA);
    assert.deepEqual([read.operations.length, read.scopes], [1, ['a resource group']]);
});
test("azurerm: wrapped behind Terraform's bar, in colour, with a time in front", () => {
    const text = `2026-12-25T09:00:00.1234567Z \x1b[31m│\x1b[0m Site Name: "app-ldo"): unexpected status 403 (403 Forbidden) with error: AuthorizationFailed: ${CLIENT} does not have authorization to\n2026-12-25T09:00:00.1234567Z \x1b[31m│\x1b[0m perform action 'Microsoft.Web/sites/config/list/action' over scope\n│ '${RG}/providers/Microsoft.Web/sites/app-ldo/config/appSettings' or the scope is invalid.`;
    assert.deepEqual(names(text), ['microsoft.web/sites/config/list/action']);
    assert.deepEqual(readPaste(text, DATA).scopes, ['a resource (Microsoft.Web/sites/config)']);
});
test('the same error inside JSON', () => {
    assert.deepEqual(names("{\"message\":\"perform action \\u0027Microsoft.Web/sites/read\\u0027 over scope\\r\\nMicrosoft.Web/sites/write\"}"), ['microsoft.web/sites/read', 'microsoft.web/sites/write']);
});
test('a linked scope: the operation it lacks, never the one it has', () => {
    for (const lacks of ['it does not have permission', "it doesn't have permission"]) {
        const read = readPaste(`Code="LinkedAuthorizationFailed" Message="${CLIENT} has permission to perform action 'Microsoft.Network/virtualNetworks/write' on scope '${RG}/providers/Microsoft.Network/virtualNetworks/vnet'; however, ${lacks} to perform action 'Microsoft.Network/ddosProtectionPlans/join/action' on the linked scope(s) '${RG}/providers/microsoft.network/ddosprotectionplans/plan,/subscriptions/1' or the linked scope(s) are invalid."`, DATA);
        assert.deepEqual(read.operations.map((o) => o.name), ['Microsoft.Network/ddosProtectionPlans/join/action']);
        assert.deepEqual(read.scopes, ['a resource (microsoft.network/ddosprotectionplans)', 'a subscription']);
        assert.deepEqual(read.denied, []);
    }
});
test('a deny assignment asks for no role', () => {
    const read = readPaste(`${CLIENT} has permission to perform action 'Microsoft.Resources/subscriptions/resourceGroups/write' on scope '${RG}'; however, the access is denied because of the deny assignment with name 'Stack' and Id '44' at scope '/'.`, DATA);
    assert.deepEqual([read.operations, read.denied], [[], ['Microsoft.Resources/subscriptions/resourceGroups/write']]);
});
test('Key Vault ForbiddenByRbac, with line ends and with \\r\\n written out', () => {
    for (const end of ['\n', '\\r\\n']) {
        const read = readPaste(['Caller is not authorized to perform action on resource.', 'Caller: appid=x;oid=x;iss=https://sts.windows.net/x/', "Action: 'Microsoft.KeyVault/vaults/secrets/getSecret/action'", `Resource: '${RG.toLowerCase()}/providers/microsoft.keyvault/vaults/kv/secrets/db'`, 'Assignment: (not found)', 'InnerError={"code":"ForbiddenByRbac"}'].join(end), DATA);
        assert.deepEqual(read.operations, [data('Microsoft.KeyVault/vaults/secrets/getSecret/action')]);
        assert.deepEqual(read.scopes, ['a resource (microsoft.keyvault/vaults/secrets)']);
    }
});
test('a storage error names no operation', () => {
    const read = readPaste('This request is not authorized to perform this operation using this permission.\nErrorCode:AuthorizationPermissionMismatch', DATA);
    assert.deepEqual([read.operations, read.storage], [[], true]);
});
test('a list: repeats go, a misspelt name is reported, ids and links are not operations', () => {
    const text = 'Microsoft.Web/sites/restart/action,\nmicrosoft.web/sites/RESTART/Action\nMicrosoft.Web/sites/restrat/action.\nhttps://learn.microsoft.com/en-us/azure/read\nmy.file/read';
    assert.deepEqual(names(text), ['microsoft.web/sites/restart/action']);
    assert.deepEqual(readPaste(text, DATA).unknown, ['Microsoft.Web/sites/restrat/action']);
});
test('an operation of a provider that is not on the list is reported', () => {
    assert.deepEqual(readPaste("action 'Microsoft.Brandnew/things/write' over", DATA).unknown, ['Microsoft.Brandnew/things/write']);
});
test('a role definition: NotActions are not asked for, and each list keeps its plane', () => {
    const json = '{"permissions":[{"actions":["*/read","Microsoft.Web/sites/*"],"notActions":["Microsoft.Web/sites/delete"],"dataActions":["Microsoft.CognitiveServices/*"],"notDataActions":[]}]}';
    const hcl = 'actions = [\n  "*/read",\n  "Microsoft.Web/sites/*",\n]\nnot_actions = ["Microsoft.Web/sites/delete"]\ndata_actions = ["Microsoft.CognitiveServices/*"]';
    const bicep = "actions: [\r\n  '*/read'\r\n  'Microsoft.Web/sites/*'\r\n]\r\nnotActions: [\r\n  'Microsoft.Web/sites/delete'\r\n]\r\ndataActions: [\r\n  'Microsoft.CognitiveServices/*'\r\n]";
    for (const text of [json, JSON.stringify(json), JSON.stringify(JSON.parse(json), null, 2), hcl, bicep]) {
        const read = readPaste(text, DATA);
        assert.deepEqual(read.operations, [control('*/read'), control('Microsoft.Web/sites/*'), data('Microsoft.CognitiveServices/*')], text);
        assert.deepEqual([read.subtracts, read.unknown], [true, []]);
        assert.deepEqual(new Set(readPaste(read.operations.map(asText).join('\n'), DATA).operations), new Set(read.operations), 'and back from a link');
    }
    assert.equal(readPaste('"actions": ["Microsoft.Web/sites/read"], "notActions": []', DATA).subtracts, false);
    assert.deepEqual(readPaste('actions: ["*"]', DATA).operations, [control('*')]);
    assert.deepEqual(readPaste('"notActions": ["Microsoft.Web/sites/delete",', DATA).operations, [], 'a list that was cut off');
});
test('a wildcard for every provider is read, and a comment or a schedule is not one', () => {
    assert.deepEqual(names('*/read'), ['*/read']);
    assert.deepEqual(names('/* note */ read */5 * * * *'), []);
});
test('awkward input ends quickly and finds nothing', () => {
    const start = performance.now();
    for (const text of ['', '\0', '*', '[', '.'.repeat(200_000), 'a.'.repeat(100_000), 'Microsoft.Web/'.repeat(20_000), 'actions = ['.repeat(20_000), "has permission to perform action 'x".repeat(5_000), '<script>alert(1)</script>']) {
        assert.deepEqual(readPaste(text, DATA).operations, [], text.slice(0, 20));
    }
    assert.ok(performance.now() - start < 1_000);
});
test('scope levels', () => {
    assert.equal(scopeLevel('/providers/Microsoft.Management/managementGroups/mg-ldo'), 'a management group');
    assert.equal(scopeLevel('/subscriptions/1'), 'a subscription');
    assert.equal(scopeLevel('/'), 'the root scope');
    assert.equal(scopeLevel('<scope>'), '');
    assert.equal(scopeLevel(`${RG}/providers/Microsoft.Web/sites/a/providers/Microsoft.Insights/diagnosticSettings/b`), 'a resource (Microsoft.Insights/diagnosticSettings)');
});

test('Terraform for a built-in role', () => {
    const code = terraform({ role: 'Key Vault Secrets User' }, 'ServicePrincipal');
    assert.match(code, / {4}key_vault_secrets_user = \{\n {6}scope {10}= var\.scope_id\n {6}principal_ids {2}= \[var\.principal_id\]\n {6}principal_type = "ServicePrincipal"\n {6}role_names {5}= \["Key Vault Secrets User"\]\n/);
    assert.ok(!code.includes('role_definitions'));
});
const MIXED = { operations: [data('Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read'), control('Microsoft.Web/sites/${x}/read'), control('Microsoft.Web/sites/$x/read')] };
test('a custom role puts each operation on its own plane, and a "$" stays as it is', () => {
    const code = terraform(MIXED, 'Group');
    assert.match(code, /\n {8}actions = \[\n {10}"Microsoft\.Web\/sites\/\$\$\{x\}\/read",\n {10}"Microsoft\.Web\/sites\/\$x\/read",\n {8}\]\n {8}data_actions = \[\n {10}"Microsoft\.Storage/);
    assert.match(code, /role_definition_keys = \["Custom Pipeline Operator"\]/);
    assert.ok(!code.includes('role_names'));
});
test('Azure CLI', () => {
    assert.match(azureCli({ role: 'Reader' }, 'User'), /--assignee-principal-type User \\\n {2}--role "Reader" \\\n {2}--scope "\$SCOPE"\n$/);
    const custom = azureCli(MIXED, 'Group');
    const json = JSON.parse(custom.slice(custom.indexOf('<<EOF\n') + 6, custom.indexOf('\nEOF')).replaceAll('\\$', '$'));
    assert.deepEqual(json.Actions, ['Microsoft.Web/sites/${x}/read', 'Microsoft.Web/sites/$x/read']);
    assert.deepEqual([json.DataActions.length, json.AssignableScopes], [1, ['$ROLE_SCOPE']]);
    assert.ok(custom.includes('\\${x}') && custom.includes('"$ROLE_SCOPE"'));
});
