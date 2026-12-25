'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { readChoices, readEntries, writeAll, writeChoices, type StateOf, type StateSpec } from '@/lib/tool-state';

export interface ToolState<S extends StateSpec> {
    state: StateOf<S>;
    set: (patch: Partial<StateOf<S>>) => void;
    reset: () => void;
    /** Anything away from its default, so Reset has something to do. */
    changed: boolean;
    /** The reader has typed something a plain link leaves out. */
    hasEntries: boolean;
    link: (withEntries?: boolean) => Promise<string>;
}

const defaultsOf = <S extends StateSpec>(spec: S) =>
    Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, v.default])) as StateOf<S>;

/** A tool's settings, kept in the address. `spec` must be a constant outside the component. */
export function useToolState<S extends StateSpec>(spec: S): ToolState<S> {
    const defaults = useMemo(() => defaultsOf(spec), [spec]);
    const [state, setState] = useState(defaults);
    const loaded = useRef(false);

    // Read after mount: the page is built with the defaults, so the first render has to match them.
    useEffect(() => {
        const read = () => {
            const { search, hash } = window.location;
            setState({ ...defaults, ...readChoices(spec, search) });
            void readEntries(spec, hash).then((entries) => {
                if (Object.keys(entries).length) setState((s) => ({ ...s, ...entries }));
                loaded.current = true;
            });
        };
        read();
        // Only a link with entries: a jump to a heading on the page must not undo what the reader has entered.
        const opened = () => { if (window.location.hash.startsWith('#in=')) read(); };
        window.addEventListener('hashchange', opened);
        return () => window.removeEventListener('hashchange', opened);
    }, [spec, defaults]);

    useEffect(() => {
        if (!loaded.current) return;
        const timer = setTimeout(() => {
            const { pathname, hash } = window.location;
            // An anchor to a row stays. Entries from an opened link go, because they are out of date now.
            const keep = hash.startsWith('#in=') ? '' : hash;
            window.history.replaceState(window.history.state, '', pathname + writeChoices(spec, state) + keep);
        }, 150);
        return () => clearTimeout(timer);
    }, [spec, state]);

    const set = useCallback((patch: Partial<StateOf<S>>) => {
        loaded.current = true;
        setState((s) => ({ ...s, ...patch }));
    }, []);
    const reset = useCallback(() => { loaded.current = true; setState(defaults); }, [defaults]);
    const link = useCallback(
        async (withEntries = false) =>
            window.location.origin + window.location.pathname + (withEntries ? await writeAll(spec, state) : writeChoices(spec, state)),
        [spec, state],
    );

    const differs = (key: string) => String(state[key]) !== String(defaults[key]);
    return {
        state, set, reset, link,
        changed: Object.keys(spec).some(differs),
        hasEntries: Object.keys(spec).some((k) => spec[k].entry && differs(k)),
    };
}
