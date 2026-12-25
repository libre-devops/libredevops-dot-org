'use client';

import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { setMenu, useMenu } from 'nextra-theme-docs';
import { Search } from 'nextra/components';
import { useEffect, useRef } from 'react';

import { NavbarToggle } from '@/components/navbar-toggle';

/**
 * The bar with the search box on every docs page. It takes the place of Nextra's own, which is a second
 * page header with no name, an empty home link and a menu button that does not say whether it is open.
 */
export function DocsBar() {
    const open = useMenu();
    const button = useRef<HTMLButtonElement>(null);
    const bar = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            setMenu(false);
            button.current?.focus({ preventScroll: true });
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const toggle = () => {
        // The site header above this bar may have scrolled away: the menu starts under the bar, wherever it is.
        document.body.style.setProperty('--menu-top', `${bar.current?.getBoundingClientRect().bottom}px`);
        setMenu(!open);
    };

    return (
        <div className="nextra-navbar docs-bar" ref={bar}>
            <div className="docs-bar-inner">
                {/* The only way home while the site header is hidden. */}
                <Link href="/" className="docs-bar-home">Libre DevOps</Link>
                <search className="docs-bar-search">
                    <Search placeholder="Search documentation" loading="Searching..." emptyResult="No page matches. Try fewer words." />
                </search>
                <NavbarToggle />
                <button
                    ref={button}
                    type="button"
                    className="docs-bar-button docs-bar-menu"
                    aria-label="Menu"
                    aria-expanded={open}
                    onClick={toggle}
                >
                    {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
                </button>
            </div>
        </div>
    );
}
