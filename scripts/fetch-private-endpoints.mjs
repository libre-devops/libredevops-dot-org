#!/usr/bin/env node
// Refreshes public/data/private-endpoints.json, which the private endpoint lookup uses: every Azure
// service with a private endpoint in the commercial cloud, its sub-resources, its private DNS zones
// and the public zones to forward, with the region names and codes that go into them.
//
// The rows come from the private endpoint DNS page in MicrosoftDocs/azure-docs (CC BY 4.0). Each is
// compared with the table inside the libre-devops/private-endpoint/azurerm module, and the ones the
// module cannot look up on its own are marked, so the tool writes their zones out.
//
// `npm run private-endpoints` writes the file and prints every difference. It is run by hand, and it
// is not part of the build. When a source fails or looks wrong, nothing is written.

import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { azurermData } from '../components/azure-naming-data.ts';
import { CAUTIONS } from '../lib/private-endpoint-lookup.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'private-endpoints.json');
const DOCS = 'MicrosoftDocs/azure-docs';
const DNS_PAGE = 'articles/private-link/private-endpoint-dns.md';
const RESOURCE_PAGE = 'articles/private-link/private-endpoint-overview.md';
const BACKUP_PAGE = 'articles/backup/scripts/geo-code-list.md';
const AUTOMATION_PAGE = 'articles/automation/how-to/automation-region-dns-records.md';
const REGIONS = 'Azure/terraform-azurerm-avm-utl-regions';
const MODULE = 'private-endpoint/azurerm';

/** Each footnote of the commercial tables, by what it says: the numbers mean other things in the other clouds. */
const FOOTNOTES = [
    ['acr', /do not deploy this as an additional zone.*privatelink\.azurecr\.io/],
    ['iothub', /built-in Event Hubs-compatible endpoint/],
    ['scm', /second record is for source control management.*don't deploy this as an additional zone/],
    ['foundry', /zone that corresponds to each public endpoint suffix/],
    ['partitioned', /partitioned DNS, configure the zones required by your namespace/],
];
/** A placeholder that only the resource itself can fill has a caution too. */
const PLACEHOLDERS = { '{subzone}': 'aks', '{partitionId}': 'swa', '{dnsPrefix}': 'mi' };

const key = (type, sub) => `${type}|${sub}`.toLowerCase();
const regionKey = (name) => name.toLowerCase().replaceAll(' ', '');
const lines = (cell) => (cell ?? '').split(/<\/?br\s*\/?>/i).map((s) => s.trim()).filter(Boolean);
const tableRows = (text) => text.split('\n').filter((l) => /^(> )?\|/.test(l) && !/^(> )?\| ?-/.test(l))
    .map((l) => l.replace(/^(> )?\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim()));

/** The commercial tables of the DNS page. */
export function dnsRows(page) {
    const text = page.split(/^## Commercial$/m)[1]?.split(/^## Government$/m)[0];
    if (!text) throw new Error('the DNS page has no Commercial section');
    const footnotes = {};
    for (const [, number, note] of text.matchAll(/^<sup>(\d+)<\/sup>(.+)$/gm)) {
        const known = FOOTNOTES.find(([, says]) => says.test(note));
        if (!known) throw new Error(`footnote ${number} is new or has changed: ${note.slice(0, 120)}`);
        footnotes[number] = known[0];
    }
    const rows = new Map();
    for (const [head, subs, zones, forwarders] of tableRows(text)) {
        const [, service, type] = head.match(/^(.*) \((Microsoft\.[\w./]+)\)$/) ?? [];
        if (!service) {
            if (head !== 'Private link resource type') throw new Error(`cannot read the row ${head}`);
            continue;
        }
        const row = {
            service, type, subs: lines(subs),
            zones: lines(zones).map((zone) => {
                const [, name, mark] = zone.match(/^([^<\s]+)(?:<sup>(\d+)<\/sup>)?$/) ?? [];
                if (!name || (mark && !footnotes[mark])) throw new Error(`cannot read the zone ${zone} of ${service}`);
                const note = footnotes[mark] ?? PLACEHOLDERS[Object.keys(PLACEHOLDERS).find((p) => name.includes(p))];
                return note ? { name, note } : { name };
            }),
            // The IoT Central row lists three privatelink zones here. On-premises DNS forwards the public one.
            forwarders: lines(forwarders).map((f) => f.replace(/^privatelink\./, '')),
        };
        // Service Bus is in two of the tables.
        rows.set(JSON.stringify(row), row);
    }
    return [...rows.values()];
}

/** The resource types on the private link resource page: name, type and sub-resources. */
export function resourceRows(page) {
    const start = page.indexOf('| Private-link resource name');
    if (start < 0) throw new Error('the resource page has no table');
    return tableRows(page.slice(start).split('\n\n')[0]).slice(1).map(([service, type, subs]) => ({ service, type, subs }));
}

/** The commercial regions as [name, display name, Azure Backup code, Azure Automation code]. */
export function regionRows(list, backupPage, automationPage) {
    const backup = {};
    for (const [, code, name] of backupPage.matchAll(/GeoCode="(\w+)"\s+RegionName="([^"]+)"/g)) backup[regionKey(name)] ??= code.toLowerCase();
    const automation = {};
    const current = automationPage.split('### Support for Private Link')[1] ?? '';
    for (const [, name, code] of current.matchAll(/^\| ([^|]+) \|.*?\.webhook\.(\w+)\.azure-automation\.net/gm)) automation[regionKey(name)] = code;
    // The list has a subscription id in every entry. Only the two names are read.
    return list.locals.locations_cached.value
        .filter((r) => r.metadata.regionType === 'Physical' && !/(stg|euap)$/.test(r.name))
        .map((r) => [r.name, r.displayName, backup[r.name] ?? '', automation[r.name] ?? ''])
        .sort((a, b) => a[1].localeCompare(b[1], 'en-GB'));
}

/** The module's own table and region codes, out of its Terraform. */
export function moduleTable(terraform) {
    const [table, codes] = terraform.split('private_dns_zone_region_codes_builtin = {');
    const zones = {};
    let type;
    for (const line of table.split('\n')) {
        type = line.match(/^ {4}"(microsoft\.[^"]+)" = \{/)?.[1] ?? type;
        const [, sub, list] = line.match(/^ {6}"([^"]+)"\s+= \[(.*)\]/) ?? [];
        if (sub) zones[key(type, sub)] = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    }
    return { zones, codes: Object.fromEntries([...(codes ?? '').matchAll(/"(\w+)"\s+= "(\w+)"/g)].map((m) => [m[1], m[2]])) };
}

