'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';

import { takeIncomingSearch } from '@/lib/search-memory';

export type TableHome = 'Defender XDR' | 'Log Analytics' | 'Both';

export type TableCost =
    | 'Free'
    | 'E5/E7 grant'
    | 'Servers P2 grant'
    | 'Billable'
    | 'Not exportable';

/** What happens to the table under ISOC (Integrated Security Operations Center, preview). */
export type IsocTreatment =
    | '90 days included'
    | '30 days in Defender'
    | 'Free (threat intel)'
    | 'Billed'
    | 'Not stated';

export interface SecurityTable {
    /** Table name exactly as it appears in KQL. */
    table: string;
    /** Product or source family, used for the group filter. */
    group: string;
    /** Where the table natively lives. */
    home: TableHome;
    /** What the table holds, in one line. */
    description: string;
    /** How the data gets there: connector, diagnostic setting category, agent. */
    source: string;
    /** Licence or product that produces the data. */
    licence: string;
    /** Ingestion cost in a Sentinel workspace. */
    cost: TableCost;
    /** Table plans it supports in a workspace (Analytics, Basic, Lake). */
    plans?: string;
    notes?: string;
    status?: 'Preview' | 'Deprecated' | 'Legacy';
    /** Derived in security-tables-data.ts from Microsoft's ISOC table list. */
    isoc?: IsocTreatment;
    /** Default retention, derived from where the table lives. */
    retention?: string;
}

const COST_STYLE: Record<TableCost, { bg: string; fg: string }> = {
    'Free':             { bg: 'rgba(46, 160, 67, 0.15)',  fg: '#3fb950' },
    'E5/E7 grant':      { bg: 'rgba(139, 92, 246, 0.15)', fg: '#a78bfa' },
    'Servers P2 grant': { bg: 'rgba(56, 139, 253, 0.15)', fg: '#58a6ff' },
    'Billable':         { bg: 'rgba(210, 153, 34, 0.15)', fg: '#d29922' },
    'Not exportable':   { bg: 'rgba(125, 133, 144, 0.15)', fg: 'var(--text-tertiary, #7d8590)' },
};

const ISOC_STYLE: Record<IsocTreatment, { bg: string; fg: string }> = {
    '90 days included':    { bg: 'rgba(46, 160, 67, 0.15)',  fg: '#3fb950' },
    '30 days in Defender': { bg: 'rgba(56, 139, 253, 0.15)', fg: '#58a6ff' },
    'Free (threat intel)': { bg: 'rgba(46, 160, 67, 0.15)',  fg: '#3fb950' },
    'Billed':              { bg: 'rgba(210, 153, 34, 0.15)', fg: '#d29922' },
    'Not stated':          { bg: 'rgba(125, 133, 144, 0.15)', fg: 'var(--text-tertiary, #7d8590)' },
};

const ISOC_ORDER: IsocTreatment[] = ['90 days included', '30 days in Defender', 'Free (threat intel)', 'Billed', 'Not stated'];

const th: CSSProperties = {
    textAlign: 'left',
    padding: '6px 8px',
    borderBottom: '1px solid var(--border-color, #333)',
    whiteSpace: 'nowrap',
    position: 'sticky',
    top: 0,
    background: 'var(--bg-secondary, #161b22)',
};
const td: CSSProperties = { padding: '6px 8px', verticalAlign: 'top' };
const muted: CSSProperties = { fontSize: '0.75rem', color: 'var(--text-tertiary, #7d8590)' };

function Badge({ text, bg, fg }: { text: string; bg: string; fg: string }) {
    return (
        <span style={{
            display: 'inline-block',
            padding: '1px 8px',
            borderRadius: '999px',
            fontSize: '0.72rem',
            fontWeight: 600,
            whiteSpace: 'nowrap',
            background: bg,
            color: fg,
        }}>{text}</span>
    );
}

function matches(row: SecurityTable, q: string): boolean {
    return [row.table, row.group, row.description, row.source, row.licence, row.notes ?? '', row.plans ?? '',
        row.isoc ?? '', row.retention ?? '']
        .some(v => v.toLowerCase().includes(q));
}

