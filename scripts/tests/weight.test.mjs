import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assets, weigh } from '../check-weight.mjs';

const page = (head) => `<!DOCTYPE html><html><head>${head}</head><body><main>Text</main></body></html>`;

test('scripts, preloaded scripts and styles are counted once each', () => {
    const found = assets(
        page(
            '<link rel="stylesheet" href="/a.css" data-precedence="next"/><link rel="preload" as="script" fetchPriority="low" href="/a.js"/>' +
                '<link rel="preload" href="/tool.js" as="script"/><script src="/a.js" async=""></script><script>inline()</script>',
        ),
    );
    assert.deepEqual(found, { js: ['/a.js', '/tool.js'], css: ['/a.css'] });
});

test('scripts for old browsers and pictures are left out', () => {
    const found = assets(page('<script src="/polyfills.js" noModule=""></script><link rel="preload" as="image" href="/a.webp"/><link rel="icon" href="/i.png"/>'));
    assert.deepEqual(found, { js: [], css: [] });
});

test('a library added to every docs page breaks the limit of a docs page, not of a tool', () => {
    const html = page('<script src="/theme.js" async=""></script><script src="/library.js" async=""></script>');
    const size = (path) => (path === '/library.js' ? 40 : 240) * 1024;
    assert.deepEqual(weigh('/docs/cheatsheets/git-cheatsheet/', html, size).over, ['js']);
    assert.deepEqual(weigh('/docs/documents/isoc-cost-estimator/', html, size).over, []);
});

test('every route has limits', () => {
    for (const route of ['/', '/about/', '/docs/', '/docs/terraform-modules/', '/docs/documents/bash-standards/']) {
        assert.ok(weigh(route, page(''), () => 0).limit, route);
    }
});
