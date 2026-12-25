#!/usr/bin/env node
// Compares components/security-tables-data.ts, the Defender XDR and Sentinel tables reference, with
// public pages, and prints what differs: table names, table plans, preview flags and the list of
// tables ISOC includes for 90 days. It changes nothing. Exits 1 when something differs.
//
// Run it with `npm run tables` (or `just tables`). The weekly "Reference data" workflow runs it too.
// Descriptions, sources, licences and Sentinel cost have no list to compare with: read those by hand.

import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LEARN = 'https://learn.microsoft.com/en-us';

export const SOURCES = {
    /** Every Log Analytics table with its category and columns, as JSON. */
    metadata: 'https://api.loganalytics.io/v1/metadata',
    /** Which tables support the Basic plan and the data lake (Auxiliary). */
    features: `${LEARN}/azure/azure-monitor/reference/tables-features`,
    /** Every advanced hunting table, with its preview flag. */
    schema: `${LEARN}/defender-xdr/advanced-hunting-schema-tables`,
    /** The tables ISOC includes for 90 days. */
    isoc: `${LEARN}/defender-xdr/integrated-security-operations-data-billing-retention`,
};

/** Differences that are right as they are, with the reason. Remove one when its reason no longer holds. */
export const KNOWN = {
    'not here: MDECustomCollectionDeviceFileEvents': 'its page redirects to the table index, so there is nothing to link to',
    'not in the schema reference: SyntheticMediaDetectionEvents': 'it has a page of its own that the reference does not list',
    'not in the schema reference: ThreatIntelEntities': 'it is on the threat intelligence page',
    'preview: CloudProcessEvents': 'generally available since June 2026, in What\'s new in Microsoft Defender XDR',
    'preview: DisruptionAndResponseEvents': 'generally available since June 2026, in What\'s new in Microsoft Defender XDR',
};

/** The tables in Azure Monitor's Security category. */
export function securityCategory(metadata) {
    return metadata.categories?.find((c) => c.id === 'security')?.related?.tables ?? [];
}

/** Each table's plans, from the rows of the table features page. A picture in a column means yes. */
export function plansFrom(markdown) {
    const plans = new Map();
    for (const line of markdown.split('\n')) {
        const row = /^\| \[([^\]]+)\]\(tables\/[^)]+\) \|([^|]*)\|([^|]*)\|/.exec(line);
        if (!row) continue;
        const names = ['Analytics', row[2].trim() && 'Basic', row[3].trim() && 'Lake'].filter(Boolean);
        plans.set(row[1].replaceAll('\\_', '_'), names.length === 1 ? 'Analytics only' : names.join(', '));
    }
    return plans;
}

/** Each advanced hunting table, and whether the schema reference marks it as preview. */
export function schemaFrom(markdown) {
    return new Map([...markdown.matchAll(/^\| \*\*\[(\w+)\]\([^)]*\)\*\*( \(Preview\))?/gm)].map((m) => [m[1], Boolean(m[2])]));
}

/** The table names in the section that lists what is kept for 90 days. */
export function isocFrom(markdown) {
    const section = markdown.split(/^### 90-day retention$/m)[1]?.split(/^###? /m)[0] ?? '';
    return new Set([...section.matchAll(/`([A-Z]\w+)`/g)].map((m) => m[1]));
}

/** Everything that differs, as `what: Table` and a detail. */
export function differences(rows, { category, plans, schema, isoc }) {
    const found = [];
    const add = (what, detail = '') => found.push({ what, detail });
    const names = new Map(rows.map((r) => [r.table.toLowerCase(), r.table]));

    for (const table of new Set([...category, ...schema.keys(), ...isoc])) {
        const here = names.get(table.toLowerCase());
        if (!here) add(`not here: ${table}`);
        else if (here !== table) add(`spelt differently: ${here}`, `it is ${table}`);
    }
    for (const r of rows) {
        const want = plans.get(r.table);
        // A table the connector cannot send has no plan here, whatever the feature list says.
        if (want && r.cost !== 'Not exportable' && r.plans !== want) add(`plans: ${r.table}`, `${r.plans ?? 'not stated'} here, ${want} there`);

        if (r.home !== 'Log Analytics' && !schema.has(r.table)) add(`not in the schema reference: ${r.table}`);
        if (schema.has(r.table) && r.status !== 'Deprecated' && (r.status === 'Preview') !== schema.get(r.table)) {
            add(`preview: ${r.table}`, schema.get(r.table) ? 'preview there, not here' : 'preview here, not there');
        }
        const included = r.isoc === '90 days included' && r.home !== 'Log Analytics';
        if (included !== isoc.has(r.table)) add(`ISOC 90 days: ${r.table}`, included ? 'included here, not there' : 'included there, not here');
    }
    return found;
}

async function read(url, as) {
    const reply = await fetch(url, { headers: as === 'text' ? { accept: 'text/markdown' } : {}, signal: AbortSignal.timeout(120_000) });
    if (!reply.ok) throw new Error(`${reply.status} from ${url}`);
    return reply[as]();
}

async function main() {
    const [metadata, features, schemaPage, isocPage] = await Promise.all([
        read(SOURCES.metadata, 'json'), read(SOURCES.features, 'text'), read(SOURCES.schema, 'text'), read(SOURCES.isoc, 'text'),
    ]);
    const sources = { category: securityCategory(metadata), plans: plansFrom(features), schema: schemaFrom(schemaPage), isoc: isocFrom(isocPage) };
    // A page that changed its layout reads as empty, which is not the same as "nothing differs".
    for (const [name, least] of Object.entries({ category: 200, plans: 700, schema: 50, isoc: 30 })) {
        const size = sources[name].size ?? sources[name].length;
        if (size < least) throw new Error(`read only ${size} tables for "${name}": its page has changed, so update this script`);
    }

    const { securityTables } = await import(join(ROOT, 'components', 'security-tables-data.ts'));
    const all = differences(securityTables, sources);
    const open = all.filter((d) => !KNOWN[d.what]);
    const stale = Object.keys(KNOWN).filter((what) => !all.some((d) => d.what === what));

    console.log(`${securityTables.length} tables compared: ${open.length} differences, ${all.length - open.length} known`);
    for (const { what, detail } of open) console.log(`  ${what}${detail && `: ${detail}`}`);
    for (const what of stale) console.log(`  no longer differs, so remove it from KNOWN: ${what}`);
    process.exitCode = open.length || stale.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await main();
}
