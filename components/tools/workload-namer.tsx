'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';

import { azurermData, namingRegions, namingTokens } from '@/components/azure-naming-data';
import { CopyButton } from '@/components/tools/copy-button';
import { EmptyState, ToolActions, ToolSearch } from '@/components/tools/tool-controls';
import { ToolCode, ToolInput, ToolNote, ToolSelect, type SelectOption } from '@/components/tools/tool-fields';
import { ToolTable, type ToolColumn } from '@/components/tools/tool-table';
import { useToolState } from '@/components/tools/use-tool-state';
import { announce } from '@/lib/announce';
import generated from '@/lib/generated/azure-name-rules.json';
import { tokenError } from '@/lib/naming';
import {
    addRow, canBeParent, EXAMPLE, fieldLabel, findResources, hasNumber, isParent, markdownTable, nameWorkload, numberError, ownTokens, printRow, readRows, terraformLocals,
    type Convention, type NamedRow, type Row, type Workload,
} from '@/lib/workload-namer';

const CONVENTION: Convention = { resources: azurermData.filter((r) => !r.retired), tokens: namingTokens, rules: generated.types };
const { workload: W, rows: ROWS } = EXAMPLE;
const SPEC = {
    short: { default: W.short, entry: true },
    region: { default: W.region, entry: true },
    environment: { default: W.environment },
    number: { default: W.number, entry: true },
    rows: { default: ROWS.map(printRow), entry: true },
};
const COMMON = ['Resource Group', 'Virtual Network', 'Subnet', 'Network Security Group', 'Key Vault', 'Storage Account', 'Private Endpoint', 'User Assigned Managed Identity', 'Diagnostic Setting'];
const ENVIRONMENTS = namingTokens.suffix.values.map((v) => ({ value: v, label: v }));
const MOST = 10;

/** The options with a prompt in front when the value is not one of them, as in a link that was edited by hand. */
const withPrompt = (options: SelectOption[], value: string) =>
    (options.some((o) => o.value === value) ? options : [{ value: '', label: options.length ? 'Choose one' : 'None in the list' }, ...options]);
const listed = (options: readonly { value: string }[], value: string) => (options.some((o) => o.value === value) ? value : '');

/** The filter and the resources it finds, each a button that adds one to the list. The list can be longer than the screen, so it links to the new row. */
function AddResources({ rows, onAdd }: { rows: readonly Row[]; onAdd: (type: string) => string }) {
    const [query, setQuery] = useState('');
    const [added, setAdded] = useState('');
    const last = rows.find((row) => row.id === added);
    const id = useId();
    const found = query.trim() ? findResources(CONVENTION.resources, query).map((r) => r.asset) : COMMON;
    return (
        <div style={{ display: 'grid', gap: '.6rem' }}>
            <ToolSearch label="Find a resource to add" value={query} onChange={(v) => { setQuery(v); setAdded(''); }} placeholder="container registry, nsg or azurerm_mssql_server" />
            <div className="tool-chips" role="group" aria-labelledby={id}>
                <span id={id} className="tool-chips-label">Add</span>
                {found.slice(0, MOST).map((asset) => (
                    <button key={asset} type="button" className="tool-chip" onClick={() => setAdded(onAdd(asset))}>
                        <Plus size={14} aria-hidden="true" />{asset}
                    </button>
                ))}
            </div>
            <p className="tool-hint" role="status">
                {last && <>Added <a href={`#resource-${last.id}`}>{last.type}</a> at the end of the list. </>}
                {found.length === 0 && `Nothing matches "${query.trim()}". Try its prefix or its azurerm type.`}
                {found.length > MOST && `${found.length - MOST} more match. Type more of the name to see them.`}
            </p>
        </div>
    );
}

