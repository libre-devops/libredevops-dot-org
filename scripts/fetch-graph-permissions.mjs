#!/usr/bin/env node
// Refreshes the two files the Graph permission finder loads (lib/graph-permission-finder.ts reads them):
//
//   public/data/graph-permissions.json   every published Microsoft Graph call and the permissions it takes
//   public/data/graph-commands.json      the call behind each Microsoft Graph PowerShell command
//
// Run it by hand (`npm run graph-permissions`), read the diff, and commit it. Microsoft updates the first
// source every few days. It is not part of the build. Nothing is written unless every source was
// read and look right, so the committed copy is always the last good one.
//
// The permissions reference corrects the first source: it has the forms each permission really comes in,
// and which of them an administrator has to consent to.
//
// Sources: permissions/new/permissions.json in microsoftgraph/microsoft-graph-devx-content
// (MIT, Copyright (c) 2020 Microsoft Graph), MgCommandMetadata.json in microsoftgraph/msgraph-sdk-powershell
// (MIT, Copyright 2019 Microsoft Graph) and concepts/permissions-reference.md in
// microsoftgraph/microsoft-graph-docs-contrib (CC BY 4.0, Microsoft). The cut follows extract/build_index.py of the graph-permission-lookup
// skill in libre-devops/copilot-agents (MIT).

import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

import { APPLICATION, buildIndex, DELEGATED, findTemplate } from '../lib/graph-permission-finder.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const SCHEMES = { Application: APPLICATION, DelegatedWork: DELEGATED };

/**
 * Calls the published file leaves out, or marks wrongly, as their own pages have them. The first name
 * is the least privileged one.
 */
const FROM_PAGES = {
    // https://learn.microsoft.com/en-us/graph/api/group-post-members (a device or a service principal
    // as the new member needs one more, for reading or writing that object)
    'POST /groups/{id}/members/$ref': ['GroupMember.ReadWrite.All'],
    // https://learn.microsoft.com/en-us/graph/api/administrativeunit-post-members
    'POST /directory/administrativeunits/{id}/members/$ref': ['AdministrativeUnit.ReadWrite.All'],
    // https://learn.microsoft.com/en-us/graph/api/user-post-users
    'POST /users': ['User.Create'],
    // https://learn.microsoft.com/en-us/graph/api/user-update
    'PATCH /users/{id}': ['User.ReadUpdate.All', 'User.ReadWrite.All'],
    // https://learn.microsoft.com/en-us/graph/api/organization-update
    'PATCH /organization/{id}': ['Organization.ReadWrite.All'],
    // https://learn.microsoft.com/en-us/graph/api/intune-devices-manageddevice-wipe
    'POST /devicemanagement/manageddevices/{id}/wipe': ['DeviceManagementManagedDevices.PrivilegedOperations.All'],
    // https://learn.microsoft.com/en-us/graph/api/directory-list-devicelocalcredentials
    'GET /directory/devicelocalcredentials': ['DeviceLocalCredential.ReadBasic.All', 'DeviceLocalCredential.Read.All'],
    // https://learn.microsoft.com/en-us/graph/api/devicelocalcredentialinfo-get
    'GET /directory/devicelocalcredentials/{id}': ['DeviceLocalCredential.ReadBasic.All', 'DeviceLocalCredential.Read.All'],
};
/** The published file does not level a permission it does not have. 3 is the level of most that reach the whole tenant. */
const LEVEL = 3;

const bits = (names) => names.reduce((sum, name) => sum | (SCHEMES[name.trim()] ?? 0), 0);

/** "least=DelegatedWork,Application;AlsoRequires=Policy.Read.All" as { least, also }. */
export function parseMark(value) {
    const out = { least: 0, also: [] };
    for (const part of value.split(';')) {
        const [key, rest = ''] = part.trim().split('=');
        if (key.toLowerCase() === 'least') out.least = bits(rest.split(','));
        if (key.toLowerCase() === 'alsorequires') out.also = rest.split(',').map((s) => s.trim()).filter(Boolean);
    }
    return out;
}

