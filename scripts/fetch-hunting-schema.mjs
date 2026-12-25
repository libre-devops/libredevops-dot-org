#!/usr/bin/env node
// Refreshes lib/generated/hunting-schema.json: the names and types of the columns of the Defender XDR
// advanced hunting tables and of the tables a Sentinel workspace has, for the query check tool.
//
// Run it by hand (`npm run schema`, or `just schema`), read the diff, then set `checked` for the tool
// in lib/tools.ts. It is not part of the build: a page that changes shape stops the script and the
// copy in the repository stays. Names and types are taken, and nothing else of the pages.
//
// The site refuses a reader in a hurry, so it reads a page a second and takes about six minutes. Give
// it a folder (`npm run schema -- /tmp/pages`) and it keeps each page there, to carry on from after a stop.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'generated', 'hunting-schema.json');
const DEFENDER = 'https://learn.microsoft.com/en-us/defender-xdr/';
const MONITOR = 'https://learn.microsoft.com/en-us/azure/azure-monitor/reference/';

// The workspace tables with columns: the Security category, and these, which security queries also read.
// (The category leaves out Dynamics365Activity, IdentityInfo and SecurityIncident, though each has its page.)
// Any other table in the reference is known by name only, to keep the file small.
const ALSO = [
    'AKSAudit', 'AKSAuditAdmin', 'AKSControlPlane', 'AppDependencies', 'AppEvents', 'AppExceptions', 'AppRequests', 'AppTraces',
    'AZFWApplicationRule', 'AZFWNetworkRule', 'AZKVAuditLogs', 'AzureMetrics', 'ContainerLogV2', 'DnsEvents', 'Dynamics365Activity',
    'Heartbeat', 'IdentityInfo', 'LAQueryLogs', 'Operation', 'Perf', 'SecurityIncident', 'StorageBlobLogs', 'Usage', 'VMConnection', 'W3CIISLog',
];

// The pages are written by hand, and name a type in more ways than Kusto does.
const TYPES = {
    bool: 'bool', boolean: 'bool', 'nullable bool': 'bool', datetime: 'datetime', decimal: 'decimal', double: 'real', real: 'real',
    dynamic: 'dynamic', object: 'dynamic', enum: 'string', string: 'string', guid: 'guid', int: 'int', integer: 'int', long: 'long',
    timespan: 'timespan',
};

/** The first two cells of each row of the tables headed `head`. */
function rows(text, head) {
    const found = [];
    let wanted = false;
    for (const line of text.split('\n')) {
        if (!line.startsWith('|')) { wanted = false; continue; }
        const cells = line.replace(/^\||\|\s*$/g, '').split('|').map((cell) => cell.trim());
        if (cells[0] === head[0] && cells[1] === head[1]) wanted = true;
        else if (wanted && !/^:?-{3,}/.test(cells[0])) found.push(cells);
    }
    return found;
}

/** "Timestamp:datetime DeviceId ...", in the page's order. A column with no type is a string. */
export function columns(table, text, head) {
    const found = new Map();
    for (const cells of rows(text, head)) {
        const name = cells[0].replaceAll('\\_', '_').match(/^[*`\s]*([A-Za-z_]\w*)[*`\s]*(?:\\?\*|\(Preview\)|\s)*$/)?.[1];
        const type = TYPES[cells[1]?.replaceAll('`', '').trim().toLowerCase()];
        if (!name || !type) throw new Error(`${table}: cannot read the row "${cells.slice(0, 2).join(' | ')}"`);
        found.set(name, type);
    }
    if (!found.size) throw new Error(`${table}: its page lists no columns`);
    return [...found].map(([name, type]) => (type === 'string' ? name : `${name}:${type}`)).join(' ');
}

const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

const FOLDER = process.argv[2];

async function page(url) {
    const kept = FOLDER && join(FOLDER, `${url.split('/').pop()}${url.includes('azure-monitor') ? '.workspace' : ''}.md`);
    if (kept && existsSync(kept)) return readFileSync(kept, 'utf8');
    for (let attempt = 1; ; attempt++) {
        await wait(1);
        const res = await fetch(url, { headers: { Accept: 'text/markdown' } });
        const text = (await res.text()).replaceAll('\r\n', '\n');
        if (res.ok && !text.trimStart().startsWith('<')) {
            if (kept) { mkdirSync(FOLDER, { recursive: true }); writeFileSync(kept, text); }
            return text;
        }
        if (attempt === 6) throw new Error(`${url}: HTTP ${res.status}, or not Markdown`);
        await wait(Number(res.headers.get('retry-after')) || attempt * 60);
    }
}

const updated = (text) => text.match(/^updated_at: (\d{4}-\d{2}-\d{2})/m)?.[1];

/** Reads each table's page, one after the other. */
async function read(pages, head) {
    const found = {};
    for (const [name, url] of [...pages].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
        found[name] = columns(name, await page(url), head);
    }
    return found;
}

async function main() {
    const schema = await page(`${DEFENDER}advanced-hunting-schema-tables`);
    const hunting = new Map([...schema.matchAll(/^\|.*?\[(\w+)\]\((advanced-hunting-[a-z0-9-]+-table)\)/gm)].map(([, name, path]) => [name, DEFENDER + path]));
    if (hunting.size < 60) throw new Error(`The advanced hunting index lists ${hunting.size} tables, fewer than 60.`);

    const category = await page(`${MONITOR}tables-category`);
    const index = await page(`${MONITOR}tables-index`);
    const links = (text) => [...text.matchAll(/^- \[(\w+)\]\((tables\/\w+)\)/gm)].map(([, name, path]) => [name, MONITOR + path]);
    const workspace = new Map(links(category.split(/^### /m).find((part) => part.startsWith('Security\n')) ?? ''));
    if (workspace.size < 200) throw new Error(`The Security category lists ${workspace.size} tables, fewer than 200.`);
    for (const name of ALSO) workspace.set(name, `${MONITOR}tables/${name.toLowerCase()}`);
    workspace.delete('AzureDiagnostics'); // Its columns depend on the resource that writes to it.
    const byName = [...new Set([...links(category), ...links(index)].map(([name]) => name))].filter((name) => !workspace.has(name)).sort((a, b) => a.localeCompare(b, 'en'));

    const defender = await read(hunting, ['Column name', 'Data type']);
    // An advanced hunting table with a page of its own, which the schema index leaves out.
    defender.ThreatIntelEntities ??= columns('ThreatIntelEntities', await page(`${DEFENDER}query-threat-intelligence`), ['Column', 'Type']);

    const result = {
        $comment: 'Column names and types, and nothing else, from https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-schema-tables and https://learn.microsoft.com/en-us/azure/azure-monitor/reference/tables-category. Written by scripts/fetch-hunting-schema.mjs. A column with no type is a string.',
        read: new Date().toISOString().slice(0, 10),
        updated: { defender: updated(schema), sentinel: updated(category) },
        defender,
        sentinel: await read(workspace, ['Column', 'Type']),
        sentinelByName: byName.join(' '),
    };
    await writeFile(OUT, `${JSON.stringify(result, null, 1)}\n`, 'utf8');
    console.log(`${Object.keys(defender).length} advanced hunting tables, ${workspace.size} workspace tables with columns, ${byName.length} by name.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
