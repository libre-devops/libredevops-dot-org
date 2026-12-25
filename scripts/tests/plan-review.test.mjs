// Tests for lib/plan-review.ts: what a plan is read as, what is refused, and what never gets out.
// The three plans are the output of terraform show -json from Terraform 1.17.3 on terraform_data, with
// made-up values. SECRETS is whole. LOSSES and ERRORED are without the parts the reader drops.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    counts, EXAMPLE, MAX_ROWS, MAX_SHOWN, NOT_SET, readPlan, readPlanFile, review, SENSITIVE, summary, tagKeys, UNKNOWN,
} from '../../lib/plan-review.ts';

const SECRETS = '{"format_version":"1.2","terraform_version":"1.17.3","variables":{"old_token":{"value":"made-up-before"},"step":{"value":"2"},"token":{"value":"made-up-after"}},"planned_values":{"outputs":{"size":{"sensitive":false,"type":"string","value":"large"},"token":{"sensitive":true,"type":"string","value":"made-up-after"}},"root_module":{"resources":[{"address":"terraform_data.after","mode":"managed","type":"terraform_data","name":"after","provider_name":"terraform.io/builtin/terraform","schema_version":0,"values":{"id":"b22c3311-fed1-7f9c-6bbb-be4b2465d7dd","input":"x","output":"x","store":null,"triggers_replace":null},"sensitive_values":{}},{"address":"terraform_data.app","mode":"managed","type":"terraform_data","name":"app","provider_name":"terraform.io/builtin/terraform","schema_version":0,"values":{"id":"eb89c627-e1b1-a119-f62f-34ef682899d2","input":{"size":"large","token":"made-up-after"},"store":null,"triggers_replace":null},"sensitive_values":{"input":{"token":true},"output":{}}},{"address":"terraform_data.brought","mode":"managed","type":"terraform_data","name":"brought","provider_name":"terraform.io/builtin/terraform","schema_version":0,"values":{"id":"brought-in","input":null,"output":null,"store":null,"triggers_replace":null},"sensitive_values":{}},{"address":"terraform_data.label","mode":"managed","type":"terraform_data","name":"label","provider_name":"terraform.io/builtin/terraform","schema_version":0,"values":{"id":"e55c6ad0-509d-ff24-2c38-916b907d68f7","input":"same words","output":"same words","store":null,"triggers_replace":null},"sensitive_values":{"input":true}}]}},"resource_changes":[{"address":"terraform_data.after","previous_address":"terraform_data.before","mode":"managed","type":"terraform_data","name":"after","provider_name":"terraform.io/builtin/terraform","change":{"actions":["no-op"],"before":{"id":"b22c3311-fed1-7f9c-6bbb-be4b2465d7dd","input":"x","output":"x","store":null,"triggers_replace":null},"after":{"id":"b22c3311-fed1-7f9c-6bbb-be4b2465d7dd","input":"x","output":"x","store":null,"triggers_replace":null},"after_unknown":{},"before_sensitive":{},"after_sensitive":{}}},{"address":"terraform_data.app","mode":"managed","type":"terraform_data","name":"app","provider_name":"terraform.io/builtin/terraform","change":{"actions":["update"],"before":{"id":"eb89c627-e1b1-a119-f62f-34ef682899d2","input":{"size":"small","token":"made-up-before"},"output":{"size":"small","token":"made-up-before"},"store":null,"triggers_replace":null},"after":{"id":"eb89c627-e1b1-a119-f62f-34ef682899d2","input":{"size":"large","token":"made-up-after"},"store":null,"triggers_replace":null},"after_unknown":{"input":{},"output":true},"before_sensitive":{"input":{"token":true},"output":{}},"after_sensitive":{"input":{"token":true},"output":{}}}},{"address":"terraform_data.brought","mode":"managed","type":"terraform_data","name":"brought","provider_name":"terraform.io/builtin/terraform","change":{"actions":["no-op"],"before":{"id":"brought-in","input":null,"output":null,"store":null,"triggers_replace":null},"after":{"id":"brought-in","input":null,"output":null,"store":null,"triggers_replace":null},"after_unknown":{},"before_sensitive":{},"after_sensitive":{},"importing":{"id":"brought-in"}}},{"address":"terraform_data.label","mode":"managed","type":"terraform_data","name":"label","provider_name":"terraform.io/builtin/terraform","change":{"actions":["update"],"before":{"id":"e55c6ad0-509d-ff24-2c38-916b907d68f7","input":"same words","output":"same words","store":null,"triggers_replace":null},"after":{"id":"e55c6ad0-509d-ff24-2c38-916b907d68f7","input":"same words","output":"same words","store":null,"triggers_replace":null},"after_unknown":{},"before_sensitive":{},"after_sensitive":{"input":true}}}],"output_changes":{"size":{"actions":["update"],"before":"small","after":"large","after_unknown":false,"before_sensitive":false,"after_sensitive":false},"token":{"actions":["update"],"before":"made-up-before","after":"made-up-after","after_unknown":false,"before_sensitive":true,"after_sensitive":true}},"prior_state":{"format_version":"1.0","terraform_version":"1.17.3","values":{"outputs":{"size":{"sensitive":false,"value":"large","type":"string"},"token":{"sensitive":true,"value":"made-up-after","type":"string"}},"root_module":{"resources":[{"address":"terraform_data.after","mode":"managed","type":"terraform_data","name":"after","provider_name":"terraform.io/builtin/terraform","schema_version":0,"values":{"id":"b22c3311-fed1-7f9c-6bbb-be4b2465d7dd","input":"x","output":"x","store":null,"triggers_replace":null},"sensitive_values":{}},{"address":"terraform_data.app","mode":"managed","type":"terraform_data","name":"app","provider_name":"terraform.io/builtin/terraform","schema_version":0,"values":{"id":"eb89c627-e1b1-a119-f62f-34ef682899d2","input":{"size":"small","token":"made-up-before"},"output":{"size":"small","token":"made-up-before"},"store":null,"triggers_replace":null},"sensitive_values":{"input":{"token":true},"output":{}}},{"address":"terraform_data.brought","mode":"managed","type":"terraform_data","name":"brought","provider_name":"terraform.io/builtin/terraform","schema_version":0,"values":{"id":"brought-in","input":null,"output":null,"store":null,"triggers_replace":null},"sensitive_values":{}},{"address":"terraform_data.label","mode":"managed","type":"terraform_data","name":"label","provider_name":"terraform.io/builtin/terraform","schema_version":0,"values":{"id":"e55c6ad0-509d-ff24-2c38-916b907d68f7","input":"same words","output":"same words","store":null,"triggers_replace":null},"sensitive_values":{}}]}}},"configuration":{"provider_config":{"terraform":{"name":"terraform","full_name":"terraform.io/builtin/terraform"}},"root_module":{"outputs":{"size":{"expression":{"references":["var.step"]}},"token":{"sensitive":true,"expression":{"references":["var.step","var.old_token","var.token"]}}},"resources":[{"address":"terraform_data.after","mode":"managed","type":"terraform_data","name":"after","provider_config_key":"terraform","expressions":{"input":{"constant_value":"x"}},"schema_version":0},{"address":"terraform_data.app","mode":"managed","type":"terraform_data","name":"app","provider_config_key":"terraform","expressions":{"input":{"references":["var.step","var.old_token","var.token","var.step"]}},"schema_version":0},{"address":"terraform_data.brought","mode":"managed","type":"terraform_data","name":"brought","provider_config_key":"terraform","schema_version":0},{"address":"terraform_data.label","mode":"managed","type":"terraform_data","name":"label","provider_config_key":"terraform","expressions":{"input":{}},"schema_version":0}],"variables":{"old_token":{"sensitive":true},"step":{},"token":{"sensitive":true}}}},"timestamp":"2026-12-25T03:42:57Z","applyable":true,"complete":true,"errored":false}';
const LOSSES = '{"format_version":"1.2","terraform_version":"1.17.3","resource_changes":[{"address":"terraform_data.bad","mode":"managed","type":"terraform_data","name":"bad","provider_name":"terraform.io/builtin/terraform","change":{"actions":["delete","create"],"before":{"id":"567adb55-facb-6e4b-2245-36246ca97ee4","input":null,"output":null,"store":null,"triggers_replace":null},"after":{"input":null,"output":null,"store":null,"triggers_replace":null},"after_unknown":{"id":true},"before_sensitive":{},"after_sensitive":{}},"action_reason":"replace_because_tainted"},{"address":"terraform_data.first","mode":"managed","type":"terraform_data","name":"first","provider_name":"terraform.io/builtin/terraform","change":{"actions":["create","delete"],"before":{"id":"88d98070-aa88-3374-affd-7fd70a6ffcd9","input":null,"output":null,"store":null,"triggers_replace":"one"},"after":{"input":null,"output":null,"store":null,"triggers_replace":"two"},"after_unknown":{"id":true},"before_sensitive":{},"after_sensitive":{},"replace_paths":[["triggers_replace"]]},"action_reason":"replace_because_cannot_update"},{"address":"terraform_data.gone","mode":"managed","type":"terraform_data","name":"gone","provider_name":"terraform.io/builtin/terraform","change":{"actions":["delete"],"before":{"id":"fc128006-6498-d64c-dae6-2e238bb9081f","input":null,"output":null,"store":null,"triggers_replace":null},"after":null,"after_unknown":{},"before_sensitive":{},"after_sensitive":false},"action_reason":"delete_because_no_resource_config"},{"address":"terraform_data.keep","mode":"managed","type":"terraform_data","name":"keep","provider_name":"terraform.io/builtin/terraform","change":{"actions":["forget","create"],"before":{"id":"7dd4dc43-be35-1af9-d1a8-cf6d53040418","input":null,"output":null,"store":null,"triggers_replace":"one"},"after":{"input":null,"output":null,"store":null,"triggers_replace":"two"},"after_unknown":{"id":true},"before_sensitive":{},"after_sensitive":{},"replace_paths":[["triggers_replace"]]},"action_reason":"replace_because_cannot_update"},{"address":"terraform_data.kept","mode":"managed","type":"terraform_data","name":"kept","provider_name":"terraform.io/builtin/terraform","change":{"actions":["forget"],"before":{"id":"bef3ecbd-ac8b-2eea-0721-803e1eb47ad5","input":null,"output":null,"store":null,"triggers_replace":null},"after":null,"after_unknown":{},"before_sensitive":{},"after_sensitive":false},"action_reason":"delete_because_no_resource_config"},{"address":"terraform_data.network","mode":"managed","type":"terraform_data","name":"network","provider_name":"terraform.io/builtin/terraform","change":{"actions":["delete","create"],"before":{"id":"1187dab0-f1b2-9f3f-af06-bcf76cf6e92e","input":null,"output":null,"store":null,"triggers_replace":{"name":"one"}},"after":{"input":null,"output":null,"store":null,"triggers_replace":{"name":"two"}},"after_unknown":{"id":true,"triggers_replace":{}},"before_sensitive":{"triggers_replace":{}},"after_sensitive":{"triggers_replace":{}},"replace_paths":[["triggers_replace"]]},"action_reason":"replace_because_cannot_update"},{"address":"terraform_data.subnet","mode":"managed","type":"terraform_data","name":"subnet","provider_name":"terraform.io/builtin/terraform","change":{"actions":["delete","create"],"before":{"id":"a2b4eacf-df35-b85b-fcfc-3a60faee87c6","input":null,"output":null,"store":null,"triggers_replace":"1187dab0-f1b2-9f3f-af06-bcf76cf6e92e"},"after":{"input":null,"output":null,"store":null},"after_unknown":{"id":true,"triggers_replace":true},"before_sensitive":{},"after_sensitive":{},"replace_paths":[["triggers_replace"]]},"action_reason":"replace_because_cannot_update"}],"timestamp":"2026-12-25T03:42:57Z","applyable":true,"complete":true,"errored":false}';
const ERRORED = '{"format_version":"1.2","terraform_version":"1.17.3","resource_changes":[{"address":"terraform_data.ok","mode":"managed","type":"terraform_data","name":"ok","provider_name":"terraform.io/builtin/terraform","change":{"actions":["create"],"before":null,"after":{"input":"x","store":null,"triggers_replace":null},"after_unknown":{"id":true,"output":true},"before_sensitive":false,"after_sensitive":{}}}],"checks":[{"address":{"kind":"resource","mode":"managed","name":"bad","to_display":"terraform_data.bad","type":"terraform_data"},"status":"fail","instances":[{"address":{"to_display":"terraform_data.bad"},"status":"fail","problems":[{"message":"no"}]}]}],"timestamp":"2026-12-25T03:42:58Z","applyable":false,"complete":false,"errored":true}';