export function SecurityTablesTable({ rows }: { rows: SecurityTable[] }) {
    const [query, setQuery] = useState('');
    const [group, setGroup] = useState('');
    const [home, setHome] = useState('');
    const [cost, setCost] = useState('');
    const [hideRetired, setHideRetired] = useState(false);
    const [isoc, setIsoc] = useState('');
    const [prefilled, setPrefilled] = useState<string | null>(null);

    // Arriving from the docs search (or a ?q= link): start filtered on that term,
    // but only when it actually matches a table, so unrelated searches don't
    // open an empty table.
    useEffect(() => {
        const incoming = takeIncomingSearch();
        if (!incoming) return;
        const q = incoming.toLowerCase();
        if (!rows.some((r) => matches(r, q))) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off read of browser-only state after mount
        setQuery(incoming);
        setPrefilled(incoming);
    }, [rows]);

    const groups = useMemo(() => Array.from(new Set(rows.map(r => r.group))), [rows]);
    const costs = useMemo(() => Array.from(new Set(rows.map(r => r.cost))), [rows]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return rows.filter(r =>
            (!q || matches(r, q)) &&
            (!group || r.group === group) &&
            (!home || r.home === home) &&
            (!cost || r.cost === cost) &&
            (!isoc || r.isoc === isoc) &&
            (!hideRetired || (r.status !== 'Deprecated' && r.status !== 'Legacy')),
        );
    }, [rows, query, group, home, cost, isoc, hideRetired]);

    const reset = () => {
        setQuery(''); setGroup(''); setHome(''); setCost(''); setIsoc(''); setHideRetired(false); setPrefilled(null);
    };

    return (
        <div>
            <div className="cheatsheet-search-wrapper">
                <svg className="cheatsheet-search-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16"
                    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
                </svg>
                <input
                    type="search"
                    className="cheatsheet-search-input"
                    placeholder="Search tables, sources, licences, notes - e.g. SignInLogs, diagnostic setting, E5"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    aria-label="Search security tables"
                />
            </div>

            <div className="security-tables-filters">
                <label>
                    <span>Source</span>
                    <select value={group} onChange={e => setGroup(e.target.value)}>
                        <option value="">All sources</option>
                        {groups.map(g => <option key={g} value={g}>{g}</option>)}
                    </select>
                </label>
                <label>
                    <span>Native home</span>
                    <select value={home} onChange={e => setHome(e.target.value)}>
                        <option value="">Anywhere</option>
                        <option value="Defender XDR">Defender XDR (advanced hunting)</option>
                        <option value="Log Analytics">Log Analytics / Sentinel workspace</option>
                        <option value="Both">Both</option>
                    </select>
                </label>
                <label>
                    <span>Sentinel ingestion cost</span>
                    <select value={cost} onChange={e => setCost(e.target.value)}>
                        <option value="">Any cost</option>
                        {costs.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                </label>
                <label>
                    <span>Under ISOC</span>
                    <select value={isoc} onChange={e => setIsoc(e.target.value)}>
                        <option value="">Any</option>
                        {ISOC_ORDER.map(i => <option key={i} value={i}>{i}</option>)}
                    </select>
                </label>
                <label className="security-tables-check">
                    <input type="checkbox" checked={hideRetired} onChange={e => setHideRetired(e.target.checked)} />
                    <span>Hide deprecated and legacy</span>
                </label>
                <button type="button" onClick={reset} className="security-tables-reset">Reset</button>
            </div>

            <p style={{ ...muted, margin: '0.75rem 0 0' }} aria-live="polite">
                Showing {filtered.length} of {rows.length} tables
                {prefilled && query === prefilled && (
                    <> matching your search for &ldquo;{prefilled}&rdquo; -{' '}
                        <button type="button" className="security-tables-inline-clear" onClick={reset}>show all</button>
                    </>
                )}
            </p>

            <div style={{ overflowX: 'auto', maxHeight: '75vh', overflowY: 'auto', marginTop: '0.5rem',
                border: '1px solid var(--border-color, #333)', borderRadius: '10px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', margin: 0 }}>
                    <thead>
                        <tr>
                            <th style={th}>Table</th>
                            <th style={th}>What it is</th>
                            <th style={th}>How it gets there</th>
                            <th style={th}>Licence / product</th>
                            <th style={th}>Home</th>
                            <th style={th}>Sentinel cost</th>
                            <th style={th}>Under ISOC</th>
                            <th style={th}>Default retention</th>
                            <th style={th}>Table plans</th>
                            <th style={th}>Notes</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.map(r => {
                            const c = COST_STYLE[r.cost];
                            const i = r.isoc ? ISOC_STYLE[r.isoc] : null;
                            return (
                                <tr key={r.table} style={{ borderBottom: '1px solid var(--border-color, #222)' }}>
                                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                                        <code style={{ fontSize: '0.75rem' }}>{r.table}</code>
                                        <div style={muted}>{r.group}</div>
                                        {r.status && (
                                            <div style={{ marginTop: 4 }}>
                                                <Badge
                                                    text={r.status}
                                                    bg={r.status === 'Preview' ? 'rgba(56, 139, 253, 0.15)' : 'rgba(248, 81, 73, 0.15)'}
                                                    fg={r.status === 'Preview' ? '#58a6ff' : '#f85149'}
                                                />
                                            </div>
                                        )}
                                    </td>
                                    <td style={{ ...td, minWidth: 220 }}>{r.description}</td>
                                    <td style={{ ...td, minWidth: 260 }}>{r.source}</td>
                                    <td style={{ ...td, minWidth: 160 }}>{r.licence}</td>
                                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.home}</td>
                                    <td style={td}><Badge text={r.cost} bg={c.bg} fg={c.fg} /></td>
                                    <td style={td}>
                                        {r.isoc && i ? <Badge text={r.isoc} bg={i.bg} fg={i.fg} /> : <span style={muted}>-</span>}
                                    </td>
                                    <td style={{ ...td, minWidth: 150 }}>{r.retention || <span style={muted}>-</span>}</td>
                                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.plans || <span style={muted}>-</span>}</td>
                                    <td style={{ ...td, minWidth: 220, fontSize: '0.75rem' }}>{r.notes}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {filtered.length === 0 && (
                    <p className="cheatsheet-search-empty" style={{ padding: '0 1rem 1rem' }}>
                        No tables match these filters.
                    </p>
                )}
            </div>
        </div>
    );
}
