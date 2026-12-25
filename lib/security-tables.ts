// What the Defender XDR and Sentinel tables reference does with its rows: filters, the address they
// are kept in, the reference page of a table and the KQL for its cost. No imports, so `npm test`
// runs it as it is. The rows are in components/security-tables-data.ts.

export type TableHome = 'Defender XDR' | 'Log Analytics' | 'Both';

export type TableCost =
    | 'Free'
    | 'E5/E7 grant'
    | 'Servers P2 grant'
    | 'Billable'
    | 'Not exportable';

/** What happens to the table under ISOC (Integrated Security Operations Center, preview), in the order shown. */
export const ISOC_TREATMENTS = [
    '90 days included', '90 days by workload', '30 days in Defender', 'Free (threat intel)',
    'Expected free', 'Servers P2 grant', 'Billed',
] as const;
export type IsocTreatment = (typeof ISOC_TREATMENTS)[number];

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
    /** Derived in security-tables-data.ts from the ISOC table list and workloads. */
    isoc?: IsocTreatment;
    /** Default retention, derived from where the table lives. */
    retention?: string;
    /** Only present once a connector for a non-Microsoft product is installed (derived from the group). */
    addOn?: boolean;
}

export interface Filters {
    q: string;
    group: string;
    home: string;
    cost: string;
    isoc: string;
    /** '' includes add-on connector tables, 'exclude' hides them, 'only' shows nothing else. */
    addOns: string;
    /** A status, or 'current' to hide deprecated and legacy tables. */
    status: string;
}

export const NO_FILTERS: Filters = { q: '', group: '', home: '', cost: '', isoc: '', addOns: '', status: '' };

/** The address parameter and the on-screen name of each filter. */
const PARAMS: Record<keyof Filters, [param: string, label: string]> = {
    q: ['q', 'Search'],
    group: ['source', 'Source'],
    home: ['home', 'Home'],
    cost: ['cost', 'Sentinel cost'],
    isoc: ['isoc', 'Under ISOC'],
    addOns: ['connectors', 'Connectors'],
    status: ['status', 'Status'],
};
const KEYS = Object.keys(PARAMS) as (keyof Filters)[];

/** Filter values that have been renamed, so links made with the old one still work. */
const RENAMED: Record<string, string> = { 'Expected Servers P2 grant': 'Servers P2 grant' };

/** The values each filter can take, in the order shown. */
export function filterValues(rows: SecurityTable[]): Record<Exclude<keyof Filters, 'q'>, string[]> {
    const distinct = (pick: (r: SecurityTable) => string) => [...new Set(rows.map(pick))];
    return {
        group: distinct((r) => r.group),
        home: ['Defender XDR', 'Log Analytics', 'Both'],
        cost: distinct((r) => r.cost),
        isoc: [...ISOC_TREATMENTS],
        addOns: ['exclude', 'only'],
        status: ['current', 'Preview', 'Deprecated', 'Legacy'],
    };
}

/** The filters in an address. A value that is no longer offered is left out and named in `dropped`. */
export function readFilters(search: string, rows: SecurityTable[]): { filters: Filters; dropped: string[]; shared: boolean } {
    const params = new URLSearchParams(search);
    const values = filterValues(rows);
    const filters = { ...NO_FILTERS };
    const dropped: string[] = [];
    // Links made before there was a Status filter have hide=1 for "Hide deprecated and legacy".
    if (params.get('hide') === '1') filters.status = 'current';
    for (const key of KEYS) {
        const [param, label] = PARAMS[key];
        const raw = params.get(param)?.trim() ?? '';
        const value = RENAMED[raw] ?? raw;
        if (!value) continue;
        if (key === 'q' || values[key].includes(value)) filters[key] = value;
        else dropped.push(`${label}: ${raw.slice(0, 60)}`);
    }
    return { filters, dropped, shared: params.has('hide') || KEYS.some((key) => params.has(PARAMS[key][0])) };
}

/** The query string for these filters, '' when there are none. */
export function writeFilters(f: Filters): string {
    const params = new URLSearchParams();
    for (const key of KEYS) if (f[key].trim()) params.set(PARAMS[key][0], f[key].trim());
    const text = params.toString();
    return text ? `?${text}` : '';
}

const includes = (values: (string | undefined)[], q: string) => values.some((v) => v?.toLowerCase().includes(q));

/**
 * The search term is in something the row shows while its details are closed. Retention is left out: nearly every
 * row has "free" and "30 days" in it, so those searches would find the whole list.
 */
export const matchesInView = (r: SecurityTable, q: string) =>
    includes([r.table, r.group, r.status, r.description, r.home, r.cost, r.isoc, r.plans], q);

const matches = (r: SecurityTable, q: string) => matchesInView(r, q) || includes([r.source, r.licence, r.notes], q);

export function applyFilters(rows: SecurityTable[], f: Filters): SecurityTable[] {
    const q = f.q.trim().toLowerCase();
    return rows.filter((r) =>
        (!q || matches(r, q)) &&
        (!f.group || r.group === f.group) &&
        // A table written in both places is in each of them.
        (!f.home || r.home === f.home || r.home === 'Both') &&
        (!f.cost || r.cost === f.cost) &&
        (!f.isoc || r.isoc === f.isoc) &&
        (!f.addOns || Boolean(r.addOn) === (f.addOns === 'only')) &&
        (!f.status || (f.status === 'current' ? r.status !== 'Deprecated' && r.status !== 'Legacy' : r.status === f.status)),
    );
}

export const ROW_ID_PREFIX = 'table-';

/** The row that `#table-<Name>` points at, whatever the case of the name. */
export function rowFromHash(hash: string, rows: SecurityTable[]): SecurityTable | undefined {
    const name = hash.replace(/^#/, '');
    if (!name.startsWith(ROW_ID_PREFIX)) return undefined;
    // Every name is letters, digits and underscores, so there is nothing to decode.
    const wanted = name.slice(ROW_ID_PREFIX.length).toLowerCase();
    return rows.find((r) => r.table.toLowerCase() === wanted);
}

const LEARN = 'https://learn.microsoft.com/en-us';

/** Advanced hunting tables whose page does not follow the pattern of the others. */
const OTHER_PAGES: Record<string, string> = {
    SyntheticMediaDetectionEvents: '/defender-xdr/advanced-hunting-synthetic-media-detection-events',
    ThreatIntelEntities: '/defender-xdr/query-threat-intelligence',
};

/** The page that lists a table's columns. Custom tables have none. */
export function referencePage(r: SecurityTable): string | undefined {
    if (r.table.endsWith('_CL')) return undefined;
    const name = r.table.toLowerCase();
    if (OTHER_PAGES[r.table]) return LEARN + OTHER_PAGES[r.table];
    if (r.home === 'Log Analytics') return `${LEARN}/azure/azure-monitor/reference/tables/${name}`;
    return `${LEARN}/defender-xdr/advanced-hunting-${name}-table`;
}

/** Daily ingestion for one table over the last 30 days, from the workspace's Usage table (Quantity is in MB). */
export function costQuery(table: string): string {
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
