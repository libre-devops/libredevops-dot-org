'use client';

import { useEffect } from 'react';

import { rememberSearch } from '@/lib/search-memory';

/** Remembers what is typed into the Nextra docs search box (see lib/search-memory.ts). */
export function SearchMemory() {
    useEffect(() => {
        const onInput = (e: Event) => {
            const el = e.target;
            if (
                el instanceof HTMLInputElement &&
                el.type === 'search' &&
                /search documentation/i.test(el.placeholder)
            ) {
                rememberSearch(el.value);
            }
        };
        document.addEventListener('input', onInput, true);
        return () => document.removeEventListener('input', onInput, true);
    }, []);
    return null;
}
