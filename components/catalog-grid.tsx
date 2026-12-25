'use client';

import { useMemo, useState } from 'react';

import { CatalogCard } from '@/components/catalog-card';
import type { CatalogItem } from '@/lib/catalog';

function matches(item: CatalogItem, query: string): boolean {
    const q = query.toLowerCase();
    return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
    );
}

interface CatalogGridProps {
    items: CatalogItem[];
    categories: readonly string[];
    noun: string;
}

/** Searchable, category-filterable card grid (the cheatsheet index). */
export function CatalogGrid({ items, categories, noun }: CatalogGridProps) {
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState<string | null>(null);

    const counts = useMemo(() => {
        const c: Record<string, number> = {};
        for (const item of items) c[item.category] = (c[item.category] ?? 0) + 1;
        return c;
    }, [items]);

    const filtered = items.filter(
        (item) => (!category || item.category === category) && (!query || matches(item, query)),
    );

    return (
        <div className="catalog">
            <div className="catalog-controls">
                <div className="cheatsheet-search-wrapper">
                    <svg className="cheatsheet-search-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16"
                        viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
                    </svg>
                    <input
                        type="search"
                        className="cheatsheet-search-input"
                        placeholder={`Filter ${items.length} ${noun}...`}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        aria-label={`Filter ${noun}`}
                    />
                </div>
                <div className="catalog-chips" role="group" aria-label="Category">
                    <button
                        type="button"
                        className="catalog-chip"
                        aria-pressed={category === null}
                        onClick={() => setCategory(null)}
                    >
                        All <span className="catalog-chip-count">{items.length}</span>
                    </button>
                    {categories.map((c) => (
                        <button
                            key={c}
                            type="button"
                            className="catalog-chip"
                            aria-pressed={category === c}
                            onClick={() => setCategory(category === c ? null : c)}
                        >
                            {c} <span className="catalog-chip-count">{counts[c] ?? 0}</span>
                        </button>
                    ))}
                </div>
            </div>

            {filtered.length > 0 ? (
                <div className="catalog-grid">
                    {filtered.map((item) => (
                        <CatalogCard key={item.href} item={item} />
                    ))}
                </div>
            ) : (
                <p className="cheatsheet-search-empty">
                    No {noun} match{query ? <> &ldquo;{query}&rdquo;</> : null}
                    {category ? <> in {category}</> : null}.
                </p>
            )}
        </div>
    );
}
