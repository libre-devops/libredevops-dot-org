import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EXAMPLE, UNSAID, check, fileHeader, report, splitFiles, summary } from '../../lib/azurerm-upgrade-check.ts';
import { buildFile, corrected, guideStatements, refused, subjects } from '../fetch-azurerm-upgrade.mjs';

const data = JSON.parse(readFileSync(new URL('../../public/data/azurerm-upgrade.json', import.meta.url)));
const modules = { 'azurerm/keyvault': '5.2.0', 'azurerm/tags': '4.0.3', 'azurerm/key-vault-secrets': '2.0.5', 'azapi/data-collection': '5.0.0' };
const run = (src) => check(src, data, modules);
/** "stops 3 Removed: queue_properties", for every finding of the kinds asked for. */
const lines = (src, kinds = 'stops default check skipped') => run(src).findings.filter((f) => kinds.includes(f.kind)).map((f) => `${f.kind} ${f.line} ${f.title}`);

// The lines below were compared with `terraform validate` (1.17.3) of the same code on azurerm 5.0.0.

test('a removed resource, with what replaces it, and one the guide names that the last 4.x no longer had', () => {
    const [plan, data, anchors] = run('resource "azurerm_app_service_plan" "a" {}\ndata "azurerm_app_service" "b" {}\nresource "azurerm_spatial_anchors_account" "c" {}').findings;
    assert.match(plan.text[0], /superseded by `azurerm_service_plan`/);
    assert.equal(plan.address, 'azurerm_app_service_plan.a');
    assert.equal(data.address, 'data.azurerm_app_service.b');
    assert.equal(anchors.title, 'Removed: azurerm_spatial_anchors_account');
});

test('removed arguments: at the top, in a block, in a dynamic block, in a list of objects', () => {
    assert.deepEqual(lines(`resource "azurerm_linux_virtual_machine_scale_set" "a" {
  dynamic "data_disk" {
    for_each = var.disks
    content {
      ultra_ssd_disk_iops_read_write = data_disk.value.iops
    }
  }
  network_interface {
    enable_ip_forwarding = true
  }
}
resource "azurerm_virtual_network" "b" {
  subnet = [{
    service_endpoints = ["Microsoft.Storage"]
  }]
}
resource "azurerm_subnet" "c" {
  service_endpoints = null
}`), [
        'stops 5 Removed: data_disk.ultra_ssd_disk_iops_read_write',
        'stops 9 Removed: network_interface.enable_ip_forwarding',
        'stops 14 Removed: subnet.service_endpoints',
        'stops 18 Removed: service_endpoints',
    ]);
});

test('a removed block is one finding, with what happened to the arguments it sets', () => {
    const [f, ...rest] = run('resource "azurerm_cdn_frontdoor_rule" "a" {\n  actions {\n    url_rewrite_action {\n      destination = "/x"\n    }\n  }\n}').findings;
    assert.equal(rest.length, 0);
    assert.equal(f.title, 'Removed: actions.url_rewrite_action');
    assert.equal(f.text.length, 2);
    assert.match(f.text[1], /`url_rewrite_action.destination`/);
});

test('a removed argument the guide leaves out is still shown', () => {
    const f = run('provider "azurerm" {\n  features {\n    virtual_machine {\n      graceful_shutdown = false\n    }\n  }\n}').findings;
    assert.deepEqual(f.find((x) => x.kind === 'stops').text, [UNSAID]);
});

test('where the guide names no replacement, the deprecation message of 4.x is shown', () => {
    const texts = (type, line) => run(`resource "${type}" "a" {\n  ${line}\n  rbac_authorization_enabled = true\n  user_assigned_identity_id = "x"\n}`).findings[0].text;
    assert.match(texts('azurerm_federated_identity_credential', 'resource_group_name = "rg"')[0], /no longer used/);
    assert.match(texts('azurerm_key_vault', 'contact {}')[1], /`azurerm_key_vault_certificate_contacts` resource instead/);
    assert.equal(texts('azurerm_key_vault', 'enable_rbac_authorization = true').length, 1);
});

