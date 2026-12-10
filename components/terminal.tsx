'use client';

import { useEffect, useRef, useState } from 'react';

import { useMounted, usePrefersReducedMotion } from '@/lib/hooks';

interface Entry { cmd: string; output: string }

// Shown fully typed on first paint (and to reduced-motion users), so the
// terminal is never an empty box while the animation warms up.
const HISTORY: Entry[] = [
    { cmd: 'ldo az whoami', output: 'Signed in as you · read-only · tenant: contoso' },
    { cmd: 'ldo xdr incidents top --severity high -n 5', output: '5 incidents · newest 12 minutes ago' },
];

const COMMANDS: Entry[] = [
    { cmd: 'ldo logs ingestion --quiet-after 6h', output: 'No tables quiet for more than 6h' },
    { cmd: 'terraform plan -out=tfplan', output: 'Plan: 12 to add, 0 to change, 0 to destroy.' },
    { cmd: 'ldo devices check -f plan.xlsx --column FQDN', output: '42 devices · 41 ready · 1 needs attention' },
    { cmd: 'trivy config ./terraform', output: 'Tests: 24 (SUCCESSES: 24, FAILURES: 0)' },
    { cmd: 'uv run pytest -q', output: '47 passed in 2.91s' },
    { cmd: 'Invoke-Pester -Output Minimal', output: 'Tests Passed: 13, Failed: 0, Skipped: 0' },
    { cmd: 'gitleaks git .', output: 'no leaks found' },
    { cmd: 'ldo pim active --permanent-only', output: '0 permanent Global Administrator assignments' },
    { cmd: 'helm upgrade --install platform ./charts/platform -n platform', output: 'Release "platform" has been upgraded. Happy Helming!' },
    { cmd: 'az deployment sub create --template-file main.bicep', output: 'ProvisioningState: Succeeded' },
    { cmd: 'checkov -d ./terraform --framework terraform', output: 'Passed checks: 142, Failed checks: 0' },
    { cmd: 'cosign verify ghcr.io/libre-devops/azdo-agent:latest', output: 'Verified OK: signature is valid.' },
];

const MAX_HISTORY = 2;

type Phase = 'hold' | 'typing' | 'output';

export function Terminal() {
    const ref = useRef<HTMLDivElement>(null);
    const mounted = useMounted();
    const reducedMotion = usePrefersReducedMotion();
    const animate = mounted && !reducedMotion;

    const [history, setHistory] = useState<Entry[]>(HISTORY);
    const [cmdIdx, setCmdIdx] = useState(0);
    const [typed, setTyped] = useState('');
    const [phase, setPhase] = useState<Phase>('hold');
    const [cursorOn, setCursorOn] = useState(true);
    const [visible, setVisible] = useState(true);

    // Pause all work while the terminal is scrolled out of view.
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
        io.observe(el);
        return () => io.disconnect();
    }, []);

    const running = animate && visible;

    useEffect(() => {
        if (!running) return;
        const t = setInterval(() => setCursorOn((v) => !v), 530);
        return () => clearInterval(t);
    }, [running]);

    useEffect(() => {
        if (!running) return;
        const current = COMMANDS[cmdIdx];

        if (phase === 'hold') {
            const t = setTimeout(() => setPhase('typing'), 900);
            return () => clearTimeout(t);
        }

        if (phase === 'typing') {
            if (typed.length < current.cmd.length) {
                const t = setTimeout(
                    () => setTyped(current.cmd.slice(0, typed.length + 1)),
                    45 + Math.random() * 35,
                );
                return () => clearTimeout(t);
            }
            const t = setTimeout(() => setPhase('output'), 420);
            return () => clearTimeout(t);
        }

        // phase === 'output': let it sit, then scroll it into the history.
        const t = setTimeout(() => {
            setHistory((h) => [...h, current].slice(-MAX_HISTORY));
            setTyped('');
            setCmdIdx((i) => (i + 1) % COMMANDS.length);
            setPhase('hold');
        }, 2200);
        return () => clearTimeout(t);
    }, [running, phase, typed, cmdIdx]);

    const current = COMMANDS[cmdIdx];

    return (
        <div className="hero-terminal" ref={ref} aria-label="Example terminal session" role="img">
            <div className="hero-terminal-bar">
                <div className="hero-terminal-dots">
                    <span className="hero-terminal-dot hero-terminal-dot--red" />
                    <span className="hero-terminal-dot hero-terminal-dot--yellow" />
                    <span className="hero-terminal-dot hero-terminal-dot--green" />
                </div>
                <span className="hero-terminal-title">libre-devops: ~</span>
            </div>
            <div className="hero-terminal-body">
                {history.map((entry, i) => (
                    <div key={`${entry.cmd}-${i}`} className="hero-terminal-entry hero-terminal-entry--past">
                        <div className="hero-terminal-line">
                            <span className="hero-terminal-prompt">$</span>
                            <span className="hero-terminal-cmd">{entry.cmd}</span>
                        </div>
                        <div className="hero-terminal-output">{entry.output}</div>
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
                    <div className="hero-terminal-output" style={{ visibility: phase === 'output' ? 'visible' : 'hidden' }}>
                        {current.output}
                    </div>
                </div>
            </div>
        </div>
    );
}