/** The permissions reference as { name: { forms, admin } }: the forms it comes in, and whether an admin consents to the delegated one. */
export function readReference(markdown) {
    const found = new Map();
    for (const section of markdown.split(/^### /m).slice(1)) {
        const row = (label) => new RegExp(`^\\| *${label} *\\|([^|]*)\\|([^|]*)\\|`, 'm').exec(section)?.slice(1).map((cell) => cell.trim());
        const ids = row('Identifier');
        if (!ids) continue;
        const has = ids.map((id) => /^[0-9a-f-]{36}$/i.test(id));
        found.set(section.split(/\s/, 1)[0], { forms: (has[0] ? APPLICATION : 0) | (has[1] ? DELEGATED : 0), admin: row('AdminConsentRequired')?.[1] === 'Yes' });
    }
    return found;
}

/**
 * The published file, cut to what the page needs. Many calls take the same permissions, so each list
 * is written once in `sets` and a path points at it by number.
 *
 * Where the reference has a permission but not in the form the file gives, there is nothing to grant.
 * Calendars.ReadBasic for an application is one: the permission is Calendars.ReadBasic.All. The .All
 * takes its place when there is one, and otherwise the entry goes.
 */
export function cutPermissions(raw, reference) {
    const added = Object.values(FROM_PAGES).flat().filter((name) => !raw.permissions[name] && reference.has(name));
    const names = [...new Set([...Object.keys(raw.permissions), ...added])].sort();
    const at = new Map(names.map((name, i) => [name, i]));
    const permissions = names.map((name) => {
        if (!raw.permissions[name]) return [name, LEVEL, LEVEL, reference.get(name).admin ? 1 : 0];
        const { schemes, authorizationType } = raw.permissions[name];
        const level = (scheme) => (schemes[scheme] ? schemes[scheme].privilegeLevel ?? 0 : 0);
        const row = [name, level('Application'), level('DelegatedWork'), reference.get(name)?.admin ?? schemes.DelegatedWork?.requiresAdminConsent ? 1 : 0];
        if (authorizationType === 'RSC') return [...row, 1];
        return reference.has(name) ? row : [...row, 2];
    });
    /** [name to use, forms] for each part of what the file allows. */
    const real = (name, forms) => {
        if (raw.permissions[name].authorizationType === 'RSC' || !reference.has(name)) return [[name, forms]];
        const right = forms & reference.get(name).forms;
        const wrong = forms & ~right;
        const other = `${name}.All`;
        return [[name, right], [other, at.has(other) ? wrong & (reference.get(other)?.forms ?? 0) : 0]].filter(([, f]) => f);
    };

    const calls = new Map();
    for (const name of names) {
        for (const { schemeKeys, methods, paths } of raw.permissions[name]?.pathSets ?? []) {
            const uses = real(name, bits(schemeKeys));
            if (!uses.length) continue;
            for (const [full, value] of Object.entries(paths)) {
                const path = full.split('?')[0].toLowerCase();
                const { least, also } = parseMark(value);
                for (const method of methods) {
                    const key = `${method.toUpperCase()} ${path}`;
                    if (!calls.has(key)) calls.set(key, new Map());
                    for (const [use, forms] of uses) {
                        const row = calls.get(key).get(use) ?? { allowed: 0, least: 0, also: new Set() };
                        row.allowed |= forms;
                        row.least |= least & forms;
                        for (const other of also) if (at.has(other)) row.also.add(at.get(other));
                        calls.get(key).set(use, row);
                    }
                }
            }
        }
    }

    for (const [key, allowed] of Object.entries(FROM_PAGES)) {
        if (!allowed.every((name) => at.has(name))) continue;
        const rows = calls.get(key) ?? new Map();
        for (const row of rows.values()) row.least = 0;
        allowed.forEach((name, i) => rows.set(name, { allowed: APPLICATION | DELEGATED, least: i ? 0 : APPLICATION | DELEGATED, also: new Set() }));
        calls.set(key, rows);
    }

    const sets = new Map();
    const paths = {};
    for (const key of [...calls.keys()].sort()) {
        const [method, path] = key.split(' ');
        const rows = [...calls.get(key)].map(([name, r]) => {
            const row = [at.get(name), r.allowed, r.least];
            return r.also.size ? [...row, [...r.also]] : row;
        });
        const text = JSON.stringify(rows);
        if (!sets.has(text)) sets.set(text, sets.size);
        (paths[path] ??= {})[method] = sets.get(text);
    }
    return { permissions, sets: [...sets.keys()].map((text) => JSON.parse(text)), paths };
}

/** The parts of the paths that have a capital. The permission file is in lower case, and the command metadata has them as they are written. */
export function cutNames(commands, paths) {
    const lower = new Set(Object.keys(paths).flatMap((path) => path.split('/')));
    const names = new Map();
    for (const uses of Object.values(commands)) {
        for (const part of uses.replace(/\b[A-Z]+ /g, '').split(/[/|]/)) {
            if (/[A-Z]/.test(part) && !part.includes('{') && lower.has(part.toLowerCase())) names.set(part.toLowerCase(), part);
        }
    }
    return [...names.values()].sort();
}

/** { "Get-MgUser": "GET /users|GET /users/{user-id}" }: only commands whose call is in the permission data. */
export function cutCommands(raw, index) {
    const commands = {};
    for (const { Command, CommandAlias, Method, Uri } of raw) {
        if (!Method || !Uri || !findTemplate(index, Method, Uri).rows) continue;
        for (const name of [Command, CommandAlias].filter(Boolean)) {
            const calls = (commands[name] ??= []);
            if (!calls.includes(`${Method} ${Uri}`)) calls.push(`${Method} ${Uri}`);
        }
    }
    return Object.fromEntries(Object.keys(commands).sort().map((name) => [name, commands[name].sort().join('|')]));
}

/** One path, set or command to a line, so a refresh gives a diff somebody can read. */
function lines(data) {
    const part = (value) => {
        if (Array.isArray(value)) return `[\n${value.map((v) => JSON.stringify(v)).join(',\n')}\n]`;
        return `{\n${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}`;
    };
    return `{\n${Object.entries(data).map(([k, v]) => `${JSON.stringify(k)}:${part(v)}`).join(',\n')}\n}\n`;
}

async function read(repository, branch, path, licence = 'MIT') {
    // git gives the commit without the limit GitHub puts on calls to its API.
    const commit = execFileSync('git', ['ls-remote', `https://github.com/${repository}`, `refs/heads/${branch}`], { encoding: 'utf8' }).slice(0, 40);
    if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`${repository} has no branch ${branch}`);
    const url = `https://raw.githubusercontent.com/${repository}/${commit}/${path}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'libredevops-site-build' }, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
    const source = { repository: `https://github.com/${repository}`, path, licence, commit, read: new Date().toISOString().slice(0, 10) };
    return { data: path.endsWith('.json') ? await res.json() : await res.text(), source };
}

