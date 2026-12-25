'use client';

import { SearchCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { CopyButton } from '@/components/tools/copy-button';
import { ToolActions } from '@/components/tools/tool-controls';
import { ToolArea, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { useToolState } from '@/components/tools/use-tool-state';
import { applyFix, EXAMPLE, type Finding, type Result, type Target } from '@/lib/query-check';
import type { Answer, Ask } from '@/lib/query-check.worker';
import exampleResult from '@/lib/generated/query-check-example.json';

const SPEC = { target: { default: 'defender' }, query: { default: EXAMPLE, entry: true } };
const TARGETS = [
    { value: 'defender', label: 'Defender advanced hunting' },
    { value: 'sentinel', label: 'Sentinel workspace' },
];

interface Checked { query: string; target: Target; result: Result }
// The page opens with the example already checked, so nothing is downloaded until the reader asks.
const CHECKED_EXAMPLE: Checked = { query: EXAMPLE, target: 'defender', result: exampleResult as Result };
type Status = 'ready' | 'loading' | 'checking' | 'load' | 'check';

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const lines = (list: number[]) => (list.length === 1 ? `Line ${list[0]}` : `Lines ${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

function Item({ finding, query, onUse }: { finding: Finding; query: string; onUse: () => void }) {
    return (
        <ToolNote kind={finding.kind} title={`${lines(finding.lines)}: ${finding.title}`}>
            <p>{finding.text}</p>
            <p><code>{query.split('\n')[finding.lines[0] - 1].trim()}</code></p>
            <p className="tool-actions">
                {finding.fix && (
                    <button type="button" className="tool-button" onClick={onUse}>Use {finding.fix.text}</button>
                )}
                {finding.source && <a href={finding.source.url}>{finding.source.name}</a>}
            </p>
        </ToolNote>
    );
}

export function QueryCheck() {
    const tool = useToolState(SPEC);
    const { query } = tool.state;
    const target: Target = tool.state.target === 'sentinel' ? 'sentinel' : 'defender';
    const [last, setLast] = useState(CHECKED_EXAMPLE);
    const [status, setStatus] = useState<Status>('ready');
    const worker = useRef<Worker>(undefined);
    const button = useRef<HTMLButtonElement>(null);
    const asked = useRef(0);
    useEffect(() => () => worker.current?.terminate(), []);

    function check(text: string) {
        const fail = () => { worker.current?.terminate(); worker.current = undefined; setStatus('load'); };
        setStatus(worker.current ? 'checking' : 'loading');
        if (!worker.current) {
            worker.current = new Worker(new URL('../../lib/query-check.worker.ts', import.meta.url));
            worker.current.onerror = fail;
        }
        const id = ++asked.current;
        worker.current.onmessage = ({ data }: MessageEvent<Answer>) => {
            if (data.id !== asked.current) return;
            if ('result' in data) {
                setLast({ query: text, target, result: data.result });
                setStatus('ready');
            } else if (data.error === 'load') fail();
            else setStatus('check');
        };
        worker.current.postMessage({ id, origin: window.location.origin, query: text, target } satisfies Ask);
    }

    function use(finding: Finding) {
        const changed = applyFix(query, finding.fix?.edits ?? []);
        tool.set({ query: changed });
        check(changed);
        button.current?.focus({ preventScroll: true }); // The one pressed goes with its finding.
    }

    const checked = query === EXAMPLE && target === 'defender' ? CHECKED_EXAMPLE : last;
    const { findings, tables, unchecked } = checked.result;
    const stale = checked.query !== query || checked.target !== target;
    const busy = status === 'loading' || status === 'checking';
    const notes = findings.filter((f) => f.kind === 'info').length;
    const read = tables.length ? ` Tables read: ${tables.join(', ')}.` : '';
    const nothingRead = !findings.length && !tables.length && !unchecked.length;
    const summary = !checked.query.trim() ? 'The query is empty. Paste one and check it.'
        : nothingRead ? 'No table name found, so nothing was checked. Paste the whole query, without the ``` lines around it.'
        : `${findings.length ? [count(findings.length - notes, 'finding'), notes && count(notes, 'note')].filter(Boolean).join(', ') : 'No findings'}.${read}`;

    return (
        <>
            <div style={{ maxWidth: '22rem' }}><ToolSelect label="Runs in" value={target} onChange={(v) => tool.set({ target: v })} options={TARGETS} /></div>
            <ToolArea label="Query" value={query} onChange={(v) => tool.set({ query: v })} rows={11} wrap="off" />
            <ToolActions tool={tool}>
                <button ref={button} type="button" className="tool-button tool-button--main" aria-disabled={busy} onClick={() => !busy && check(query)}>
                    <SearchCheck size={14} aria-hidden="true" /><span>{busy ? 'Checking' : 'Check query'}</span>
                </button>
                <CopyButton text={query} what="the query" label="Copy query" name="Copy query" />
            </ToolActions>
            <p className="tool-hint">The first check downloads Microsoft&apos;s KQL parser from this site, about 0.7 MB.</p>

            <p className="tool-count" role="status">
                {status === 'loading' ? 'Loading the parser.' : status === 'checking' ? 'Checking the query.' : status !== 'ready' ? ''
                    : stale ? 'Not checked yet. Press Check query.' : summary}
            </p>
            {status === 'load' && <ToolNote kind="bad" title="The parser did not load"><p>Check the connection, then press Check query again.</p></ToolNote>}
            {status === 'check' && <ToolNote kind="bad" title="The parser stopped on this query"><p>Check one part of it at a time.</p></ToolNote>}

            {!stale && !busy && status === 'ready' && (
                <>
                    {findings.map((f, i) => <Item key={`${i} ${f.title}`} finding={f} query={query} onUse={() => use(f)} />)}
                    {unchecked.length > 0 && (
                        <ToolNote kind="info" title="Not checked">
                            <p>The columns of these are not known here, so names that could come from them passed: {unchecked.map((name, i) => <span key={name}>{i > 0 && ', '}<code>{name}</code></span>)}.</p>
                        </ToolNote>
                    )}
                    {findings.length === 0 && unchecked.length === 0 && tables.length > 0 && (
                        <ToolNote kind="good" title="Every table and column is in the reference"><p>That does not show that the query finds anything, or that your tenant has the tables.</p></ToolNote>
                    )}
                </>
            )}
        </>
    );
}
