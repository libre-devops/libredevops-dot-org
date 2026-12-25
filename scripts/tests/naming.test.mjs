// Tests for lib/naming.ts and the naming data it reads. Run with `npm test`.
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { checkName, constructPattern, fillName, fitsRule, lengthRange, literal, matchesFilter, nameRule, refusedCharacters, resolveName, tokenError, tokenPatterns, tokensOf, tokensUsed, uniqueNote, wrongTokens } = await import(
    join(ROOT, 'lib', 'naming.ts')
);
const { azurermData, azureAdData, azureDevOpsData, namingRegions, namingTokens } = await import(
    join(ROOT, 'components', 'azure-naming-data.ts')
);

const TOKENS = { infix: 'I', outfix: 'O', suffix: 'S', optional: 'P', numbering: 'N' };
const patterns = tokenPatterns(namingTokens);

const row = (asset) => azurermData.find((entry) => entry.asset === asset);
const ruleOf = (entry) => nameRule(entry.construct, entry.length, patterns);
const fits = (entry, name) => fitsRule(name, ruleOf(entry));
const PARTS = { infix: 'ldo', outfix: 'uks', suffix: 'prd', optional: '', number: 1, extra: {} };

test('a dashed construct takes an optional qualifier and number', () => {
    assert.equal(constructPattern('kv-${infix}-${outfix}-${suffix}-${numbering}', TOKENS), 'kv-I-O-S(?:-P)?(?:-N)?');
});

test('a construct with no dashes takes them without separators', () => {
    assert.equal(constructPattern('sa${infix}${outfix}${suffix}${numbering}', TOKENS), 'saIOS(?:P)?(?:N)?');
});

test('a bracketed part is optional and a token with no rule is free text', () => {
    assert.equal(constructPattern('datadisk[${numbering}]-${vm_name}', TOKENS), 'datadisk(?:(?:N)?)?-.+');
});

test('metacharacters in a literal are escaped', () => {
    assert.equal(literal('a.b(c)'), 'a\\.b\\(c\\)');
});

test('a length range is read, and anything else gives no bounds', () => {
    assert.deepEqual(lengthRange('3-24'), { min: 3, max: 24 });
    assert.equal(lengthRange('90'), null);
});

test('a token with values becomes an alternation', () => {
    assert.equal(patterns.suffix, '(?:poc|mvp|dev|tst|stg|uat|ppd|prd)');
});

test('every example follows its own entry', () => {
    for (const entry of [...azurermData, ...azureAdData, ...azureDevOpsData]) {
        assert.ok(fits(entry, entry.example), `${entry.asset}: ${entry.example} does not fit ${entry.construct}`);
    }
});

test('every Azure resource has a length range', () => {
    for (const entry of azurermData) {
        assert.notEqual(lengthRange(entry.length), null, `${entry.asset}: length ${entry.length}`);
    }
});

test('names that break the convention are refused', () => {
    const storage = row('Storage Account');
    const vault = row('Key Vault');
    assert.ok(fits(storage, 'saldouksprd001'));
    assert.ok(fits(storage, 'saldouksprdmgt001'));
    assert.ok(!fits(storage, 'stldouksprd01'));
    assert.ok(!fits(storage, 'SALDOUKSPRD001'));
    assert.ok(!fits(storage, 'saldouksprd001x'));
    assert.ok(!fits(storage, 'saldouksprdmgtxy001'));
    assert.ok(fits(vault, 'kv-ldo-uks-prd-001'));
    assert.ok(!fits(vault, 'kv-ldo-uks-prd-01'));
    assert.ok(!fits(vault, 'kv-ldo1-uks-prd-001'));
    assert.ok(!fits(vault, 'kv-ldo-uks-live-001'));
});

test('a hyphen before the number goes with the number', () => {
    assert.equal(constructPattern('${bp_name}-bpv-${numbering}', TOKENS), '.+-bpv(?:-N)?');
});

test('names at a limit pass, and names one over it do not', () => {
    assert.equal('kv-abcd-uks-prd-mgmt-001'.length, 24);
    assert.ok(fits(row('Key Vault'), 'kv-abcd-uks-prd-mgmt-001'));
    assert.ok(!fits(row('Key Vault (Managed HSM)'), 'kvh-abcd-uks-prd-mgmt-001'));
});

