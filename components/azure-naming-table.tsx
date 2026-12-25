'use client';

import { Fragment, useMemo, useState, type ReactNode } from 'react';

import { azureAdData, azureDevOpsData, azurermData, namingRegions } from '@/components/azure-naming-data';
import styles from '@/components/azure-naming.module.css';
import { EmptyState, ResultCount, ToolSearch } from '@/components/tools/tool-controls';
import { ToolTable, type ToolColumn } from '@/components/tools/tool-table';
import generated from '@/lib/generated/azure-name-rules.json';
import { matchesFilter, scopeOf, type AzureResource, type OtherResource } from '@/lib/naming';

/** Key Vault (Managed HSM) is at #resource-key-vault-managed-hsm. */
const rowId = (row: { asset: string }) => `resource-${row.asset.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

/** A long type or pattern, broken between its parts where the column is narrow. */
function Path({ text }: { text: string }) {
    return <span className={styles.path}>{text.split(/(?=\/|-?\$\{)/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)}</span>;
}

function Name({ row, children }: { row: AzureResource | OtherResource; children?: ReactNode }) {
    return <><a className={styles.anchor} href={`#${rowId(row)}`}>{row.asset} <span aria-hidden="true">#</span></a>{children}</>;
}

/** What the name looks like, how it is built, and anything to know before using it. */
function Example({ row }: { row: AzureResource | OtherResource }) {
    return (
        <div>
            <code className={styles.example}>{row.example}</code>
            <Path text={row.construct} />
            {[row.stricter, row.note].map((text) => text && <p key={text} className={styles.note}>{text}.</p>)}
        </div>
    );
}

const prefix = (row: AzureResource | OtherResource) => (row.abbr ? <code>{row.abbr}</code> : 'None');

const AZURE_COLUMNS: ToolColumn<AzureResource>[] = [
    { key: 'asset', header: 'Resource', width: '30%', cell: (r) => <Name row={r}><Path text={r.namespace} /></Name> },
    { key: 'abbr', header: 'Prefix', width: '14%', cell: prefix },
    { key: 'example', header: 'Example', width: '32%', cell: (r) => <Example row={r} /> },
    { key: 'length', header: 'Length', width: '10%', cell: (r) => r.length },
    { key: 'scope', header: 'Unique in', width: '14%', cell: (r) => scopeOf(r, generated.types) ?? 'Not given' },
];

const OTHER_COLUMNS: ToolColumn<OtherResource>[] = [
    { key: 'asset', header: 'Resource', width: '30%', cell: (r) => <Name row={r} /> },
    { key: 'abbr', header: 'Fixed part', width: '18%', cell: prefix },
    { key: 'example', header: 'Example', width: '40%', cell: (r) => <Example row={r} /> },
    { key: 'length', header: 'Length', width: '12%', cell: (r) => r.length },
];

/** Every Azure resource in the convention, with a filter. The retired ones are in a closed table below. */
export function AzureNamingTable() {
    const [query, setQuery] = useState('');
    const [live, retired] = useMemo(() => {
        const found = azurermData.filter((r) => matchesFilter(r, query));
        return [found.filter((r) => !r.retired), found.filter((r) => r.retired)];
    }, [query]);
    const total = azurermData.filter((r) => !r.retired).length;

    return (
        <div className={`tool-shell ${styles.scope}`}>
            <ToolSearch label="Filter" value={query} onChange={setQuery} placeholder="key vault, kv or azurerm_key_vault" />
            <ResultCount shown={live.length} total={total} noun="resources" />
            {live.length > 0
                ? <ToolTable caption="Azure resource names" columns={AZURE_COLUMNS} rows={live} rowId={rowId} />
                : (
                    <EmptyState action={<button type="button" className="tool-button" onClick={() => setQuery('')}>Clear filter</button>}>
                        {retired.length ? 'Only retired services match. They are in the table below.' : `No resource matches "${query.trim()}". Try its abbreviation or its azurerm type.`}
                    </EmptyState>
                )}
            {retired.length > 0 && (
                <details className={styles.retired}>
                    <summary>Retired services ({retired.length})</summary>
                    <ToolTable caption="Names of retired Azure services" columns={AZURE_COLUMNS} rows={retired} rowId={rowId} />
                </details>
            )}
        </div>
    );
}

/** The names of things outside Azure Resource Manager. */
export function OtherNamingTable({ kind }: { kind: 'entra' | 'devops' }) {
    const [caption, rows] = kind === 'entra' ? ['Entra ID names', azureAdData] as const : ['Azure DevOps names', azureDevOpsData] as const;
    return (
        <div className={`tool-shell ${styles.scope}`}>
            <ToolTable caption={caption} columns={OTHER_COLUMNS} rows={rows} rowId={rowId} />
        </div>
    );
}

export function RegionCodes() {
    return (
        <div className={`tool-shell ${styles.scope}`}>
            <ToolTable
                caption="Azure region codes"
                columns={[
                    { key: 'code', header: 'Code', width: '20%', cell: (r) => <code>{r.code}</code> },
                    { key: 'name', header: 'Region', cell: (r) => r.name },
                    { key: 'location', header: 'Azure location', cell: (r) => <code>{r.location}</code> },
                ]}
                rows={namingRegions}
                rowId={(r) => `region-${r.code}`}
            />
        </div>
    );
}
