#!/usr/bin/env node
// Builds lib/generated/terraform-modules.json: every libre-devops terraform-azurerm-* module,
// merging the Terraform Registry (version, publish date, downloads) with GitHub (repo, archive
// state, last push). Run before `next build`. If either API fails, the committed snapshot is
// kept so the site still builds; pass --strict to fail instead.
//
// GITHUB_TOKEN is used when set (CI) to avoid the 60 requests/hour anonymous limit.
//
// CI always writes the file. Locally it is only rewritten when a module is added, removed,
// archived, re-described or released, so download counts don't dirty the working tree.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ORG = 'libre-devops';
const PREFIX = 'terraform-azurerm-';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'generated', 'terraform-modules.json');
const STRICT = process.argv.includes('--strict');

async function getJson(url, headers = {}) {
    const res = await fetch(url, { headers: { 'User-Agent': 'libredevops-site-build', ...headers } });
    if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
    return res.json();
}

async function registryModules() {
    const out = [];
    let url = `https://registry.terraform.io/v1/modules/${ORG}?limit=100`;
    while (url) {
        const page = await getJson(url);
        out.push(...page.modules.filter((m) => m.provider === 'azurerm'));
        url = page.meta?.next_url ? new URL(page.meta.next_url, 'https://registry.terraform.io').href : null;
    }
    return out;
}

async function githubRepos() {
    const headers = { Accept: 'application/vnd.github+json' };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const out = [];
    for (let page = 1; ; page++) {
        const repos = await getJson(`https://api.github.com/orgs/${ORG}/repos?per_page=100&type=public&page=${page}`, headers);
        out.push(...repos.filter((r) => r.name.startsWith(PREFIX)));
        if (repos.length < 100) break;
    }
    return out;
}

async function main() {
    const [registry, repos] = await Promise.all([registryModules(), githubRepos()]);
    if (repos.length === 0) throw new Error('GitHub returned no terraform-azurerm repositories');

    const byName = new Map();
    for (const r of repos) {
        const name = r.name.slice(PREFIX.length);
        byName.set(name, {
            name,
            repo: r.name,
            repoUrl: r.html_url,
            description: (r.description ?? '').trim(),
            archived: Boolean(r.archived),
            pushedAt: r.pushed_at,
        });
    }
    for (const m of registry) {
        const entry = byName.get(m.name) ?? {
            name: m.name,
            repo: `${PREFIX}${m.name}`,
            repoUrl: m.source,
            description: '',
            archived: false,
            pushedAt: null,
        };
        entry.version = m.version;
        entry.publishedAt = m.published_at;
        entry.downloads = m.downloads;
        entry.registryUrl = `https://registry.terraform.io/modules/${ORG}/${m.name}/azurerm/latest`;
        entry.source = `${ORG}/${m.name}/azurerm`;
        if (!entry.description && m.description) entry.description = m.description.trim();
        byName.set(m.name, entry);
    }

    const modules = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
    if (!process.env.CI) {
        const stable = (list) =>
            JSON.stringify(list.map(({ name, description, archived, version, publishedAt }) => ({ name, description, archived, version, publishedAt })));
        const current = await readFile(OUT, 'utf8').then((s) => JSON.parse(s).modules).catch(() => null);
        if (current && stable(current) === stable(modules)) {
            console.log(`terraform modules: ${modules.length}, no new modules or releases; snapshot unchanged`);
            return;
        }
    }
    await mkdir(dirname(OUT), { recursive: true });
    await writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), modules }, null, 2) + '\n');
    console.log(`terraform modules: ${modules.length} (${registry.length} on the Registry) -> ${OUT}`);
}

main().catch(async (err) => {
    if (STRICT) {
        console.error(err);
        process.exit(1);
    }
    const kept = await readFile(OUT, 'utf8').then((s) => JSON.parse(s).modules.length).catch(() => 0);
    console.warn(`terraform modules: fetch failed (${err.message}); keeping the committed snapshot (${kept} modules)`);
});
