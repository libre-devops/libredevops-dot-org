'use client';

import { ArrowUpToLine } from 'lucide-react';
import { useEffect, useState } from 'react';

/** A way back to the top of a long page, shown once the reader is well down it. */
export function ScrollNav() {
    const [shown, setShown] = useState(false);

    useEffect(() => {
        const update = () => setShown(window.scrollY > window.innerHeight * 1.5);
        update();
        window.addEventListener('scroll', update, { passive: true });
        return () => window.removeEventListener('scroll', update);
    }, []);

    if (!shown) return null;

    const toTop = () => {
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    };

    return (
        <button type="button" className="scroll-nav" onClick={toTop} aria-label="Scroll to top" title="Scroll to top">
            <ArrowUpToLine size={18} aria-hidden="true" />
        </button>
    );
}
