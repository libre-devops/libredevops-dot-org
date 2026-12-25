'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';

import { usePrefetchOnIntent } from '@/lib/hooks';

/** A link that is a card, a tile or a pill. A page shows dozens, so none fetches its page ahead. */
export function CardLink(props: ComponentProps<typeof Link>) {
    return <Link {...props} {...usePrefetchOnIntent()} />;
}
