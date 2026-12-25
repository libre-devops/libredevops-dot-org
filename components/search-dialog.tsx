'use client';

import { X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { searchSite, type SearchPage } from '@/lib/site-search';

const WAITING = {
    idle: '',
    loading: 'Searching...',
    failed: 'Search did not load. Check the connection and type again.',
};

type Result =
    | { state: keyof typeof WAITING }
    | { state: 'done'; query: string; total: number; pages: SearchPage[] };

function message(result: Result): string {
    if (result.state !== 'done') return WAITING[result.state];
    if (result.total === 0) return `No page matches "${result.query}". Try fewer words.`;
    const shown = result.pages.length < result.total ? `, best ${result.pages.length} shown` : '';
    return `${result.total} ${result.total === 1 ? 'page' : 'pages'}${shown}`;
}

/** Search for the pages outside the docs. Loaded by site-search.tsx when it is first opened. */
export default function SearchDialog({ onClose }: { onClose: () => void }) {
    const router = useRouter();
    const dialog = useRef<HTMLDialogElement>(null);
    const latest = useRef('');
    const [result, setResult] = useState<Result>({ state: 'idle' });

    useEffect(() => {
        if (!dialog.current?.open) dialog.current?.showModal();
    }, []);

    // Closing the element first lets the browser put the focus back where it was. It then calls onClose.
    const close = () => dialog.current?.close();

    /** Shows the results for a query and gives them back, unless a later query has replaced it. */
    async function search(query: string): Promise<SearchPage[] | undefined> {
        latest.current = query;
        if (!query) {
            setResult({ state: 'idle' });
            return;
        }
        // The results already on screen stay there until the next ones arrive.
        setResult((r) => (r.state === 'done' ? r : { state: 'loading' }));
        try {
            const found = await searchSite(query);
            if (!found || latest.current !== query) return;
            setResult({ state: 'done', query, ...found });
            return found.pages;
        } catch {
            if (latest.current === query) setResult({ state: 'failed' });
        }
    }

    /** Enter opens the best page for what is in the box, also when the results on screen are for less of it. */
    async function openFirst() {
        const ready = result.state === 'done' && result.query === latest.current;
        const [first] = (ready ? result.pages : await search(latest.current)) ?? [];
        if (!first || !dialog.current?.open) return;
        close();
        router.push(first.sections[0].url);
    }

    /** The arrow keys move between the search box and the results, as they do in the docs search. */
    function move(e: KeyboardEvent) {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const stops = [...dialog.current!.querySelectorAll<HTMLElement>('input, .search-dialog-results a')];
        const next = stops[stops.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)];
        if (!next) return;
        e.preventDefault();
        next.focus();
    }

    return (
        <dialog
            ref={dialog}
            className="search-dialog"
            aria-label="Search the site"
            onClose={onClose}
            onKeyDown={move}
            onClick={(e) => e.target === e.currentTarget && close()}
        >
            <div className="search-dialog-body">
                <form
                    className="search-dialog-head"
                    role="search"
                    onSubmit={(e) => {
                        e.preventDefault();
                        openFirst();
                    }}
                >
                    <input
                        type="search"
                        aria-label="Search the site"
                        placeholder="Search documentation"
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(e) => search(e.target.value.trim())}
                    />
                    <button type="button" aria-label="Close" title="Close (Esc)" onClick={close}>
                        <X size={18} aria-hidden="true" />
                    </button>
                </form>
                <p className="search-dialog-status" role="status">{message(result)}</p>
                {result.state === 'done' && result.pages.length > 0 && (
                    <ul className="search-dialog-results">
                        {result.pages.map((page) => (
                            <li key={page.sections[0].url}>
                                <p>{page.title}</p>
                                {page.sections.map((s) => (
                                    <Link key={s.url} href={s.url} prefetch={false} onClick={close}>
                                        <strong>{s.title}</strong>
                                        {/* Pagefind escapes the page's text and adds only <mark>. */}
                                        <span dangerouslySetInnerHTML={{ __html: s.excerpt }} />
                                    </Link>
                                ))}
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </dialog>
    );
}
