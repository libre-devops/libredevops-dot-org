'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Check, Link2, Receipt } from 'lucide-react';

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
    | '90 days by workload'
    | '30 days in Defender'
    | 'Free (threat intel)'
    | 'Expected free'
    | 'Expected Servers P2 grant'
    | 'Billed';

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
    /** Derived in security-tables-data.ts from Microsoft's ISOC table list and workloads. */
    isoc?: IsocTreatment;
    /** Default retention, derived from where the table lives. */
    retention?: string;
    /** Only present once a connector for a non-Microsoft product is installed (derived from the group). */
    addOn?: boolean;
}

const COST_STYLE: Record<TableCost, { bg: string; fg: string }> = {
    'Free':             { bg: 'rgba(46, 160, 67, 0.15)',  fg: '#3fb950' },
    'E5/E7 grant':      { bg: 'rgba(139, 92, 246, 0.15)', fg: '#a78bfa' },
    'Servers P2 grant': { bg: 'rgba(56, 139, 253, 0.15)', fg: '#58a6ff' },
    'Billable':         { bg: 'rgba(210, 153, 34, 0.15)', fg: '#d29922' },
    'Not exportable':   { bg: 'rgba(125, 133, 144, 0.15)', fg: 'var(--text-tertiary, #7d8590)' },
};

const ISOC_STYLE: Record<IsocTreatment, { bg: string; fg: string }> = {
    '90 days included':          { bg: 'rgba(46, 160, 67, 0.15)',  fg: '#3fb950' },
    '90 days by workload':       { bg: 'rgba(46, 160, 67, 0.15)',  fg: '#3fb950' },
    '30 days in Defender':       { bg: 'rgba(56, 139, 253, 0.15)', fg: '#58a6ff' },
    'Free (threat intel)':       { bg: 'rgba(46, 160, 67, 0.15)',  fg: '#3fb950' },
    // Indicated by Microsoft but not yet in its ISOC documentation, so shown as less certain.
    'Expected free':             { bg: 'rgba(125, 133, 144, 0.15)', fg: 'var(--text-tertiary, #7d8590)' },
    'Expected Servers P2 grant': { bg: 'rgba(125, 133, 144, 0.15)', fg: 'var(--text-tertiary, #7d8590)' },
    'Billed':                    { bg: 'rgba(210, 153, 34, 0.15)', fg: '#d29922' },
};

const ISOC_ORDER: IsocTreatment[] = [
    '90 days included', '90 days by workload', '30 days in Defender', 'Free (threat intel)',
    'Expected free', 'Expected Servers P2 grant', 'Billed',
];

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

interface Filters {
    q: string;
    group: string;
    home: string;
    cost: string;
    isoc: string;
    /** '' includes add-on connector tables, 'exclude' hides them, 'only' shows nothing else. */
    addOns: string;
    hideRetired: boolean;
}

const NO_FILTERS: Filters = { q: '', group: '', home: '', cost: '', isoc: '', addOns: '', hideRetired: false };

/** URL parameter for each text filter; hideRetired is `hide=1`. */
const PARAMS = { q: 'q', group: 'source', home: 'home', cost: 'cost', isoc: 'isoc', addOns: 'connectors' } as const;

const ROW_ID_PREFIX = 'table-';

function applyFilters(rows: SecurityTable[], f: Filters): SecurityTable[] {
    const q = f.q.trim().toLowerCase();
    return rows.filter(r =>
        (!q || matches(r, q)) &&
        (!f.group || r.group === f.group) &&
        (!f.home || r.home === f.home) &&
        (!f.cost || r.cost === f.cost) &&
        (!f.isoc || r.isoc === f.isoc) &&
        (!f.addOns || (f.addOns === 'exclude' ? !r.addOn : f.addOns === 'only' ? Boolean(r.addOn) : true)) &&
        (!f.hideRetired || (r.status !== 'Deprecated' && r.status !== 'Legacy')),
    );
}

function rowFromHash(rows: SecurityTable[]): SecurityTable | undefined {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (!hash.startsWith(ROW_ID_PREFIX)) return undefined;
    const name = hash.slice(ROW_ID_PREFIX.length);
    return rows.find(r => r.table === name);
}

