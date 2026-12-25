'use client';

import { Link } from 'nextra-theme-docs';
import type { ComponentProps } from 'react';

import { usePrefetchOnIntent } from '@/lib/hooks';

/** A link in the text of a docs page. The sidebar's links wait for the click. */
export function DocsLink(props: ComponentProps<typeof Link>) {
    return <Link {...props} {...usePrefetchOnIntent()} />;
}
