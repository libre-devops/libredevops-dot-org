import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { ReadError, checkCall, inputsOf, nearest, newestAllowed, readCalls, readTerraform, report, summary } from '../../lib/module-call-check.ts';
import { archiveOf, rootTerraform } from '../fetch-module-inputs.mjs';

const VARIABLES = `
variable "location" {
  description = "Azure region. More about it."
  type        = string
}
variable "tags" {
  type    = map(string)
  default = {}
}
variable "accounts" { # every kind of nesting
  description = <<-EOT
    Accounts to create, keyed
    by name.

    A second paragraph.
  EOT
  type = map(object({
    public_enabled = optional(bool, true)
    tier           = optional(string, "Standard")
    rules = optional(list(object({
      name     = string
      ports    = optional(set(string), [])
      priority = optional(number)
    })), [])
    identity = optional(object({ type = optional(string, "SystemAssigned") }), {})
    anything = optional(any)
  }))
  default = {}
}
variable "subnets" { type = list(object({ name = string })) }
`;
const inputs = { version: '5.2.0', versions: ['4.1.0', '5.0.0', '5.1.0', '5.2.0'], inputs: inputsOf(VARIABLES) };
const index = { read: '2026-12-25T00:00:00Z', modules: { 'azurerm/storage-account': '5.2.0', 'azurerm/rg': '5.1.1', 'azapi/data-collection': '5.0.0' } };

const call = (body, version = 'version = "~> 5.0"') => `module "m" {
  source = "libre-devops/storage-account/azurerm"
  ${version}
  location = "uksouth"
  subnets = []
${body}
}`;
const check = (src) => checkCall(readCalls(src)[0], index, inputs);
const titles = (src) => check(src).findings.map((f) => `${f.kind} ${f.line} ${f.title}`);

test('inputs: types, defaults and the first sentence', () => {
    const { location, tags, accounts, subnets } = inputs.inputs;
    assert.deepEqual(location, { type: 'string', description: 'Azure region.' });
    assert.deepEqual(tags, { type: { of: 'string', as: 'map' }, optional: true, default: '{}' });
    assert.equal(accounts.description, 'Accounts to create, keyed by name.');
    assert.deepEqual(accounts.type.of.object.public_enabled, { type: 'bool', optional: true, default: 'true' });
    assert.deepEqual(accounts.type.of.object.rules.type.of.object.name, { type: 'string' });
    assert.equal(accounts.type.of.object.rules.type.of.object.priority.default, 'null');
    assert.equal(subnets.optional, undefined);
});

test('a call that is right has no findings', () => assert.deepEqual(titles(call(`
  tags     = merge(module.tags.tags, { extra = "x" })
  for_each = toset(["a"])
  providers = { azurerm = azurerm.hub }
  accounts = {
    (local.name) = {
      public_enabled = false
      rules = [{ name = "a", ports = ["443"] }, { name : "b" }]
      identity = null
      anything = { whatever = 1 }
    }
    "quoted-name" = {}
  }`)), []));

