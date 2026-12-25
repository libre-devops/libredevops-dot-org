#!/usr/bin/env node
// Writes public/data/azurerm-upgrade.json, which the azurerm 5 upgrade check loads: every resource,
// data source and argument that azurerm 5.0 removed, what it now requires, and what the provider's own
// upgrade guide says about each.
//
// The differences come from the schemas of the last 4.x and the first 5.x release, as
// `terraform providers schema -json` prints them. The sentences come from the 5.0 upgrade guide at the
// newest release, and from the schema's own deprecation message where the guide names no replacement.
// All are MPL-2.0: see THIRD-PARTY-NOTICES.md.
//
// `npm run azurerm-upgrade` writes the file. It needs Terraform, downloads about 110 MB to a temporary
// folder (TMPDIR says where) and deletes it. It is not part of the build. When a source fails or looks
// wrong, nothing is written and the last file stays.

import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compareVersions } from '../lib/module-call-check.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'azurerm-upgrade.json');
const VERSIONS = 'https://registry.terraform.io/v1/providers/hashicorp/azurerm/versions';
const GUIDE = (tag) => `https://raw.githubusercontent.com/hashicorp/terraform-provider-azurerm/v${tag}/website/docs/guides/5.0-upgrade-guide.html.markdown`;

/** Replacements the guide names wrongly, and what the 5.0.0 schema has. */
const CORRECTIONS = [
    ['`url_redirect.destination_path`', '`url_rewrite.destination_path`'],
    ['`url_redirect.preserve_unmatched_path_enabled`', '`url_rewrite.preserve_unmatched_path_enabled`'],
    ['`azurerm_managed_redis_database`', 'the `default_database` block of `azurerm_managed_redis`'],
];

/** The guide with those names put right. A correction it no longer needs is an error, so that it gets taken out. */
export function corrected(guide, corrections = CORRECTIONS) {
    return corrections.reduce((text, [wrong, right]) => {
        if (!text.includes(wrong)) throw new Error(`The guide no longer has ${wrong}. Take it out of CORRECTIONS.`);
        return text.replaceAll(wrong, right);
    }, guide);
}

// The site has no curly quotes, dashes or odd spaces, in a table as in a sentence.
const plain = (text) => text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/ *[\u2013\u2014] */g, ' - ').replace(/\u2026/g, '...').replace(/\s+/g, ' ').trim();
const parent = (path) => path.slice(0, Math.max(0, path.lastIndexOf('.')));

/** Every argument, attribute and nested block of a schema block, by its dotted path. */
export function paths(block, before = '', found = new Map()) {
    // A list of objects is written as a block or as a value, so its attributes have paths too.
    const objects = (type, path) => {
        if (!Array.isArray(type)) return;
        if (type[0] !== 'object') return objects(type[1], path);
        for (const [name, inner] of Object.entries(type[1])) {
            found.set(`${path}.${name}`, { type: inner });
            objects(inner, `${path}.${name}`);
        }
    };
    for (const [name, a] of Object.entries(block.attributes ?? {})) {
        found.set(before + name, { type: a.type, required: Boolean(a.required), settable: Boolean(a.required || a.optional), computed: Boolean(a.computed), advice: a.deprecation_message });
        objects(a.type, before + name);
    }
    for (const [name, b] of Object.entries(block.block_types ?? {})) {
        found.set(before + name, { type: 'block', required: b.min_items > 0, settable: true, computed: false, advice: b.block.deprecation_message });
        paths(b.block, `${before}${name}.`, found);
    }
    return found;
}

