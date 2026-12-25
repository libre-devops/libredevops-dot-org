'use client';

import { Link } from 'nextra-theme-docs';
import { useState, type ComponentProps } from 'react';

/**
 * A link in the text of a docs page. Next fetches the whole of every page whose link is on screen,
 * and some of ours weigh 100 KB, so this one waits until the reader points at it. The sidebar's
 * links wait for the click.
 */
export function DocsLink(props: ComponentProps<typeof Link>) {
    const [wanted, setWanted] = useState(false);
    const want = () => setWanted(true);
    return <Link {...props} prefetch={wanted ? undefined : false} onMouseEnter={want} onFocus={want} onTouchStart={want} />;
}
