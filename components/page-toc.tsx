import { removeLinks } from 'nextra/remove-links';
import type { ReactNode } from 'react';

export interface PageHeading {
    depth: number;
    id: string;
    value: ReactNode;
}

/** The page's contents list below 1280 px, where Nextra has no room for its own. */
export function PageToc({ toc }: { toc: PageHeading[] }) {
    const headings = toc.filter((h) => h.depth === 2);
    if (headings.length < 3) return null;
    return (
        <details className="page-toc" data-pagefind-ignore>
            <summary>On this page</summary>
            <ol>
                {headings.map((h) => (
                    <li key={h.id}><a href={`#${h.id}`}>{removeLinks(h.value)}</a></li>
                ))}
            </ol>
        </details>
    );
}
