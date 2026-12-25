'use client';

import { CornerDownRight, FolderOpen } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';

import { CopyButton } from '@/components/tools/copy-button';
import { EmptyState } from '@/components/tools/tool-controls';
import { ToolArea, ToolNote } from '@/components/tools/tool-fields';
import { EXAMPLE, GROUPS, check, fileHeader, report, summary, type Finding, type FindingKind, type UpgradeData } from '@/lib/azurerm-upgrade-check';

const NOTE: Record<FindingKind, 'bad' | 'warn' | 'info'> = { stops: 'bad', default: 'warn', check: 'warn', skipped: 'info' };
// An argument's path is one long word, and has to break on a phone.
const column = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start', gap: '.6rem', overflowWrap: 'anywhere' } as const;
/** How many of each group are on the page. The report has them all. */
const SHOWN = 100;
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

async function load<T>(path: string): Promise<T> {
    const res = await fetch(`/data/${path}.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

/** The guide writes names in backticks, and links as Markdown or as a plain address. */
const marked = (text: string) => text.split(/(`[^`]+`|\[[^[\]]+\]\(https:[^()\s]+\)|https:[^()\s]+[^()\s.,])/).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    const [label, url] = part.startsWith('[') ? part.slice(1, -1).split('](') : [part, part];
    return <a key={i} href={url} target="_blank" rel="noreferrer">{label}</a>;
});

export function AzurermUpgradeCheck() {
    const [text, setText] = useState(EXAMPLE);
    const [data, setData] = useState<{ changes: UpgradeData; modules: Record<string, string> }>();
    const [failed, setFailed] = useState(false);
    const [unread, setUnread] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    const picker = useRef<HTMLInputElement>(null);
    const heading = useId();

    useEffect(() => {
        if (failed || data) return;
        let current = true;
        Promise.all([load<UpgradeData>('azurerm-upgrade'), load<{ modules: Record<string, string> }>('module-inputs/index')])
            .then(([changes, { modules }]) => { if (current) setData({ changes, modules }); }, () => { if (current) setFailed(true); });
        return () => { current = false; };
    }, [failed, data]);

    const checkedText = useDeferredValue(text);
    const result = useMemo(() => (data ? check(checkedText, data.changes, data.modules) : null), [checkedText, data]);

    // Without its findings the page is shorter, and the box can end up above the screen.
    useEffect(() => {
        if (!checkedText) box.current?.scrollIntoView({ block: 'nearest' });
    }, [checkedText]);

    async function open(files: File[]) {
        try {
            const read = await Promise.all(files.map(async (f) => `${fileHeader(f.name)}\n${(await f.text()).replace(/\r\n?/g, '\n')}`));
            setText(read.join('\n'));
            setUnread(false);
        } catch {
            setUnread(true);
        }
    }

    function show(line: number) {
        const area = box.current?.querySelector('textarea');
        if (!area) return;
        const lines = text.split('\n');
        const start = lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
        area.focus();
        area.scrollIntoView({ block: 'nearest' });
        area.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
        area.scrollTop = Math.max(0, (line - 4) * parseFloat(getComputedStyle(area).lineHeight));
    }
    const example = <button type="button" className="tool-button" onClick={() => setText(EXAMPLE)}>Load the example</button>;
    const nothing = result && !result.blocks && !result.findings.length;

    let status = 'Loading the list of changes.';
    if (failed || nothing) status = '';
    else if (result) status = summary(result);

    return (
        <div className="tool-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 24rem), 1fr))' }}>
            <div ref={box} className="tool-beside" style={{ ...column, scrollMarginTop: 'calc(var(--tool-top) + 1rem)' }}>
                <ToolArea label="Terraform for azurerm 4" value={text} onChange={setText} rows={24} wrap="off"
                    error={unread ? 'A file could not be read. Open it again, or paste its text.' : undefined}
                    hint={text === EXAMPLE ? 'This is an example. Paste your own code over it, or open your .tf files.'
                        : <>Several files at once: open them, or paste the output of <code>tail -n +1 *.tf</code>.</>} />
                <div className="tool-actions" role="group" aria-label="Terraform text">
                    <button type="button" className="tool-button" onClick={() => picker.current?.click()}>
                        <FolderOpen size={14} aria-hidden="true" /><span>Open files</span>
                    </button>
                    <input ref={picker} type="file" hidden multiple accept=".tf" aria-label="Terraform files" onChange={(e) => {
                        const files = [...(e.target.files ?? [])];
                        e.target.value = '';
                        if (files.length) void open(files);
                    }} />
                    <button type="button" className="tool-button" disabled={!text} onClick={() => setText('')}>Clear</button>
                    {text !== EXAMPLE && example}
                </div>
            </div>

            <section aria-labelledby={heading} style={column}>
                <h2 id={heading} className="tool-sr-only">Findings</h2>
                <p className="tool-count" role="status">{status}</p>
                {failed && (
                    <EmptyState action={<button type="button" className="tool-button" onClick={() => setFailed(false)}>Try again</button>}>
                        The list of changes did not load. Check the connection and try again.
                    </EmptyState>
                )}
                {nothing && (
                    <EmptyState action={example}>
                        There is no azurerm code here. Paste <code>resource</code>, <code>data</code>, <code>provider</code> or <code>module</code> blocks.
                    </EmptyState>
                )}
                {result && GROUPS.map(({ kind, title }) => {
                    const group = result.findings.filter((f) => f.kind === kind);
                    return group.length > 0 && (
                        <section key={kind} aria-label={title} style={column}>
                            <h3 style={{ fontSize: '.95rem', fontWeight: 650, color: 'var(--text-primary)' }}>{title} ({group.length.toLocaleString('en-GB')})</h3>
                            {group.length > SHOWN && <p className="tool-hint">The first {SHOWN} are shown. Copy the report for all of them.</p>}
                            {group.slice(0, SHOWN).map((f) => <Item key={`${f.at} ${f.address} ${f.title}`} finding={f} show={show} />)}
                        </section>
                    );
                })}
                {result && result.blocks > 0 && !result.findings.length && (
                    <ToolNote kind="good" title="Nothing here is on the list of changes">
                        <p>Run the commands below to prove it.</p>
                    </ToolNote>
                )}
                {result && data && !nothing && (
                    <div className="tool-actions">
                        <CopyButton text={() => report(result)} label="Copy report" what="the report" name="Copy report as Markdown" />
                        <span className="tool-hint">azurerm {data.changes.from} compared with {data.changes.to} on {day.format(new Date(data.changes.read))}.</span>
                    </div>
                )}
            </section>
        </div>
    );
}

function Item({ finding: f, show }: { finding: Finding; show: (line: number) => void }) {
    return (
        <ToolNote kind={NOTE[f.kind]} title={f.title}>
            {f.address && <p className="tool-hint"><code>{f.address}</code></p>}
            {f.warning && <p><strong>{marked(f.warning)}</strong></p>}
            {f.text.map((t) => <p key={t}>{marked(t)}</p>)}
            <div className="tool-actions">
                <button type="button" className="tool-button" onClick={() => show(f.at)}>
                    <CornerDownRight size={14} aria-hidden="true" /><span>{f.file ? `${f.file}, line ${f.line}` : `Line ${f.line}`}</span>
                </button>
                {f.url && <a href={f.url} target="_blank" rel="noreferrer">Module on the Registry</a>}
            </div>
        </ToolNote>
    );
}
