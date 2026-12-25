// Tests for the house rules on wording (AI.md, "Words"): that the site's own files keep them,
// and that scripts/check-prose.mjs catches what it should. Run with `npm test`.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { checkRepo, checkText, format, markdownProse, sourceProse } from '../check-prose.mjs';

const page = join('content', 'docs', 'page.mdx');
const messages = (found) => found.map((f) => f.message);

test('no file breaks a hard rule: dashes, curly quotes, hidden characters, attribution', () => {
    const { errors } = checkRepo();
    assert.equal(errors.length, 0, `\n${errors.map(format).join('\n')}\n`);
});

test('an em dash or an en dash is an error anywhere, code included', () => {
    for (const dash of ['\u2014', '\u2013']) {
        const { errors } = checkText(join('scripts', 'thing.mjs'), `const a = 1; // one ${dash} two\n`);
        assert.equal(errors.length, 1);
        assert.match(errors[0].message, /dash character/);
        assert.equal(errors[0].line, 1);
    }
});

test('curly quotes, the ellipsis character and hidden characters are errors', () => {
    const text = ['It\u2019s here', '\u201cquoted\u201d', 'Loading\u2026', 'non\u00a0breaking', 'zero\u200bwidth'].join('\n');
    const { errors } = checkText(page, text);
    assert.deepEqual(errors.map((e) => e.line), [1, 2, 3, 4, 5]);
});

test('a plain hyphen, straight quotes and three full stops pass', () => {
    const { errors, warnings } = checkText(page, 'It\'s a "plain" page - with a range of 2 to 5...\n');
    assert.deepEqual([errors, warnings], [[], []]);
});

test('an attribution phrase is an error in prose', () => {
    for (const line of ['Learn says the limit is 100.', 'According to Microsoft, it is 100.', 'Microsoft says it is 100.', 'The docs say it is 100.']) {
        const { errors } = checkText(page, `${line}\n`);
        assert.equal(errors.length, 1, line);
        assert.match(errors[0].message, /attribution/);
    }
    assert.deepEqual(checkText(page, 'The limit is 100 ([limits](https://learn.microsoft.com/x)).\n').errors, []);
});

test('the wording rules read prose, not code', () => {
    const text = ['---', 'title: A comprehensive guide', '---', '', 'Plain words.', '', '```ts', "const color = 'seamless';", '```', '', 'Use `color` here.'].join('\n');
    const { errors, warnings } = checkText(page, text);
    assert.deepEqual(errors, []);
    assert.deepEqual(warnings.map((w) => w.line), [2]);
    assert.match(warnings[0].message, /comprehensive/);
});

test('a longer fence closes only on a fence at least as long', () => {
    const text = ['````md', '```ts', 'seamless', '```', 'robust', '````', 'seamless'].join('\n');
    assert.deepEqual(markdownProse(text).map(([line]) => line), [7]);
});

test('stock phrases and American spellings are warnings', () => {
    const { warnings } = checkText(page, 'This section covers a robust way to organize the color of a catalog.\n');
    assert.deepEqual(messages(warnings).sort(), [
        '"catalog": catalogue',
        '"color": UK spelling: -our',
        '"organize": -ise, not -ize',
        'stock phrase "This section covers"',
        'stock phrase "robust"',
    ].sort());
});

test("a vendor's own term is left alone", () => {
    const { warnings } = checkText(page, 'Send the Authorization header. The Message Center post names the analyzer.\n');
    assert.deepEqual(warnings, []);
});

test('a date is written day first', () => {
    assert.equal(checkText(page, 'Released on December 25, 2026.\n').warnings.length, 1);
    assert.equal(checkText(page, 'Released on 25 December 2026.\n').warnings.length, 0);
});

test('in the site source only sentences are read', () => {
    const text = [
        "import { color } from './color';",
        'const style = { border: \'1px solid var(--border-color, #333)\', color: \'red\' };',
        '<div className="text-center items-center gap-2">',
        "const button = 'p-2 rounded-full hover:bg-neutral-700 transition-colors focus-visible:ring-2';",
        "const description = 'A comprehensive list of every table';",
        '<p>A robust set of modules</p>',
    ].join('\n');
    assert.deepEqual(sourceProse(text).map(([line]) => line), [5, 6]);
    const { warnings } = checkText(join('components', 'thing.tsx'), text);
    assert.deepEqual(warnings.map((w) => w.line), [5, 6]);
});