/** A plan with these changes in it. */
const plan = (changes, more = {}) => {
    const read = readPlan(JSON.stringify({ format_version: '1.2', resource_changes: changes, ...more }));
    assert.equal(read.refused, undefined);
    return read.plan;
};
const resource = (actions, before, after, more = {}, top = {}) => ({ address: 'x_y.z', change: { actions, before, after, after_unknown: {}, before_sensitive: {}, after_sensitive: {}, ...more }, ...top });
/** The differences of one update, as "name: now -> next". */
const diffs = (before, after, more) => plan([resource(['update'], before, after, more)]).changes[0].diffs.map((d) => `${d.name}: ${d.now} -> ${d.next}`);
const refused = (source) => readPlan(source).refused?.title;
const at = (p, address) => p.changes.find((c) => c.address === address);

test('nothing marked sensitive is in what the reader keeps, nor its copies elsewhere in the resource', () => {
    assert.match(SECRETS, /"variables":\{"old_token":\{"value":"made-up-before"/);
    const p = readPlan(SECRETS).plan;
    const kept = JSON.stringify(p) + summary(p, review(p, []));
    assert.doesNotMatch(kept, /made-up/);
    // Marked after the apply only: the value now is the same secret.
    assert.doesNotMatch(kept, /same words/);
    // Terraform leaves output unmarked, and it holds a copy of the token.
    assert.deepEqual(at(p, 'terraform_data.app').diffs.map((d) => [d.name, d.now, d.next]), [
        ['input.size', '"small"', '"large"'],
        ['input.token', SENSITIVE, SENSITIVE],
        ['output', `{ size = "small", token = ${SENSITIVE} }`, UNKNOWN],
    ]);
    assert.deepEqual(p.outputs.map((o) => [o.name, o.now, o.next]), [['size', '"small"', '"large"'], ['token', SENSITIVE, SENSITIVE]]);
});

test('an update of the marks alone says so', () => {
    const p = readPlan(SECRETS).plan;
    const label = at(p, 'terraform_data.label');
    assert.deepEqual(label.diffs, []);
    assert.match(label.note, /Only what is marked sensitive changes/);
    assert.match(plan([resource(['update'], { a: 1 }, { a: 1 })]).changes[0].note, /No difference found/);
    assert.ok(review(p, ['LastUpdated']).updates.includes(label), 'not folded with the tags');
});

test('a move and an import are listed, with the old address and the id', () => {
    const { moves, imports, unchanged } = review(readPlan(SECRETS).plan, []);
    assert.deepEqual(moves.map((c) => [c.previous, c.address]), [['terraform_data.before', 'terraform_data.after']]);
    assert.deepEqual(imports.map((c) => [c.address, c.importId]), [['terraform_data.brought', 'brought-in']]);
    assert.equal(unchanged, 0);
});

test('a move in a -refresh-only plan is a move, and not drift', () => {
    const p = plan([], { resource_drift: [resource(['no-op'], { a: 1 }, { a: 1 }, {}, { previous_address: 'x_y.old' })] });
    const found = review(p, []);
    assert.deepEqual(found.moves.map((c) => c.previous), ['x_y.old']);
    assert.deepEqual(counts(p, found).map((c) => `${c.count} ${c.label}`), ['1 moved']);
});

test('an import id that is itself the secret is not shown', () => {
    const p = plan([resource(['no-op'], { result: 'made-up-password' }, { result: 'made-up-password' }, { after_sensitive: { result: true }, importing: { id: 'made-up-password' } })]);
    assert.equal(p.changes[0].importId, SENSITIVE);
});

test('destroy, replace and forget come first, with the reason and what forces it', () => {
    const p = readPlan(LOSSES).plan;
    const { losses } = review(p, []);
    assert.deepEqual(losses.map((c) => `${c.label} ${c.address.slice(15)}: ${c.forcedBy.join() || c.reason}`), [
        'Destroy gone: It is no longer in the configuration.',
        'Replace bad: It is marked as tainted.',
        'Replace first: triggers_replace',
        'Replace keep: triggers_replace',
        'Replace network: triggers_replace',
        'Replace subnet: triggers_replace',
        'Forget kept: It is no longer in the configuration.',
    ]);
    const effect = (name) => at(p, `terraform_data.${name}`).effect;
    assert.match(effect('network'), /^Destroyed first/);
    assert.match(effect('first'), /^The new one is created first/);
    assert.match(effect('keep'), /old one is dropped from the state and left in place/);
});

test('what forces a replace is shown with its values, and kept out of the rest', () => {
    const p = readPlan(LOSSES).plan;
    const forced = (name) => at(p, `terraform_data.${name}`).forced.map((d) => [d.name, d.now, d.next]);
    assert.deepEqual(forced('network'), [['triggers_replace.name', '"one"', '"two"']]);
    assert.equal(forced('subnet')[0][2], UNKNOWN);
    assert.deepEqual(at(p, 'terraform_data.network').diffs.map((d) => d.name), ['id']);
});

test('a replace path stops at a set and at a marked value, because the next step can be a secret', () => {
    const p = plan([resource(['delete', 'create'],
        { hosts: ['made-up-host'], login: { 'made-up-user': 1 }, disk: [{ size: 1 }] },
        { hosts: ['b'], login: {}, disk: [{ size: 2 }] },
        { before_sensitive: { login: true }, replace_paths: [['hosts', 'made-up-host'], ['hosts', { name: 'made-up-host' }], ['login', 'made-up-user'], ['disk', 0, 'size']] })]);
    assert.deepEqual(p.changes[0].forcedBy, ['hosts', 'login', 'disk[0].size']);
    assert.doesNotMatch(summary(p, review(p, [])), /made-up/);
});

test('a mark on one element covers the list, because an insert moves the others', () => {
    // k1 is too short to be looked for as a copy, so only the marks hide it.
    assert.deepEqual(diffs({ keys: ['k1'] }, { keys: ['new', 'k1'] }, { after_sensitive: { keys: [false, true] } }),
        [`keys: [${SENSITIVE}] -> [${SENSITIVE}, ${SENSITIVE}]`]);
    assert.deepEqual(diffs({ user: [{ name: 'a', key: 'k1' }] }, { user: [{ name: 'b', key: 'x' }, { name: 'a', key: 'k1', on: true }] }, { after_sensitive: { user: [{}, { key: true }] } }), [
        `user[0]: { key = ${SENSITIVE}, name = "a" } -> ${NOT_SET}`,
        `user[0]: ${NOT_SET} -> { key = ${SENSITIVE}, name = "b" }`,
        `user[1]: ${NOT_SET} -> { key = ${SENSITIVE}, name = "a", on = true }`,
    ]);
});

test('a block added in the middle is one difference, not a change to every block after it', () => {
    const rule = (name) => ({ name, port: 1 });
    assert.deepEqual(diffs({ rule: ['a', 'b', 'c'].map(rule) }, { rule: ['a', 'new', 'b', 'c'].map(rule) }), [`rule[1]: ${NOT_SET} -> { name = "new", port = 1 }`]);
    assert.deepEqual(diffs({ rule: [rule('a'), rule('b')] }, { rule: [rule('a'), { name: 'b', port: 2 }] }), ['rule[1].port: 1 -> 2']);
    assert.deepEqual(diffs({ rule: [rule('a')] }, { rule: [{ name: 'a' }] }, { after_unknown: { rule: [{ port: true }] } }), [`rule[0].port: 1 -> ${UNKNOWN}`]);
});

test('blocks in another order are a difference, and are not folded with the tags', () => {
    const [a, b] = [{ n: 'a' }, { n: 'b' }];
    assert.deepEqual(diffs({ rule: [a, b] }, { rule: [b, a] }), ['rule: [{ n = "a" }, { n = "b" }] -> [{ n = "b" }, { n = "a" }]']);
    const p = plan([resource(['update'], { rule: [a, b], tags: { LastUpdated: 1 } }, { rule: [b, a], tags: { LastUpdated: 2 } })]);
    assert.equal(review(p, ['LastUpdated']).tagOnly.length, 0);
});

test('a mark holds when the value turns from an object into a list, or back', () => {
    // Read from a real plan: the input of terraform_data takes any type.
    const [object, list] = [{ token: 'made-up-token', a: 'k' }, ['plain']];
    const more = { before_sensitive: { x: { token: true } }, after_sensitive: { x: [false] } };
    assert.deepEqual(diffs({ x: object, output: object }, { x: list, output: object }, more), [`x: ${SENSITIVE} -> ${SENSITIVE}`]);
    assert.doesNotMatch(diffs({ x: [object] }, { x: { a: 'k' } }, { before_sensitive: { x: [{ token: true }] }, after_sensitive: { x: {} } }).join(), /made-up/);
    assert.deepEqual(diffs({ x: { a: 1 } }, { x: [1] }, { before_sensitive: { x: {} }, after_sensitive: { x: [false] } }), ['x: { a = 1 } -> [1]']);
});

test('names and values that need quotes get them, and null is not set', () => {
    assert.deepEqual(diffs({ tags: { 'cost centre': 'a' }, size: null }, { tags: { 'cost centre': UNKNOWN }, size: 0 }),
        [`size: ${NOT_SET} -> 0`, `tags["cost centre"]: "a" -> "${UNKNOWN}"`]);
});

test('a long value is cut to the part round the first difference', () => {
    const [now, next] = diffs({ policy: `${'a'.repeat(5000)}1` }, { policy: `${'a'.repeat(5000)}2` })[0].split(' -> ');
    assert.match(now, /a1"/);
    assert.match(next, /a2"/);
    assert.ok(next.length < MAX_SHOWN + 60);
});

test('an update is folded only when every difference is an ignored tag key', () => {
    const fold = (before, after, keys = ['LastUpdated'], more = {}) => review(plan([resource(['update'], before, after, more)]), keys).tagOnly.length === 1;
    const tags = (when, owner = 'a') => ({ tags: { LastUpdated: when, Owner: owner } });
    assert.equal(fold(tags(1), tags(2)), true);
    assert.equal(fold(tags(1), { tags: { Owner: 'a' } }, undefined, { after_unknown: { tags: { LastUpdated: true } } }), true);
    assert.equal(fold({ ...tags(1), tags_all: { LastUpdated: 1 } }, { ...tags(2), tags_all: { LastUpdated: 2 } }), true);
    assert.equal(fold(tags(1), tags(2), []), false);
    assert.equal(fold(tags(1), tags(2, 'b')), false);
    assert.equal(fold({ ...tags(1), sku: 1 }, { ...tags(2), sku: 2 }), false);
    assert.equal(fold({ settings: { LastUpdated: 1 } }, { settings: { LastUpdated: 2 } }), false);
    assert.deepEqual(tagKeys(' LastUpdated, cost centre ,,'), ['LastUpdated', 'cost centre']);
});

test('drift, reads, provider actions and an action from a later version are not lost', () => {
    const p = plan([resource(['read'], null, {}, {}, { action_reason: 'read_because_dependency_pending' }), resource(['explode'], {}, {}, {}, { action_reason: 'just_because' })], {
        resource_drift: [resource(['delete'], {}, null)],
        action_invocations: [{ address: 'action.x_restart.this' }],
    });
    const found = review(p, []);
    assert.equal(found.reads[0].reason, 'It depends on a resource that changes.');
    assert.deepEqual(found.losses.map((c) => [c.label, c.reason]), [['explode', 'Reason: just_because.']]);
    assert.deepEqual(counts(p, found).map((c) => `${c.count} ${c.label}`), ['1 with an unknown action', '1 changed outside Terraform']);
    assert.match(summary(p, found), /The apply also runs an action: `action\.x_restart\.this`\./);
});

test('an errored plan and an incomplete one are still read, and say what they are', () => {
    const p = readPlan(ERRORED).plan;
    assert.deepEqual([p.errored, p.incomplete, p.changes.length], [true, true, 1]);
    assert.match(summary(p, review(p, [])), /reported an error while planning/);
    assert.match(summary(...((q) => [q, review(q, [])])(plan([], { complete: false }))), /another plan and apply is needed/);
    // Terraform before 1.8 does not write the flag.
    assert.equal(plan([]).incomplete, false);
});

test('the wrong file is named, and nothing is read from it', () => {
    const state = { version: 4, terraform_version: '1.17.3', lineage: 'x', outputs: {}, resources: [] };
    for (const [source, title] of [
        ['', /empty/],
        ['PK\u0003\u0004\u0000', /binary plan/],
        [JSON.stringify(state), /state file/],
        ['{"format_version":"1.0","terraform_version":"1.17.3","values":{"root_module":{}}}', /state file/],
        ['{"@level":"info","@message":"Terraform 1.17.3"}\n{"@level":"info"}\n', /log of terraform plan -json/],
        ['{"remote_plan_format":1,"run_id":"run-x","hostname":"app.terraform.io"}', /HCP Terraform/],
        ['Terraform will perform the following actions:', /not JSON/],
        [SECRETS.slice(0, 4000), /not JSON/],
        ['[1]', /not a plan/],
        ['null', /not a plan/],
        ['{"format_version":"2.0","resource_changes":[]}', /plan format 2\.0/],
        ['{"format_version":"0.2","resource_changes":[]}', /plan format 0\.2/],
    ]) assert.match(refused(source) ?? 'read', title);
    assert.match(readPlanFile(new Uint8Array([0x50, 0x4b, 3, 4, 0xff])).refused.title, /binary plan/);
});

test('a file from Windows PowerShell 5.1 (UTF-16) and one with a byte order mark are read', () => {
    const utf16 = new Uint8Array([0xff, 0xfe, ...Buffer.from(LOSSES, 'utf16le')]);
    const utf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from(LOSSES)]);
    for (const bytes of [utf16, utf8]) assert.deepEqual(readPlanFile(bytes), readPlan(LOSSES));
});

test('the summary has no value in it, and an address cannot break its table', () => {
    const p = readPlan(EXAMPLE).plan;
    const text = summary(p, review(p, ['LastUpdated']));
    for (const value of ['ldodevdata', 'saldouksdev001', 'Contributor', '00000000', 'made-up', 'Information']) assert.ok(!text.includes(value), value);
    assert.match(text, /\| Replace \| `module\.storage\.azurerm_storage_account\.this\["data"\]` \| Forced by `name`\. \|/);
    const odd = plan([{ ...resource(['delete'], {}, null), address: 'x_y.z["a|b`c"]' }]);
    assert.ok(summary(odd, review(odd, [])).includes('| Destroy | `` x_y.z["a\\|b`c"] `` |  |'));
});

test('a summary of a very large plan fits in one comment, and says how many it leaves out', () => {
    const p = plan(Array.from({ length: MAX_ROWS + 5 }, (_, i) => ({ ...resource(['delete'], {}, null, {}, { action_reason: 'delete_because_wrong_repetition' }), address: `module.a["${i}"].${'x'.repeat(100)}` })));
    const text = summary(p, review(p, []));
    assert.match(text, /\n5 more are not listed here\./);
    assert.ok(text.length < 65536);
});

test('the example shows a storage account replaced because its name changed', () => {
    const p = readPlan(EXAMPLE).plan;
    const found = review(p, ['LastUpdated']);
    const account = found.losses.find((c) => c.address.includes('azurerm_storage_account'));
    assert.deepEqual(account.forced.map((d) => [d.name, d.now, d.next]), [['name', '"ldodevdata"', '"saldouksdev001"']]);
    assert.equal(found.tagOnly.length, 3);
});
