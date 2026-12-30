import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import type { MetadataRoute } from 'next';

import { lastChanged } from '@/lib/git-dates';

// Required so the route is emitted as a static file under `output: 'export'`.
export const dynamic = 'force-static';

const BASE = 'https://libredevops.org';
const DOCS_DIR = 'content/docs';

/** Each page's address, and the file it is written in. `index.mdx` is the address of its folder. */
function pages(): [string, string][] {
    const docs = fs
        .readdirSync(path.join(process.cwd(), DOCS_DIR), { recursive: true, encoding: 'utf8' })
        .map((file) => file.replace(/\\/g, '/'))
        .filter((file) => file.endsWith('.mdx'))
        .map((file): [string, string] => [
            `/docs/${file.replace(/\.mdx$/, '').replace(/(^|\/)index$/, '')}`.replace(/\/$/, ''),
            `${DOCS_DIR}/${file}`,
        ]);
    const site = ['', '/about', '/my-soc-shift', '/projects', '/wallpapers'].map((route): [string, string] => [route, `app${route}/page.tsx`]);
    return [...site, ...docs];
}

function changedFiles(): Map<string, string> {
    try {
        const log = execFileSync('git', ['log', '--format=commit:%cI', '--name-only', '--', 'app', DOCS_DIR], { encoding: 'utf8' });
        return lastChanged(log);
    } catch {
        return new Map(); // A copy without its git history. The sitemap then has no dates.
    }
}

export default function sitemap(): MetadataRoute.Sitemap {
    const changed = changedFiles();
    return pages()
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([route, file]) => ({ url: `${BASE}${route}/`, lastModified: changed.get(file) }));
}