test('a purpose outside the list, two optional outfixes and hyphens in a flat name are refused', () => {
    assert.ok(fits(row('Virtual Machine (Linux)'), 'vm-web-ldo-uks-prd-001'));
    assert.ok(!fits(row('Virtual Machine (Linux)'), 'vm-xyz-ldo-uks-prd-001'));
    assert.ok(fits(row('Resource Group'), 'rg-ldo-uks-prd-mgt'));
    assert.ok(!fits(row('Resource Group'), 'rg-ldo-uks-prd-a-001'));
    assert.ok(!fits(row('Resource Group'), 'rg-ldo-uks-prd-mgt-sec-001'));
    assert.ok(!fits(row('Storage Account'), 'sa-ldo-uks-prd-001'));
    assert.ok(!fits(row('Compute Gallery'), 'gal-ldo-uks-prd-001'));
});

test('an identity takes a purpose, and does without one', () => {
    const identity = row('User Assigned Managed Identity');
    assert.ok(fits(identity, 'id-ldo-uks-prd-001'));
    assert.ok(fits(identity, 'id-sentinel-playbooks-ldo-uks-prd-001'));
    assert.ok(!fits(identity, 'id-sentinel-playbooks'));
    assert.equal(fillName(identity.construct, PARTS).name, 'id-ldo-uks-prd-001');
    assert.equal(fillName(identity.construct, { ...PARTS, extra: { purpose: 'ci' } }).name, 'id-ci-ldo-uks-prd-001');
});

test('a private DNS zone takes any zone the service asks for, and not a single word', () => {
    const zone = row('Private DNS Zone');
    for (const name of ['privatelink.blob.core.windows.net', 'privatelink.azurecr.io', 'corp.contoso.com']) assert.ok(fits(zone, name), name);
    assert.ok(!fits(zone, 'pdnsz-ldo-uks-prd-001'));
});

test('every region code fits its token, in a dashed name and a flat one', () => {
    for (const { code } of namingRegions) {
        assert.equal(tokenError('outfix', code, namingTokens.outfix), undefined, code);
        assert.ok(fits(row('Resource Group'), `rg-ldo-${code}-prd-001`), code);
        assert.ok(fits(row('Storage Account'), `saldo${code}prd001`), code);
    }
    assert.ok(!fits(row('Resource Group'), 'rg-ldo-eus22-prd-001'));
    assert.ok(!fits(row('Resource Group'), 'rg-ldo-uksouth-prd-001'));
});

test('the number and the optional outfix are left out cleanly', () => {
    const bare = { ...PARTS, number: null };
    assert.equal(fillName(row('Resource Group').construct, bare).name, 'rg-ldo-uks-prd');
    assert.equal(fillName(row('Storage Account').construct, bare).name, 'saldouksprd');
    assert.equal(fillName(row('Storage Account').construct, { ...PARTS, optional: 'mgt' }).name, 'saldouksprdmgt001');
    const disk = row('Disk (data)').construct;
    assert.equal(fillName(disk, { ...bare, extra: { vm_name: 'vm-web' } }).name, 'datadisk-vm-web');
    assert.equal(fillName(disk, { ...PARTS, extra: { vm_name: 'vm-web' } }).name, 'datadisk001-vm-web');
});

test('a name built from a parent takes the parent name from its own row', () => {
    const disk = row('Disk (OS)').construct;
    assert.deepEqual(resolveName(disk, { ...PARTS, extra: { vm_purpose: 'web' } }, azurermData), { name: 'osdisk-vm-web-ldo-uks-prd-001', missing: [] });
    assert.deepEqual(resolveName(disk, PARTS, azurermData).missing, ['vm_purpose']);
    assert.equal(resolveName(disk, { ...PARTS, extra: { vm_name: 'vm-old' } }, azurermData).name, 'osdisk-vm-old');
});

test('a field with no value is reported, not dropped', () => {
    assert.deepEqual(fillName('lock-${lock_name}', PARTS), { name: 'lock-{lock_name}', missing: ['lock_name'] });
});

test('the names built for every resource follow its own pattern', () => {
    const variants = [PARTS, { ...PARTS, optional: 'mgt' }, { ...PARTS, number: null }, { ...PARTS, infix: 'hw', outfix: 'eus2' }];
    for (const entry of azurermData.filter((r) => !r.retired)) {
        const extra = Object.fromEntries(tokensOf(entry.construct).map((t) => [t, 'orders']));
        delete extra.vm_name;
        extra.vm_purpose = 'web';
        extra.dns_zone_name = 'privatelink.vaultcore.azure.net';
        for (const parts of variants) {
            const { name, missing } = resolveName(entry.construct, { ...parts, extra }, azurermData);
            assert.deepEqual(missing, [], entry.asset);
            assert.match(name, new RegExp(ruleOf(entry).pattern), entry.asset);
        }
    }
});