test('an attribute the object does not have is ignored, with its line and the default used', () => {
    const { findings } = check(call(`  accounts = {
    a = {
      public_enable = false
    }
  }`));
    assert.equal(findings.length, 1);
    const [f] = findings;
    assert.deepEqual([f.kind, f.line, f.title], ['ignored', 8, 'Ignored: accounts["a"].public_enable']);
    assert.match(f.text, /Did you mean public_enabled\? It is not set here, so it is true\.$/);
});
test('it does not suggest a name that is set already', () => {
    const [f] = check(call('accounts = { a = { public_enable = false, public_enabled = false } }')).findings;
    assert.ok(!f.text.includes('Did you mean'), f.text);
});
test('attributes are found at every depth: lists, for, conditions, brackets', () => {
    assert.deepEqual(titles(call(`accounts = { a = { rules = [{ name = "a" }, { name = "b", port = ["1"] }] } }`)), ['ignored 6 Ignored: accounts["a"].rules[1].port']);
    assert.deepEqual(titles(call(`accounts = { for k, v in var.x : k => { teir = v } if v != "" }`)), ['ignored 6 Ignored: accounts[...].teir']);
    assert.deepEqual(titles(call(`accounts = var.on ? { a = { teir = "x" } } : {}`)), ['ignored 6 Ignored: accounts["a"].teir']);
    assert.deepEqual(titles(call(`accounts = ({ a = { teir = "x" } })`)), ['ignored 6 Ignored: accounts["a"].teir']);
});
test('a missing or unknown input is refused', () => {
    assert.deepEqual(titles(`module "m" {
  source  = "libre-devops/storage-account/azurerm"
  version = "5.2.0"
  locaton = "uksouth"
  subnets = [{}]
}`), ['refused 4 No such input: locaton', 'refused 5 Missing: subnets[0].name', 'refused 1 Missing: location']);
});
test('a list where a map is wanted, and the other way round, is refused', () => {
    assert.deepEqual(titles(call('accounts = [{ teir = "x" }]')), ['refused 6 Wrong type: accounts']);
    assert.deepEqual(titles(call('accounts = { a = { rules = { r = { name = "a" } }, identity = "SystemAssigned" } }')), ['refused 6 Wrong type: accounts["a"].rules', 'refused 6 Wrong type: accounts["a"].identity']);
    assert.match(check(call('accounts = [for a in var.a : { tier = a }]')).findings[0].text, /takes map\(object\) here, and the value is a list/);
    assert.deepEqual(titles(call('accounts = [{}]', 'version = "5.0.0"')).slice(1), ['newer 6 Wrong type for 5.2.0: accounts']);
});
test('a block in a call is refused', () => assert.deepEqual(titles(call('accounts {\n }')), ['refused 6 Written as a block: accounts']));
test('names that every object has in JavaScript are not inputs', () => {
    assert.deepEqual(titles(call('constructor = 1\naccounts = { a = { toString = 1 } }')), ['refused 6 No such input: constructor', 'ignored 7 Ignored: accounts["a"].toString']);
});
test('an expression is listed as not checked only where an attribute could be lost', () => {
    assert.deepEqual(titles(call('accounts = local.accounts\ntags = local.tags')), ['unread 6 Not checked: accounts']);
    assert.deepEqual(titles(call('accounts = { a = { (local.key) = 1, rules = concat([], var.r) } }')), ['unread 6 Not checked: accounts["a"]', 'unread 6 Not checked: accounts["a"].rules']);
});

test('versions', () => {
    assert.deepEqual(titles(call('', '')), ['version 1 No version']);
    assert.deepEqual(titles(call('', 'version = "~> 6.0"')), ['refused 3 No such version']);
    assert.deepEqual(titles(call('', 'version = "newest"')), ['refused 3 Not a version constraint']);
    assert.deepEqual(titles(call('', 'version = var.v')), ['version 3 Version not read']);
    const older = check(call('accounts = { a = { teir = "x" } }\nnope = 1', 'version = "~> 5.0.0"'));
    assert.equal(older.takes, '5.0.0');
    assert.deepEqual(older.findings.map((f) => f.kind), ['version', 'newer', 'newer']);
    assert.ok(older.findings.every((f) => !/drops it/.test(f.text)), 'nothing is claimed about a version that was not read');
});
test('version constraints pick what Terraform picks', () => {
    const all = ['1.0.0', '4.1.0', '5.0.0', '5.0.3', '5.10.0', '5.9.0', '6.0.0-beta1'];
    for (const [constraint, newest] of [['~> 5.0', '5.10.0'], ['~> 5.0.0', '5.0.3'], ['~> 5', '5.10.0'], ['5.9', '5.9.0'], ['= 5.0.0', '5.0.0'], ['>= 4.0.0, < 5.0.0', '4.1.0'],
        ['>= 5.0, != 5.10.0', '5.9.0'], ['> 5.10.0', undefined], ['>= 6.0.0-beta1', undefined], ['6.0.0-beta1', '6.0.0-beta1'], ['<= 1', '1.0.0'], ['~> 5.0.0-beta1', undefined], ['~>5.0', '5.10.0'], ['~> v5.0', '5.10.0'], ['>= 5.0 < 6', null], ['5.0.0,', null], ['latest', null], ['', null]]) {
        assert.equal(newestAllowed(constraint, all), newest, constraint);
    }
});