export function WorkloadNamer() {
    const tool = useToolState(SPEC);
    const { state, set } = tool;
    const regions = useId();
    const heading = useRef<HTMLHeadingElement>(null);
    const { short, region, environment, number } = state;
    const rows = useMemo(() => readRows(state.rows), [state.rows]);
    const workload = useMemo<Workload>(() => ({ short, region, environment, number }), [short, region, environment, number]);
    const named = useMemo(() => nameWorkload(workload, rows, CONVENTION), [workload, rows]);
    const bad = named.filter((n) => n.problems.length);
    const unknown = rows.filter((row) => !named.some((n) => n.row === row));

    const save = (next: Row[]) => set({ rows: next.map(printRow) });
    const change = (id: string, token: string, value: string) =>
        save(rows.map((row) => (row.id === id ? { ...row, values: { ...row.values, [token]: value } } : row)));

    function add(type: string) {
        const next = addRow(rows, type, workload, CONVENTION);
        save(next);
        return next.at(-1)?.id ?? '';
    }
    function remove(gone: NamedRow | null) {
        save(gone ? rows.filter((row) => row !== gone.row) : []);
        announce(gone ? `Removed ${gone.resource.asset}.` : 'Cleared the list.');
        heading.current?.focus(); // the button that had the focus has gone
    }

    const field = ({ row, resource }: NamedRow, token: string) => {
        const value = row.values[token] ?? '';
        const onChange = (v: string) => change(row.id, token, v);
        const allowed = CONVENTION.tokens[token]?.values;
        if (isParent(token)) {
            const options = named.filter((n) => canBeParent(token, n.resource, CONVENTION.resources)).map((n) => ({ value: n.row.id, label: n.name }));
            return <ToolSelect key={token} label={fieldLabel(token)} value={listed(options, value)} onChange={onChange} options={withPrompt(options, value)} />;
        }
        if (allowed) {
            const options = allowed.map((v) => ({ value: v, label: v }));
            return <ToolSelect key={token} label={fieldLabel(token)} value={listed(options, value)} onChange={onChange} options={withPrompt(options, value)} />;
        }
        return <ToolInput key={token} label={fieldLabel(token)} value={value} onChange={onChange} error={tokenError(token, value.trim(), CONVENTION.tokens[token])}
            hint={resource.construct.includes(`[\${${token}}`) ? 'Optional.' : undefined} />;
    };

    const columns: ToolColumn<NamedRow>[] = [
        { key: 'resource', header: 'Resource', width: '17%', cell: (n) => n.resource.asset },
        {
            key: 'name', header: 'Name', cell: (n) => (
                <div style={{ display: 'grid', gap: '.3rem' }}>
                    <code style={{ color: 'var(--text-primary)', justifySelf: 'start' }}>{n.name}</code>
                    {n.problems.map((text) => <p key={text} className="tool-hint is-bad">{text}</p>)}
                    {n.facts.map((text) => <p key={text} className="tool-hint">{text}</p>)}
                </div>
            ),
        },
        {
            key: 'parts', header: 'Details', width: '25%', cell: (n) => {
                const own = ownTokens(n.resource);
                return own.length ? <div style={{ display: 'grid', gap: '.5rem' }}>{own.map((token) => field(n, token))}</div> : null;
            },
        },
        {
            key: 'number', header: 'Number', width: '6.5rem', cell: (n) => (hasNumber(n.resource) ? (
                <div className="tool-field">
                    <input type="text" inputMode="numeric" autoComplete="off" value={n.row.values.numbering ?? ''} placeholder={number.padStart(3, '0')}
                        aria-label={`Number for ${n.resource.asset} ${n.name}`} aria-invalid={n.row.values.numbering && numberError(n.row.values.numbering.trim()) ? true : undefined}
                        onChange={(e) => change(n.row.id, 'numbering', e.target.value)} />
                </div>
            ) : null),
        },
        {
            key: 'actions', header: 'Actions', width: '6.5rem', cell: (n) => (
                <div className="tool-actions">
                    <CopyButton compact text={n.name} what={n.name} disabled={n.problems.length > 0} />
                    <button type="button" className="tool-button tool-button--compact" aria-label={`Remove ${n.resource.asset} ${n.name}`} title="Remove" onClick={() => remove(n)}>
                        <Trash2 size={14} aria-hidden="true" />
                    </button>
                </div>
            ),
        },
    ];

    return (
        <>
            <h2>Workload</h2>
            <div className="tool-grid">
                <ToolInput label="Short code" hint="The product or team, in 2 to 4 lower-case letters." value={short} onChange={(v) => set({ short: v.trim() })}
                    error={short ? tokenError('infix', short, namingTokens.infix) : 'Enter a short code.'} />
                <ToolInput label="Region code" hint="2 to 4 lower-case letters, then a number if the region has one: uks, eus2." value={region} list={regions} onChange={(v) => set({ region: v.trim() })}
                    error={region ? tokenError('outfix', region, namingTokens.outfix) : 'Enter a region code.'} />
                <datalist id={regions}>{namingRegions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</datalist>
                <ToolSelect label="Environment" value={listed(ENVIRONMENTS, environment)} onChange={(v) => set({ environment: v })} options={withPrompt(ENVIRONMENTS, environment)} />
                <ToolInput label="Number" hint="For every row that has no number of its own." inputMode="numeric" value={number} onChange={(v) => set({ number: v.trim() })} error={numberError(number)} />
            </div>
            <ToolActions tool={tool}>
                <button type="button" className="tool-button" disabled={rows.length === 0} onClick={() => remove(null)}>
                    <Trash2 size={14} aria-hidden="true" /><span>Clear resources</span>
                </button>
            </ToolActions>

            <h2 ref={heading} tabIndex={-1}>Resources</h2>
            <AddResources rows={rows} onAdd={add} />
            {unknown.length > 0 && (
                <ToolNote kind="warn" title="Some rows of this link are left out">
                    <p>The convention has no type called {unknown.map((row) => row.type).join(', ')}. Find its new name above and add it again.</p>
                </ToolNote>
            )}
            {named.length > 0
                ? <ToolTable caption="The resources and their names" columns={columns} rows={named} rowId={(n) => `resource-${n.row.id}`} />
                : <EmptyState>The list is empty. Add a resource to get its name.</EmptyState>}

            <div role="status">
                {named.length > 0 && (bad.length > 0
                    ? <ToolNote kind="bad" title={`${bad.length} of ${named.length} names ${bad.length === 1 ? 'needs' : 'need'} a change`}><p>Left out below until corrected: {bad.map((n) => n.resource.asset).join(', ')}.</p></ToolNote>
                    : <ToolNote kind="good" title={named.length === 1 ? 'The name fits the convention and the limits of Azure' : `All ${named.length} names fit the convention and the limits of Azure`} />)}
            </div>
            {bad.length < named.length && (
                <>
                    <ToolCode title="Terraform locals" code={terraformLocals(named)} what="the locals" />
                    <p className="tool-hint">
                        Needs the variables <code>short</code> (<code>{short}</code>) and <code>loc</code> (<code>{region}</code>), and a Terraform workspace called <code>{environment}</code>.
                    </p>
                    <ToolCode title="Terraform locals, literal names" code={terraformLocals(named, true)} what="the literal names" />
                    <ToolCode title="Markdown table" code={markdownTable(named)} what="the Markdown table" />
                </>
            )}
        </>
    );
}
