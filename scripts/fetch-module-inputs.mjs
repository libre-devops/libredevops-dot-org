#!/usr/bin/env node
// Builds public/data/module-inputs/: what each Libre DevOps module on the Terraform Registry takes,
// one small file per module, and index.json with the newest version of each. The module call check
// (lib/module-call-check.ts) loads the files of the modules a reader calls.
//
// The Registry gives the versions, and the commit of each that terraform init downloads (a tag can be
// moved after a release, the commit cannot). The inputs are read from the module's own variable
// blocks at that commit on GitHub (MIT). A module whose version has not changed is not fetched again, so a
// build fetches only what was released since the committed copy. When a module cannot be read, its
// committed file is kept and still says which version it holds; pass --strict to fail instead.

import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

import { compareVersions, inputsOf, newestAllowed } from '../lib/module-call-check.ts';

const ORG = 'libre-devops';
const REGISTRY = 'https://registry.terraform.io/v1/modules';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'module-inputs');
const STRICT = process.argv.includes('--strict');
const AT_ONCE = 12;

async function get(url) {
    const res = await fetch(url, { headers: { 'User-Agent': 'libredevops-site-build' }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
    return res;
}

async function registryModules() {
    const found = [];
    let url = `${REGISTRY}/${ORG}?limit=100`;
    while (url) {
        const page = await (await get(url)).json();
        found.push(...page.modules);
        url = page.meta?.next_url ? new URL(page.meta.next_url, 'https://registry.terraform.io').href : null;
    }
    if (found.length === 0) throw new Error('the Registry returned no modules');
    return found;
}

/** The .tf files at the top of a repository, from the archive GitHub makes of a commit. */
export function rootTerraform(archive) {
    const tar = gunzipSync(archive);
    const files = [];
    for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
        const field = (from, length) => tar.toString('utf8', at + from, at + from + length).split('\0')[0];
        const size = parseInt(field(124, 12), 8) || 0;
        const path = [field(345, 155), field(0, 100)].filter(Boolean).join('/');
        if ('0'.includes(field(156, 1)) && /^[^/]+\/[^/]+\.tf$/.test(path)) files.push(tar.toString('utf8', at + 512, at + 512 + size));
        at += 512 + Math.ceil(size / 512) * 512;
    }
    return files;
}

/** The archive of what Terraform downloads, from the address the Registry gives it. */
export function archiveOf(address) {
    const m = /^git::https:\/\/github\.com\/([^/]+\/[^/?]+?)(?:\.git)?\?ref=([^&]+)$/.exec(address ?? '');
    if (!m) throw new Error(`the Registry gave no commit: ${address}`);
    return `https://codeload.github.com/${m[1]}/tar.gz/${m[2]}`;
}

async function readModule(m) {
    const at = `${REGISTRY}/${ORG}/${m.name}/${m.provider}`;
    const listed = await (await get(`${at}/versions`)).json();
    const versions = listed.modules[0].versions.map((v) => v.version).sort(compareVersions);
    // The list of modules can be a few minutes behind this one.
    const version = newestAllowed('>= 0', versions) ?? m.version;
    const download = await get(`${at}/${version}/download`);
    const archive = await (await get(archiveOf(download.headers.get('x-terraform-get')))).arrayBuffer();
    const files = rootTerraform(Buffer.from(archive));
    if (files.length === 0) throw new Error(`${m.name}: no .tf files at ${version}`);
    const inputs = Object.assign({}, ...files.filter((f) => /^\s*variable\s/m.test(f)).map(inputsOf));
    return { version, versions, inputs };
}

async function main() {
    const modules = await registryModules();
    const kept = await readFile(join(OUT, 'index.json'), 'utf8').then(JSON.parse).catch(() => ({ modules: {} }));
    const index = {};
    const failed = [];
    let fetched = 0;
    const queue = [...modules];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        for (let m = queue.shift(); m; m = queue.shift()) {
            const key = `${m.provider}/${m.name}`;
            const file = join(OUT, `${key}.json`);
            if (kept.modules[key]) index[key] = kept.modules[key];
            if (kept.modules[key] === m.version) continue;
            try {
                const data = await readModule(m);
                await mkdir(dirname(file), { recursive: true });
                await writeFile(file, `${JSON.stringify(data)}\n`);
                index[key] = data.version;
                fetched++;
            } catch (err) {
                failed.push(`${key} ${m.version}: ${err.message}`);
            }
        }
    }));
    if (failed.length) {
        console.warn(`module inputs: ${failed.length} not read, committed copies kept\n  ${failed.join('\n  ')}`);
        if (STRICT) process.exitCode = 1;
    }
    const removed = Object.keys(kept.modules).filter((k) => !index[k]);
    for (const key of removed) await rm(join(OUT, `${key}.json`), { force: true });

    // The date says when every version was last compared with the Registry. Locally it only moves
    // with the data, so a build does not dirty the working tree.
    if (process.env.CI || fetched || removed.length) {
        const sorted = Object.fromEntries(Object.entries(index).sort(([a], [b]) => a.localeCompare(b, 'en')));
        await writeFile(join(OUT, 'index.json'), `${JSON.stringify({ read: new Date().toISOString(), modules: sorted })}\n`);
    }
    console.log(`module inputs: ${Object.keys(index).length} modules, ${fetched} fetched -> ${OUT}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main().catch(async (err) => {
        if (STRICT) {
            console.error(err);
            process.exit(1);
        }
        const kept = await readdir(OUT, { recursive: true }).then((f) => f.length).catch(() => 0);
        console.warn(`module inputs: fetch failed (${err.message}); keeping the committed copy (${kept} files)`);
    });
}
