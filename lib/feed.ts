// The Atom feed of what changed on the site, from the dated list in lib/catalog.ts.
const SITE = 'https://libredevops.org';

export interface FeedItem { title: string; href: string; summary: string; badge: string; date: string }

const escape = (text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function atomFeed(items: FeedItem[]): string {
    const newest = items.map((i) => i.date).sort().at(-1);
    const entries = items.map((i) => `  <entry>
    <title>${escape(`${i.badge}: ${i.title}`)}</title>
    <id>${SITE}${escape(i.href)}/#${i.date}</id>
    <link href="${SITE}${escape(i.href)}/"/>
    <updated>${i.date}T00:00:00Z</updated>
    <summary>${escape(i.summary)}</summary>
  </entry>`);
    return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Libre DevOps updates</title>
  <id>${SITE}/</id>
  <link href="${SITE}/"/>
  <link rel="self" href="${SITE}/feed.xml"/>
  <updated>${newest}T00:00:00Z</updated>
  <author><name>Libre DevOps</name></author>
${entries.join('\n')}
</feed>
`;
}
