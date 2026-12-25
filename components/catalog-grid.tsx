'use client';

import { useMemo, useRef, useState } from 'react';

import { CatalogCard } from '@/components/catalog-card';
import type { CatalogItem } from '@/lib/catalog';
import { matchesWords } from '@/lib/filter';
import { searchSite } from '@/lib/search-site';

import styles from './catalog-grid.module.css';

const textOf = (item: CatalogItem) =>
    [item.title, item.description, item.keywords, item.category, ...item.tags].join(' ');

interface CatalogGridProps {
    items: CatalogItem[];
    categories: readonly string[];
    noun: string;
}

/** Searchable, category-filterable card grid (the cheatsheet index). */
export function CatalogGrid({ items, categories, noun }: CatalogGridProps) {
    const box = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState<string | null>(null);

    const counts = useMemo(() => {
        const c: Record<string, number> = {};
        for (const item of items) c[item.category] = (c[item.category] ?? 0) + 1;
        return c;
    }, [items]);

    const words = query.trim();
    const filtered = items.filter(
        (item) => (!category || item.category === category) && matchesWords(textOf(item), words),
    );

    function clear() {
        setQuery('');
        setCategory(null);
        box.current?.focus(); // The button goes away with the message it is in.
    }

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
                        ref={box}
                        type="search"
                        className="cheatsheet-search-input"
                        placeholder={`Filter ${items.length} ${noun}`}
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

            <p className={styles.count} role="status">
                {filtered.length === items.length ? `${items.length} ${noun}` : `Showing ${filtered.length} of ${items.length} ${noun}`}
            </p>

            {filtered.length > 0 ? (
                <div className="catalog-grid">
                    {filtered.map((item) => (
                        <CatalogCard key={item.href} item={item} />
                    ))}
                </div>
            ) : (
                <div className={styles.empty}>
                    <p>
                        None of the {noun} {category ? `in ${category} ` : ''}match &quot;{words}&quot;. The search box at the top looks
                        inside every page.
                    </p>
                    <div className={styles.actions}>
                        <button type="button" className={styles.button} onClick={() => searchSite(words)}>Search every page</button>
                        <button type="button" className={styles.button} onClick={clear}>Clear filter</button>
                    </div>
                </div>
            )}
        </div>
    );
}
