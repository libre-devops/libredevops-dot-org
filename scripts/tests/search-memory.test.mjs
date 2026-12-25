// Tests for lib/search-memory.ts, which hands the last docs search to the tables reference.
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { rememberSearch, takeIncomingSearch } = await import(join(ROOT, 'lib', 'search-memory.ts'));

beforeEach(() => {
    const held = new Map();
    globalThis.sessionStorage = {
        getItem: (key) => held.get(key) ?? null, setItem: (key, value) => held.set(key, value), removeItem: (key) => held.delete(key),
    };
});

test('a search is handed over once', () => {
    rememberSearch('  SigninLogs ');
    assert.equal(takeIncomingSearch(), 'SigninLogs');
    assert.equal(takeIncomingSearch(), null);
});

test('emptying the search box forgets the search', () => {
    rememberSearch('SigninLogs');
    rememberSearch('');
    assert.equal(takeIncomingSearch(), null);
});

test('a search from over 30 seconds ago is not used', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    rememberSearch('SigninLogs');
    t.mock.timers.tick(31_000);
    assert.equal(takeIncomingSearch(), null);
});
