// Tests for the small files machines read: the feed, the sitemap's dates and security.txt, and for
// what the home page's terminal and the cards promise. Run with `npm test`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { atomFeed } from '../../lib/feed.ts';
import { lastChanged } from '../../lib/git-dates.ts';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const DAY = 86_400_000;

test('security.txt has an Expires date more than 30 days away and under a year', () => {
    const expires = read('public/.well-known/security.txt').match(/^Expires: (\S+)$/m)?.[1];
    const days = (new Date(expires) - Date.now()) / DAY;
    assert.ok(days > 30, `security.txt expires on ${expires}. Read SECURITY.md, check it is still right, and move the date on by eleven months.`);
    assert.ok(days < 365, 'RFC 9116 asks for a date less than a year away');
});

test('security.txt sends a reporter to the same place as SECURITY.md', () => {
    const contact = read('public/.well-known/security.txt').match(/^Contact: (\S+)$/m)?.[1];
    assert.ok(read('SECURITY.md').includes(contact));
});

test('the feed takes its date from the newest entry and escapes text', () => {
    const xml = atomFeed([
        { title: 'A', href: '/docs/a', summary: 'x', badge: 'New', date: '2026-12-10' },
        { title: 'B & <C>', href: '/docs/b', summary: 'y', badge: 'Updated', date: '2026-12-25' },
    ]);
    assert.match(xml, /<updated>2026-12-25T00:00:00Z<\/updated>\n {2}<author>/);
    assert.match(xml, /<title>Updated: B &amp; &lt;C&gt;<\/title>/);
    assert.match(xml, /<id>https:\/\/libredevops\.org\/docs\/a\/#2026-12-10<\/id>/);
});

test('recent updates are newest first, and none is dated in the future', () => {
    const list = read('lib/catalog.ts').split('export const RECENT_UPDATES')[1];
    const dates = [...list.matchAll(/date: '(\d{4}-\d{2}-\d{2})'/g)].map((m) => m[1]);
    assert.ok(dates.length >= 4);
    assert.deepEqual(dates, [...dates].sort().reverse());
    assert.ok(new Date(dates[0]) <= new Date());
});

test('a file keeps the date of its latest commit', () => {
    const dates = lastChanged('commit:2026-12-25T01:00:00Z\n\na.mdx\n\ncommit:2026-12-01T01:00:00Z\n\na.mdx\nb.mdx\n');
    assert.deepEqual([...dates], [['a.mdx', '2026-12-25T01:00:00Z'], ['b.mdx', '2026-12-01T01:00:00Z']]);
});

test('a card description is one line of 95 characters at most', () => {
    const cards = read('lib/catalog.ts').split('export interface Project')[0].split('export const CHEATSHEETS')[1];
    const descriptions = [...cards.matchAll(/ description: '((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
    assert.ok(descriptions.length >= 38);
    for (const text of descriptions) assert.ok(text.length <= 95, `${text.length} characters: ${text}`);
});
