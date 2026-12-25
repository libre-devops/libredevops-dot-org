'use client';

import { Search } from 'lucide-react';
import { useCallback, useEffect, useState, type ComponentType } from 'react';

import { announce } from '@/lib/announce';

const TYPING = 'input, select, textarea, [contenteditable]';

/** The search button in the header. Docs pages have a search box of their own, so it is not shown there. */
export function SiteSearch() {
    const [Dialog, setDialog] = useState<ComponentType<{ onClose: () => void }> | null>(null);

    // The dialog, and the search index behind it, are fetched when somebody first opens it. A page that
    // was open while the site was published again asks for a file that is gone.
    const open = useCallback(async () => {
        try {
            const { default: SearchDialog } = await import('./search-dialog');
            setDialog(() => SearchDialog);
        } catch {
            announce('Search did not load. Reload the page and try again.', true);
        }
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const wanted = e.key === '/' || ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k');
            if (!wanted || (e.target as HTMLElement).closest?.(TYPING) || document.querySelector('.docs-bar')) return;
            e.preventDefault();
            open();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    return (
        <>
            <button
                type="button"
                className="social-link site-search-button"
                aria-label="Search"
                aria-keyshortcuts="Control+K Meta+K"
                title="Search (Ctrl+K)"
                onClick={open}
            >
                <Search size={16} aria-hidden="true" />
            </button>
            {Dialog && <Dialog onClose={() => setDialog(null)} />}
        </>
    );
}
