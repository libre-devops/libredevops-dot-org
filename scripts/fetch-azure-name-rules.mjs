#!/usr/bin/env node
// Refreshes lib/generated/azure-name-rules.json: for each Azure resource type, the scope a name must
// be unique in, its shortest and longest length, and which characters it takes. It reads the Markdown
// of "Naming rules and restrictions for Azure resources". The naming table, the generator and the
// published JSON read the file, and scripts/tests/azure-name-rules.test.mjs holds the convention to it.
//
// Run it by hand (`npm run name-rules`), then `npm test`: a rule Azure changed shows as a row that no
// longer agrees. When the source cannot be read, the copy in the repository stays as it is.

import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'lib', 'generated', 'azure-name-rules.json');
const SOURCE = 'https://raw.githubusercontent.com/MicrosoftDocs/azure-docs/main/articles/azure-resource-manager/management/resource-name-rules.md';
const PAGE = 'https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/resource-name-rules';

const plain = (cell) => cell.replace(/<br\s*\/?>/gi, ' ').replace(/\\\|/g, '|').replace(/\s+/g, ' ').trim();

/** "3-24 for compute instance 2-16 for other compute types" as its widest range. No range gives nulls. */
export function lengthOf(text) {
    const ranges = [...text.matchAll(/\b(\d+)-(\d+)\b(?! display name)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    if (!ranges.length) return { shortest: null, longest: /^\d+$/.test(text) ? Number(text) : null };
    return { shortest: Math.min(...ranges.map((r) => r[0])), longest: Math.max(...ranges.map((r) => r[1])) };
}

/**
 * Which characters a name takes. The page either lists what a name may hold ("Alphanumerics and
 * hyphens") or what it may not ("Can't use: ..."). A fixed value ("Must be `default`") gives nulls.
 */
export function charactersOf(text) {
    const refused = /^(?:Display name can contain any characters\. Resource name )?(?:Can't use(?: spaces, control characters, or these characters)?:|Can't contain) ?`([^`]*)`/i.exec(text)?.[1];
    if (refused !== undefined) {
        return { hyphens: !refused.includes('-'), capitals: true, underscores: !refused.includes('_'), periods: !refused.includes('.') };
    }
    // The first sentence is the list; what follows says how a name starts and ends.
    const list = text.split(/ (?=Start|End|Can't|Must|Note|Each|The following|To use|Volume|For more|Consecutive|Underscores aren't)/)[0];
    if (!/alphanumeric|letters|characters/i.test(list) || /^(?:Must|Should|Use one of|For solutions)/.test(list)) {
        return { hyphens: null, capitals: null, underscores: null, periods: null };
    }
    if (/^All characters|^Any URL/.test(list)) return { hyphens: true, capitals: true, underscores: true, periods: true };
    return {
        hyphens: /hyphens?/i.test(list),
        capitals: !/lowercase letters/i.test(list),
        underscores: /underscores?/i.test(list),
        periods: /\bperiods?\b/i.test(list) || /separated by a period/.test(text),
    };
}

/** Every row of the page's tables. */
export function nameRules(markdown) {
    const rules = [];
    let provider = '';
    for (const line of markdown.split('\n')) {
        const heading = /^## (Microsoft\.\w+)/.exec(line);
        if (heading) provider = heading[1];
        if (!provider || !/^>? ?\|/.test(line)) continue;
        const cells = line.replace(/^>? ?\|/, '').split(/(?<!\\)\|/).map(plain);
        const [entity, scope, length] = cells;
        if (cells.length < 4 || entity === 'Entity' || /^-+$/.test(entity)) continue;
        const characters = cells.slice(3).join('|');
        const { shortest, longest } = lengthOf(length);
        rules.push({
            type: `${provider}/${entity.replace(/ ?\/ ?/g, '/').replace(/^\/|\*$/g, '')}`,
            scope: scope.replace(/;? ?\(?see note below\)?\.?/i, '').toLowerCase(),
            shortest,
            longest,
            // The text, where one range does not say it all.
            ...(/^\d+-\d+$/.test(length) ? {} : { length }),
            ...charactersOf(characters),
        });
    }
    return rules;
}

/** The file's text: one type to a line, so a changed rule is one changed line in a diff. */
export function rulesFile(markdown, fetched) {
    const date = /^ms\.date: (\d\d)\/(\d\d)\/(\d{4})/m.exec(markdown);
    const head = {
        source: PAGE,
        markdown: SOURCE,
        licence: 'CC BY 4.0, Microsoft Corporation, https://creativecommons.org/licenses/by/4.0/',
        page_date: date ? `${date[3]}-${date[1]}-${date[2]}` : null,
        fetched,
    };
    const top = Object.entries(head).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
    return ['{', ...top, '  "types": [', nameRules(markdown).map((r) => `    ${JSON.stringify(r)}`).join(',\n'), '  ]', '}', ''].join('\n');
}

async function main() {
    try {
        const reply = await fetch(SOURCE, { signal: AbortSignal.timeout(60_000) });
        if (!reply.ok) throw new Error(`${reply.status} from ${SOURCE}`);
        const markdown = await reply.text();
        const found = nameRules(markdown).length;
        if (found < 300) throw new Error(`only ${found} resource types were found: the page has changed shape`);
        await writeFile(OUT, rulesFile(markdown, new Date().toISOString().slice(0, 10)));
        console.log(`azure name rules: ${found} resource types -> lib/generated/azure-name-rules.json`);
    } catch (err) {
        console.warn(`azure name rules: kept the copy in the repository. ${err.message}`);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