test('the names the guide gets wrong are the ones the 5.0.0 schema has', () => {
    const text = JSON.stringify(run('resource "azurerm_cdn_frontdoor_rule" "a" {\n  actions {\n    url_rewrite_action {\n      destination = "/x"\n    }\n  }\n}\nresource "azurerm_redis_enterprise_database" "b" {}').findings);
    assert.match(text, /`url_rewrite\.destination_path`/);
    assert.match(text, /`default_database` block of `azurerm_managed_redis`/);
    assert.equal(corrected('a b', [['b', 'c']]), 'a c');
    assert.throws(() => corrected('a', [['b', 'c']]), /Take it out/);
});

test('a rename that turns a yes into a no says which value to write', () => {
    const warning = (value) => run(`resource "azurerm_application_insights" "a" {\n  disable_ip_masking = ${value}\n}`).findings[0].warning;
    assert.match(warning('true'), /Write `ip_masking_enabled = false`/);
    assert.match(warning('false'), /Write `ip_masking_enabled = true`/);
    assert.match(warning('var.x'), /Negate the value for `ip_masking_enabled`/);
    assert.equal(run('resource "azurerm_virtual_network_gateway" "a" {\n  enable_bgp = true\n}').findings[0].warning, undefined);
});

test('required arguments: missing, null, in a nested block, and once when an old name is set', () => {
    const vault = (line) => lines(`resource "azurerm_key_vault" "a" {\n  name = "kv"\n${line}\n}`);
    assert.deepEqual(vault(''), ['stops 1 Now required: rbac_authorization_enabled']);
    assert.deepEqual(vault('  rbac_authorization_enabled = null'), ['stops 1 Now required: rbac_authorization_enabled']);
    assert.deepEqual(vault('  rbac_authorization_enabled = true'), []);
    assert.deepEqual(vault('  enable_rbac_authorization = true'), ['stops 3 Removed: enable_rbac_authorization']);
    assert.deepEqual(lines('resource "azurerm_hdinsight_spark_cluster" "a" {\n  tls_min_version = "1.2"\n  storage_account_gen2 {\n    storage_resource_id = "x"\n    managed_identity_resource_id = "y"\n  }\n}'),
        ['stops 4 Removed: storage_account_gen2.storage_resource_id', 'stops 5 Removed: storage_account_gen2.managed_identity_resource_id']);
    assert.match(run('resource "azurerm_key_vault" "a" {\n  enable_rbac_authorization = true\n}').findings[0].text.at(-1), /is required/);
    assert.deepEqual(lines('resource "azurerm_container_registry" "a" {\n  encryption {}\n  dynamic "georeplications" {\n    for_each = []\n    content {\n      location = "x"\n    }\n  }\n}'),
        ['stops 5 Now required: georeplications.global_endpoint_routing_enabled']);
});

test('a default that changes is listed only where the code leaves the argument out', () => {
    const account = (line) => lines(`resource "azurerm_storage_account" "a" {\n${line}\n}`);
    assert.deepEqual(account(''), ['default 1 Default changes: allow_nested_items_to_be_public']);
    assert.deepEqual(account('allow_nested_items_to_be_public = var.public'), []);
    // The default of an argument in a block that is not there does not apply.
    assert.deepEqual(lines('resource "azurerm_mssql_managed_database" "a" {}'), []);
    assert.equal(lines('resource "azurerm_mssql_managed_database" "a" {\n  long_term_retention_policy {}\n}').length, 3);
});

test('refused values: a written value is judged, any other is for the reader', () => {
    const tls = (value) => lines(`resource "azurerm_redis_cache" "a" {\n  minimum_tls_version = ${value}\n}`);
    assert.deepEqual(tls('"1.0"'), ['stops 2 Value refused: minimum_tls_version']);
    assert.deepEqual(tls('"1.2"'), []);
    assert.deepEqual(tls('null'), []);
    assert.deepEqual(tls('var.tls'), ['check 2 Check: minimum_tls_version']);
});

