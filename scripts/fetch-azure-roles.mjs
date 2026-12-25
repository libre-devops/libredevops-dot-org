#!/usr/bin/env node
// Refreshes public/data/azure-roles.json, which the role finder loads: every built-in Azure role with
// what it grants, and the name of every operation.
//
// The roles and operations come from iann0036/iam-dataset (MIT), which publishes the output of
// `az role definition list` and `az provider operation list` every day. Microsoft's pages (CC BY 4.0)
// list about half of the roles: they give the category, and are compared with the dataset.
//
// `npm run roles` writes the file, and .github/workflows/azure-roles.yml runs it once a week and opens
// a pull request. It is not part of the build: a role on the site only ever changes in a reviewed
// commit. When a source fails or looks wrong, nothing is written and the last file stays.

import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PRIVILEGED, WAYS, covers, grants, packNames } from '../lib/role-finder.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'azure-roles.json');
const DATASET = 'iann0036/iam-dataset';
const DOCS = 'MicrosoftDocs/azure-docs';
const PAGES = 'articles/role-based-access-control/built-in-roles';
const LISTS = ['actions', 'notActions', 'dataActions', 'notDataActions'];

// The site has no curly quotes, dashes or odd spaces, in a table as in a sentence.
const plain = (text) => (text ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015]/g, '-').replace(/\u2026/g, '...').replace(/\s+/g, ' ').trim();
const byName = (a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1);

/** The operation names on each plane, from `az provider operation list`. */
export function operationNames(providers) {
    const planes = [new Map(), new Map()];
    for (const provider of providers) {
        for (const op of [...provider.operations, ...provider.resourceTypes.flatMap((t) => t.operations)]) {
            const plane = planes[op.isDataAction ? 1 : 0];
            if (!plane.has(op.name.toLowerCase())) plane.set(op.name.toLowerCase(), op.name);
        }
    }
    return planes.map((plane) => [...plane.values()].sort(byName));
}

