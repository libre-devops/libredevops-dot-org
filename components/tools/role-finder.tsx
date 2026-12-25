'use client';

import { useDeferredValue, useEffect, useMemo, useState } from 'react';

import { EmptyState, ToolActions } from '@/components/tools/tool-controls';
import { ToolArea, ToolCode, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { ToolTable, type ToolColumn } from '@/components/tools/tool-table';
import { useToolState } from '@/components/tools/use-tool-state';
import {
    asText, azureCli, CUSTOM, findRoles, GUARDED, readPaste, readRoleFile, shortList, terraform, WAYS, waysOf, type Match, type RoleData,
} from '@/lib/role-finder';
import { writeAll } from '@/lib/tool-state';

const EXAMPLE = `Caller is not authorized to perform action on resource.
If role assignments, deny assignments or role definitions were changed recently, please observe propagation time.
Caller: appid=<app id>;oid=<object id>
Action: 'Microsoft.KeyVault/vaults/secrets/getSecret/action'
Resource: '/subscriptions/<subscription id>/resourceGroups/rg-ldo-uks-dev-001/providers/Microsoft.KeyVault/vaults/kv-ldo-uks-dev-001/secrets/db-password'
Assignment: (not found)
InnerError={"code":"ForbiddenByRbac"}`;
// Only the example comes with a role. The first in the list is often one that Azure made for another service.
const EXAMPLE_ROLE = 'Key Vault Secrets User';

// The text itself is not a setting, so no id in it can reach a link. The operation names can.
const SPEC = { operations: { default: [] as string[], entry: true }, role: { default: '' }, principal: { default: 'ServicePrincipal' } };
const PRINCIPALS = [
    { value: 'ServicePrincipal', label: 'Service principal or managed identity' },
    { value: 'User', label: 'User' },
    { value: 'Group', label: 'Group' },
];
const CUSTOM_ROLE = 'custom';
const SHOWN = 10;

const number = (n: number) => n.toLocaleString('en-GB');
const count = (n: number, noun: string) => `${number(n)} ${noun}${n === 1 ? '' : 's'}`;
const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));

const columns = (chosen: string, use: (role: string) => void): ToolColumn<Match>[] => [
    {
        key: 'role', header: 'Role', width: '15rem', cell: (m) => (
            <>
                {m.role.name}
                {m.conditional && <p className="tool-hint">Only under a condition</p>}
                <div style={{ marginTop: '.4rem' }}>
                    <button type="button" className="tool-chip" aria-label={`Use ${m.role.name}`} aria-pressed={m.role.name === chosen} onClick={() => use(m.role.name)}>Use</button>
                </div>
            </>
        ),
    },
    { key: 'others', header: 'Other operations', width: '7rem', cell: (m) => number(m.others) },
    { key: 'privileged', header: 'Privileged', width: '6rem', cell: (m) => (m.role.privileged ? <strong>Yes</strong> : 'No') },
    { key: 'ways', header: 'Ways to more access', width: '11rem', cell: (m) => WAYS.filter((w) => m.role.ways.includes(w.id)).map((w) => w.label).join(', ') || 'None known' },
    { key: 'category', header: 'Category', width: '9rem', cell: (m) => m.role.category || 'Not documented' },
    { key: 'description', header: 'Description', cell: (m) => m.role.description },
];