const wanted = (row) => row.zones.filter((z) => !z.note || CAUTIONS[z.note].use === 'always').map((z) => z.name);
const sorted = (list) => [...list].sort().join(' ');

/** Every place the module and the pages differ, a line each. */
export function differences(rows, regions, table) {
    const out = [];
    const seen = new Set();
    for (const row of rows) {
        for (const sub of row.subs) {
            const has = table.zones[key(row.type, sub)];
            seen.add(key(row.type, sub));
            if (!has) out.push(`${row.service}, ${sub}: not in the module's table`);
            else if (sorted(has) !== sorted(wanted(row))) out.push(`${row.service}, ${sub}: the module has ${has.join(', ')}, and the page ${wanted(row).join(', ')}`);
            else for (const z of row.zones) if (!has.includes(z.name)) out.push(`${row.service}, ${sub}: the module leaves out ${z.name} (${z.note})`);
        }
    }
    for (const k of Object.keys(table.zones)) if (!seen.has(k)) out.push(`${k}: in the module's table and not on the page`);
    for (const [name, , code] of regions) if ((table.codes[name] ?? '') !== code) out.push(`${name}: Azure Backup code ${code || 'none'}, and the module has ${table.codes[name] ?? 'none'}`);
    return out;
}

/** The data file, from what the sources hold. */
export function buildFile({ dns, resources, backup, automation, regions, terraform }, about) {
    const table = moduleTable(terraform);
    const list = regionRows(regions, backup, automation);
    const pageRows = dnsRows(dns);
    const rows = pageRows.map((row) => {
        const example = azurermData.find((r) => r.namespace.toLowerCase() === row.type.toLowerCase())?.example;
        const looksUp = row.subs.every((sub) => sorted(table.zones[key(row.type, sub)] ?? []) === sorted(wanted(row)));
        return { ...row, ...(example && { example }), ...(looksUp && { module: true }) };
    });
    const [, month, day, year] = dns.match(/^ms\.date: (\d+)\/(\d+)\/(\d+)$/m) ?? [];
    const types = new Set(rows.map((r) => r.type.toLowerCase()));
    return {
        file: {
            ...about,
            changed: `${year}-${month}-${day}`,
            regions: list,
            moduleGaps: list.filter(([name, , code]) => (table.codes[name] ?? '') !== code).map(([name]) => name),
            rows,
            noZone: resourceRows(resources).filter((r) => !types.has(r.type.toLowerCase())).map(({ service, type }) => ({ service, type })),
        },
        differs: differences(pageRows, list, table),
    };
}