/** The sentences under each heading of the guide: { gone, changed } by "resource" or "data", then by name. */
export function guideStatements(text) {
    const found = { resource: { gone: {}, changed: {} }, data: { gone: {}, changed: {} }, provider: [] };
    for (const part of text.replace(/^---$/gm, '').replace(/```[\s\S]*?```/g, '').split(/^#{2,3} (?=\S)/m).slice(1)) {
        const heading = part.split('\n', 1)[0].trim();
        const lines = part.slice(part.indexOf('\n')).split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => plain(l.replace(/^\s*\* /, '')));
        const section = /^(Removed|Breaking Changes in) (Resources|Data Sources)$/.exec(heading);
        if (section) { found.into = found[section[2] === 'Resources' ? 'resource' : 'data'][section[1] === 'Removed' ? 'gone' : 'changed']; continue; }
        const name = /^`(azurerm_\w+)`$/.exec(heading)?.[1];
        if (name && found.into) found.into[name] = lines;
        if (heading === 'Provider-Level Changes') found.provider = lines.flatMap((l) => l.split(/(?<=\.) (?=[A-Z])/)).map((l) => l.replace(/^Additionally, the /, 'The '));
    }
    delete found.into;
    return found;
}

const VERB = / (?:has|have) (?:now )?(?:been|changed)\b| (?:is|are) (?:also )?(?:now|no longer|a new|marked)\b| no longer | now | will now /;
const names = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

/** Which arguments a sentence is about: the names before its verb, with the block they are in. */
export function subjects(sentence) {
    const verb = VERB.exec(sentence);
    const head = (verb ? sentence.slice(0, verb.index) : sentence)
        .replace(/`([\w.]+)` block's `([\w.]+)`/g, '`$1.$2`')
        .replace(/`([\w.]+)` property in the `([\w.]+)` block/g, '`$2.$1`');
    // "The deprecated `Essential` value for the `sku` property"
    const value = /`([^`]+)` value for the (`[^`]+`)/.exec(head);
    return names(value ? value[2] : head);
}