test('provider block', () => {
    assert.deepEqual(lines('provider "azurerm" {\n  skip_provider_registration = true\n  features {\n    virtual_machine {\n      graceful_shutdown = false\n    }\n  }\n}'), [
        'default 1 Default changes: resource_provider_registrations',
        'stops 2 Removed: skip_provider_registration',
        'default 3 Default changes: features.enhanced_validation',
        'stops 5 Removed: features.virtual_machine.graceful_shutdown',
    ]);
    assert.deepEqual(lines('provider "azurerm" {\n  resource_provider_registrations = "none"\n  features {\n    enhanced_validation {}\n  }\n}'), []);
    assert.deepEqual(lines('provider "aws" {\n  skip_provider_registration = true\n}'), []);
});

test('expressions and ignore_changes that name a removed attribute', () => {
    assert.deepEqual(lines(`locals {
  # azurerm_storage_container.x.resource_manager_id
  a = "azurerm_storage_container.x.resource_manager_id"
  b = "id-\${azurerm_storage_container.x["a"].resource_manager_id}-{"
  c = <<-EOT
    { queue_properties {
    \${azurerm_storage_container.x.resource_manager_id}
  EOT
  d = azurerm_storage_account.x[var.m["k"]].static_website[0].index_document
  e = data.azurerm_key_vault.x.enable_rbac_authorization
  f = azurerm_linux_virtual_machine.x.vm_agent_platform_updates_enabled
  g = azurerm_storage_container.x.id
}
resource "azurerm_storage_account" "x" {
  allow_nested_items_to_be_public = false
  lifecycle {
    ignore_changes = [tags, customer_managed_key[0].managed_hsm_key_id]
  }
}`), [
        'stops 4 Removed: resource_manager_id',
        'stops 7 Removed: resource_manager_id',
        'stops 9 Removed: static_website',
        'stops 10 Removed: enable_rbac_authorization',
        'stops 17 Removed: customer_managed_key.managed_hsm_key_id',
    ]);
});

test('comments, strings and heredocs that hold braces or old names set nothing', () => {
    assert.deepEqual(lines(`/* resource "azurerm_app_service_plan" "a" { */
resource "azurerm_subnet" "a" { # }
  // service_endpoints = []
  name = "} service_endpoints = {"
  description = <<EOT
service_endpoints = ["x"]
}
EOT
}`), []);
});

test('module calls: the version decides, and a module with no 5.x release is not called wrong', () => {
    const call = (source, version = '') => lines(`module "m" {\n  source = "${source}"\n  ${version}\n}`);
    const vault = 'libre-devops/keyvault/azurerm';
    for (const v of ['4.1.0', '= 4.1.0', '~> 4.0', '~> 4.1.0', '>= 4.0, < 5.0']) assert.deepEqual(call(vault, `version = "${v}"`), ['stops 1 Module for azurerm 4: keyvault'], v);
    for (const v of ['5.2.0', '~> 5.0', '>= 4.0', '>= 4.0, < 6.0']) assert.deepEqual(call(vault, `version = "${v}"`), [], v);
    assert.deepEqual(call('git::https://github.com/libre-devops/terraform-azurerm-keyvault.git?ref=4.0.1'), ['stops 1 Module for azurerm 4: keyvault']);
    for (const v of ['', 'version = var.v', 'version = "main"']) assert.deepEqual(call(vault, v), ['skipped 1 Module version not read'], v);
    assert.deepEqual(call('libre-devops/tags/azurerm', 'version = "~> 4.0"'), ['skipped 1 Module not checked']);
    assert.deepEqual(call(vault, 'version = "~> 2.0"'), ['skipped 1 Module not checked']);
    assert.deepEqual(call('Azure/naming/azurerm', 'version = "0.4.0"'), ['skipped 1 Module not checked']);
    assert.equal(summary(run(`module "m" {\n  source = "${vault}"\n  version = "~> 5.0"\n}`)), 'Nothing found that stops on azurerm 5.0. 1 block read.');
    assert.match(run('module "m" { source = "./modules/x" }').findings[0].text[0], /Add the files of the module/);
});

