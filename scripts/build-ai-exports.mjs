#!/usr/bin/env node
// Generates AI-friendly copies of the docs into public/ before `next build`:
//   public/md/<route>.md                      every docs page as plain Markdown
//   public/ai/<topic>/<topic>.instructions.md each standard as a GitHub Copilot path-specific instructions file
//   public/ai/<topic>/AGENTS.md               each standard as an AGENTS.md
//   public/llms.txt                           an index of the site for language models (llmstxt.org)
// These are build outputs (gitignored), regenerated on every build.

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { securityTables } from '../components/security-tables-data.ts';
import { siteConfig } from '../lib/site.ts';
import { TOOLS, toolHref } from '../lib/tools.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = join(ROOT, 'content', 'docs');
const PUBLIC = join(ROOT, 'public');
const SITE = 'https://libredevops.org';
// The MIT licence asks for its notice to travel with a copy.
const LICENCE = 'MIT licence, Copyright (c) 2022 libre-devops: https://github.com/libre-devops/libredevops-dot-org/blob/main/LICENSE';

// Which files each standard applies to, as GitHub Copilot `applyTo` globs (comma-separated).
const APPLY_TO = {
    'azure-logic-app': '**/workflow.json,**/connections.json,**/templates/*.json.tftpl',
    bash: '**/*.sh,**/*.bash',
    cicd: '.github/workflows/**,**/azure-pipelines*.yml,**/.gitlab-ci.yml',
    'copilot-agent': '.github/**/*.md,**/AGENTS.md,**/declarativeAgent*.json',
    logging: '**',
    powershell: '**/*.ps1,**/*.psm1,**/*.psd1',
    python: '**/*.py,**/pyproject.toml',
    terraform: '**/*.tf,**/*.tfvars,**/*.tftest.hcl',
    'terraform-policy': '**/*.policy.hcl,**/*.policytest.hcl',
};

async function walk(dir) {
    const out = [];
    for (const e of await readdir(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) out.push(...(await walk(p)));
        else if (e.name.endsWith('.mdx')) out.push(p);
    }
    return out;
}