/** The values a sentence says are refused, or undefined when it names none. */
export function refused(sentence) {
    const text = /no longer accepts?(.*?)(?:\. |$)/.exec(sentence)?.[1] ?? /changed from (.*) to /.exec(sentence)?.[1]
        ?? /The deprecated (`[^`]+`) value for/.exec(sentence)?.[1];
    const values = text ? names(text) : [];
    return values.length ? values : undefined;
}

// A guide sentence with one of these names what to write in place of the argument.
const REPLACED = /favour of|superseded|renamed|\bmoved|To disable/;
// Most deprecation messages only repeat that the argument goes. These words mark one that says what to do, or why.
const ADVICE = /favour of|instead|omit |no longer used|always enabled|enabled (?:when|by default)|does not support|non-functional/;
const sentence = (text) => plain(text[0].toUpperCase() + text.slice(1)).replace(/[^.]$/, '$&.');

const isBool = (p) => p?.type === 'bool';
const negative = (path) => /(^|_)(disable|disabled)(_|$)/.test(path.split('.').at(-1));

/** What changed in one resource, data source or the provider, from its two schemas and the guide's sentences. */
export function difference(from, to, sentences) {
    const all = new Set([...from.keys(), ...to.keys()]);
    // The guide leaves the block out for a few arguments. One path that ends the same way is that argument.
    const locate = (name) => {
        if (all.has(name)) return name;
        const ends = [...all].filter((p) => p.endsWith(`.${name}`));
        return ends.length === 1 ? ends[0] : undefined;
    };
    const removed = {};
    const required = {};
    const inverted = {};
    const changed = [];
    // Still there to read, and no longer there to set.
    const readable = [];
    const lost = (p) => from.has(p) && (!to.has(p) || (from.get(p).settable && !to.get(p).settable));
    for (const p of from.keys()) if (lost(p) && !(parent(p) && lost(parent(p)))) {
        removed[p] = [];
        if (to.has(p)) readable.push(p);
    }
    // An argument in a block that is new in 5 cannot be missing from code written for 4.
    for (const [p, b] of to) if (b.required && !from.get(p)?.required && (!parent(p) || from.has(parent(p)))) required[p] = '';

    const unplaced = [];
    for (const text of sentences) {
        const about = subjects(text).map(locate);
        if (!about.length || about.includes(undefined)) unplaced.push(text);
        for (const p of about.filter(Boolean)) {
            const last = text.split('. ').at(-1);
            if (lost(p)) {
                (removed[p] ??= []).push(text);
                const next = names(text.slice(VERB.exec(text)?.index ?? 0)).map(locate).find((n) => n && n !== p && to.has(n));
                if (next && isBool(from.get(p)) && isBool(to.get(next)) && negative(p) !== negative(next)) inverted[p] = next;
                // "... in favour of `x`. This property is also now Required."
                if (next && /required/i.test(last) && next in required) required[next] = text;
            } else if (p in required && /required/i.test(text)) required[p] = text;
            else if (!from.has(p)) continue; // Named as new in 5, so code written for 4 cannot have it.
            else if (/now defaults? to|no longer computed|default to empty/i.test(text)) {
                // Said of an argument whose schema did not change: there is nothing to act on.
                if (/default/.test(text) || (from.get(p).computed && !to.get(p).computed)) changed.push({ path: p, text, unset: true });
                else unplaced.push(text);
            } else changed.push({ path: p, text, ...(refused(text) && { values: refused(text) }) });
        }
    }
    for (const [p, texts] of Object.entries(removed)) {
        const advice = from.get(p)?.advice;
        if (advice && ADVICE.test(advice) && !texts.some((t) => REPLACED.test(t))) texts.push(sentence(advice));
    }
    const entry = {
        ...(Object.keys(removed).length && { removed }),
        ...(Object.keys(required).length && { required }),
        ...(Object.keys(inverted).length && { inverted }),
        ...(readable.length && { readable }),
        ...(changed.length && { changed }),
    };
    return { entry, unplaced };
}

/** The data file and what could not be joined, from two provider schemas and the text of the guide. */
export function buildFile(from, to, guide, versions, read) {
    const said = guideStatements(guide);
    const types = new Set([...Object.keys(to.resource_schemas), ...Object.keys(to.data_source_schemas), ...Object.keys(from.resource_schemas), ...Object.keys(from.data_source_schemas)]);
    const file = { read, ...versions, resource: {}, data: {}, provider: {} };
    const loose = { goneUnsaid: [], removedUnsaid: [], requiredUnsaid: [], unplaced: [], empty: [], unknown: [] };
    const note = (label, { entry, unplaced }) => {
        for (const [p, texts] of Object.entries(entry.removed ?? {})) if (!texts.length) loose.removedUnsaid.push(`${label}.${p}`);
        const words = names(Object.values(entry.removed ?? {}).flat().join(' ')).map((n) => n.split('.').at(-1));
        for (const [p, text] of Object.entries(entry.required ?? {})) if (!text && !words.includes(p.split('.').at(-1))) loose.requiredUnsaid.push(`${label}.${p}`);
        loose.unplaced.push(...unplaced.map((t) => `${label}: ${t}`));
        return entry;
    };
    for (const [kind, key] of [['resource', 'resource_schemas'], ['data', 'data_source_schemas']]) {
        const { gone, changed } = said[kind];
        for (const [name, texts] of Object.entries({ ...gone, ...changed })) if (!texts.length) loose.empty.push(`${kind} ${name}`);
        // The guide also lists what a late 4.x release had already removed.
        for (const name of [...new Set([...Object.keys(from[key]), ...Object.keys(gone)])].sort()) {
            if (!to[key][name]) {
                if (!gone[name]) loose.goneUnsaid.push(`${kind} ${name}`);
                file[kind][name] = { gone: gone[name]?.join(' ') ?? '' };
                continue;
            }
            const [old, now] = [paths(from[key][name].block), paths(to[key][name].block)];
            const entry = note(`${kind} ${name}`, difference(old, now, changed[name] ?? []));
            const known = [...old.keys(), ...now.keys()];
            loose.unknown.push(...names((changed[name] ?? []).join(' ')).filter((n) => /^[a-z]\w*\.[\w.]+$/.test(n) && !n.startsWith('azurerm_') && !known.some((p) => p === n || p.endsWith(`.${n}`))).map((n) => `${kind} ${name}: ${n}`));
            if (Object.keys(entry).length) file[kind][name] = entry;
        }
        const replacements = names(Object.values({ ...gone, ...changed }).flat().join(' ')).map((n) => n.split('.')[0]).filter((n) => /^azurerm_/.test(n));
        loose.unknown.push(...new Set(replacements.filter((n) => !types.has(n)).map((n) => `${kind}: ${n}`)));
        loose.unplaced.push(...Object.keys(gone).filter((n) => to[key][n]).map((n) => `${kind} ${n}: listed as removed, and it is in the 5.x schema`));
        loose.unplaced.push(...Object.keys(changed).filter((n) => !from[key][n]).map((n) => `${kind} ${n}: not in the 4.x schema`));
    }
    // The provider's part of the guide is an article. Keep the sentences that say what happened to a setting.
    const [a, b] = [paths(from.provider.block), paths(to.provider.block)];
    const about = said.provider.filter((s) => /removed\.$|has been moved|now defaults to `/.test(s) && subjects(s).some((n) => a.has(n)));
    file.provider = note('provider', difference(a, b, about));
    // The guide says this one without naming the block, which 5.0 has under `features` only.
    const validation = said.provider.find((s) => /^The enhanced validation feature.* now defaults to disabled/.test(s));
    if (validation && b.has('features.enhanced_validation')) (file.provider.changed ??= []).push({ path: 'features.enhanced_validation', text: validation, unset: true });
    return { file, loose };
}

