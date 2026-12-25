'use client';

import { useEffect } from 'react';

import { rememberSearch } from '@/lib/search-memory';
import { loadPagefind } from '@/lib/site-search';

const isSearchBox = (el: EventTarget | null): el is HTMLInputElement =>
    el instanceof HTMLInputElement && el.type === 'search' && /search documentation/i.test(el.placeholder);

/**
 * Remembers what is typed into a search box (see lib/search-memory.ts), and loads the search with this
 * site's ranking when the reader enters one. Nextra uses a search that is already loaded.
 */
export function SearchMemory() {
    useEffect(() => {
        const onInput = (e: Event) => {
            if (isSearchBox(e.target)) rememberSearch(e.target.value);
        };
        const onFocus = (e: Event) => {
            // If it fails here, Nextra tries again when the reader types and says what went wrong.
            if (isSearchBox(e.target)) loadPagefind().catch(() => {});
        };
        document.addEventListener('input', onInput, true);
        document.addEventListener('focusin', onFocus);
        return () => {
            document.removeEventListener('input', onInput, true);
            document.removeEventListener('focusin', onFocus);
        };
    }, []);
    return null;
}