function parse(src) {
    const m = src.match(/^---\n([\s\S]*?)\n---\n/);
    const fm = {};
    if (m) {
        for (const line of m[1].split('\n')) {
            const kv = line.match(/^(\w+):\s*(.*)$/);
            if (kv) fm[kv[1]] = kv[2].replace(/^['"]|['"]$/g, '');
        }
    }
    return { fm, body: m ? src.slice(m[0].length) : src };
}

function toolNamed(slug) {
    const tool = TOOLS.find((t) => t.slug === slug);
    if (!tool) throw new Error(`No tool "${slug}" in lib/tools.ts`);
    return tool;
}

/** Drops MDX-only lines (imports, interactive components) outside code fences. */
function toMarkdown(body, url) {
    const out = [];
    let fence = null;
    for (const line of body.split('\n')) {
        const f = line.match(/^\s*(```|~~~)/);
        if (f) fence = fence === null ? f[1] : fence === f[1] ? null : fence;
        if (fence === null && !f) {
            if (/^import\s.+\sfrom\s['"]/.test(line)) continue;
            if (/^\s*(<AiExport\b|<\/ToolShell>)/.test(line)) continue;
            const shell = line.match(/^\s*<ToolShell slug="([a-z0-9-]+)">/);
            if (shell) {
                out.push(`${toolNamed(shell[1]).purpose} It runs in the browser at ${url}\n\nAlways validate the output yourself before you use it.`);
                continue;
            }
            const link = line.match(/^\s*<ToolLink slug="([a-z0-9-]+)" action="([^"]+)"/);
            if (link) {
                const tool = toolNamed(link[1]);
                out.push(`[${link[2]}](${SITE}${toolHref(tool)}) in ${tool.title}.`);
                continue;
            }
            if (/^\s*<ToolsIndex\b/.test(line)) {
                out.push(...TOOLS.map((t) => `- [${t.title}](${SITE}${toolHref(t)}): ${t.purpose}`));
                continue;
            }
            if (/^\s*<(Azure|Other)ResourceTable\b/.test(line)) {
                out.push(`The list is in ${SITE}/standards/azure-naming.json`);
                continue;
            }
            if (/^\s*<[A-Z][A-Za-z]*\b[^>]*\/>\s*$/.test(line)) {
                out.push(`_(Interactive on the website: ${url})_`);
                continue;
            }
        }
        out.push(fence === null && !f ? line.replace(/\]\(\//g, `](${SITE}/`) : line);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function routeOf(file) {
    const rel = relative(CONTENT, file).replace(/\\/g, '/').replace(/\.mdx$/, '');
    return '/docs/' + rel.replace(/(^|\/)index$/, '').replace(/\/$/, '');
}

async function write(path, text) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
}

// Escape backslashes before pipes, so a description cannot end a table cell early.
const cell = (text) => (text || '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

/** The module catalogue is interactive on the site; in Markdown it becomes a plain list. */
async function moduleList() {
    const file = join(ROOT, 'lib', 'generated', 'terraform-modules.json');
    const { modules } = JSON.parse(await readFile(file, 'utf8'));
    const rows = modules
        .filter((m) => !m.archived)
        .map((m) => `| \`${m.name}\` | ${m.provider} | ${m.version ?? 'GitHub only'} | ${m.source ? `\`${m.source}\`` : m.repoUrl} | ${cell(m.description)} |`);
    return ['| Module | Provider | Latest | Source | Description |', '|:--|:--|:--|:--|:--|', ...rows].join('\n') + '\n';
}

/** So does the Defender XDR and Sentinel table reference. */
function tableList() {
    const rows = securityTables.map((t) =>
        `| \`${t.table}\` | ${[t.group, t.home, t.description, t.licence, t.cost, t.isoc, t.retention].map(cell).join(' | ')} |`);
    return ['| Table | Group | Home | Holds | Licence | Sentinel cost | Under ISOC | Default retention |', `|${':--|'.repeat(8)}`, ...rows].join('\n') + '\n';
}

/** What toMarkdown leaves where an interactive list was. */
const POINTER = /_\(Interactive on the website: [^)]*\)_\n?/;

async function main() {
    await Promise.all(['md', 'ai'].map((d) => rm(join(PUBLIC, d), { recursive: true, force: true })));
    const pages = [];
    for (const file of (await walk(CONTENT)).sort()) {
        const { fm, body } = parse(await readFile(file, 'utf8'));
        const route = routeOf(file).replace(/\/$/, '') || '/docs';
        const url = `${SITE}${route}/`;
        let md = toMarkdown(body, url);
        if (route === '/docs/terraform-modules') {
            const list = await moduleList();
            md = md.replace(POINTER, () => list);
        }
        if (route === '/docs/documents/defender-xdr-sentinel-tables') md = md.replace(POINTER, tableList);
        const header = `<!-- Source: ${url} - Libre DevOps. Markdown copy generated from the site. ${LICENCE} -->\n\n`;
        await write(join(PUBLIC, 'md', `${route.slice(1)}.md`), header + md);
        pages.push({ route, url, title: fm.title ?? route, description: fm.description ?? '', file });

        const topic = file.match(/documents\/(.+)-standards\.mdx$/)?.[1];
        if (topic) {
            const applyTo = APPLY_TO[topic] ?? '**';
            const intro = `<!-- ${fm.title} from Libre DevOps (${url}). Keep, cut or adapt sections to suit your repository. ${LICENCE} -->\n\n`;
            await write(
                join(PUBLIC, 'ai', topic, `${topic}.instructions.md`),
                `---\napplyTo: "${applyTo}"\n---\n\n${intro}${md}`,
            );
            await write(join(PUBLIC, 'ai', topic, 'AGENTS.md'), intro + md);
        }
    }

    const section = (name, filter) => {
        const items = pages.filter(filter);
        if (!items.length) return '';
        return `## ${name}\n\n` + items.map((p) => `- [${p.title}](${SITE}/md${p.route}.md): ${p.description}`).join('\n') + '\n\n';
    };
    const llms =
        '# Libre DevOps\n\n' +
        `> ${siteConfig.description}\n\n` +
        'Every page below is plain Markdown. Each standard is also available as a GitHub Copilot instructions file and an AGENTS.md, linked from the standard\'s page.\n\n' +
        section('Standards', (p) => /-standards$/.test(p.route)) +
        section('Reference', (p) => (p.route.startsWith('/docs/documents/') || p.route === '/docs/terraform-modules') && !/-standards$/.test(p.route)) +
        section('Cheatsheets', (p) => p.route.startsWith('/docs/cheatsheets/')) +
        section('Tools', (p) => p.route.startsWith('/docs/tools'));
    await writeFile(join(PUBLIC, 'llms.txt'), llms.trimEnd() + '\n');
    console.log(`ai exports: ${pages.length} pages as Markdown, ${Object.keys(APPLY_TO).length} standards as instructions -> public/md, public/ai, public/llms.txt`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