async function main() {
    const published = await read('microsoftgraph/microsoft-graph-devx-content', 'master', 'permissions/new/permissions.json');
    const documented = await read('microsoftgraph/microsoft-graph-docs-contrib', 'main', 'concepts/permissions-reference.md', 'CC BY 4.0');
    const reference = readReference(documented.data);
    if (reference.size < 900 || reference.get('Mail.Send')?.forms !== (APPLICATION | DELEGATED)) throw new Error(`only ${reference.size} permissions in the reference, or Mail.Send is wrong: the page has changed`);
    const permissions = { source: published.source, reference: documented.source, ...cutPermissions(published.data, reference) };
    const index = buildIndex(permissions);
    const known = Object.keys(permissions.paths).length;
    if (known < 7000 || !findTemplate(index, 'PATCH', '/security/incidents/{id}').rows) {
        throw new Error(`only ${known} paths, or a call that has to be there is not: the source has changed`);
    }

    const metadata = await read('microsoftgraph/msgraph-sdk-powershell', 'main', 'src/Authentication/Authentication/custom/common/MgCommandMetadata.json');
    const commands = { source: metadata.source, commands: cutCommands(metadata.data, index) };
    if (!commands.commands['Get-MgUser']) throw new Error('Get-MgUser is not in the command metadata: the source has changed');
    permissions.names = cutNames(commands.commands, permissions.paths);

    await mkdir(OUT, { recursive: true });
    for (const [name, data] of [['graph-permissions', permissions], ['graph-commands', commands]]) {
        const text = lines(data);
        await writeFile(join(OUT, `${name}.json`), text);
        console.log(`${name}: ${Math.round(text.length / 1024)} KB, ${Math.round(gzipSync(text).length / 1024)} KB gzipped, commit ${data.source.commit.slice(0, 7)}`);
    }
    console.log(`${permissions.permissions.length} permissions, ${known} paths, ${Object.keys(commands.commands).length} commands`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