test('sources: the Registry, Git, and modules it does not know', () => {
    const of = (source) => { const [c] = readCalls(`module "m" { source = ${source} }`); return [c.module, c.ref]; };
    assert.deepEqual(of('"registry.terraform.io/libre-devops/rg/azurerm"'), ['azurerm/rg', null]);
    assert.deepEqual(of('"git::https://github.com/libre-devops/terraform-azapi-data-collection.git?ref=5.0.0"'), ['azapi/data-collection', '5.0.0']);
    assert.deepEqual(of('"git::ssh://git@github.com/libre-devops/terraform-azurerm-storage-account.git?depth=1&ref=v5.1.0"'), ['azurerm/storage-account', 'v5.1.0']);
    assert.deepEqual(of('"github.com/libre-devops/terraform-azurerm-rg"'), ['azurerm/rg', null]);
    assert.deepEqual(of('"./modules/rg"'), [null, null]);
    assert.deepEqual(of('"Azure/avm-res-storage-storageaccount/azurerm"'), [null, null]);
    assert.deepEqual(of('local.source'), [null, null]);

    const unknown = checkCall(readCalls('module "m" { source = "libre-devops/storage-acount/azurerm" }')[0], index);
    assert.equal(unknown.findings[0].title, 'No such module');
    assert.match(unknown.findings[0].text, /Did you mean libre-devops\/storage-account\/azurerm\?/);
    const git = check('module "m" {\n source = "git::https://github.com/libre-devops/terraform-azurerm-storage-account.git?ref=v5.1.0"\n location = ""\n subnets = []\n}');
    assert.equal(git.takes, '5.1.0');
    assert.equal(of('"git::https://notgithub.com/libre-devops/terraform-azurerm-rg.git"')[0], null);
    assert.equal(of('"git@github.com:libre-devops/terraform-azurerm-rg.git"')[0], 'azurerm/rg');
});
test('a version beside a Git source is refused', () => {
    const found = check('module "m" {\n source = "git::https://github.com/libre-devops/terraform-azurerm-storage-account.git?ref=5.2.0"\n version = "5.2.0"\n location = ""\n subnets = []\n}').findings;
    assert.deepEqual(found.map((f) => `${f.kind} ${f.line} ${f.title}`), ['refused 3 Version with a Git source']);
});
test('a password or a signed query in a source is not printed', () => {
    for (const s of ['git::https://user:s3cret@example.com/x.git', 'https://example.com/m.zip?sig=s3cret', 'git::https://s3cret@github.com/libre-devops/terraform-azurerm-nope.git?ref=1.0.0']) {
        const { findings } = checkCall(readCalls(`module "m" { source = "${s}" }`)[0], index);
        assert.ok(findings.length === 1 && !findings[0].text.includes('s3cret'), findings[0].text);
    }
});

test('it reads what real files hold', () => {
    const src = `# module "commented" {
/* module "also" {
*/ // }
locals {
  json = <<-EOT
    module "in a heredoc" { "\${jsonencode({ a = "}" })}" {{{
  EOT
  text = "a \\" b \${ var.x["k"] == "}" ? "{" : "\${local.y}" } $\${not} {"
  id   = provider::azurerm::parse_resource_id(var.id).name
  sum  = (1 +
    2) * -3
  odd  = { if = 1, "for" = 2, 3 = x.if }
  list = [for s in(var.a != null ? var.a : []) : { for k, v in s : k => v... if v != null }]
}
resource "x" "y" {
  dynamic "rule" {
    for_each = var.rules
    content { name = rule.value.name }
  }
}\r
module "real" { source = "./x" }
`;
    const calls = readCalls(src);
    assert.deepEqual(calls.map((c) => [c.name, c.line]), [['real', 21]]);
    assert.equal(src.slice(calls[0].start, calls[0].end), 'module');
});
test('what it cannot read is named with its line', () => {
    const line = (src) => { try { readTerraform(src); } catch (e) { assert.ok(e instanceof ReadError, String(e)); return `${e.line} ${e.message}`; } return 'read'; };
    assert.equal(line('a = 1\nb = "x\nc = 2'), '2 a string is not closed');
    assert.equal(line('module "m" {\n  a = {\n  b = 1\n}'), '1 the "{" is not closed');
    assert.equal(line('a = <<EOT\nx'), '1 the text that starts with <<EOT is not closed');
    assert.equal(line('/* a'), '1 a comment is not closed');
    assert.equal(line('a = { b = 1 c = 2 }'), '1 a comma or a new line is expected, and there is =');
    assert.equal(line('module "m" {\n a =\n}'), '2 a value is expected, and the line ends');
    assert.equal(line(`a = ${'['.repeat(100_000)}`), '1 the values are nested too deep to read');
    const deep = '1 the values are nested too deep to read';
    assert.equal(line(`a = ${'"${'.repeat(100_000)}`), deep);
    assert.equal(line(`a = ${'x ? y : '.repeat(100_000)}z`), deep);
    assert.equal(line('```hcl'), '1 an argument or a block is expected, and there is `');
});

