'use client';

import { Plus, X } from 'lucide-react';
import { useRef } from 'react';

import { EmptyState, ToolActions } from '@/components/tools/tool-controls';
import { ToolCode, ToolInput, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { ToolTable, type ToolColumn } from '@/components/tools/tool-table';
import { useToolState } from '@/components/tools/use-tool-state';
import { fillName, tokenError } from '@/lib/naming';
import {
    ENVIRONMENTS, EXAMPLE_ROWS, EXAMPLE_SPACE, freeText, GROUP_CONSTRUCT, INFIX, inOrder, markdown, newRow, plan,
    readRow, readSpaces, REGIONS, serviceById, SERVICES, sizeFor, subnetName, terraform, toCidr, VNET_CONSTRUCT, writeRow,
    type FreeRange, type Network, type Row, type Subnet,
} from '@/lib/subnet-planner';

const SPEC = {
    space: { default: EXAMPLE_SPACE, entry: true },
    subnets: { default: EXAMPLE_ROWS, entry: true },
    infix: { default: 'ldo', entry: true },
    region: { default: 'uks' },
    environment: { default: 'dev' },
    instance: { default: '001', entry: true },
};
const REGION_OPTIONS = REGIONS.map((r) => ({ value: r.code, label: `${r.name} (${r.code})` }));
const ENVIRONMENT_OPTIONS = ENVIRONMENTS.map((v) => ({ value: v, label: v }));
const OPTIONS = SERVICES.map((s) => ({ value: s.id, label: s.label }));

type Line = { subnet: Subnet; free?: undefined } | { free: FreeRange; subnet?: undefined };

function Rule({ subnet: { service } }: { subnet: Subnet }) {
    const sizes = [service.min && `Minimum /${service.min}.`, service.max && `Largest /${service.max}.`, service.recommended && `Recommended /${service.recommended}.`];
    return (
        <div>
            {sizes.filter(Boolean).join(' ')} {service.note}{' '}
            {service.pages.map((p, i) => <span key={p.url}>{i > 0 && ', '}<a href={p.url}>{p.name}</a></span>)}
        </div>
    );
}

const COLUMNS: ToolColumn<Line>[] = [
    { key: 'name', header: 'Subnet', width: '19%', cell: (l) => (l.free ? 'Free' : <>{l.subnet.name}<br /><span className="tool-hint">{l.subnet.service.label}</span></>) },
    { key: 'range', header: 'Range', width: '12%', cell: (l) => (l.free ? freeText(l.free) : l.subnet.block ? toCidr(l.subnet.block) : 'No room') },
    { key: 'usable', header: 'Usable', width: '7%', cell: (l) => l.subnet?.usable.toLocaleString('en-GB') ?? '-' },
    { key: 'delegation', header: 'Delegation', width: '14%', cell: (l) => (l.free ? '-' : l.subnet.service.delegation ?? 'None') },
    { key: 'nsg', header: 'Network security group', width: '12%', cell: (l) => l.subnet?.service.nsg ?? '-' },
    { key: 'routes', header: 'Route table', width: '12%', cell: (l) => l.subnet?.service.routes ?? '-' },
    { key: 'rule', header: 'Size and rules', cell: (l) => (l.subnet ? <Rule subnet={l.subnet} /> : `${(l.free.end - l.free.start + 1).toLocaleString('en-GB')} addresses.`) },
];

export function SubnetPlanner() {
    const tool = useToolState(SPEC);
    const { state, set } = tool;
    const add = useRef<HTMLDivElement>(null);
    const rows = state.subnets.map(readRow);
    const save = (next: Row[]) => set({ subnets: next.map(writeRow) });
    const change = (at: number, patch: Partial<Row>) => save(rows.map((r, i) => (i === at ? { ...r, ...patch } : r)));
    const purposes = (except?: number) => rows.filter((_, i) => i !== except).map((r) => r.purpose);

    // A name from an old or edited link can hold anything, so each part is checked before it is used.
    const region = REGIONS.find((r) => r.code === state.region) ?? REGIONS[0];
    const environment = ENVIRONMENTS.find((e) => e === state.environment) ?? 'dev';
    const infixError = state.infix ? tokenError('infix', state.infix, INFIX) : 'Use 2 to 4 lower-case letters.';
    const instanceError = /^\d{0,3}$/.test(state.instance) && state.instance !== '000' ? undefined : 'Use a number from 001 to 999, or leave it empty.';
    const parts = { infix: state.infix, outfix: region.code, suffix: environment, optional: '', number: state.instance ? Number(state.instance) : null, extra: {} };
    const vnet = fillName(VNET_CONSTRUCT, parts).name;

    const { spaces, errors: spaceErrors, outside } = readSpaces(state.space);
    const result = plan(spaces, rows, vnet);
    const net: Network = { vnet, resourceGroup: fillName(GROUP_CONSTRUCT, parts).name, location: region.location, spaces };
    const ready = result.ready && !spaceErrors.length && !infixError && !instanceError;

    return (
        <>
            <h2>Virtual network</h2>
            <div className="tool-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))' }}>
                <ToolInput label="Address space" value={state.space} onChange={(space) => set({ space })} error={spaceErrors.join(' ') || undefined}
                    hint="IPv4. Put a comma between two ranges." />
                <ToolInput label="Infix" value={state.infix} onChange={(infix) => set({ infix })} error={infixError} hint="Product, team or service, for the names." />
                <ToolSelect label="Region" value={region.code} onChange={(v) => set({ region: v })} options={REGION_OPTIONS} />
                <ToolSelect label="Environment" value={environment} onChange={(v) => set({ environment: v })} options={ENVIRONMENT_OPTIONS} />
                <ToolInput label="Instance" inputMode="numeric" value={state.instance} onChange={(instance) => set({ instance })} error={instanceError} />
            </div>

            <h2>Subnets</h2>
            {rows.map((row, i) => {
                const service = serviceById(row.service);
                // A bare number is a count of addresses, so the size it comes to is shown beside it.
                const prefix = row.size.includes('/') ? undefined : sizeFor(row.size, service);
                return (
                    <div key={i} role="group" aria-label={`Subnet ${i + 1}`} style={{ display: 'flex', gap: '.6rem', alignItems: 'start' }}>
                        <div style={{ flex: 1, display: 'flex', flexWrap: 'wrap', gap: '.6rem 1rem' }}>
                            <div style={{ flex: '2 1 16rem' }}>
                                <ToolSelect label="Service" value={service.id} options={OPTIONS}
                                    onChange={(id) => save(rows.map((r, n) => (n === i ? newRow(serviceById(id), purposes(i)) : r)))} />
                            </div>
                            <div style={{ flex: '2 1 7rem' }}>
                                {service.name
                                    ? <ToolInput label="Fixed name" readOnly value={service.name} onChange={() => undefined} error={result.errors[i].purpose} />
                                    : <ToolInput label="Purpose" value={row.purpose} onChange={(purpose) => change(i, { purpose })} error={result.errors[i].purpose} />}
                            </div>
                            <div style={{ flex: '1 1 7rem' }}>
                                <ToolInput label="Size or addresses" value={row.size} onChange={(size) => change(i, { size })} error={result.errors[i].size}
                                    hint={typeof prefix === 'number' ? `Needs a /${prefix}.` : undefined} />
                            </div>
                        </div>
                        <button type="button" className="tool-button tool-button--compact" style={{ marginTop: '1.9rem' }}
                            aria-label={`Remove subnet ${i + 1}, ${subnetName(service, row.purpose, vnet)}`} title="Remove"
                            onClick={() => { save(rows.filter((_, n) => n !== i)); add.current?.querySelector('button')?.focus(); }}>
                            <X size={14} aria-hidden="true" />
                        </button>
                    </div>
                );
            })}
            <p className="tool-hint">Purpose is the middle of the subnet name. A size is a prefix such as /26. A number such as 40 is the addresses you need: what Azure keeps is added to it.</p>
            <div ref={add} className="tool-actions">
                <button type="button" className="tool-button" onClick={() => save([...rows, newRow(serviceById('vm'), purposes())])}>
                    <Plus size={14} aria-hidden="true" /><span>Add subnet</span>
                </button>
            </div>
            <ToolActions tool={tool} />

            <h2>Plan</h2>
            {spaces.length > 0 && rows.length > 0 ? (
                <>
                    <p className="tool-count" role="status">
                        {vnet}: {result.used.toLocaleString('en-GB')} of {result.total.toLocaleString('en-GB')} addresses planned, {(result.total - result.used).toLocaleString('en-GB')} free.
                    </p>
                    {result.findings.map((f) => <ToolNote key={f.title} kind={f.kind} title={f.title}><p>{f.text}</p></ToolNote>)}
                    {outside.length > 0 && (
                        <ToolNote kind="warn" title={`${outside.map(toCidr).join(', ')} is not a private range`}>
                            <p>Azure allows it, and nothing outside the network can reach it. Use it only if your organisation owns the range.</p>
                        </ToolNote>
                    )}
                    <ToolTable caption="The subnets and the free space, in address order" columns={COLUMNS} rows={inOrder(result)}
                        rowId={(l) => (l.free ? `free-${l.free.start}` : `subnet-${result.subnets.indexOf(l.subnet) + 1}`)} />
                </>
            ) : <EmptyState>{rows.length ? 'Correct the address space to get a plan.' : 'Add a subnet to get a plan.'}</EmptyState>}

            <h2>Terraform</h2>
            {ready ? (
                <>
                    <ToolCode title="network.tf" what="the Terraform" filename="network.tf" code={terraform(net, result.subnets)} />
                    <p className="tool-hint">
                        The <a href="https://registry.terraform.io/modules/libre-devops/network/azurerm/latest">network module</a> makes the virtual network and
                        its subnets. The resource group and the tags come from the <code>rg</code> and <code>tags</code> modules: point the two lines at what you have.
                    </p>
                    <ToolCode title="Markdown table" what="the Markdown table" filename="subnets.md" code={markdown(net, result)} />
                </>
            ) : <EmptyState>Correct what is marked above to get the Terraform.</EmptyState>}
        </>
    );
}