export function RoleFinder() {
    const tool = useToolState(SPEC);
    const { role, principal, operations: linked } = tool.state;
    const [pasted, setPasted] = useState<string | null>(null);
    const [data, setData] = useState<RoleData>();
    const [failed, setFailed] = useState(false);
    const [all, setAll] = useState(false);

    useEffect(() => {
        if (failed) return;
        let current = true;
        fetch('/data/azure-roles.json')
            .then((reply) => { if (!reply.ok) throw new Error(`HTTP ${reply.status}`); return reply.json(); })
            .then((file) => { if (current) setData(readRoleFile(file)); })
            .catch(() => { if (current) setFailed(true); });
        return () => { current = false; };
    }, [failed]);

    const text = pasted ?? (linked.length ? linked.join('\n') : EXAMPLE);
    const readText = useDeferredValue(text);
    const paste = useMemo(() => (data ? readPaste(readText, data) : null), [data, readText]);
    const matches = useMemo(() => (data && paste ? findRoles(data, paste.operations) : []), [data, paste]);

    const found = paste?.operations ?? [];
    const entries = found.map(asText);
    const wanted = role || (pasted === null && !linked.length ? EXAMPLE_ROLE : '');
    const match = matches.find((m) => m.role.name === wanted);
    // '' until the reader chooses. With no built-in role that fits, a custom one is all there is.
    const chosen = match ? wanted : wanted === CUSTOM_ROLE || !matches.length ? CUSTOM_ROLE : '';
    const shown = all ? matches : shortList(matches, SHOWN);
    const use = (name: string) => { tool.set({ role: name }); document.getElementById('role-assignment')?.focus(); };
    const choice = match ? { role: match.role.name } : { operations: found };
    const ways = data ? WAYS.map((way) => ({ way, by: found.filter((o) => waysOf(data, o).includes(way)) })).filter((w) => w.by.length) : [];
    const assigns = match ? match.role.ways.includes('grant') : ways.some((w) => w.way.id === 'grant');

    const actions = {
        ...tool,
        changed: tool.changed || pasted !== null,
        hasEntries: pasted !== null ? entries.length > 0 : linked.length > 0,
        link: (withEntries = false) => (withEntries
            ? writeAll(SPEC, { ...tool.state, operations: entries }).then((tail) => window.location.origin + window.location.pathname + tail)
            : tool.link()),
        reset: () => { setPasted(null); setAll(false); tool.reset(); },
    };

    return (
        <>
            <ToolArea label="Error, log or operations" rows={8} value={text}
                onChange={(value) => { setPasted(value); setAll(false); if (role) tool.set({ role: '' }); }}
                onFocus={(e) => { if (pasted === null) e.currentTarget.select(); }}
                hint="The whole error as the portal, the CLI, Terraform or Key Vault prints it, or one operation to a line." />

            {failed && (
                <div className="tool-error" role="alert">
                    <p><strong>The list of roles did not load.</strong> Check the connection, then try again.</p>
                    <button type="button" className="tool-button" onClick={() => setFailed(false)}>Try again</button>
                </div>
            )}
            {/* As tall as the example's result, so nothing below it moves when the list arrives. */}
            {!data && !failed && <p className="tool-count" role="status" style={{ minHeight: '80rem' }}>Loading the list of roles</p>}

            {data && paste && (
                <>
                    <div role="status">
                        <p className="tool-count">
                            {found.length === 0 ? 'No operations found.' : <>
                                {count(found.length, 'operation')} found, and {matches.length === 0 ? 'no built-in role grants' : `${count(matches.length, 'built-in role')} ${matches.length === 1 ? 'grants' : 'grant'}`} {found.length === 1 ? 'it' : 'all of them'}.
                                {paste.scopes.length > 0 && ` The error is on ${new Intl.ListFormat('en-GB').format(paste.scopes)}.`}
                            </>}
                        </p>
                    </div>
                    {found.length > 0 && (
                        <ul className="tool-hint" style={{ overflowWrap: 'anywhere' }}>
                            {found.slice(0, SHOWN).map((o) => <li key={asText(o)}><code>{o.name}</code> ({o.data ? 'data plane' : 'control plane'})</li>)}
                            {found.length > SHOWN && <li>{number(found.length - SHOWN)} more</li>}
                        </ul>
                    )}

                    {paste.unknown.length > 0 && (
                        <ToolNote kind="warn" title={`${count(paste.unknown.length, 'name')} not on the list of operations, and left out`}>
                            <p style={{ overflowWrap: 'anywhere' }}><code>{paste.unknown.slice(0, SHOWN).join(', ')}</code></p>
                            <p>Check the spelling. An operation newer than the list is not on it either.</p>
                        </ToolNote>
                    )}
                    {paste.subtracts && (
                        <ToolNote kind="warn" title="The NotActions are left out">
                            <p>Only the Actions and DataActions count here, so the custom role below grants more than the one you pasted. Add the NotActions to it yourself.</p>
                        </ToolNote>
                    )}
                    {paste.denied.length > 0 && (
                        <ToolNote kind="bad" title="A deny assignment blocks this, so another role does not help">
                            <p style={{ overflowWrap: 'anywhere' }}>The identity already has a role that grants <code>{paste.denied.join(', ')}</code>. Find the deny assignment by the name in the error, under Access control (IAM) at the scope it gives. A deployment stack or an Azure service creates most of them.</p>
                        </ToolNote>
                    )}
                    {paste.storage && found.length === 0 && (
                        <ToolNote kind="warn" title="This storage error does not name the operation">
                            <p>Add the operation the call needs, and paste again. Reading a blob is <code>Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read</code>. The <a href="https://learn.microsoft.com/en-us/rest/api/storageservices/authorize-with-azure-active-directory#permissions-for-calling-data-operations">storage documentation lists the operation behind each call</a>. If the call used a SAS token, check the permissions in the token first.</p>
                        </ToolNote>
                    )}
                    {ways.map(({ way, by }) => (
                        <ToolNote key={way.id} kind="warn" title={`${way.label}: ${by.length === 1 ? 'one operation lets' : `${number(by.length)} operations let`} an identity raise its own access`}>
                            <p style={{ overflowWrap: 'anywhere' }}><code>{by.slice(0, SHOWN).map((o) => o.name).join(', ')}</code></p>
                            <p>{way.reason} <a href={way.source}>Source</a>.</p>
                        </ToolNote>
                    ))}

                    {found.length === 0 && !paste.storage && !paste.denied.length && (
                        <EmptyState>Paste an error that names an operation, or type one such as <code>Microsoft.Web/sites/restart/action</code>.</EmptyState>
                    )}

                    {matches.length > 0 && (
                        <>
                            <h2>Built-in roles</h2>
                            <p className="tool-hint">Fewest other operations first. That is a count, and it does not say the role fits: read the description, because many roles are for another Azure service. Undocumented roles come after the documented ones, and retired roles and roles that need a condition come last.</p>
                            <ToolTable caption="Built-in roles that grant every operation found" columns={columns(chosen, use)}
                                rows={shown} rowId={(m) => `role-${m.role.id}`} />
                            {shown.length < matches.length && (
                                <div><button type="button" className="tool-button" onClick={() => setAll(true)}>Show all {number(matches.length)} roles</button></div>
                            )}
                            <details>
                                <summary>Ways to more access</summary>
                                <ul>{WAYS.map((w) => <li key={w.id}><strong>{w.label}.</strong> {w.reason}</li>)}</ul>
                                <p>Matched on the names of the control plane operations a role grants.</p>
                            </details>
                        </>
                    )}

                    {found.length > 0 && (
                        <>
                            <h2 id="role-assignment" tabIndex={-1} style={{ scrollMarginTop: '8rem' }}>Role assignment</h2>
                            <div className="tool-grid">
                                <ToolSelect label="Role" value={chosen} onChange={(v) => tool.set({ role: v })}
                                    options={[...(chosen ? [] : [{ value: '', label: 'Choose a role' }]), ...matches.map((m) => ({ value: m.role.name, label: m.role.name })), { value: CUSTOM_ROLE, label: 'Custom role with only these operations' }]}
                                    hint={match ? match.role.description : !chosen ? 'Choose one here or in the table, and the Terraform and the Azure CLI command follow.' : `${CUSTOM} is a placeholder. Rename it: a role name is unique in the tenant.`} />
                                <ToolSelect label="Assignee" value={PRINCIPALS.some((p) => p.value === principal) ? principal : 'ServicePrincipal'}
                                    onChange={(v) => tool.set({ principal: v })} options={PRINCIPALS} />
                            </div>
                            {chosen === CUSTOM_ROLE && found.some((o) => o.data) && (
                                <ToolNote kind="info" title="A custom role with data actions cannot be assigned on a management group">
                                    <p>Assign it on a subscription or below.</p>
                                </ToolNote>
                            )}
                            {chosen && assigns && !match?.conditional && (
                                <ToolNote kind="warn" title="This role can assign roles">
                                    <p>{match && GUARDED.includes(match.role.name)
                                        ? <>The Terraform module adds a condition that stops the assignee from assigning or removing Owner, User Access Administrator and Role Based Access Control Administrator. The Azure CLI command adds none.</>
                                        : <>Neither block limits which roles it can assign. Set <code>condition</code> on the assignment in Terraform, or <code>--condition</code> in the CLI command.</>}{' '}
                                    <a href="https://learn.microsoft.com/en-us/azure/role-based-access-control/delegate-role-assignments-overview">Delegate role assignments with conditions</a>.</p>
                                </ToolNote>
                            )}
                            {chosen && (
                                <>
                                    <p className="tool-hint">Assign it on the scope in the error, or one above it. If the pipeline creates what the error is about, use the level above: the resource group for a resource, and the subscription for a resource group.</p>
                                    <ToolCode title="Terraform" what="the Terraform" code={terraform(choice, principal)} filename="role-assignment.tf" />
                                    <ToolCode title="Azure CLI (Bash)" what="the Azure CLI commands" code={azureCli(choice, principal)} />
                                </>
                            )}
                        </>
                    )}
                </>
            )}
            <ToolActions tool={actions} />
            {data && (
                <p className="tool-hint">
                    {number(data.roles.length)} built-in roles and {number(data.operations.size)} operations, read on {day(data.read)}. The built-in roles pages have {number(data.documented.roles)} roles: {number(data.documented.differ)} of them list different permissions there.
                </p>
            )}
        </>
    );
}