test('nearest name', () => {
    const names = ['name', 'public_network_access_enabled', 'min_tls_version', 'tags'];
    assert.equal(nearest('min_tls_verison', names), 'min_tls_version');
    assert.equal(nearest('public_network_access', names), 'public_network_access_enabled');
    assert.equal(nearest('zone', names), undefined);
});

test('the report holds no values from the text', () => {
    const results = [check(call('accounts = { a = { public_enable = "s3cret" } }'))];
    assert.equal(summary(results), '1 of 1 call checked: 1 ignored.');
    const text = report(results);
    assert.match(text, /### module "m" \(line 1\)/);
    assert.match(text, /- Line 6\. `Ignored: accounts\["a"\]\.public_enable`/);
    assert.ok(!text.includes('s3cret') && !text.includes('uksouth'));
});

test('the inputs come from the commit terraform init downloads, and not from the tag', () => {
    assert.equal(archiveOf('git::https://github.com/libre-devops/terraform-azurerm-rg?ref=0123abc'), 'https://codeload.github.com/libre-devops/terraform-azurerm-rg/tar.gz/0123abc');
    assert.throws(() => archiveOf(null), /gave no commit/);
});
test('the archive reader takes only the .tf files at the top', () => {
    const file = (name, body, type = '0') => {
        const head = Buffer.alloc(512);
        head.write(name, 0); head.write(body.length.toString(8).padStart(11, '0'), 124); head.write(type, 156);
        return Buffer.concat([head, Buffer.from(body), Buffer.alloc((512 - (body.length % 512)) % 512)]);
    };
    const tar = Buffer.concat([file('pax_global_header', '52 comment=x', 'g'), file('m-1/', '', '5'), file('m-1/variables.tf', 'A'), file('m-1/README.md', 'B'), file('m-1/examples/a/main.tf', 'C'), file('m-1/main.tf', 'D'), Buffer.alloc(1024)]);
    assert.deepEqual(rootTerraform(gzipSync(tar)), ['A', 'D']);
});

test('the committed data is whole', () => {
    const dir = new URL('../../public/data/module-inputs/', import.meta.url);
    const listed = JSON.parse(readFileSync(new URL('index.json', dir)));
    const keys = Object.keys(listed.modules);
    assert.ok(keys.length > 150, `${keys.length} modules`);
    for (const key of keys) {
        const file = new URL(`${key}.json`, dir);
        assert.ok(existsSync(file), key);
        const data = JSON.parse(readFileSync(file));
        assert.equal(data.version, listed.modules[key], key);
        assert.equal(newestAllowed('>= 0', data.versions), data.version, key);
    }
    const files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.json') && f !== 'index.json');
    assert.equal(files.length, keys.length, 'a file no module needs');
    const { inputs: storage } = JSON.parse(readFileSync(new URL('azurerm/storage-account.json', dir)));
    assert.equal(storage.storage_accounts.type.of.object.public_network_access_enabled.default, 'true');
    assert.equal(storage.location.optional, undefined);
});
