import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toPages } from '../../lib/site-search.ts';

const section = (url, title = 'A heading') => ({ url, title, excerpt: 'some <mark>words</mark>' });

test('a page keeps its best sections in order, up to the limit', () => {
    const [page] = toPages([{ url: '/a/', meta: { title: 'Git' }, sub_results: ['1', '2', '3', '4'].map((n) => section(`/a/#${n}`)) }]);
    assert.equal(page.title, 'Git');
    assert.deepEqual(page.sections.map((s) => s.url), ['/a/#1', '/a/#2', '/a/#3']);
});

test('an address loses .html, and only at the end of the path', () => {
    const urls = ['/a.html', '/a.html#x', '/a.html-notes/#x'].map((u) => toPages([{ url: u, meta: {}, sub_results: [section(u)] }])[0].sections[0].url);
    assert.deepEqual(urls, ['/a', '/a#x', '/a.html-notes/#x']);
});

test('a page with no section to open is left out, and one with no title shows its address', () => {
    assert.deepEqual(toPages([{ url: '/a/', meta: {}, sub_results: [] }]), []);
    assert.equal(toPages([{ url: '/b/', meta: {}, sub_results: [section('/b/')] }])[0].title, '/b/');
});
