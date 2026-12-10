'use client';

import { Ellipsis } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { iconMap } from '@/components/social-links';
import { socialLinks } from '@/lib/site';

/** Header overflow menu holding the social and contact links. */
export function MoreMenu() {
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuId = useId();

    useEffect(() => {
        if (!open) return;
        const onPointer = (e: PointerEvent) => {
            if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setOpen(false);
                buttonRef.current?.focus();
            }
        };
        document.addEventListener('pointerdown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onPointer);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    return (
        <div className="more-menu" ref={rootRef}>
            <button
                ref={buttonRef}
                type="button"
                className="social-link more-menu-button"
                aria-label="More links"
                aria-haspopup="true"
                aria-expanded={open}
                aria-controls={menuId}
                onClick={() => setOpen((v) => !v)}
            >
                <Ellipsis size={16} aria-hidden="true" />
            </button>
            {open && (
                <div id={menuId} className="more-menu-panel">
                    {socialLinks.map((link) => (
                        <a
                            key={link.label}
                            href={link.mailto ? `mailto:${link.href}` : link.href}
                            {...(!link.mailto && { target: '_blank', rel: 'noopener noreferrer' })}
                            className="more-menu-item"
                            onClick={() => setOpen(false)}
                        >
                            <span className="more-menu-item-icon">{iconMap[link.icon]}</span>
                            {link.label}
                        </a>
                    ))}
                </div>
            )}
        </div>
    );
}
