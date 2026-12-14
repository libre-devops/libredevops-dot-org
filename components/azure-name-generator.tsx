'use client';

import { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';

import { azurermData, namingTokens } from '@/components/azure-naming-data';
import type { AzureResource } from '@/components/azure-naming-table';

const ENVIRONMENTS: readonly string[] = namingTokens.suffix.values;
const INFIX = new RegExp(`^${namingTokens.infix.pattern}$`);
const OUTFIX = new RegExp(`^${namingTokens.outfix.pattern}$`);
const REGION_HINTS = [
    { code: 'uks', label: 'UK South' },
    { code: 'ukw', label: 'UK West' },
    { code: 'euw', label: 'West Europe' },
];
const STANDARD_TOKENS = new Set(['infix', 'outfix', 'suffix', 'numbering']);

// Resource types whose name becomes part of a public DNS name, so it must be unique across Azure.
const GLOBALLY_UNIQUE = new Set([
    'microsoft.storage/storageaccounts',
    'microsoft.keyvault/vaults',
    'microsoft.containerregistry/registries',
    'microsoft.web/sites',
    'microsoft.sql/servers',
    'microsoft.documentdb/databaseaccounts',
    'microsoft.cache/redis',
    'microsoft.servicebus/namespaces',
    'microsoft.eventhub/namespaces',
    'microsoft.apimanagement/service',
    'microsoft.search/searchservices',
    'microsoft.appconfiguration/configurationstores',
    'microsoft.signalrservice/signalr',
    'microsoft.dbforpostgresql/flexibleservers',
    'microsoft.dbformysql/flexibleservers',
]);

interface Inputs {
    infix: string;
    region: string;
    env: string;
    optional: string;
    number: number;
    includeNumber: boolean;
    extra: Record<string, string>;
}

interface Check {
    ok: boolean;
    text: string;
}

const tokensOf = (construct: string) => Array.from(construct.matchAll(/\$\{(\w+)\}/g), (m) => m[1]);
const isDashed = (r: AzureResource) => r.construct.includes('-${');

function buildName(r: AzureResource, i: Inputs): string {
    const dashed = isDashed(r);
    let c = r.construct;
    if (i.optional && c.includes('${suffix}')) c = c.replace('${suffix}', dashed ? '${suffix}-${optional}' : '${suffix}${optional}');
    if (!i.includeNumber) c = c.replace(dashed ? '-${numbering}' : '${numbering}', '');
    return c.replace(/\$\{(\w+)\}/g, (_, t: string) => {
        switch (t) {
            case 'infix': return i.infix;
            case 'outfix': return i.region;
            case 'suffix': return i.env;
            case 'optional': return i.optional;
            case 'numbering': return String(i.number).padStart(3, '0');
            default: return i.extra[t] || `{${t}}`;
        }
    });
}

function checksFor(r: AzureResource, name: string, i: Inputs): Check[] {
    const checks: Check[] = [];
    const [min, max] = r.length.split('-').map(Number);
    if (Number.isFinite(min) && Number.isFinite(max)) {
        checks.push({ ok: name.length >= min && name.length <= max, text: `${name.length} characters (allowed ${min}-${max})` });
    }
    if (/\{\w+\}/.test(name)) checks.push({ ok: false, text: 'Fill in every field for this resource type' });
    if (!isDashed(r)) checks.push({ ok: !name.includes('-'), text: 'No hyphens - this resource type does not allow them' });
    else checks.push({ ok: !/--|^-|-$/.test(name), text: 'No leading, trailing or double hyphens' });
    const standard = tokensOf(r.construct).every((t) => STANDARD_TOKENS.has(t));
    if (standard) checks.push({ ok: /^[a-z0-9-]+$/.test(name), text: 'Lower-case letters, digits and hyphens only' });
    if (tokensOf(r.construct).includes('infix')) checks.push({ ok: INFIX.test(i.infix), text: 'Infix is 2-4 lower-case letters' });
    if (tokensOf(r.construct).includes('outfix')) checks.push({ ok: OUTFIX.test(i.region), text: 'Region code is 2-3 lower-case letters' });
    if (tokensOf(r.construct).includes('suffix')) checks.push({ ok: ENVIRONMENTS.includes(i.env), text: 'Environment is an approved stage' });
    return checks;
}

function CopyButton({ text }: { text: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <button
            type="button"
            className="tool-copy"
            onClick={async () => {
                await navigator.clipboard.writeText(text);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
            }}
        >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy'}
        </button>
    );
}

export function AzureNameGenerator() {
    const resources = useMemo(
        () => [...azurermData].sort((a, b) => a.asset.localeCompare(b.asset)),
        [],
    );
    const [assetFilter, setAssetFilter] = useState('');
    const [selected, setSelected] = useState(
        () => resources.find((r) => r.namespace === 'Microsoft.Resources/resourceGroups')?.namespace + '|Resource Group',
    );
    const [inputs, setInputs] = useState<Inputs>({
        infix: 'ldo', region: 'uks', env: 'prd', optional: '', number: 1, includeNumber: true, extra: {},
    });
    const [showAll, setShowAll] = useState(false);
    const [allFilter, setAllFilter] = useState('');

    const keyOf = (r: AzureResource) => `${r.namespace}|${r.asset}`;
    const resource = resources.find((r) => keyOf(r) === selected) ?? resources[0];
    const options = useMemo(() => {
        const q = assetFilter.trim().toLowerCase();
        return resources.filter(
            (r) => !q || r.asset.toLowerCase().includes(q) || r.abbr.includes(q) || r.namespace.toLowerCase().includes(q),
        );
    }, [resources, assetFilter]);

    const set = <K extends keyof Inputs>(k: K, v: Inputs[K]) => setInputs((p) => ({ ...p, [k]: v }));
    const extraTokens = tokensOf(resource.construct).filter((t) => !STANDARD_TOKENS.has(t));
    const hasNumbering = tokensOf(resource.construct).includes('numbering');
    const name = buildName(resource, inputs);
    const checks = checksFor(resource, name, inputs);
    const global = GLOBALLY_UNIQUE.has(resource.namespace.toLowerCase());

    const allRows = useMemo(() => {
        if (!showAll) return [];
        const q = allFilter.trim().toLowerCase();
        return resources
            .filter((r) => !q || r.asset.toLowerCase().includes(q) || r.abbr.includes(q))
            .map((r) => {
                const n = buildName(r, inputs);
                return { r, n, failed: checksFor(r, n, inputs).find((c) => !c.ok)?.text };
            });
    }, [showAll, allFilter, resources, inputs]);

    return (
        <div className="name-gen">
            <div className="tool-grid">
                <label className="tool-field tool-field--wide">
                    <span>Resource type</span>
                    <input
                        type="search"
                        placeholder="Filter - e.g. key vault, nsg, Microsoft.Storage"
                        value={assetFilter}
                        onChange={(e) => setAssetFilter(e.target.value)}
                        aria-label="Filter resource types"
                    />
                    <select
                        value={keyOf(resource)}
                        onChange={(e) => setSelected(e.target.value)}
                        aria-label="Resource type"
                    >
                        {!options.some((r) => keyOf(r) === keyOf(resource)) && (
                            <option value={keyOf(resource)}>{resource.asset}</option>
                        )}
                        {options.map((r) => (
                            <option key={keyOf(r)} value={keyOf(r)}>{r.asset} ({r.abbr})</option>
                        ))}
                    </select>
                </label>
                <label className="tool-field">
                    <span>Infix (product or team)</span>
                    <input value={inputs.infix} onChange={(e) => set('infix', e.target.value.trim())} maxLength={8} />
                </label>
                <label className="tool-field">
                    <span>Region code</span>
                    <input list="name-gen-regions" value={inputs.region} onChange={(e) => set('region', e.target.value.trim())} maxLength={5} />
                    <datalist id="name-gen-regions">
                        {REGION_HINTS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                    </datalist>
                </label>
                <label className="tool-field">
                    <span>Environment</span>
                    <select value={inputs.env} onChange={(e) => set('env', e.target.value)}>
                        {ENVIRONMENTS.map((e) => <option key={e} value={e}>{e}</option>)}
                    </select>
                </label>
                <label className="tool-field">
                    <span>Optional outfix</span>
                    <input placeholder="e.g. mgt" value={inputs.optional} onChange={(e) => set('optional', e.target.value.trim())} maxLength={6} />
                </label>
                {hasNumbering && (
                    <label className="tool-field">
                        <span>Instance</span>
                        <input
                            type="number" min={1} max={999} value={inputs.number}
                            disabled={!inputs.includeNumber}
                            onChange={(e) => set('number', Math.min(999, Math.max(1, Number(e.target.value) || 1)))}
                        />
                        <span className="tool-inline">
                            <input type="checkbox" checked={inputs.includeNumber} onChange={(e) => set('includeNumber', e.target.checked)} />
                            Include number
                        </span>
                    </label>
                )}
                {extraTokens.map((t) => (
                    <label key={t} className="tool-field">
                        <span>{t.replace(/_/g, ' ')}</span>
                        <input
                            value={inputs.extra[t] ?? ''}
                            onChange={(e) => set('extra', { ...inputs.extra, [t]: e.target.value.trim() })}
                        />
                    </label>
                ))}
            </div>

            <div className="name-gen-result" aria-live="polite">
                <div className="name-gen-name">
                    <code>{name}</code>
                    <CopyButton text={name} />
                </div>
                <div className="name-gen-meta">
                    <span>{resource.namespace}</span>
                    <span>Pattern <code>{resource.construct}</code></span>
                    {resource.azurerm?.length ? (
                        <span>Terraform {resource.azurerm.map((type) => <code key={type}>{type}</code>)}</span>
                    ) : null}
                </div>
                <ul className="name-gen-checks">
                    {checks.map((c) => (
                        <li key={c.text} className={c.ok ? 'is-ok' : 'is-bad'}>{c.ok ? '✓' : '✗'} {c.text}</li>
                    ))}
                    {global && <li className="is-info">ⓘ Globally unique across Azure - check it is free before you deploy</li>}
                    {resource.note && <li className="is-info">ⓘ {resource.note}</li>}
                </ul>
            </div>

            <label className="tool-inline name-gen-showall">
                <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                Show the name for every resource type with these values
            </label>
            {showAll && (
                <div className="name-gen-all">
                    <input
                        type="search"
                        className="cheatsheet-search-input"
                        placeholder="Filter resource types"
                        value={allFilter}
                        onChange={(e) => setAllFilter(e.target.value)}
                        aria-label="Filter the generated names"
                    />
                    <div className="name-gen-all-table">
                        <table>
                            <thead><tr><th>Resource type</th><th>Name</th><th>Checks</th></tr></thead>
                            <tbody>
                                {allRows.map(({ r, n, failed }) => (
                                    <tr key={keyOf(r)}>
                                        <td>{r.asset}</td>
                                        <td><code>{n}</code></td>
                                        <td className={failed ? 'is-bad' : 'is-ok'}>{failed ? `✗ ${failed}` : '✓'}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
            <p className="name-gen-footnote">
                Checks cover this convention and the length limits in the table below. Some resource types have extra
                character rules - see Microsoft&apos;s{' '}
                <a href="https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/resource-name-rules" target="_blank" rel="noopener noreferrer">
                    naming rules and restrictions
                </a>.
            </p>
        </div>
    );
}
