'use client';

import { Eraser } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';

import { EmptyState, ToolActions, ToolSearch } from '@/components/tools/tool-controls';
import { ToolArea, ToolCode, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { ToolTable, type ToolColumn } from '@/components/tools/tool-table';
import { useToolState } from '@/components/tools/use-tool-state';
import {
    azureCli, buildIndex, buildSearch, commandCall, MAX_CALLS, MAX_PASTE, moduleFor, narrower, permissionList, powerful, powershell, problem, readPaste, remarks, resolveCall, searchCalls, terraform,
    type Access, type CallResult, type CommandData, type GraphData, type Hit, type Identity,
} from '@/lib/graph-permission-finder';

const EXAMPLE = `GET /security/incidents
PATCH /security/incidents/{id}
POST /security/runHuntingQuery
`;
const ASK = ['read incidents', 'send mail', 'add member to group', 'sign-in logs'];
const SHOWN = 6;

// The pasted text is left out on purpose: it never goes in the link.
const SPEC = { access: { default: 'application' }, identity: { default: 'existing' } };
const ACCESS = [{ value: 'application', label: 'Application' }, { value: 'delegated', label: 'Delegated' }];
const IDENTITY = [{ value: 'existing', label: 'Managed identity or service principal' }, { value: 'new', label: 'New app registration' }];
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
const stack = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '.6rem' } as const;

