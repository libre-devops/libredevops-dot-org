import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compile, run } from '@mdx-js/mdx';
import { createElement } from 'react';
import * as runtime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

import { noteKind } from '../../lib/note-kind.ts';

/** The kind each `>` block gets when real MDX is compiled and rendered. */
async function kinds(mdx) {
    const found = [];
    const { default: Page } = await run(await compile(mdx, { outputFormat: 'function-body' }), runtime);
    const blockquote = ({ children }) => {
        found.push(noteKind(children));
        return null;
    };
    renderToStaticMarkup(createElement(Page, { components: { blockquote } }));
    return found;
}

test('the label a note opens with decides its kind', async () => {
    assert.deepEqual(await kinds('> **Rule:** Never use `latest`.'), ['rule']);
    assert.deepEqual(await kinds('> **Rule (Standard/V2 only):** Create the access policy last.'), ['rule']);
    assert.deepEqual(await kinds('> **Rule of thumb:** not one of ours'), ['note']);
    assert.deepEqual(await kinds('> **See also:** [Terraform](/docs)'), ['see-also']);
    assert.deepEqual(await kinds('> **Scope:** modules only'), ['meta']);
});

test('only the first label counts', async () => {
    assert.deepEqual(await kinds('> **Versions:** 1.17\n>\n> **Last reviewed:** December 2026'), ['meta']);
    assert.deepEqual(await kinds('> Read this. **Rule:** is not the start.'), ['note']);
});

test('a warning sign, a siren and a tick are read with or without bold after them', async () => {
    assert.deepEqual(await kinds('> \u26a0\ufe0f **Client secret** expires'), ['warning']);
    assert.deepEqual(await kinds('> \u{1f6a8} `add_header` does not merge'), ['warning']);
    assert.deepEqual(await kinds('> \u2705 Pin to a digest'), ['tip']);
});

test('anything else is a plain note, and nothing breaks on code or an empty block', async () => {
    assert.deepEqual(await kinds('> **Tooling portability:** any runner'), ['note']);
    assert.deepEqual(await kinds('> `code` first'), ['note']);
    assert.deepEqual(await kinds('>'), ['note']);
});
