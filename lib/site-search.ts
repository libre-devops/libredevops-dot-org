// The one place that loads Pagefind, so every search box on the site ranks its results the same way.
// Nothing here runs, and nothing is downloaded, until somebody uses a search box.

/** The parts of a Pagefind result this site reads. */
export interface PageResult {
    url: string;
    meta: { title?: string };
    sub_results: { url: string; title: string; excerpt: string }[];
}

interface Pagefind {
    options(options: object): Promise<void>;
    init(): Promise<void>;
    debouncedSearch(query: string): Promise<{ results: { data(): Promise<PageResult> }[] } | null>;
}

/**
 * Pagefind's defaults favour a short page where the word is a large part of the text, which put the
 * wrong page before a long cheatsheet. `pageLength` lowers that, and `termSimilarity` puts the exact
 * word before one that only starts the same way.
 */
export const RANKING = { termSimilarity: 6, pageLength: 0.35 };

declare global {
    interface Window {
        pagefind?: unknown;
    }
}

let loading: Promise<Pagefind> | undefined;

/** Loads the search code and the index, once. The search box in the docs bar uses the same copy. */
export function loadPagefind(): Promise<Pagefind> {
    loading ??= startPagefind().catch((e) => {
        loading = undefined; // so that the next key typed tries again
        throw e;
    });
    return loading;
}

async function startPagefind(): Promise<Pagefind> {
    const address = '/_pagefind/pagefind.js';
    const pagefind = (await import(/* webpackIgnore: true */ address)) as Pagefind;
    // options() and init() both take effect as they are called. Waiting between them would let the
    // docs search box start Pagefind with its own options.
    const ready = [pagefind.options({ baseUrl: '/', ranking: RANKING }), pagefind.init()];
    await Promise.all(ready);
    window.pagefind = pagefind;
    return pagefind;
}

export interface SearchPage {
    title: string;
    sections: { url: string; title: string; excerpt: string }[];
}

/** Takes the .html off an address and leaves out a page with nothing to link to. */
export function toPages(results: PageResult[], sections = 3): SearchPage[] {
    return results
        .map((r) => ({
            title: r.meta.title ?? r.url,
            sections: r.sub_results.slice(0, sections).map((s) => ({
                url: s.url.replace(/\.html(?=#|$)/, ''),
                title: s.title,
                excerpt: s.excerpt,
            })),
        }))
        .filter((p) => p.sections.length > 0);
}

/** The best pages for a query, or null when a later query has replaced this one. */
export async function searchSite(query: string, pages = 8): Promise<{ total: number; pages: SearchPage[] } | null> {
    const pagefind = await loadPagefind();
    const found = await pagefind.debouncedSearch(query);
    if (!found) return null;
    const data = await Promise.all(found.results.slice(0, pages).map((r) => r.data()));
    return { total: found.results.length, pages: toPages(data) };
}