/** Why a file must not replace the last one. [] when it may. */
export function problems(file, last) {
    const out = [];
    for (const what of ['rows', 'regions', 'noZone']) {
        const [now, before] = [file[what].length, last?.[what].length ?? 0];
        if (!now || now < before * 0.95) out.push(`${now} ${what}, and the last file has ${before}`);
    }
    if (!/^\d{4}-\d\d-\d\d$/.test(file.changed)) out.push(`the date of the DNS page: ${file.changed}`);
    // All of it goes into Terraform or a DNS server.
    const name = /^[a-z0-9.-]*(\{(regionName|regionCode|region|dnsPrefix|partitionId|subzone|cachename)\}[a-z0-9.-]*)*$/;
    for (const row of file.rows) {
        if (!row.subs.length || !row.zones.length || !row.forwarders.length) out.push(`${row.service} has an empty cell`);
        for (const sub of row.subs) if (!/^\w+$/.test(sub)) out.push(`the sub-resource ${JSON.stringify(sub)}`);
        for (const zone of [...row.zones.map((z) => z.name), ...row.forwarders]) if (!name.test(zone)) out.push(`the zone ${JSON.stringify(zone)}`);
    }
    for (const [region, , ...codes] of file.regions) if (!/^[a-z0-9]+$/.test(region) || !codes.every((c) => /^[a-z0-9]*$/.test(c))) out.push(`the region ${region}`);
    return out;
}

/** One row and one region to a line, so a diff shows what changed. */
export function fileText(file) {
    return `{\n${Object.entries(file).map(([k, value]) => `${JSON.stringify(k)}: ${['regions', 'rows', 'noZone'].includes(k)
        ? `[\n${value.map((row) => JSON.stringify(row)).join(',\n')}\n]` : JSON.stringify(value)}`).join(',\n')}\n}\n`;
}

async function get(url) {
    const reply = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!reply.ok) throw new Error(`${reply.status} from ${url}`);
    return url.endsWith('.json') || url.includes('/v1/') ? reply.json() : reply.text();
}
const raw = (repo, commit, path) => get(`https://raw.githubusercontent.com/${repo}/${commit}/${path}`);
// Asked of git, because GitHub's API refuses an address that has made 60 requests in an hour.
const head = (repo) => execFileSync('git', ['ls-remote', `https://github.com/${repo}`, 'HEAD'], { encoding: 'utf8', timeout: 60_000 }).slice(0, 40);

async function main() {
    const [commit, regionsCommit] = [head(DOCS), head(REGIONS)];
    const { version } = await get(`https://registry.terraform.io/v1/modules/libre-devops/${MODULE}`);
    const [dns, resources, backup, automation, regions, terraform] = await Promise.all([
        ...[DNS_PAGE, RESOURCE_PAGE, BACKUP_PAGE, AUTOMATION_PAGE].map((path) => raw(DOCS, commit, path)),
        raw(REGIONS, regionsCommit, 'modules/cached-data/locations.tf.json'),
        raw('libre-devops/terraform-azurerm-private-endpoint', version, 'private_dns_zone_table.tf'),
    ]);
    const { file, differs } = buildFile({ dns, resources, backup, automation, regions, terraform }, {
        read: new Date().toISOString().slice(0, 10),
        moduleVersion: version,
        sources: [
            { url: `https://github.com/${DOCS}`, commit, licence: 'CC BY 4.0' },
            { url: `https://github.com/${REGIONS}`, commit: regionsCommit, licence: 'MIT, Copyright (c) Microsoft Corporation' },
        ],
    });
    const last = await readFile(OUT, 'utf8').then(JSON.parse, () => undefined);
    const wrong = problems(file, last);
    if (wrong.length) throw new Error(`nothing was written:\n  ${wrong.join('\n  ')}`);
    await writeFile(OUT, fileText(file));
    console.log(`private endpoints: ${file.rows.length} rows, ${file.regions.length} regions -> public/data/private-endpoints.json`);
    console.log(`the module ${version} and the pages differ in ${differs.length} places:\n  ${differs.join('\n  ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
