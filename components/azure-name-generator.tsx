'use client';

import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import { useMemo, useState } from 'react';

import { azurermData, namingRegions, namingTokens } from '@/components/azure-naming-data';
import styles from '@/components/azure-naming.module.css';
import { CopyButton } from '@/components/tools/copy-button';
import { ToolCheck } from '@/components/tools/tool-check';
import { ToolSearch } from '@/components/tools/tool-controls';
import { ToolInput, ToolSelect } from '@/components/tools/tool-fields';
import { ToolTable } from '@/components/tools/tool-table';
import generated from '@/lib/generated/azure-name-rules.json';
import {
    PARENT_ASSETS, azureRule, checkName, matchesFilter, nameRule, resolveName, scopeOf, tokenError, tokenLabel, tokenPatterns, tokensOf, tokensUsed, uniqueNote, wrongTokens,
    type AzureResource, type NameParts, type TokenRule,
} from '@/lib/naming';

const RESOURCES = azurermData.filter((r) => !r.retired).sort((a, b) => a.asset.localeCompare(b.asset, 'en-GB'));
const TOKENS: Record<string, TokenRule> = namingTokens;
const PATTERNS = tokenPatterns(TOKENS);
const STANDARD = ['infix', 'outfix', 'suffix', 'numbering'];

/** The tokens of a construct, with those of the parent resource it takes its name from. */
function fieldsOf(construct: string): string[] {
    return [...new Set(tokensOf(construct).flatMap((token) => {
        const parent = RESOURCES.find((r) => r.asset === PARENT_ASSETS[token]);
        return parent ? [token, ...fieldsOf(parent.construct)] : [token];
    }))];
}

/** The name for one resource, and what is wrong with it. */
function build(resource: AzureResource, parts: NameParts, numberWrong: boolean) {
    const { name, missing } = resolveName(resource.construct, parts, RESOURCES);
    const wrong = wrongTokens(resource.construct, parts, RESOURCES, TOKENS);
    if (numberWrong && tokensUsed(resource.construct, parts.extra, RESOURCES).includes('numbering')) wrong.push('numbering');
    const faults = [
        missing.length > 0 && `Fill in ${missing.map(tokenLabel).join(' and ')}.`,
        wrong.length > 0 && `Correct ${wrong.map(tokenLabel).join(' and ')} above.`,
    ].filter((text) => text !== false);
    const checks = faults.length
        ? faults.map((text) => ({ ok: false, text }))
        : checkName(name, nameRule(resource.construct, resource.length, PATTERNS), azureRule(resource, generated.types));
    return { name, checks, ok: checks.every((c) => c.ok) };
}

