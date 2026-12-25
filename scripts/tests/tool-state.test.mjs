import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { readChoices, readEntries, writeAll, writeChoices } from '../../lib/tool-state.ts';

const SPEC = { q: { default: '' }, kind: { default: [] }, tier: { default: 0 }, preview: { default: false }, paste: { default: '', entry: true }, gb: { default: 0, entry: true } };
const D = { q: '', kind: [], tier: 0, preview: false, paste: '', gb: 0 };

test('defaults write nothing', () => assert.equal(writeChoices(SPEC, D), ''));
test('choices come back as they went in', () => {
    const s = { ...D, q: 'a&b=c #d', kind: ['x', 'y'], tier: 5, preview: true };
    assert.deepEqual({ ...D, ...readChoices(SPEC, writeChoices(SPEC, s)) }, s);
});
test('entries never reach a plain link', () => assert.ok(!writeChoices(SPEC, { ...D, paste: 'secret', gb: 9 }).includes('secret')));
test('entries come back from a full link', async () => {
    const paste = 'SecurityEvent\t12.5\n'.repeat(200);
    const link = await writeAll(SPEC, { ...D, q: 'z', paste, gb: 9 });
    assert.ok(link.length < 400, String(link.length));
    assert.deepEqual(await readEntries(SPEC, link.slice(link.indexOf('#'))), { paste, gb: 9 });
    assert.equal(readChoices(SPEC, link.split('#')[0]).q, 'z');
});
test('an anchor is not an entry', async () => assert.deepEqual(await readEntries(SPEC, '#table-DeviceEvents'), {}));
test('keys it does not know are ignored', () => assert.deepEqual(readChoices(SPEC, '?utm_source=x&paste=y'), {}));
test('a cut or altered link gives nothing', async () => {
    assert.deepEqual(await readEntries(SPEC, '#in=abc'), {});
    assert.deepEqual(await readEntries(SPEC, '#in=%%%'), {});
    // Written as text: in an object literal, __proto__ would set the prototype and never reach the link.
    const wrong = deflateRawSync('{"paste":5,"gb":"x","__proto__":{"gb":9},"other":2}').toString('base64url');
    assert.deepEqual(await readEntries(SPEC, `#in=${wrong}`), {});
    assert.deepEqual(await readEntries(SPEC, `#in=${deflateRawSync('null').toString('base64url')}`), {});
});
test('a link that expands past the limit is refused', async () => {
    const bomb = deflateRawSync(JSON.stringify({ paste: 'a'.repeat(5_000_000) })).toString('base64url');
    assert.deepEqual(await readEntries(SPEC, `#in=${bomb}`), {});
});
test('a link that would be too long is refused', async () => {
    const paste = Array.from({ length: 20000 }, (_, i) => String.fromCharCode(33 + ((i * 7919 + (i >> 3)) % 90))).join('') + Math.random().toString().repeat(1) + Array.from({ length: 9000 }, () => Math.random().toString(36)[3]).join('');
    await assert.rejects(writeAll(SPEC, { ...D, paste }), /too long/);
});
