import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileMdx } from 'nextra/compile';

import plainPunctuation from '../plain-punctuation.cjs';

const page = `## The "right" way...

It's \`echo "x"\` and --force, he said "no".

| It's | a "cell" |
|--|--|
| 1 | 2 |

<div title="it's">inside "a tag"</div>
`;

const compile = (options) => compileMdx(page, { mdxOptions: { jsx: true, outputFormat: 'program', rehypePrettyCodeOptions: {} }, ...options });
const TYPOGRAPHIC = /[\u2013\u2014\u2018\u2019\u201c\u201d\u2026]/;

test('Nextra still makes typographic characters, so the loader is still needed', async () => {
    assert.match(await compile(), TYPOGRAPHIC);
});

test('the loader puts back what the source said, as strings that still read the same', async () => {
    const code = plainPunctuation(await compile());
    assert.doesNotMatch(code, TYPOGRAPHIC);
    const strings = [...code.matchAll(/\{("(?:[^"\\]|\\.)*")\}/g)].map((m) => JSON.parse(m[1]));
    for (const text of ["It's ", ' and --force, he said "no".', "It's", 'a "cell"', 'inside "a tag"']) {
        assert.ok(strings.includes(text), `${text} is missing from ${JSON.stringify(strings)}`);
    }
    assert.match(code, /value: "The \\u0022right\\u0022 way\.\.\."/);
});
