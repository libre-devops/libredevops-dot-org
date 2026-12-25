'use client';

import { useEffect, useRef, useState } from 'react';

import { useInView, useMotionPaused, useMounted, usePrefersReducedMotion } from '@/lib/hooks';

import styles from './home-motion.module.css';

// Typed once each, ending on the word the page opened with.
const WORDS = ['DevOps', 'Platform', 'Security', 'Software', 'AI', 'DevOps'];
const LAST = WORDS.length - 1;

type Phase = 'typing' | 'hold' | 'deleting';

export function RotatingTitle() {
    const ref = useRef<HTMLHeadingElement>(null);
    const mounted = useMounted();
    const reducedMotion = usePrefersReducedMotion();
    const paused = useMotionPaused();
    const inView = useInView(ref);

    const [wordIdx, setWordIdx] = useState(0);
    const [typed, setTyped] = useState(WORDS[0]);
    const [phase, setPhase] = useState<Phase>('hold');
    const [caretOn, setCaretOn] = useState(true);

    const finished = wordIdx === LAST && phase === 'hold';
    // Before it starts, when it has ended and whenever motion is off, the title is whole.
    const animate = mounted && !reducedMotion && !paused && !finished;
    const running = animate && inView;

    useEffect(() => {
        if (!running) return;
        const t = setInterval(() => setCaretOn((v) => !v), 530);
        return () => clearInterval(t);
    }, [running]);

    useEffect(() => {
        if (!running) return;
        const word = WORDS[wordIdx];
        const [step, delay] = {
            typing: typed.length < word.length
                ? [() => setTyped(word.slice(0, typed.length + 1)), 85 + Math.random() * 45] as const
                : [() => setPhase('hold'), 100] as const,
            hold: [() => setPhase('deleting'), 2000] as const,
            deleting: typed.length > 0
                ? [() => setTyped(word.slice(0, typed.length - 1)), 45] as const
                : [() => { setWordIdx((i) => i + 1); setPhase('typing'); }, 220] as const,
        }[phase];
        const t = setTimeout(step, delay);
        return () => clearTimeout(t);
    }, [running, phase, typed, wordIdx]);

    return (
        <h1 className="hero-title" ref={ref}>
            <span className={styles.srOnly}>{WORDS[0]} Engineering, done in the open.</span>
            <span aria-hidden="true">
                <span className="hero-title-rotator">
                    {animate ? typed : WORDS[0]}
                    {animate && <span className="hero-title-caret" style={{ opacity: caretOn ? 1 : 0 }} />}
                </span><br />
                Engineering,<br />done in the open.
            </span>
        </h1>
    );
}