/** Daily ingestion for one table over the last 30 days, from the workspace's Usage table (Quantity is in MB). */
function costQuery(table: string): string {
    return [
        `// ${table}: ingestion per day for the last 30 days, in GB`,
        'Usage',
        '| where TimeGenerated > ago(30d)',
        `| where DataType == "${table}"`,
        '| summarize TotalGB = round(sum(Quantity) / 1000, 3),',
        '            BillableGB = round(sumif(Quantity, IsBillable == true) / 1000, 3)',
        '            by bin(TimeGenerated, 1d)',
        '| order by TimeGenerated asc',
    ].join('\n');
}

async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}

export function SecurityTablesTable({ rows }: { rows: SecurityTable[] }) {
    const [f, setF] = useState<Filters>(NO_FILTERS);
    const [prefilled, setPrefilled] = useState<string | null>(null);
    const [target, setTarget] = useState<string | null>(null);
    const [scrollTick, setScrollTick] = useState(0);
    const [ready, setReady] = useState(false);
    const [copied, setCopied] = useState<string | null>(null);

    const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setF(prev => ({ ...prev, [key]: value }));

    // On load, restore a shared view from the URL: filters from the query string, and a
    // row from `#table-<Name>`. A linked row always shows, so the filters are dropped if
    // they would hide it. With no shared filters, fall back to the docs search hand-off,
    // which only applies when the search term actually matches a table.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        let next: Filters = { ...NO_FILTERS, hideRetired: params.get('hide') === '1' };
        for (const [key, param] of Object.entries(PARAMS) as [keyof typeof PARAMS, string][]) {
            next[key] = params.get(param)?.trim() ?? '';
        }
        let incoming: string | null = null;
        const shared = Object.values(PARAMS).some(p => p !== 'q' && params.has(p)) || params.has('hide');
        if (!shared) {
            incoming = takeIncomingSearch();
            next.q = incoming && rows.some(r => matches(r, incoming!.toLowerCase())) ? incoming : '';
            if (!next.q) incoming = null;
        }
        const row = rowFromHash(rows);
        if (row && !applyFilters(rows, next).includes(row)) {
            next = NO_FILTERS;
            incoming = null;
        }
        /* eslint-disable react-hooks/set-state-in-effect -- one-off read of browser-only state after mount */
        setF(next);
        setPrefilled(incoming);
        setTarget(row?.table ?? null);
        setScrollTick(t => t + 1);
        setReady(true);
        /* eslint-enable react-hooks/set-state-in-effect */
    }, [rows]);

    // Following a row link on this page (or editing the hash) selects that row.
    useEffect(() => {
        const onHash = () => {
            const row = rowFromHash(rows);
            if (!row) return;
            setF(prev => (applyFilters(rows, prev).includes(row) ? prev : NO_FILTERS));
            setTarget(row.table);
            setScrollTick(t => t + 1);
        };
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, [rows]);

    const groups = useMemo(() => Array.from(new Set(rows.map(r => r.group))), [rows]);
    const costs = useMemo(() => Array.from(new Set(rows.map(r => r.cost))), [rows]);
    const filtered = useMemo(() => applyFilters(rows, f), [rows, f]);
    const targetVisible = target !== null && filtered.some(r => r.table === target);

    // Keep the address bar in step with the view, so it can be bookmarked or shared.
    useEffect(() => {
        if (!ready) return;
        const params = new URLSearchParams();
        for (const [key, param] of Object.entries(PARAMS) as [keyof typeof PARAMS, string][]) {
            const value = f[key].trim();
            if (value) params.set(param, value);
        }
        if (f.hideRetired) params.set('hide', '1');
        const search = params.toString();
        const url = `${window.location.pathname}${search ? `?${search}` : ''}${targetVisible ? `#${ROW_ID_PREFIX}${target}` : ''}`;
        if (url !== window.location.pathname + window.location.search + window.location.hash) {
            window.history.replaceState(window.history.state, '', url);
        }
    }, [ready, f, target, targetVisible]);

    // Bring the selected row into view inside the scrolling frame.
    useEffect(() => {
        if (!target || scrollTick === 0) return;
        const frame = requestAnimationFrame(() => {
            document.getElementById(`${ROW_ID_PREFIX}${target}`)?.scrollIntoView({ block: 'center' });
        });
        return () => cancelAnimationFrame(frame);
    }, [target, scrollTick]);

    const flashCopied = (key: string) => {
        setCopied(key);
        window.setTimeout(() => setCopied(c => (c === key ? null : c)), 1600);
    };

    const copyRowLink = async (table: string) => {
        setTarget(table);
        const ok = await copyText(`${window.location.origin}${window.location.pathname}#${ROW_ID_PREFIX}${table}`);
        if (ok) flashCopied(`link:${table}`);
    };

    const copyCostQuery = async (table: string) => {
        if (await copyText(costQuery(table))) flashCopied(`kql:${table}`);
    };

    const copyView = async () => {
        if (await copyText(window.location.href)) flashCopied('view');
    };

    const reset = () => {
        setF(NO_FILTERS);
        setPrefilled(null);
        setTarget(null);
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
                    value={f.q}
                    onChange={e => set('q', e.target.value)}
                    aria-label="Search security tables"
                />
            </div>

            <div className="security-tables-filters">
                <label>
                    <span>Source</span>
                    <select value={f.group} onChange={e => set('group', e.target.value)}>
                        <option value="">All sources</option>
                        {groups.map(g => <option key={g} value={g}>{g}</option>)}
                    </select>
                </label>
                <label>
                    <span>Native home</span>
                    <select value={f.home} onChange={e => set('home', e.target.value)}>
                        <option value="">Anywhere</option>
                        <option value="Defender XDR">Defender XDR (advanced hunting)</option>
                        <option value="Log Analytics">Log Analytics / Sentinel workspace</option>
                        <option value="Both">Both</option>
                    </select>
                </label>
                <label>
                    <span>Sentinel ingestion cost</span>
                    <select value={f.cost} onChange={e => set('cost', e.target.value)}>
                        <option value="">Any cost</option>
                        {costs.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                </label>
                <label>
                    <span>Connectors</span>
                    <select value={f.addOns} onChange={e => set('addOns', e.target.value)}>
                        <option value="">Include add-on connectors</option>
                        <option value="exclude">Exclude add-on connectors</option>
                        <option value="only">Only add-on connectors</option>
                    </select>
                </label>
                <label>
                    <span>Under ISOC</span>
                    <select value={f.isoc} onChange={e => set('isoc', e.target.value)}>
                        <option value="">Any</option>
                        {ISOC_ORDER.map(i => <option key={i} value={i}>{i}</option>)}
                    </select>
                </label>
                <label className="security-tables-check">
                    <input type="checkbox" checked={f.hideRetired} onChange={e => set('hideRetired', e.target.checked)} />
                    <span>Hide deprecated and legacy</span>
                </label>
                <div className="security-tables-actions">
                    <button type="button" onClick={copyView} className="security-tables-reset">
                        {copied === 'view' ? 'Link copied' : 'Copy link to this view'}
                    </button>
                    <button type="button" onClick={reset} className="security-tables-reset">Reset</button>
                </div>
            </div>

            <p style={{ ...muted, margin: '0.75rem 0 0' }} aria-live="polite">
                Showing {filtered.length} of {rows.length} tables
                {prefilled && f.q === prefilled && (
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
                            const isTarget = r.table === target;
                            return (
                                <tr
                                    key={r.table}
                                    id={`${ROW_ID_PREFIX}${r.table}`}
                                    className={isTarget ? 'security-row security-row--target' : 'security-row'}
                                    style={{ borderBottom: '1px solid var(--border-color, #222)' }}
                                >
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
                                        <div className="security-row-actions">
                                            <button
                                                type="button"
                                                onClick={() => copyRowLink(r.table)}
                                                title={`Copy a link to the ${r.table} row`}
                                            >
                                                {copied === `link:${r.table}` ? <Check size={12} aria-hidden="true" /> : <Link2 size={12} aria-hidden="true" />}
                                                {copied === `link:${r.table}` ? 'Copied' : 'Link'}
                                            </button>
                                            {r.cost !== 'Not exportable' && (
                                                <button
                                                    type="button"
                                                    onClick={() => copyCostQuery(r.table)}
                                                    title={`Copy a KQL query showing ${r.table} ingestion per day from the Usage table`}
                                                >
                                                    {copied === `kql:${r.table}` ? <Check size={12} aria-hidden="true" /> : <Receipt size={12} aria-hidden="true" />}
                                                    {copied === `kql:${r.table}` ? 'Copied' : 'Cost query'}
                                                </button>
                                            )}
                                        </div>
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
