'use client';

import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';

// The hydration snapshot flips exactly once, so there is nothing to subscribe to.
const noopSubscribe = () => () => {};

const getTrue = () => true;
const getFalse = () => false;

/**
 * False during SSR and the hydration render, true from the first client render
 * onwards. Prefer this to a `setMounted(true)` effect: it reads the snapshot
 * during render rather than scheduling an extra state update after paint.
 */
export function useMounted(): boolean {
    return useSyncExternalStore(noopSubscribe, getTrue, getFalse);
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onStoreChange: () => void): () => void {
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    query.addEventListener('change', onStoreChange);
    return () => query.removeEventListener('change', onStoreChange);
}

function getReducedMotion(): boolean {
    return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Tracks `prefers-reduced-motion`, responding if the user changes it mid-session.
 * Assumes motion is allowed on the server, matching the pre-hydration markup.
 */
export function usePrefersReducedMotion(): boolean {
    return useSyncExternalStore(subscribeReducedMotion, getReducedMotion, getFalse);
}

/** Whether the element is on screen. False until the browser has said so. */
export function useInView(ref: RefObject<HTMLElement | null>): boolean {
    const [inView, setInView] = useState(false);
    useEffect(() => {
        if (!ref.current) return;
        const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [ref]);
    return inView;
}

// The home page's title and terminal both move. One button pauses the pair.
let paused = false;
const pauseListeners = new Set<() => void>();

export function setMotionPaused(value: boolean) {
    paused = value;
    pauseListeners.forEach((notify) => notify());
}

function subscribePaused(onStoreChange: () => void): () => void {
    pauseListeners.add(onStoreChange);
    return () => { pauseListeners.delete(onStoreChange); };
}

export function useMotionPaused(): boolean {
    return useSyncExternalStore(subscribePaused, () => paused, getFalse);
}

/**
 * Props for a link that fetches its page when the reader points at it. Next otherwise fetches the
 * whole of every page whose link is on screen, and some of ours weigh 100 KB.
 */
export function usePrefetchOnIntent() {
    const [wanted, setWanted] = useState(false);
    const want = () => setWanted(true);
    return { prefetch: wanted ? undefined : false, onMouseEnter: want, onFocus: want, onTouchStart: want };
}
