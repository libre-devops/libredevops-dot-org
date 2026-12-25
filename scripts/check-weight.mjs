// Weighs every page of the build in out/, gzipped, and fails when one is over its limit. A page's
// weight is its HTML and the scripts and styles that HTML asks for. Pictures and Pagefind are left
// out: pictures load as they come into view, and the search index when somebody searches.
//
//   npm run build && npm run weight
//
// The limits are a little above what the pages weigh now, so that content has room to grow and a
// library that lands on every page does not go unnoticed. Raise one on purpose, in the pull request
// that needs it, and say there what the reader gets for it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const KB = 1024;

/** The first rule that matches a route sets its limits, in gzipped kilobytes. */
export const LIMITS = [
    { name: 'tool', routes: /^\/docs\/(documents\/(azure-naming-convention|defender-xdr-sentinel-tables|isoc-cost-estimator)|terraform-modules|tools\/[a-z0-9-]+)\/$/, html: 150, js: 300, css: 30 },
    { name: 'docs', routes: /^\/docs\//, html: 260, js: 255, css: 30 },
    { name: 'site', routes: /^\//, html: 40, js: 165, css: 15 },
];

const attribute = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'))?.[1];

/** The scripts and styles a page asks for as it loads. Scripts for old browsers only are left out. */
export function assets(html) {
    const js = new Set();
    const css = new Set();
    for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
        const src = attribute(tag, 'src');
        if (src && !/\snomodule\b/i.test(tag)) js.add(src);
    }
    for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
        const href = attribute(tag, 'href');
        if (!href) continue;
        if (attribute(tag, 'rel') === 'stylesheet') css.add(href);
        if (attribute(tag, 'rel') === 'preload' && attribute(tag, 'as') === 'script') js.add(href);
    }
    return { js: [...js], css: [...css] };
}

/** What a page weighs and which of its limits it breaks. `size` gives an asset's gzipped bytes. */
export function weigh(route, html, size) {
    const { js, css } = assets(html);
    const total = (list) => list.reduce((sum, path) => sum + size(path), 0);
    const kb = { html: gzipSync(html).length / KB, js: total(js) / KB, css: total(css) / KB };
    const limit = LIMITS.find((l) => l.routes.test(route));
    return { route, kb, limit, over: ['html', 'js', 'css'].filter((part) => kb[part] > limit[part]) };
}

function pages(dir, found = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('_') || entry.name === '404') continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) pages(path, found);
        else if (entry.name === 'index.html') found.push(path);
    }
    return found;
}

function main() {
    const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'out');
    if (!existsSync(out)) {
        console.error('There is no out/ folder. Run npm run build first.');
        process.exit(2);
    }
    const sizes = new Map();
    const size = (path) => {
        const file = join(out, path.split('?')[0]);
        if (!sizes.has(file)) sizes.set(file, existsSync(file) ? gzipSync(readFileSync(file)).length : 0);
        return sizes.get(file);
    };
    const routeOf = (file) => `/${relative(out, dirname(file)).split(sep).join('/')}/`.replace('//', '/');
    const all = pages(out).map((file) => weigh(routeOf(file), readFileSync(file, 'utf8'), size));
    all.sort((a, b) => b.kb.html + b.kb.js + b.kb.css - (a.kb.html + a.kb.js + a.kb.css));

    const cell = (page, part) => `${Math.round(page.kb[part])}/${page.limit[part]}`.padStart(9) + (page.over.includes(part) ? '!' : ' ');
    console.log(`${'HTML'.padStart(9)} ${'scripts'.padStart(9)} ${'styles'.padStart(9)}   (gzipped KB / limit)`);
    for (const page of all) console.log(`${cell(page, 'html')}${cell(page, 'js')}${cell(page, 'css')}  ${page.route}`);
    const heavy = all.filter((page) => page.over.length);
    if (heavy.length) {
        console.error(`\n${heavy.length} of ${all.length} pages are over a limit, marked with "!". The limits are in scripts/check-weight.mjs.`);
        process.exit(1);
    }
    console.log(`\n${all.length} pages, all within their limits.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
