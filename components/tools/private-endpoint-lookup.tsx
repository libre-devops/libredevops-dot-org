'use client';

import { useMemo, useState } from 'react';

import { EmptyState, ToolActions } from '@/components/tools/tool-controls';
import { ToolCode, ToolInput, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { ToolTable } from '@/components/tools/tool-table';
import { useToolState } from '@/components/tools/use-tool-state';
import {
    allForwarders, allZones, endpointName, endpointsTerraform, find, forwardersOf, isOpen, nameErrors, nameFor, notesOf, packEndpoint, readEndpoints, zonesOf, zonesTerraform,
    type Endpoint, type EndpointData, type Hit,
} from '@/lib/private-endpoint-lookup';
import FILE from '@/public/data/private-endpoints.json';

const DATA = FILE as unknown as EndpointData;
const EXAMPLE_HOST = 'saldouksprd001.blob.core.windows.net';
const EXAMPLE = [
    'Storage account|Microsoft.Storage/storageAccounts|blob|saldouksprd001|',
    'Azure Key Vault|Microsoft.KeyVault/vaults|vault|kv-ldo-uks-prd-001|',
];
const SPEC = { find: { default: EXAMPLE_HOST, entry: true }, region: { default: 'uksouth' }, endpoints: { default: EXAMPLE, entry: true } };
const REGIONS = DATA.regions.map(([value, label]) => ({ value, label }));
const SHOWN = 8;

const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const Names = ({ names }: { names: string[] }) => names.map((name) => <div key={name}><code>{name}</code></div>);

export function PrivateEndpointLookup() {
    const tool = useToolState(SPEC);
    const { find: query } = tool.state;
    const [all, setAll] = useState(false);

    const region = DATA.regions.find(([name]) => name === tool.state.region) ?? DATA.regions.find(([name]) => name === 'uksouth')!;
    const { hits, host, noZone } = useMemo(() => find(DATA, query), [query]);
    const isExample = tool.state.endpoints.join() === EXAMPLE.join();
    const endpoints = useMemo(() => readEndpoints(DATA, tool.state.endpoints), [tool.state.endpoints]);
    const errors = nameErrors(endpoints);
    const zones = allZones(endpoints, region);
    const forwarders = allForwarders(endpoints, region);
    const open = [...zones, ...forwarders].filter(isOpen);

    const choose = (list: Endpoint[]) => tool.set({ endpoints: list.map(packEndpoint) });
    function search(value: string) {
        setAll(false);
        const { region: named } = find(DATA, value);
        tool.set({ find: value, ...(named && { region: named }) });
    }
    function add(hit: Hit, sub: string) {
        const list = isExample ? [] : endpoints;
        choose([...list, { row: hit.row, sub, name: nameFor(hit, sub, list), own: hit.own }]);
    }
    const isAdded = (hit: Hit, sub: string) => !isExample && endpoints.some((e) => e.row === hit.row && e.sub === sub);

    return (
        <>
            <p style={{ margin: 0 }}>
                To reach <code>{EXAMPLE_HOST}</code> on a private address you need the sub-resource <code>blob</code>, the private DNS zone{' '}
                <code>privatelink.blob.core.windows.net</code> and, for on-premises clients, a DNS forwarder for <code>blob.core.windows.net</code>. Look up the same three for your service.
            </p>
            <div className="tool-grid">
                <ToolInput label="Service, resource type, zone or host name" value={query} onChange={search}
                    onFocus={(e) => { if (query === EXAMPLE_HOST) e.currentTarget.select(); }} />
                <ToolSelect label="Region" value={region[0]} onChange={(value) => tool.set({ region: value })} options={REGIONS} />
            </div>

            <p className="tool-count" role="status">
                {hits.length === 0 ? 'No row matches.' : `${count(hits.length, 'row')}${host ? ` for ${host}` : ''}`}
            </p>
            {noZone.length > 0 && (
                <ToolNote kind="info" title={`No recommended zone for ${new Intl.ListFormat('en-GB').format(noZone.map((s) => s.service))}`}>
                    <p>It takes a private endpoint, but it is not on the list of DNS zones. <a href="https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-overview#private-link-resource">Private-link resources</a> has its sub-resource.</p>
                </ToolNote>
            )}
            {hits.length === 0 && noZone.length === 0 && (
                <EmptyState>
                    {host
                        ? <>No zone on the list fits <code style={{ overflowWrap: 'anywhere' }}>{host}</code>. If it is a custom domain, look up the name that its CNAME record points to.</>
                        : <>Try the resource type, such as <code>Microsoft.KeyVault/vaults</code>.</>}
                </EmptyState>
            )}
            {hits.length > 0 && (
                <ToolTable caption="Sub-resources, private DNS zones and DNS forwarders by service" rows={all ? hits : hits.slice(0, SHOWN)}
                    rowId={({ row }) => `row-${row.service}-${row.type}-${row.subs[0]}`.replace(/[^A-Za-z0-9]+/g, '-')}
                    columns={[
                        { key: 'service', header: 'Service', width: '16rem', cell: ({ row }) => <>{row.service}<p className="tool-hint" style={{ fontWeight: 400 }}>{row.type}</p></> },
                        {
                            key: 'sub', header: 'Sub-resource', width: '13rem', cell: (hit) => (
                                <div>
                                    {hit.row.subs.map((sub) => (
                                        <div key={sub} className="tool-actions" style={{ marginBottom: '.4rem' }}>
                                            <code>{sub}</code>
                                            <button type="button" className="tool-chip" aria-label={`Add ${hit.row.service} ${sub}`} onClick={() => add(hit, sub)}>Add</button>
                                            {isAdded(hit, sub) && <span className="tool-hint">Added</span>}
                                        </div>
                                    ))}
                                </div>
                            ),
                        },
                        {
                            key: 'zone', header: 'Private DNS zone', cell: ({ row, own }) => (
                                <div>
                                    <Names names={zonesOf(row, region, own)} />
                                    {notesOf(row, region, own).map((note) => (
                                        <p key={note.title} className="tool-hint" style={{ marginTop: '.4rem' }}><strong>{note.title}.</strong> {note.text} <a href={note.source}>Source</a></p>
                                    ))}
                                </div>
                            ),
                        },
                        { key: 'forward', header: 'DNS forwarder', width: '14.5rem', cell: ({ row, own }) => <div><Names names={forwardersOf(row, region, own)} /></div> },
                    ]} />
            )}
            {!all && hits.length > SHOWN && <div><button type="button" className="tool-button" onClick={() => setAll(true)}>Show all {hits.length} rows</button></div>}

            <h2 id="endpoints" tabIndex={-1} style={{ scrollMarginTop: '8rem' }}>Endpoints</h2>
            <p className="tool-count" role="status">
                {isExample ? `Example: a storage account and a key vault in ${region[1]}. The first row you add replaces them.` : `${count(endpoints.length, 'endpoint')}, ${count(zones.length, 'zone')}`}
            </p>
            {endpoints.length === 0 ? <EmptyState>Add a row from the table to get the Terraform.</EmptyState> : (
                <>
                    <ToolTable caption="Endpoints in the Terraform" rows={endpoints.map((endpoint, i) => ({ ...endpoint, i }))} rowId={(e) => `endpoint-${e.i}`}
                        columns={[
                            { key: 'resource', header: 'Resource', width: '15rem', cell: (e) => <>{e.row.service}, <code>{e.sub}</code></> },
                            {
                                key: 'name', header: 'Resource name', cell: (e) => (
                                    <div className="tool-field">
                                        <input type="text" value={e.name} aria-label={`Resource name of ${e.row.service} ${e.sub}`} autoComplete="off" spellCheck={false}
                                            aria-invalid={errors[e.i] ? true : undefined} aria-describedby={errors[e.i] ? `endpoint-${e.i}-error` : undefined}
                                            onChange={(event) => choose(endpoints.map((other, i) => (i === e.i ? { ...other, name: event.target.value.trim() } : other)))} />
                                        {errors[e.i] && <p id={`endpoint-${e.i}-error`} className="tool-hint is-bad">{errors[e.i]}</p>}
                                    </div>
                                ),
                            },
                            { key: 'endpoint', header: 'Endpoint name', cell: (e) => (errors[e.i] ? '' : <code>{endpointName(e.sub, e.name)}</code>) },
                            {
                                key: 'remove', header: 'Remove', width: '6.5rem', cell: (e) => (
                                    <button type="button" className="tool-button" aria-label={`Remove ${e.row.service} ${e.sub} ${e.name}`}
                                        onClick={() => { choose(endpoints.filter((_, i) => i !== e.i)); document.getElementById('endpoints')?.focus(); }}>Remove</button>
                                ),
                            },
                        ]} />
                    {open.length > 0 && (
                        <ToolNote kind="warn" title={`Left out below: ${open.join(', ')}`}>
                            <p>{open.some((z) => z.includes('{regionCode}')) && <>No region code is published for {region[1]}. The host names on the private endpoint show it once the endpoint exists. </>}
                            {open.some((z) => z.includes('{dnsPrefix}')) && <>The prefix is in the host name of the managed instance. Look that name up, and add the row again.</>}</p>
                        </ToolNote>
                    )}
                    {errors.some(Boolean)
                        ? <EmptyState>Correct the resource names to get the Terraform for the endpoints.</EmptyState>
                        : <ToolCode title="Terraform: private endpoints" what="the Terraform for the endpoints" code={endpointsTerraform(endpoints, region, DATA)} filename="private-endpoints.tf" />}
                    <ToolCode title="Terraform: private DNS zones" what="the Terraform for the zones" code={zonesTerraform(zones)} filename="private-dns-zones.tf" />
                    <p className="tool-hint">
                        The blocks call the <a href="https://registry.terraform.io/modules/libre-devops/private-endpoint/azurerm/latest">private-endpoint</a> and{' '}
                        <a href="https://registry.terraform.io/modules/libre-devops/private-dns-zone/azurerm/latest">private-dns-zone</a> modules. Put your own references in place of <code>module.*</code> and <code>local.*</code>.
                        Leave out the zones you have already. If one configuration creates both, add <code>depends_on = [module.private_dns_zone]</code> to the endpoints, so that the zones exist first.
                    </p>
                    <ToolCode title="DNS forwarders" what="the DNS forwarders" code={`${forwarders.filter((f) => !isOpen(f)).join('\n')}\n`} />
                    <p className="tool-hint">
                        Forward these from on-premises DNS to a resolver in a virtual network that is linked to the zones, such as the inbound endpoint of{' '}
                        <a href="https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-dns-integration#on-premises-workloads-using-a-dns-forwarder">Azure DNS Private Resolver</a>. Forward the public name, never the <code>privatelink</code> one.
                    </p>
                </>
            )}
            <ToolActions tool={tool} />
            <p className="tool-hint">Azure commercial cloud only. The list was last changed on {day(DATA.changed)}, and read on {day(DATA.read)}.</p>
        </>
    );
}