async function get(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    return res;
}

/** The provider's schemas at one version. `init` checks HashiCorp's signature on the download. */
async function schemas(version) {
    const dir = await mkdtemp(join(tmpdir(), 'azurerm-schema-'));
    try {
        await writeFile(join(dir, 'main.tf'), `terraform {\n  required_providers {\n    azurerm = {\n      source  = "hashicorp/azurerm"\n      version = "${version}"\n    }\n  }\n}\n`);
        const terraform = (...args) => execFileSync('terraform', args, { cwd: dir, maxBuffer: 512 * 1024 * 1024, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
        terraform('init', '-input=false', '-no-color');
        return JSON.parse(terraform('providers', 'schema', '-json')).provider_schemas['registry.terraform.io/hashicorp/azurerm'];
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

async function main() {
    const released = (await (await get(VERSIONS)).json()).versions.map((v) => v.version).filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareVersions);
    const from = released.findLast((v) => v.startsWith('4.'));
    const to = released.find((v) => v.startsWith('5.'));
    const guide = released.findLast((v) => v.startsWith('5.'));
    const text = corrected(await (await get(GUIDE(guide))).text());
    const { file, loose } = buildFile(await schemas(from), await schemas(to), text, { from, to, guide }, new Date().toISOString().slice(0, 10));

    const gone = (kind) => Object.values(file[kind]).filter((e) => 'gone' in e).length;
    if (gone('resource') < 30 || Object.keys(file.resource).length < 100 || loose.empty.length || loose.goneUnsaid.length || loose.unknown.length) {
        throw new Error(`The sources do not look right, so nothing was written: ${JSON.stringify({ gone: gone('resource'), empty: loose.empty, unsaid: loose.goneUnsaid, unknown: loose.unknown })}`);
    }
    await writeFile(OUT, `${JSON.stringify(file)}\n`);
    console.log(`azurerm ${from} to ${to}, guide at ${guide}: ${gone('resource')} resources and ${gone('data')} data sources removed.`);
    for (const [what, list] of Object.entries(loose)) console.log(`${what}: ${list.length}${list.map((l) => `\n  ${l}`).join('')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
