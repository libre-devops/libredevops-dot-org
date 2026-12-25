#!/usr/bin/env node
// Runs the query check over every kql block in content/docs: `npm run kql`. A block is checked for
// advanced hunting and for a workspace, and the target with fewer findings is taken to be the one meant.
//
// `npm run kql -- --write-example` rewrites the result the tool's page opens with, after a change to the
// schema or to the wording.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createChecker, EXAMPLE, kusto, KUSTO_FILES } from '../lib/query-check.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const EXAMPLE_FILE = join(ROOT, 'lib', 'generated', 'query-check-example.json');

/** The checker with the real parser, as the page has it. */
export function loadChecker() {
    const require = createRequire(import.meta.url);
    for (const file of KUSTO_FILES) require(`@kusto/language-service-next/${file}`);
    return createChecker(kusto(globalThis), JSON.parse(readFileSync(join(ROOT, 'lib', 'generated', 'hunting-schema.json'), 'utf8')));
}

/** The kql blocks of a page, each with the line its first line is on. */
export function kqlBlocks(text) {
    return [...text.matchAll(/^([ \t]*)```(?:kql|kusto)\b[^\n]*\n([\s\S]*?)^\1```/gm)].map((m) => ({
        line: text.slice(0, m.index).split('\n').length + 1,
        query: m[2],
    }));
}

function pages(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? pages(join(dir, e.name)) : /\.mdx?$/.test(e.name) ? [join(dir, e.name)] : []));
}

function main() {
    const check = loadChecker();
    if (process.argv.includes('--write-example')) {
        writeFileSync(EXAMPLE_FILE, `${JSON.stringify(check(EXAMPLE, 'defender'), null, 2)}\n`);
        console.log(`Wrote ${relative(ROOT, EXAMPLE_FILE)}.`);
        return;
    }
    let count = 0;
    let fragments = 0;
    let total = 0;
    for (const file of pages(join(ROOT, 'content', 'docs')).sort()) {
        for (const { line, query } of kqlBlocks(readFileSync(file, 'utf8'))) {
            count++;
            // "| where ..." on its own shows an operator and names no table.
            if (/^(\s*\/\/[^\n]*\n)*\s*\|/.test(query)) { fragments++; continue; }
            const weigh = (target) => {
                const result = check(query, target);
                return { target, ...result, weight: result.findings.filter((f) => f.kind !== 'info').length * 100 + result.findings.length };
            };
            const [best] = ['sentinel', 'defender'].map(weigh).sort((a, b) => a.weight - b.weight);
            for (const f of best.findings) {
                total++;
                console.log(`${relative(ROOT, file)}:${line + f.lines[0] - 1}  ${f.kind.padEnd(4)}  ${best.target.padEnd(8)}  ${f.title}. ${f.text}`);
            }
        }
    }
    console.log(`\n${count} kql blocks, ${total} findings. ${fragments} blocks start with a pipe and were not checked.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
