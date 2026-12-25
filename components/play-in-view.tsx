'use client';

import { useRef, type ReactNode } from 'react';

import { useInView } from '@/lib/hooks';

/** Marks itself with data-playing while it is on screen, for a CSS animation to follow. */
export function PlayInView({ className, children }: { className: string; children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    return <div ref={ref} className={className} data-playing={useInView(ref)}>{children}</div>;
}