async function load<T>(name: string): Promise<T> {
    const res = await fetch(`/data/${name}.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

interface Row { result: CallResult; other: CallResult; admin: boolean }

export function GraphPermissionFinder() {
    const settings = useToolState(SPEC);
    const [text, setText] = useState(EXAMPLE);
    const [query, setQuery] = useState('');
    const [chosen, setChosen] = useState<Record<string, string>>({});
    const [data, setData] = useState<GraphData>();
    const [commands, setCommands] = useState<CommandData>();
    const [failed, setFailed] = useState(false);

    const access: Access = settings.state.access === 'delegated' ? 'delegated' : 'application';
    const identity: Identity = settings.state.identity === 'new' ? 'new' : 'existing';
    const tool = {
        ...settings,
        changed: settings.changed || text !== EXAMPLE || query !== '' || Object.keys(chosen).length > 0,
        reset: () => { settings.reset(); setText(EXAMPLE); setQuery(''); setChosen({}); },
    };

    const read = useDeferredValue(text);
    const paste = useMemo(() => readPaste(read), [read]);
    // The commands file is only fetched when a Microsoft Graph PowerShell command is in the text.
    const wanted = !data ? 'graph-permissions' : paste.commands.length && !commands ? 'graph-commands' : '';
    useEffect(() => {
        if (!wanted || failed) return;
        let current = true;
        const fail = () => { if (current) setFailed(true); };
        if (wanted === 'graph-permissions') load<GraphData>(wanted).then((d) => { if (current) setData(d); }, fail);
        else load<CommandData>(wanted).then((d) => { if (current) setCommands(d); }, fail);
        return () => { current = false; };
    }, [wanted, failed]);

    const index = useMemo(() => data && buildIndex(data), [data]);
    const searching = query !== '';
    const entries = useMemo(() => (data && searching ? buildSearch(data) : undefined), [data, searching]);
    const asked = useDeferredValue(query);
    const hits = useMemo(() => (entries ? searchCalls(entries, asked, access) : []), [entries, asked, access]);
    const listed = useMemo(() => new Set(paste.calls.map((c) => `${c.method} ${c.path}`)), [paste]);
    // The first call that is added takes the place of the example.
    const add = ({ method, path }: Hit) => setText((now) => `${now === EXAMPLE || !now.trim() ? '' : `${now.trimEnd()}\n`}${method} ${path}\n`);
    const found = useMemo(() => {
        if (!index || wanted) return null;
        const calls = [...paste.calls, ...paste.commands.map((c) => (commands && commandCall(c, commands)) ?? { method: '', path: '', command: c.name })];
        const rows = new Map<string, Row>();
        let { cut } = paste;
        for (const call of calls) {
            const result = resolveCall(index, call, access);
            // A command with no known call has no address: its name stands in for one.
            const key = call.method ? result.key : call.command!;
            if (rows.has(key)) continue;
            if (rows.size >= MAX_CALLS) { cut = true; break; }
            const name = chosen[`${access} ${key}`];
            const own = name ? resolveCall(index, call, access, name) : result;
            rows.set(key, {
                result: { ...own, key }, other: resolveCall(index, call, access === 'application' ? 'delegated' : 'application'),
                admin: permissionList(index, [own], access).some((n) => n.admin),
            });
        }
        const list = [...rows.values()];
        return { rows: list, needed: permissionList(index, list.map((r) => r.result), access), cut };
    }, [index, wanted, paste, commands, access, chosen]);

    const results: ToolColumn<Hit>[] = [
        { key: 'call', header: 'Call', cell: (h) => <code>{h.method} {h.path}</code> },
        { key: 'permission', header: 'Permission', width: '36%', cell: (h) => {
            const r = resolveCall(index!, h, access);
            return r.need.length ? <code>{r.need.join(' and ')}</code> : <span>{problem(r)}</span>;
        } },
        { key: 'add', header: 'Add', width: '6.5rem', cell: (h) => {
            // It stays a button once it is used, so that the keyboard does not lose its place.
            const done = text !== EXAMPLE && listed.has(`${h.method} ${h.path}`);
            return (
                <button type="button" className="tool-button" aria-disabled={done} aria-label={`${done ? 'Added' : 'Add'} ${h.method} ${h.path}`} onClick={() => { if (!done) add(h); }}>
                    {done ? 'Added' : 'Add'}
                </button>
            );
        } },
    ];
    const columns: ToolColumn<Row>[] = [
        { key: 'call', header: 'Call', cell: ({ result: r }) => (
            <>
                {r.method && <code>{r.method} {r.path}</code>}
                {r.command && <span className={r.method ? 'tool-hint' : undefined} style={{ display: 'block' }}>{r.command}</span>}
            </>
        ) },
        { key: 'permission', header: 'Permission', width: '44%', cell: ({ result: r }) => (
            <div style={{ ...stack, gap: '.3rem' }}>
                {r.status !== 'ok' && <span>{problem(r)}</span>}
                {r.need.length > 1 && <span><code>{r.need[0]}</code> and <code>{r.need[1]}</code></span>}
                {r.need.length === 1 && (r.options.length === 1 ? <code>{r.need[0]}</code> : (
                    <div className="tool-field">
                        <select aria-label={`Permission for ${r.method} ${r.path}`} value={r.need[0]}
                            onChange={(e) => setChosen((c) => ({ ...c, [`${access} ${r.key}`]: e.target.value }))}>
                            {r.options.map((o) => <option key={o.name} value={o.name}>{o.name}{o.least ? ' (least)' : ''}</option>)}
                        </select>
                    </div>
                ))}
                {remarks(r).map((line) => <span key={line} className="tool-hint">{line}</span>)}
            </div>
        ) },
        { key: 'admin', header: 'Admin consent', width: '6.5rem', cell: ({ result: r, admin }) => (r.status !== 'ok' ? 'None' : admin ? 'Yes' : 'No') },
        { key: 'other', header: access === 'application' ? 'If delegated' : 'If application', width: '24%', cell: ({ other: o }) => (o.need.length ? <code>{o.need.join(' and ')}</code> : 'None') },
    ];

    const libre = moduleFor(access, identity);
    const names = found?.needed.map((n) => n.name) ?? [];
    const moduleLink = (
        <>
            It calls the <a href={`https://registry.terraform.io/modules/libre-devops/${libre.name}/azuread/latest`}>{libre.name} module</a>, which{' '}
            {libre.name === 'role-assignment' ? 'grants the permissions to an identity you already have.' : 'makes the app registration, its service principal and the consent.'}
        </>
    );
    const missing = found?.rows.filter((r) => r.result.status !== 'ok').length ?? 0;
    const status = failed ? '' : !found ? 'Loading the permission data.' : !found.rows.length ? '' : [
        `${count(found.rows.length, 'call')}, ${count(names.length, 'permission')}`,
        missing > 0 && `${missing} without one`,
        paste.unread > 0 && `${count(paste.unread, 'request')} not read, because the text does not show the address`,
    ].filter(Boolean).join('. ') + '.';

    return (
        <>
            <ToolSearch label="What do you want to do?" value={query} onChange={setQuery} placeholder="read incidents" />
            <div className="tool-actions" role="group" aria-label="Example searches">
                {ASK.map((words) => <button key={words} type="button" className="tool-chip" onClick={() => setQuery(words)}>{words}</button>)}
            </div>
            {asked.trim() !== '' && entries && (
                <>
                    <p className="tool-count" role="status">
                        {!hits.length ? 'No call matches.' : hits.length > SHOWN ? `The best ${SHOWN} of ${count(hits.length, 'call')}. Add a word to narrow them down.` : `${count(hits.length, 'call')}.`}
                    </p>
                    {hits.length > 0
                        ? <ToolTable caption="Calls that match the search" columns={results} rows={hits.slice(0, SHOWN)} rowId={(h) => `hit ${h.method} ${h.path}`} />
                        : <EmptyState>Try the name of the thing, such as users, groups or alerts. Microsoft Sentinel rules and watchlists are not in Microsoft Graph: they take an Azure role, and the <Link href="/docs/tools/role-finder/" prefetch={false}>role finder</Link> has those.</EmptyState>}
                </>
            )}
            <ToolArea label="Calls, or a script" value={text} onChange={setText} rows={6} wrap="off"
                hint={<>One call on a line, or paste a whole script: PowerShell, <code>curl</code>, <code>az rest</code>, Python, JavaScript or <code>msgraph</code> Terraform.</>} />
            <div className="tool-grid">
                <ToolSelect label="Access" value={access} onChange={(v) => settings.set({ access: v })} options={ACCESS}
                    hint={access === 'application' ? 'It runs as itself: a pipeline, a script or a managed identity.' : 'A person signs in, with a work or school account.'} />
                {access === 'application' && <ToolSelect label="Identity" value={identity} onChange={(v) => settings.set({ identity: v })} options={IDENTITY} />}
            </div>
            <ToolActions tool={tool}>
                <button type="button" className="tool-button" disabled={text === ''} onClick={() => setText('')}>
                    <Eraser size={14} aria-hidden="true" /><span>Clear</span>
                </button>
            </ToolActions>

            <p className="tool-count" role="status">{status}</p>
            {failed && (
                <EmptyState action={<button type="button" className="tool-button" onClick={() => setFailed(false)}>Try again</button>}>
                    The permission data did not load. Check the connection and try again.
                </EmptyState>
            )}
            {text.length > MAX_PASTE && <ToolNote kind="warn" title={`Only the first ${MAX_PASTE.toLocaleString('en-GB')} characters were read`}><p>Paste the rest on its own.</p></ToolNote>}
            {found?.cut && <ToolNote kind="warn" title="Some calls are left out"><p>The page reads up to {MAX_CALLS} different calls at a time. Paste the rest on their own.</p></ToolNote>}
            {found && !found.rows.length && (
                <EmptyState>There is no Microsoft Graph call here. Search for one, or paste the request itself: an error message alone does not name it.</EmptyState>
            )}
            {!found && !failed && <div style={{ minHeight: '60rem' }} aria-hidden="true" />}

            {found && found.rows.length > 0 && (
                <ToolTable caption="Calls found, and the permission each one needs" columns={columns} rows={found.rows} rowId={(r) => r.result.key} />
            )}
            {found && names.length > 0 && (
                <>
                    <ToolCode title="Permissions to grant" code={names.join('\n')} what="the permissions" />
                    <div style={stack}>
                        {found.needed.filter((n) => powerful(n.name)).map((n) => (
                            <ToolNote key={n.name} kind="warn" title={`${n.name} is high risk`}>
                                <p>{powerful(n.name)}{access === 'delegated' && ' With delegated access it is limited to what the signed-in user can do.'}</p>
                            </ToolNote>
                        ))}
                        {found.needed.map((n) => ({ name: n.name, lines: narrower(n, access) })).filter((n) => n.lines.length).map((n) => (
                            <ToolNote key={n.name} kind="info" title={`Narrower than ${n.name}`}>{n.lines.map((line) => <p key={line}>{line}</p>)}</ToolNote>
                        ))}
                    </div>
                    <ToolCode title="Terraform" code={terraform(names, access, identity)} what="the Terraform" filename="graph-permissions.tf" />
                    {access === 'application' ? (
                        <p className="tool-hint">
                            {moduleLink} To run it, sign in as a Privileged Role Administrator, or use a pipeline identity that has <code>AppRoleAssignment.ReadWrite.All</code> and{' '}
                            <code>{identity === 'existing' ? 'Application.Read.All' : 'Application.ReadWrite.All'}</code>.
                        </p>
                    ) : (
                        <p className="tool-hint">{moduleLink} To run it with the admin consent, sign in as a Global Administrator.</p>
                    )}
                    {(access === 'delegated' || identity === 'existing') && (
                        <ToolCode title="Microsoft Graph PowerShell" code={powershell(names, access)} what="the PowerShell" filename="graph-permissions.ps1" />
                    )}
                    {access === 'application' && identity === 'existing' && (
                        <ToolCode title="Azure CLI (Bash)" code={azureCli(names)} what="the Azure CLI script" filename="graph-permissions.sh" />
                    )}
                </>
            )}
            {data && <p className="tool-hint">Permission data read on {day.format(new Date(data.source.read))}.</p>}
        </>
    );
}