export function AzureNameGenerator() {
    const [filter, setFilter] = useState('');
    const [asset, setAsset] = useState('Resource Group');
    const [values, setValues] = useState({ infix: 'ldo', outfix: 'uks', suffix: 'prd', optional: '' });
    const [extra, setExtra] = useState<Record<string, string>>({ vm_purpose: 'web' });
    const [number, setNumber] = useState('1');
    const [numbered, setNumbered] = useState(true);
    const [showAll, setShowAll] = useState(false);
    const [allFilter, setAllFilter] = useState('');

    const resource = RESOURCES.find((r) => r.asset === asset) ?? RESOURCES[0];
    const options = RESOURCES.filter((r) => matchesFilter(r, filter));
    const fields = fieldsOf(resource.construct);
    const count = Number(number);
    const numberError = /^\d{1,3}$/.test(number) && count > 0 ? undefined : 'Use a number from 1 to 999.';
    const parts: NameParts = { ...values, extra, number: numbered ? (numberError ? 1 : count) : null };
    const numberWrong = numbered && numberError !== undefined;
    const result = build(resource, parts, numberWrong);
    const errors = Object.fromEntries([...fields, 'optional'].map((t) =>
        [t, tokenError(t, { ...extra, ...values }[t] ?? '', TOKENS[t])]));
    const usesStage = fields.includes('suffix');

    function filterResources(query: string) {
        setFilter(query);
        const found = RESOURCES.filter((r) => matchesFilter(r, query));
        if (query.trim() && found.length && !found.includes(resource)) setAsset(found[0].asset);
    }

    const allRows = useMemo(
        () => (showAll ? RESOURCES.filter((r) => matchesFilter(r, allFilter)).map((r) => ({ asset: r.asset, ...build(r, parts, numberWrong) })) : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- parts is a new object each render; its values are listed
        [showAll, allFilter, values, extra, number, numbered],
    );

    return (
        <div className={`tool-shell ${styles.scope}`}>
            <ToolCheck />
            <div className={styles.card}>
                <div className={styles.pick}>
                    <ToolSearch label="Filter resources" value={filter} onChange={filterResources} placeholder="key vault, nsg or Microsoft.Storage" />
                    <ToolSelect
                        label="Resource"
                        value={resource.asset}
                        onChange={setAsset}
                        error={options.length ? undefined : `No resource matches "${filter.trim()}". Try its abbreviation or its azurerm type.`}
                        options={(options.includes(resource) ? options : [resource, ...options]).map((r) => ({ value: r.asset, label: r.asset }))}
                    />
                </div>
                <div className="tool-grid">
                    {fields.includes('infix') && (
                        <ToolInput label="Infix (product or team)" value={values.infix} error={errors.infix}
                            onChange={(v) => setValues((s) => ({ ...s, infix: v.trim() }))} />
                    )}
                    {fields.includes('outfix') && (
                        <>
                            <ToolInput label="Region code" value={values.outfix} error={errors.outfix} list="naming-regions"
                                onChange={(v) => setValues((s) => ({ ...s, outfix: v.trim() }))} />
                            <datalist id="naming-regions">{namingRegions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</datalist>
                        </>
                    )}
                    {usesStage && (
                        <>
                            <ToolSelect label="Environment" value={values.suffix} onChange={(v) => setValues((s) => ({ ...s, suffix: v }))}
                                options={namingTokens.suffix.values.map((v) => ({ value: v, label: v }))} />
                            <ToolInput label="Optional outfix" value={values.optional} error={errors.optional} placeholder="mgt"
                                onChange={(v) => setValues((s) => ({ ...s, optional: v.trim() }))} />
                        </>
                    )}
                    {fields.includes('numbering') && (
                        <ToolInput label="Instance" value={number} inputMode="numeric" disabled={!numbered} onChange={(v) => setNumber(v.trim())}
                            error={numbered ? numberError : undefined} />
                    )}
                    {fields.filter((t) => !STANDARD.includes(t)).map((t) => {
                        const allowed = TOKENS[t]?.values;
                        const change = (v: string) => setExtra((s) => ({ ...s, [t]: v.trim() }));
                        if (allowed) {
                            return <ToolSelect key={t} label={tokenLabel(t)} value={extra[t] ?? ''} onChange={change}
                                options={allowed.map((v) => ({ value: v, label: v }))} />;
                        }
                        const free = PARENT_ASSETS[t] ? 'Leave empty to follow the convention.' : resource.construct.includes(`[\${${t}}`) ? 'Optional.' : undefined;
                        return <ToolInput key={t} label={tokenLabel(t)} value={extra[t] ?? ''} onChange={change} hint={free} error={errors[t]} />;
                    })}
                </div>
                {fields.includes('numbering') && (
                    <label className={styles.check} style={{ marginTop: '1rem' }}>
                        <input type="checkbox" checked={numbered} onChange={(e) => setNumbered(e.target.checked)} />
                        Include number
                    </label>
                )}

                <div className={styles.result}>
                    <div className={styles.name}>
                        <output>{result.name}</output>
                        <CopyButton text={result.name} what="the name" disabled={!result.ok} />
                    </div>
                    <ul className={styles.checks}>
                        {result.checks.map((c) => (
                            <li key={c.text} className={c.ok ? styles.ok : styles.bad}>
                                {c.ok ? <CircleCheck size={15} aria-hidden="true" /> : <CircleAlert size={15} aria-hidden="true" />}{c.text}
                            </li>
                        ))}
                        {[uniqueNote(scopeOf(resource, generated.types)), resource.stricter, resource.note].map((text) => text && <li key={text}><Info size={15} aria-hidden="true" />{text}</li>)}
                    </ul>
                    <dl className={styles.facts}>
                        <dt>Pattern</dt><dd><code>{resource.construct}</code></dd>
                        <dt>Azure type</dt><dd><code>{resource.namespace}</code></dd>
                        {resource.azurerm && (
                            <>
                                <dt>Terraform</dt>
                                <dd>
                                    <code>{resource.azurerm.slice(0, 3).join(', ')}</code>
                                    {resource.azurerm.length > 3 && <details><summary>{resource.azurerm.length - 3} more</summary><code>{resource.azurerm.slice(3).join(', ')}</code></details>}
                                </dd>
                            </>
                        )}
                    </dl>
                </div>

                <label className={styles.check}>
                    <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                    Show the name of every resource with these values
                </label>
                {showAll && (
                    <>
                        <div style={{ marginTop: '.75rem' }}><ToolSearch label="Filter names" value={allFilter} onChange={setAllFilter} /></div>
                        <div className={styles.scroll} role="region" aria-label="Generated names" tabIndex={0}>
                            <ToolTable
                                caption="Generated names"
                                columns={[
                                    { key: 'asset', header: 'Resource', width: '34%', cell: (r) => r.asset },
                                    { key: 'name', header: 'Name', width: '36%', cell: (r) => <code>{r.name}</code> },
                                    { key: 'check', header: 'Check', cell: (r) => (r.ok ? 'Valid' : r.checks.find((c) => !c.ok)?.text) },
                                ]}
                                rows={allRows}
                                rowId={(r) => `name-${r.asset.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                            />
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