/** The roles on one of Microsoft's pages, with the category in its heading. */
export function documentedRoles(page) {
    const category = page.match(/^# Azure built-in roles for (.+)$/m)?.[1].replace(/ roles$/, '').trim();
    return [...page.matchAll(/```json\s*\n(\{[\s\S]*?\n\})\s*\n```/g)].map(([, json]) => ({ category, role: JSON.parse(json) }));
}

const setsOf = (role) => role.permissions.map((p) => ({
    ...Object.fromEntries(LISTS.map((key) => [key, [...new Set((p[key] ?? []).map((a) => a.trim()))]])),
    condition: Boolean(p.condition),
}));
const same = (role) => JSON.stringify(setsOf(role).map((s) => LISTS.map((key) => s[key].map((a) => a.toLowerCase()).sort())).sort());

/** The data file, from what the two sources hold. */
export function buildFile(roles, providers, documented, sources, read) {
    const [control, data] = operationNames(providers);
    const known = [...control.map((name) => ({ name, data: false })), ...data.map((name) => ({ name, data: true }))];
    const pages = new Map(documented.map(({ role, category }) => [role.name, { role, category }]));
    const categories = [...new Set(documented.map((d) => d.category))].sort(byName);
    const ids = new Set(roles.map((r) => r.name));

    const rows = roles.map((role) => {
        const sets = setsOf(role);
        const granted = known.filter((op) => grants({ sets }, op) !== 'no');
        const names = granted.filter((op) => !op.data).map((op) => op.name.toLowerCase());
        const wide = sets.some((s) => s.actions.some((a) => PRIVILEGED.slice(0, 3).includes(a.toLowerCase())));
        const privileged = wide || PRIVILEGED.slice(3).some((p) => names.some((n) => covers(p, n)));
        const ways = WAYS.filter((w) => names.some((n) => w.test.test(n))).map((w) => w.id);
        const packed = sets.map((s) => {
            const lists = [...LISTS.map((key) => s[key]), s.condition ? ['yes'] : []];
            while (lists.length && !lists.at(-1).length) lists.pop();
            return lists;
        });
        return [
            plain(role.roleName), role.name, plain(role.description),
            categories.indexOf(pages.get(role.name)?.category), granted.length, privileged ? 1 : 0, ways.join(' '), ...packed,
        ];
    }).sort((a, b) => byName(a[0], b[0]));

    const blocks = (names) => Object.values(Object.groupBy(names, (n) => n.split('/')[0].toLowerCase())).map(packNames);
    return {
        read, sources,
        documented: {
            roles: pages.size,
            differ: roles.filter((r) => pages.has(r.name) && same(r) !== same(pages.get(r.name).role)).length,
            missing: documented.filter((d) => !ids.has(d.role.name)).map((d) => d.role.roleName).sort(byName),
        },
        categories, roles: rows, operations: blocks(control), dataOperations: blocks(data),
    };
}

/** Why a file must not replace the last one. [] when it may. */
export function problems(file, last) {
    const out = [];
    const count = (list) => list.reduce((sum, block) => sum + block.split('|').length, 0);
    const sizes = (f) => ({ roles: f.roles.length, operations: count(f.operations), 'data operations': count(f.dataOperations), 'documented roles': f.documented.roles });
    const [now, before] = [sizes(file), last ? sizes(last) : {}];
    for (const [what, n] of Object.entries(now)) {
        if (!n || n < (before[what] ?? 0) * 0.95) out.push(`${n} ${what}, and the last file has ${before[what] ?? 0}`);
    }
    // A name goes into a command and into Terraform, so it holds nothing a shell or HCL reads as its own.
    for (const [name] of file.roles) if (!/^[A-Za-z0-9 ()/&,.+-]+$/.test(name)) out.push(`the role name ${JSON.stringify(name)}`);
    for (const block of [...file.operations, ...file.dataOperations]) {
        if (!/^[\w ./:{}$|*-]+$/.test(block)) out.push(`the operation names of ${block.slice(2, 40)}`);
    }
    if (file.documented.missing.length > 20) out.push(`${file.documented.missing.length} documented roles are not in the dataset`);
    return out;
}

/** One role and one resource provider to a line, so a diff shows what changed. */
export function fileText(file) {
    const rows = (list) => `[\n${list.map((row) => JSON.stringify(row)).join(',\n')}\n]`;
    const lists = ['roles', 'operations', 'dataOperations'];
    return `{\n${Object.entries(file).map(([key, value]) => `${JSON.stringify(key)}: ${lists.includes(key) ? rows(value) : JSON.stringify(value)}`).join(',\n')}\n}\n`;
}

async function get(repo, commit, path) {
    const url = `https://raw.githubusercontent.com/${repo}/${commit}/${path}`;
    const reply = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!reply.ok) throw new Error(`${reply.status} from ${url}`);
    return path.endsWith('.json') ? reply.json() : reply.text();
}
// Asked of git, because GitHub's API refuses an address that has made 60 requests in an hour.
const head = (repo) => execFileSync('git', ['ls-remote', `https://github.com/${repo}`, 'HEAD'], { encoding: 'utf8', timeout: 60_000 }).slice(0, 40);

async function main() {
    const [commit, docsCommit] = [head(DATASET), head(DOCS)];
    const index = await get(DOCS, docsCommit, `${PAGES}.md`);
    const categories = [...new Set([...index.matchAll(/\(\.?\/?(?:[\w/-]+\/)?built-in-roles\/([a-z-]+)(?:\.md)?#/g)].map(([, page]) => page))];
    const [roles, providers, ...pages] = await Promise.all([
        get(DATASET, commit, 'azure/built-in-roles-raw.json'),
        get(DATASET, commit, 'azure/provider-operations.json'),
        ...categories.map((page) => get(DOCS, docsCommit, `${PAGES}/${page}.md`)),
    ]);
    const sources = [
        { url: `https://github.com/${DATASET}`, commit, licence: 'MIT, Copyright (c) 2021 Ian Mckay' },
        { url: `https://github.com/${DOCS}`, commit: docsCommit, licence: 'CC BY 4.0' },
    ];
    const file = buildFile(roles, providers, pages.flatMap(documentedRoles), sources, new Date().toISOString().slice(0, 10));
    const last = await readFile(OUT, 'utf8').then(JSON.parse, () => undefined);
    const wrong = problems(file, last);
    if (wrong.length) throw new Error(`nothing was written:\n  ${wrong.join('\n  ')}`);
    await writeFile(OUT, fileText(file));
    const { documented } = file;
    console.log(`azure roles: ${file.roles.length} -> public/data/azure-roles.json`);
    console.log(`  Microsoft's pages have ${documented.roles}: ${documented.differ} grant something else there, and ${documented.missing.length} are not in the dataset (${documented.missing.join(', ')})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
