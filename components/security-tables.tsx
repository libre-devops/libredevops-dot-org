'use client';

import { RotateCcw } from 'lucide-react';
import { memo, useEffect, useMemo, useState, type KeyboardEvent } from 'react';

import { securityTables } from '@/components/security-tables-data';
import { CopyButton } from '@/components/tools/copy-button';
import { ToolCheck } from '@/components/tools/tool-check';
import { EmptyState, ResultCount, ToolSearch } from '@/components/tools/tool-controls';
import { ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { takeIncomingSearch } from '@/lib/search-memory';
import {
    NO_FILTERS, ROW_ID_PREFIX, applyFilters, costQuery, filterValues, matchesInView, readFilters, referencePage,
    rowFromHash, writeFilters, type Filters, type IsocTreatment, type SecurityTable, type TableCost,
} from '@/lib/security-tables';

import styles from './security-tables.module.css';

// The table brings its own rows, so the page carries them in its HTML and in this script, and not
// a third time as properties.
const rows = securityTables;
const values = filterValues(rows);

type Tone = 'good' | 'grant' | 'info' | 'warn' | 'bad' | 'quiet';

const COST_TONE: Record<TableCost, Tone> = {
    'Free': 'good',
    'E5/E7 grant': 'grant',
    'Servers P2 grant': 'info',
    'Billable': 'warn',
    'Not exportable': 'quiet',
};

const ISOC_TONE: Record<IsocTreatment, Tone> = {
    '90 days included': 'good',
    '90 days by workload': 'good',
    '30 days in Defender': 'info',
    'Free (threat intel)': 'good',
    // No public page says these stay free, so they are shown as less certain.
    'Expected free': 'quiet',
    'Servers P2 grant': 'info',
    'Billed': 'warn',
};

const HOMES: Record<string, string> = {
    'Defender XDR': 'Defender XDR (advanced hunting)',
    'Log Analytics': 'Log Analytics / Sentinel workspace',
    'Both': 'Both',
};
const STATUSES: Record<string, string> = { current: 'Hide deprecated and legacy' };
const CONNECTORS: Record<string, string> = { exclude: 'Exclude add-on connectors', only: 'Only add-on connectors' };

const options = (all: string, list: string[], names: Record<string, string> = {}) =>
    [{ value: '', label: all }, ...list.map((value) => ({ value, label: names[value] ?? value }))];

const Badge = ({ text, tone }: { text: string; tone: Tone }) => <span className={`${styles.badge} ${styles[tone]}`}>{text}</span>;

interface RowProps {
    row: SecurityTable;
    /** Its link and Details take part in the Tab order. */
    tabbable: boolean;
    /** The row the address points at. */
    linked: boolean;
    /** The details start open. */
    expand: boolean;
}

const Row = memo(function Row({ row: r, tabbable, linked, expand }: RowProps) {
    const [open, setOpen] = useState(false);
    const page = referencePage(r);
    const tabIndex = tabbable ? undefined : -1;
    return (
        <tr id={`${ROW_ID_PREFIX}${r.table}`} role="row" aria-current={linked || undefined}>
            <th scope="row" role="rowheader">
                {page ? <a href={page} tabIndex={tabIndex}><code>{r.table}</code></a> : <code>{r.table}</code>}
                <div className={styles.quietText}>{r.group}</div>
                {r.status && <Badge text={r.status} tone={r.status === 'Preview' ? 'info' : 'bad'} />}
            </th>
            <td role="cell" data-label="What it is">
                <div>
                    {r.description}
                    <details className={styles.details} open={expand} onToggle={(e) => setOpen(e.currentTarget.open)}>
                        <summary tabIndex={tabIndex}>Details<span className="tool-sr-only"> of {r.table}</span></summary>
                        <dl>
                            <dt>How it gets there</dt><dd>{r.source}</dd>
                            <dt>Licence or product</dt><dd>{r.licence}</dd>
                            <dt>Home</dt><dd>{r.home}</dd>
                            {r.notes && <><dt>Notes</dt><dd>{r.notes}</dd></>}
                        </dl>
                        {open && (
                            <div className="tool-actions">
                                {r.cost !== 'Not exportable' && (
                                    <CopyButton text={() => costQuery(r.table)} label="Copy cost query" name={`Copy cost query for ${r.table}`} what={`the cost query for ${r.table}`} />
                                )}
                                <CopyButton
                                    text={() => `${window.location.origin}${window.location.pathname}#${ROW_ID_PREFIX}${r.table}`}
                                    label="Copy link"
                                    name={`Copy link to ${r.table}`}
                                    what={`the link to ${r.table}`}
                                />
                            </div>
                        )}
                    </details>
                </div>
            </td>
            <td role="cell" data-label="Sentinel cost"><div><Badge text={r.cost} tone={COST_TONE[r.cost]} /></div></td>
            <td role="cell" data-label="Under ISOC"><div>{r.isoc && <Badge text={r.isoc} tone={ISOC_TONE[r.isoc]} />}</div></td>
            <td role="cell" data-label="Retention"><div>{r.retention}</div></td>
            <td role="cell" data-label="Table plans"><div>{r.plans ?? 'Not stated'}</div></td>
        </tr>
    );
});

/** Up, Down, Home and End move between rows, on the same control of each. */
function moveBetweenRows(e: KeyboardEvent<HTMLElement>) {
    const row = (e.target as HTMLElement).closest('tr');
    const all = row?.parentElement?.children;
    if (!row || !all) return;
    const to = {
        ArrowDown: row.nextElementSibling, ArrowUp: row.previousElementSibling, Home: all[0], End: all[all.length - 1],
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const inDetails = (e.target as HTMLElement).closest('details') || !to?.querySelector('a');
    to?.querySelector<HTMLElement>(inDetails ? 'summary' : 'a')?.focus();
}

export function SecurityTablesTable() {
    const [f, setF] = useState<Filters>(NO_FILTERS);
    const [dropped, setDropped] = useState<string[]>([]);
    const [prefilled, setPrefilled] = useState<string | null>(null);
    const [target, setTarget] = useState<string | null>(null);
    const [scrollTick, setScrollTick] = useState(0);
    const [ready, setReady] = useState(false);
    const [focused, setFocused] = useState<string | null>(null);

    const set = (key: keyof Filters) => (value: string) => setF((prev) => ({ ...prev, [key]: value }));

    // On load, restore a shared view from the address: filters from the query string, and a row from
    // `#table-<Name>`. A linked row always shows, so the filters are dropped if they would hide it.
    // With no shared filters, fall back to the docs search hand-off, when it names a table.
    useEffect(() => {
        const read = readFilters(window.location.search, rows);
        let next = read.filters;
        let incoming = takeIncomingSearch();
        if (read.shared || !incoming || !rows.some((r) => r.table.toLowerCase().includes(incoming!.toLowerCase()))) incoming = null;
        else next = { ...next, q: incoming };
        const row = rowFromHash(window.location.hash, rows);
        if (row && !applyFilters(rows, next).includes(row)) {
            next = NO_FILTERS;
            incoming = null;
        }
        /* eslint-disable react-hooks/set-state-in-effect -- one-off read of browser-only state after mount */
        setF(next);
        setDropped(read.dropped);
        setPrefilled(incoming);
        setTarget(row?.table ?? null);
        setScrollTick((t) => t + 1);
        setReady(true);
        /* eslint-enable react-hooks/set-state-in-effect */
    }, []);

    // Following a row link on this page (or editing the hash) selects that row.
    useEffect(() => {
        const onHash = () => {
            const row = rowFromHash(window.location.hash, rows);
            if (!row) return;
            setF((prev) => (applyFilters(rows, prev).includes(row) ? prev : NO_FILTERS));
            setTarget(row.table);
            setScrollTick((t) => t + 1);
        };
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);

    const filtered = useMemo(() => applyFilters(rows, f), [f]);
    const targetVisible = target !== null && filtered.some((r) => r.table === target);

    // Keep the address bar in step with the view, so it can be bookmarked or shared. A link to a
    // section of the page keeps its fragment.
    useEffect(() => {
        if (!ready) return;
        const { pathname, search, hash } = window.location;
        const other = hash.startsWith(`#${ROW_ID_PREFIX}`) ? '' : hash;
        const url = pathname + writeFilters(f) + (targetVisible ? `#${ROW_ID_PREFIX}${target}` : other);
        if (url !== pathname + search + hash) window.history.replaceState(window.history.state, '', url);
    }, [ready, f, target, targetVisible]);

    // Bring the selected row into view inside the scrolling frame.
    useEffect(() => {
        if (!target || scrollTick === 0) return;
        const frame = requestAnimationFrame(() => {
            document.getElementById(`${ROW_ID_PREFIX}${target}`)?.scrollIntoView({ block: 'center' });
        });
        return () => cancelAnimationFrame(frame);
    }, [target, scrollTick]);

    const reset = () => {
        setF(NO_FILTERS);
        setDropped([]);
        setPrefilled(null);
        setTarget(null);
    };
    const resetButton = (
        <button type="button" className="tool-button" disabled={!writeFilters(f) && !dropped.length && !target} onClick={reset}>
            <RotateCcw size={14} aria-hidden="true" /><span>Reset</span>
        </button>
    );

    // One row at a time is in the Tab order, and the arrow keys move between rows. Without a script
    // every row stays in it.
    const inTabOrder = filtered.some((r) => r.table === focused) ? focused : targetVisible ? target : filtered[0]?.table;
    // A short list opens the rows whose details, and nothing else, hold the search term.
    const q = filtered.length <= 10 ? f.q.trim().toLowerCase() : '';

    return (
        <div className="tool-shell">
            <ToolCheck />
            <div className="tool-body">
                <ToolSearch label="Search" value={f.q} onChange={set('q')} placeholder="SigninLogs, Okta, E5" />
                <div className={`tool-grid ${styles.filters}`}>
                    <ToolSelect label="Source" value={f.group} onChange={set('group')} options={options('All sources', values.group)} />
                    <ToolSelect label="Home" value={f.home} onChange={set('home')} options={options('Anywhere', values.home, HOMES)} />
                    <ToolSelect label="Sentinel cost" value={f.cost} onChange={set('cost')} options={options('Any cost', values.cost)} />
                    <ToolSelect label="Under ISOC" value={f.isoc} onChange={set('isoc')} options={options('Any treatment', values.isoc)} />
                    <ToolSelect label="Connectors" value={f.addOns} onChange={set('addOns')} options={options('All connectors', values.addOns, CONNECTORS)} />
                    <ToolSelect label="Status" value={f.status} onChange={set('status')} options={options('Any status', values.status, STATUSES)} />
                </div>
                {dropped.length > 0 && (
                    <ToolNote kind="info" title="Part of this link was left out">
                        <p>This filter value no longer exists: {dropped.join('; ')}. Choose another above.</p>
                    </ToolNote>
                )}
                <div className={styles.bar}>
                    <div>
                        <ResultCount shown={filtered.length} total={rows.length} noun="tables" />
                        {prefilled && f.q === prefilled && <p className="tool-count">Filtered by your docs search. Reset shows every table.</p>}
                    </div>
                    <div className="tool-actions">
                        <CopyButton text={() => window.location.href} label="Copy link" name="Copy link to this view" what="the link to this view" />
                        {resetButton}
                    </div>
                </div>

                {filtered.length === 0 ? <EmptyState action={resetButton}>No table matches. Change the search or reset the filters.</EmptyState> : (
                    <div className={styles.frame} role="region" aria-label="Defender XDR and Sentinel tables" tabIndex={0}>
                        <table className={`tool-table ${styles.table}`} role="table">
                            <thead role="rowgroup">
                                <tr role="row">
                                    {['Table', 'What it is', 'Sentinel cost', 'Under ISOC', 'Retention', 'Table plans'].map((name) => (
                                        <th key={name} scope="col" role="columnheader">{name}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody role="rowgroup" onKeyDown={moveBetweenRows}
                                onFocus={(e) => setFocused((e.target as HTMLElement).closest('tr')?.id.slice(ROW_ID_PREFIX.length) ?? null)}>
                                {filtered.map((r) => (
                                    <Row
                                        key={r.table}
                                        row={r}
                                        tabbable={!ready || r.table === inTabOrder}
                                        linked={r.table === target}
                                        expand={r.table === target || (q !== '' && !matchesInView(r, q))}
                                    />
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
                <p className="tool-hint">In the table, the Up and Down keys move between rows.</p>
            </div>
        </div>
    );
}