test('a wrong value says what to use', () => {
    assert.match(tokenError('infix', 'platform', namingTokens.infix), /^"platform" does not fit\. Use 2 to 4/);
    assert.match(tokenError('vm_purpose', 'Web', namingTokens.vm_purpose), /Use one of app, dbs, web, dc, vm/);
    assert.equal(tokenError('infix', '', namingTokens.infix), undefined);
    assert.equal(tokenError('purpose', 'anything', undefined), undefined);
});

test('checks name the limit and the characters Azure refuses', () => {
    const vault = ruleOf(row('Key Vault'));
    assert.ok(checkName('kv-ldo-uks-prd-001', vault).every((c) => c.ok));
    assert.match(checkName('kv-ldo-uks-prd-toolong-001', vault).find((c) => !c.ok).text, /^26 characters\. The limit is 24/);
    assert.match(checkName('sbq-Stop VMs!', ruleOf(row('Service Bus Queue'))).find((c) => !c.ok).text, /a space or a symbol/);
    const strict = { hyphens: false, capitals: false, underscores: null, periods: true };
    assert.deepEqual(refusedCharacters('A-b_c.d', strict), ['hyphens', 'capital letters']);
    assert.deepEqual(refusedCharacters('A-b', undefined), []);
});

test('a free part that ends badly or holds brackets is refused', () => {
    const queue = ruleOf(row('Service Bus Queue'));
    const faults = (name) => checkName(name, queue).filter((c) => !c.ok).map((c) => c.text);
    for (const name of ['sbq-orders-', 'sbq-orders.', 'sbq-orders_', 'sbq--']) assert.match(faults(name).join(), /End it with a letter or a digit/, name);
    for (const name of ['sbq-a(b)', 'sbq-a\r\nb', 'sbq-caf\u00e9', 'sbq-<b>x</b>']) assert.match(faults(name).join(), /a space or a symbol/, JSON.stringify(name));
    assert.deepEqual(faults('sbq-orders.v2'), []);
});

test('a part that breaks its rule is caught in a flat name whose pattern still fits', () => {
    const storage = row('Storage Account');
    const wrong = (entry, parts) => wrongTokens(entry.construct, { ...PARTS, ...parts }, azurermData, namingTokens);
    assert.ok(fits(storage, 'saluksprd001'));
    assert.deepEqual(wrong(storage, { infix: 'l' }), ['infix']);
    assert.ok(fits(storage, 'saldouksprd001'));
    assert.deepEqual(wrong(storage, { infix: 'ldouk', outfix: 's' }), ['infix', 'outfix']);
    assert.deepEqual(wrong(storage, { optional: 'a' }), ['optional']);
    assert.deepEqual(wrong(storage, {}), []);
    assert.deepEqual(wrong(row('Service Bus Queue'), { infix: 'l' }), []);
});

test("the parent's parts are checked only while its name is left empty", () => {
    const disk = row('Disk (OS)').construct;
    assert.deepEqual(tokensUsed(disk, {}, azurermData), ['vm_purpose', 'infix', 'outfix', 'suffix', 'numbering']);
    assert.deepEqual(tokensUsed(disk, { vm_name: 'vm-old' }, azurermData), ['vm_name']);
    assert.deepEqual(wrongTokens(disk, { ...PARTS, infix: 'l', extra: { vm_name: 'vm-old' } }, azurermData, namingTokens), []);
});

test('a name that must be unique beyond its subscription says so', () => {
    assert.match(uniqueNote('global'), /unique across Azure/);
    assert.match(uniqueNote('global or per domain'), /App Service Environment/);
    assert.equal(uniqueNote('resource group'), undefined);
    assert.equal(uniqueNote(undefined), undefined);
});

test('no example would be refused by the generator', () => {
    for (const entry of azurermData) {
        assert.deepEqual(checkName(entry.example, ruleOf(entry)).filter((c) => !c.ok), [], entry.asset);
    }
});

test('a filter finds a resource by its words, prefix or azurerm type', () => {
    const found = (query) => azurermData.filter((r) => matchesFilter(r, query)).map((r) => r.asset);
    assert.deepEqual(found('azurerm_key_vault_managed'), ['Key Vault (Managed HSM)']);
    assert.ok(found('data disk').includes('Disk (data)'));
    assert.equal(found(' ').length, azurermData.length);
    assert.deepEqual(found('zzzz'), []);
});

test('entropy says whether the construct has a number', () => {
    for (const entry of azurermData) {
        assert.equal(entry.entropy, tokensOf(entry.construct).includes('numbering') ? 'numbering' : 'none', entry.asset);
    }
});

test('no two rows share a name', () => {
    const assets = azurermData.map((entry) => entry.asset);
    assert.deepEqual(assets.filter((asset, i) => assets.indexOf(asset) !== i), []);
});
