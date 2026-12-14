// Tests for components/azure-naming-patterns.ts and the naming data it reads. Run with `npm test`.
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { constructPattern, lengthRange, literal, nameRule, tokenPatterns } = await import(
    join(ROOT, 'components', 'azure-naming-patterns.ts')
);
const { azurermData, azureAdData, azureDevOpsData, namingTokens } = await import(
    join(ROOT, 'components', 'azure-naming-data.ts')
);

const TOKENS = { infix: 'I', outfix: 'O', suffix: 'S', optional: 'P', numbering: 'N' };
const patterns = tokenPatterns(namingTokens);

function fits(entry, name) {
    const rule = nameRule(entry.construct, entry.length, patterns);
    const inRange = rule.min_length === null || (name.length >= rule.min_length && name.length <= rule.max_length);
    return inRange && new RegExp(rule.pattern).test(name);
}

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
    const storage = azurermData.find((entry) => entry.asset === 'Storage Account');
    const vault = azurermData.find((entry) => entry.asset === 'Key Vault');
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
