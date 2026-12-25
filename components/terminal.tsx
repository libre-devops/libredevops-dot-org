'use client';

import { useEffect, useRef, useState } from 'react';

import { setMotionPaused, useInView, useMotionPaused, useMounted, usePrefersReducedMotion } from '@/lib/hooks';
import { COMMANDS, HISTORY } from '@/lib/terminal-session';

import styles from './home-motion.module.css';

const MAX_HISTORY = 2;

type Phase = 'hold' | 'typing' | 'output';

export function Terminal() {
    const ref = useRef<HTMLDivElement>(null);
    const mounted = useMounted();
    const reducedMotion = usePrefersReducedMotion();
    const paused = useMotionPaused();
    const inView = useInView(ref);

    // The first paint shows HISTORY typed out, and so does a visitor who asks for less motion.
    const [history, setHistory] = useState(HISTORY);
    const [cmdIdx, setCmdIdx] = useState(0);
    const [typed, setTyped] = useState('');
    const [phase, setPhase] = useState<Phase>('hold');
    const [cursorOn, setCursorOn] = useState(true);

    const current = COMMANDS[cmdIdx];
    const finished = phase === 'output' && cmdIdx === COMMANDS.length - 1;
    const running = mounted && !reducedMotion && !paused && !finished && inView;

    useEffect(() => {
        if (!running) return;
        const t = setInterval(() => setCursorOn((v) => !v), 530);
        return () => clearInterval(t);
    }, [running]);

    useEffect(() => {
        if (!running) return;
        const next = () => {
            setHistory((h) => [...h, current].slice(-MAX_HISTORY));
            setTyped('');
            setCmdIdx((i) => i + 1);
            setPhase('hold');
        };
        const [step, delay] = {
            hold: [() => setPhase('typing'), 900] as const,
            typing: typed.length < current.cmd.length
                ? [() => setTyped(current.cmd.slice(0, typed.length + 1)), 45 + Math.random() * 35] as const
                : [() => setPhase('output'), 420] as const,
            output: [next, 2200] as const,
        }[phase];
        const t = setTimeout(step, delay);
        return () => clearTimeout(t);
    }, [running, phase, typed, current]);

    function toggle() {
        if (!finished) return setMotionPaused(!paused);
        setHistory((h) => [...h, current].slice(-MAX_HISTORY));
        setTyped('');
        setCmdIdx(0);
        setPhase('hold');
        setMotionPaused(false);
    }

    return (
        <div className="hero-terminal" ref={ref}>
            <div className="hero-terminal-bar">
                <div className="hero-terminal-dots">
                    <span className="hero-terminal-dot hero-terminal-dot--red" />
                    <span className="hero-terminal-dot hero-terminal-dot--yellow" />
                    <span className="hero-terminal-dot hero-terminal-dot--green" />
                </div>
                <span className="hero-terminal-title">libre-devops: ~</span>
                {mounted && !reducedMotion && (
                    <button type="button" className={styles.control} onClick={toggle}>
                        {finished ? 'Replay' : paused ? 'Play' : 'Pause'}<span className={styles.srOnly}> animation</span>
                    </button>
                )}
            </div>
            <div className={`hero-terminal-body ${styles.body}`} role="img" aria-label="Example terminal session">
                {history.map((entry, i) => (
                    <div key={`${entry.cmd}-${i}`} className="hero-terminal-entry hero-terminal-entry--past">
                        <div className="hero-terminal-line">
                            <span className="hero-terminal-prompt">$</span>
                            <span className="hero-terminal-cmd">{entry.cmd}</span>
                        </div>
                        <div className={`hero-terminal-output ${styles.output}`}>{entry.output}</div>
                    </div>
                ))}
                <div className="hero-terminal-entry">
                    <div className="hero-terminal-line">
                        <span className="hero-terminal-prompt">$</span>
                        <span className="hero-terminal-cmd">
                            {typed}
                            <span className="hero-terminal-cursor" style={{ opacity: cursorOn ? 1 : 0 }} />
                        </span>
                    </div>
                    <div className={`hero-terminal-output ${styles.output}`} style={{ visibility: phase === 'output' ? 'visible' : 'hidden' }}>
                        {current.output}
                    </div>
                </div>
            </div>
        </div>
    );
}