test('files: the line in each file and in the whole text, and one that cannot be read does not stop the rest', () => {
    const src = `${fileHeader('a.tf')}\nresource "azurerm_subnet" "a" {\n  name = "x\n}\n${fileHeader('b.tf')}\n\nresource "azurerm_subnet" "b" {\n  service_endpoints = []\n}`;
    const [bad, good] = run(src).findings;
    assert.deepEqual([bad.kind, bad.title, bad.file, bad.line, bad.at], ['skipped', 'File not read', 'a.tf', 2, 3]);
    assert.deepEqual([good.title, good.file, good.line, good.at], ['Removed: service_endpoints', 'b.tf', 3, 8]);
    assert.equal(src.split('\n')[good.at - 1], '  service_endpoints = []');
    assert.deepEqual(splitFiles('a = 1').map((f) => [f.name, f.from]), [['', 1]]);
    assert.deepEqual(splitFiles('==> a.tf <==\r\nx = 1').map((f) => f.name), ['a.tf']);
});

test('names from the paste cannot break out of the report, or reach a built-in property', () => {
    const text = report(run(`${fileHeader('a`b.tf')}\nresource "azurerm_subnet" "x\`<img src=x>\\n# y" {\n  service_endpoints = []\n}`));
    const row = text.split('\n').find((l) => l.startsWith('- '));
    assert.match(row, /^- ab\.tf:2, `azurerm_subnet\.x <img src=x> # y`: \*\*Removed/);
    assert.equal(text.split('\n').filter((l) => l.startsWith('#')).length, 2);
    assert.deepEqual(lines('resource "azurerm_subnet" "a" {\n  constructor = 1\n  __proto__ = 1\n}\nresource "azurerm_constructor" "b" {}\nlocals { a = azurerm_subnet.a.constructor }'), []);
});

test('a very large paste and a very long reference are answered', () => {
    assert.equal(run('resource "azurerm_subnet" "a" {\n  service_endpoints = []\n}\n'.repeat(150_000)).findings.length, 150_000);
    assert.deepEqual(lines(`a = azurerm_subnet.b${'.x'.repeat(100_000)}`), []);
    assert.deepEqual(lines(`a = azurerm_subnet.b${'['.repeat(100_000)}`), ['skipped 1 File not read']);
});

test('the example has one of each, and the summary counts it', () => {
    const result = run(EXAMPLE);
    assert.deepEqual(result.findings.map((f) => `${f.kind} ${f.file} ${f.title}`), [
        'stops main.tf Removed: local_authentication_disabled',
        'stops main.tf Now required: node_provisioning_profile',
        'default main.tf Default changes: oidc_issuer_enabled',
        'stops main.tf Removed: azurerm_app_service_plan',
        'stops modules.tf Module for azurerm 4: keyvault',
    ]);
    assert.ok(result.findings[0].warning);
    assert.equal(summary(result), '4 changes stop this code on azurerm 5.0. 1 default changes. 4 blocks read.');
    assert.equal(summary(run('resource "azurerm_subnet" "a" {\n  name = "x\n}')), 'No azurerm code was checked.');
    assert.equal(summary(run('resource "azurerm_subnet" "a" {}')), 'Nothing found that stops on azurerm 5.0. 1 block read.');
});

test('the guide: what a sentence is about, and the values it refuses', () => {
    assert.deepEqual(subjects("The `storage_account` block's `storage_resource_id` property has been renamed to `storage_account_id` to align."), ['storage_account.storage_resource_id']);
    assert.deepEqual(subjects('The deprecated `regional_endpoint_enabled` property in the `georeplications` block has been removed in favour of the `x` property.'), ['georeplications.regional_endpoint_enabled']);
    assert.deepEqual(subjects('The `a.b`, `a.c` and `a.d` properties now default to `PT0S`.'), ['a.b', 'a.c', 'a.d']);
    assert.deepEqual(subjects('The deprecated `Essential` value for the `sku` property has been removed.'), ['sku']);
    assert.deepEqual(refused('The `x` property no longer accepts `None` or `TLS10` as a value.'), ['None', 'TLS10']);
    assert.deepEqual(refused('Valid values for `t` have changed from `a`, `b`, and `c` to `A`, `B`, and `C`.'), ['a', 'b', 'c']);
    assert.equal(refused('The `x` property now defaults to `V2`.'), undefined);
    const said = guideStatements('## Breaking Changes in Resources\n\n### `azurerm_a`\n\nThe first.\n---\nThe second.\n\n### `azurerm_b`\n\n* Third.\n');
    assert.deepEqual(said.resource.changed, { azurerm_a: ['The first.', 'The second.'], azurerm_b: ['Third.'] });
});

test('the data: built from two schemas and a guide', () => {
    const block = (attributes, block_types) => ({ block: { attributes, block_types } });
    const bool = { type: 'bool', optional: true };
    const from = { provider: block({}), data_source_schemas: {}, resource_schemas: {
        azurerm_a: block({ enable_x: bool, disable_y: bool, quiet: bool, seen: bool, n: { type: ['list', ['object', { old: 'string' }]], optional: true } }, { b: block({ c: bool }) }),
        azurerm_gone: block({}),
    } };
    const to = { provider: block({}), data_source_schemas: {}, resource_schemas: {
        azurerm_a: block({ x_enabled: bool, y_enabled: bool, seen: { type: 'bool', computed: true }, must: { type: 'string', required: true }, n: { type: ['list', ['object', {}]], optional: true } }, { fresh: { min_items: 0, ...block({ z: { type: 'bool', required: true } }) } }),
    } };
    const guide = '## Removed Resources\n\n### `azurerm_gone`\n\n* Gone.\n\n## Breaking Changes in Resources\n\n### `azurerm_a`\n\n* The `enable_x` property has been removed in favour of the `x_enabled` property.\n* The `disable_y` property has been removed in favour of the `y_enabled` property.\n* The `nonsense` property has been removed.\n';
    const { file, loose } = buildFile(from, to, guide, { from: '4', to: '5', guide: '5' }, 'today');
    assert.equal(file.resource.azurerm_gone.gone, 'Gone.');
    const a = file.resource.azurerm_a;
    assert.deepEqual(Object.keys(a.removed), ['enable_x', 'disable_y', 'quiet', 'seen', 'n.old', 'b']);
    assert.deepEqual(a.inverted, { disable_y: 'y_enabled' });
    assert.deepEqual(a.required, { must: '' }, 'an argument in a block that is new is not missing from old code');
    assert.deepEqual(a.readable, ['seen']);
    assert.deepEqual(loose.removedUnsaid, ['resource azurerm_a.quiet', 'resource azurerm_a.seen', 'resource azurerm_a.n.old', 'resource azurerm_a.b']);
    assert.deepEqual(loose.requiredUnsaid, ['resource azurerm_a.must']);
    assert.equal(loose.unplaced.length, 1);
});

test('the committed data is whole', () => {
    const all = [...Object.values(data.resource), ...Object.values(data.data), data.provider];
    const gone = (kind) => Object.values(data[kind]).filter((c) => c.gone !== undefined).length;
    // 38 and 6 by the schemas, and one of each that the guide lists and 4.81.0 no longer had.
    assert.deepEqual([data.from, data.to, gone('resource'), gone('data')], ['4.81.0', '5.0.0', 39, 7]);
    const removed = all.flatMap((c) => Object.values(c.removed ?? {}));
    assert.equal(removed.filter((texts) => !texts.length).length, 1, 'removed arguments with nothing said about them');
    assert.deepEqual(Object.entries(data.resource).flatMap(([n, c]) => Object.keys(c.inverted ?? {}).map((p) => `${n}.${p}`)), [
        'azurerm_application_insights.daily_data_cap_notifications_disabled', 'azurerm_application_insights.disable_ip_masking',
        'azurerm_application_insights.local_authentication_disabled', 'azurerm_cosmosdb_account.local_authentication_disabled',
        'azurerm_linux_virtual_machine_scale_set.automatic_os_upgrade_policy.disable_automatic_rollback',
        'azurerm_log_analytics_workspace.local_authentication_disabled',
        'azurerm_windows_virtual_machine_scale_set.automatic_os_upgrade_policy.disable_automatic_rollback',
    ]);
});
