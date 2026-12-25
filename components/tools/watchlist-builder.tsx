'use client';

import { CornerDownRight, Eraser, FolderOpen, RotateCcw } from 'lucide-react';
import { useDeferredValue, useMemo, useRef, useState } from 'react';

import { ToolArea, ToolCode, ToolInput, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import {
    aliasError, build, count, decode, EVENTS, EXAMPLE, isWorkbook, MAX_FILE, nameError, toCsv, toKql, toTerraform, type Column, type Use,
} from '@/lib/watchlist-builder';

// The list, the alias and the names stay in this component. A watchlist often holds people's names, so
// nothing here is written to the address and there is no link to copy.
const START = { text: EXAMPLE, alias: 'wl-scanner-ips', key: '', use: 'leave-out' as Use, table: '', column: '', file: '' };
const USES: { value: Use; label: string; hint: string }[] = [
    { value: 'leave-out', label: 'Leave out matches', hint: 'Returns the events that match nothing on the list.' },
    { value: 'keep', label: 'Keep only matches', hint: 'Returns the events that match a row on the list.' },
    { value: 'look-up', label: 'Look up matches', hint: 'Returns the events that match, with the other columns of the list beside them.' },
];
const FAULTS = 10;
const LINES = 100;
// A browser takes seconds to lay out a text box with tens of thousands of lines, so a long list shows its start.
const LONG = 5000;
const number = (n: number) => n.toLocaleString('en-GB');
const described = (c: Column) =>
    `${c.name} (${[c.blanks && `${number(c.blanks)} blank`, c.repeats && `${number(c.repeats)} repeated`].filter(Boolean).join(', ') || 'no blanks or repeats'})`;

export function WatchlistBuilder() {
    const [state, setState] = useState(START);
    const set = (patch: Partial<typeof START>) => setState((s) => ({ ...s, ...patch }));
    const [fileError, setFileError] = useState('');
    const box = useRef<HTMLDivElement>(null);
    const picker = useRef<HTMLInputElement>(null);

    const { alias, key, use } = state;
    const text = useDeferredValue(state.text);
    const list = useMemo(() => build(text, key), [text, key]);
    const names = list.columns.map((c) => c.name);
    const csv = useMemo(() => toCsv(list.columns.map((c) => c.name), list.rows), [list]);
    const events = EVENTS[list.kind];
    const table = state.table || events.table;
    const column = state.column || events.column;
    const wrong = { alias: aliasError(alias), table: nameError(table), column: nameError(column) };
    const left = list.faults.length;
    const lines = csv.split('\n', LINES + 1);
    const typed = useMemo(() => state.text.split('\n'), [state.text]);
    const long = typed.length > LONG;

    async function open(file: File | undefined) {
        if (!file) return;
        if (file.size > MAX_FILE) {
            setFileError(`${file.name} is ${(file.size / 1e6).toFixed(1)} MB. Sentinel takes a local file of up to 3.8 MB. Split it, or upload it through Azure Storage.`);
            return;
        }
        const data = new Uint8Array(await file.arrayBuffer());
        if (isWorkbook(data)) {
            setFileError(`${file.name} is an Excel workbook. Save the sheet as CSV and open that, or copy the cells and paste them.`);
            return;
        }
        const { text: content, encoding } = decode(data);
        setFileError('');
        set({ text: content, key: '', file: `${file.name}, read as ${encoding}.` });
    }

    function show(line: number) {
        const area = box.current?.querySelector('textarea');
        if (!area) return;
        const all = area.value.split('\n');
        const start = all.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
        area.focus();
        area.setSelectionRange(start, start + (all[line - 1]?.length ?? 0));
        area.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(area).lineHeight));
    }

    return (
        <>
            <h2>Your list</h2>
            <div ref={box}>
                <ToolArea label="CSV" value={long ? typed.slice(0, LINES).join('\n') : state.text} readOnly={long} onChange={(v) => set({ text: v, file: '' })} rows={8} wrap="off" error={fileError || undefined}
                    hint={long
                        ? `${state.file} The first ${LINES} of ${number(typed.length)} lines are shown, and all of them are read. To change one, edit the file and open it again.`
                        : state.file || 'With a header line. Commas, semicolons or tabs, so you can paste straight from a spreadsheet.'} />
            </div>
            <div className="tool-actions" role="group" aria-label="CSV">
                <button type="button" className="tool-button" onClick={() => picker.current?.click()}>
                    <FolderOpen size={14} aria-hidden="true" /><span>Open file</span>
                </button>
                <input ref={picker} type="file" hidden accept=".csv,.tsv,.txt,text/csv"
                    onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
                <button type="button" className="tool-button" disabled={!state.text} onClick={() => { set({ text: '', key: '', file: '' }); setFileError(''); }}>
                    <Eraser size={14} aria-hidden="true" /><span>Clear</span>
                </button>
                <button type="button" className="tool-button" onClick={() => { setState(START); setFileError(''); }}
                    disabled={!fileError && JSON.stringify(state) === JSON.stringify(START)}>
                    <RotateCcw size={14} aria-hidden="true" /><span>Reset</span>
                </button>
            </div>

            <p className="tool-count" role="status">
                {list.stop ? 'No list yet.' : `${count(list.read, 'row')} read. ${number(list.rows.length)} in the clean list${left ? `, ${number(left)} left out` : ''}.`}
            </p>
            {list.stop && <ToolNote kind="bad" title={list.stop.title}><p>{list.stop.text}</p></ToolNote>}
            {left > 0 && (
                <ToolNote kind="bad" title={`${count(left, 'row')} left out until you fix ${left === 1 ? 'it' : 'them'}`}>
                    <ul style={{ listStyle: 'none', margin: '.4rem 0 0', padding: 0, display: 'grid', gap: '.5rem', overflowWrap: 'anywhere' }}>
                        {list.faults.slice(0, FAULTS).map((f) => (
                            <li key={f.line} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.3rem .7rem' }}>
                                {long ? <strong>Line {number(f.line)}</strong> : (
                                    <button type="button" className="tool-button" onClick={() => show(f.line)}>
                                        <CornerDownRight size={14} aria-hidden="true" /><span>Line {number(f.line)}</span>
                                    </button>
                                )}
                                <p style={{ flex: '1 1 14rem' }}>{f.text}</p>
                            </li>
                        ))}
                        {left > FAULTS && <li>{number(left - FAULTS)} more.</li>}
                    </ul>
                </ToolNote>
            )}
            {list.findings.map((f) => <ToolNote key={f.title} kind={f.kind} title={f.title}><p style={{ overflowWrap: 'anywhere' }}>{f.text}</p></ToolNote>)}
            {list.changes.length > 0 && (
                <ToolNote kind="info" title="Changed in the clean list">
                    <ul>{list.changes.map((c) => <li key={c}>{c}</li>)}</ul>
                </ToolNote>
            )}

            {!list.stop && (
                <div className="tool-grid">
                    <ToolSelect label="Search key" hint="The column that events are matched on." value={list.key} onChange={(v) => set({ key: v })}
                        options={list.columns.map((c) => ({ value: c.name, label: described(c) }))} />
                    <ToolInput label="Alias" hint="The name that queries use for the list." value={alias} maxLength={80} onChange={(v) => set({ alias: v })} error={wrong.alias} />
                </div>
            )}

            {list.rows.length > 0 && !wrong.alias && (
                <>
                    <h2>Query</h2>
                    <div className="tool-grid">
                        <ToolSelect label="Use of the list" hint={USES.find((u) => u.value === use)?.hint} value={use} onChange={(v) => set({ use: v as Use })} options={USES} />
                        <ToolInput label="Event table" value={state.table} placeholder={events.table} onChange={(v) => set({ table: v.trim() })} error={wrong.table} />
                        <ToolInput label="Event column" hint="Compared with the search key." value={state.column} placeholder={events.column} onChange={(v) => set({ column: v.trim() })} error={wrong.column} />
                    </div>
                    {!wrong.table && !wrong.column && <ToolCode title="KQL" code={toKql(list, use, alias, table, column)} what="the query" filename={`${alias}.kql`} />}
                    <p className="tool-hint">
                        {list.ranges.on
                            ? <>The key holds ranges or IPv6 addresses, so events are matched by address. A plain <code>in</code> or <code>==</code> compares text, and an address never equals a range.{use === 'look-up' && ' The look-up plugins are not documented for Sentinel, so test this query in your workspace first.'}</>
                            : list.kind === 'ip'
                                ? 'Every key is a single IPv4 address, so a plain text comparison finds it.'
                                : <><code>in</code> and <code>==</code> compare case. This query does not, so capital letters make no difference.</>}
                    </p>

                    <h2>Watchlist</h2>
                    <ToolCode title="Clean CSV" code={csv} what="the clean CSV" filename={`${alias}.csv`}
                        preview={lines.length > LINES ? `${lines.slice(0, LINES).join('\n')}\n(first ${LINES} lines shown)` : undefined} />
                    <ToolCode title="Terraform" code={toTerraform(alias, list.key)} what="the Terraform" filename={`${alias}.tf`} />
                    <p className="tool-hint">
                        Save the clean CSV as <code>data/{alias}.csv</code> beside it. Each row is a resource in the state: {count(list.rows.length, 'row')} and the watchlist make {number(list.rows.length + 1)}, and every plan reads them all.
                        {list.rows.length >= 1000 && ' That makes a slow plan. For a long list that seldom changes, upload the clean CSV in the portal.'}
                    </p>
                </>
            )}
            {list.rows.length === 0 && !list.stop && <ToolNote kind="info" title="No query yet"><p>Every row was left out. Correct at least one.</p></ToolNote>}
        </>
    );
}
