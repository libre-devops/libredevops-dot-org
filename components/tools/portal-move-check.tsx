'use client';

import { FileJson } from 'lucide-react';
import { useDeferredValue, useMemo, useRef, useState } from 'react';

import { ToolActions } from '@/components/tools/tool-controls';
import { ToolArea, ToolCode, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { ToolTable, type ToolColumn } from '@/components/tools/tool-table';
import { useToolState } from '@/components/tools/use-tool-state';
import { check, EVERY_RULE, EXAMPLE, LEVELS, LIST_COMMANDS, markdown, readRules, summary, tally, type Finding, type Setup } from '@/lib/portal-move-check';

// The address holds these two. The rules are not in this list, so no link can carry them.
const SPEC = { workspace: { default: 'primary' }, alerts: { default: 'products' } };
const WORKSPACES = [
    { value: 'primary', label: 'Primary, or the only one' },
    { value: 'secondary', label: 'Secondary' },
];
const ALERTS = [
    { value: 'products', label: 'A connector for each product' },
    { value: 'xdr', label: 'The Defender XDR connector' },
    { value: 'none', label: 'No connector' },
];
const pick = (options: { value: string }[], value: string) => (options.some((o) => o.value === value) ? value : options[0].value);

type Kind = ReturnType<typeof tally>[number];
const COLUMNS: ToolColumn<Kind>[] = [
    { key: 'kind', header: 'Kind', cell: (k) => k.label, width: '12rem' },
    { key: 'count', header: 'Read', cell: (k) => k.count.toLocaleString('en-GB'), width: '5rem' },
    { key: 'affected', header: 'Affected', cell: (k) => k.affected.toLocaleString('en-GB'), width: '6rem' },
    { key: 'checks', header: 'What is checked', cell: (k) => k.checks },
];

const SHOWN = 10;
function Rules({ rules }: Pick<Finding, 'rules'>) {
    const items = rules.map(({ rule, detail }, i) => (
        <li key={i}><strong>{rule.name}</strong>{!rule.enabled && ' (disabled)'}{detail && <>: <code>{detail}</code></>}</li>
    ));
    return (
        <>
            <ul className="tool-changes" style={{ gap: '.25rem' }}>{items.slice(0, SHOWN)}</ul>
            {items.length > SHOWN && (
                <details>
                    <summary>{(items.length - SHOWN).toLocaleString('en-GB')} more</summary>
                    <ul className="tool-changes" style={{ gap: '.25rem' }}>{items.slice(SHOWN)}</ul>
                </details>
            )}
        </>
    );
}

export function PortalMoveCheck() {
    const tool = useToolState(SPEC);
    const setup = { workspace: pick(WORKSPACES, tool.state.workspace), alerts: pick(ALERTS, tool.state.alerts) } as Setup;
    // The pasted rules live here and nowhere else. null while the example is shown.
    const [pasted, setPasted] = useState<{ analytics: string; automation: string } | null>(null);
    const [unread, setUnread] = useState<string[]>([]);
    const picker = useRef<HTMLInputElement>(null);
    const latest = useRef(0);

    const boxes = pasted ?? EXAMPLE;
    const checked = useDeferredValue(boxes);
    const readings = useMemo(() => [readRules(checked.automation), readRules(checked.analytics)], [checked]);
    const rules = useMemo(() => readings.flatMap((r) => r.rules), [readings]);
    const findings = useMemo(() => check(rules, { workspace: setup.workspace, alerts: setup.alerts }), [rules, setup.workspace, setup.alerts]);
    const [automation, analytics] = readings;
    const skipped = readings.flatMap((r) => r.skipped);
    const silent = rules.filter((r) => (r.kind === 'Scheduled' || r.kind === 'NRT') && r.createsIncidents === null).length;

    /** The first change drops the example from the other box, so that made-up rules are not mixed with real ones. */
    const paste = (part: Partial<typeof boxes>) => { latest.current += 1; setUnread([]); setPasted({ analytics: '', automation: '', ...pasted, ...part }); };

    async function open(files: File[]) {
        const turn = ++latest.current;
        const texts = { analytics: [] as string[], automation: [] as string[] };
        const failed: string[] = [];
        for (const file of files) {
            const text = await file.text().catch(() => '');
            const { rules: inFile, invalid } = readRules(text);
            if (invalid || !text.trim()) failed.push(file.name);
            else texts[inFile.length > 0 && inFile.every((r) => r.kind === 'Automation') ? 'automation' : 'analytics'].push(text.replace(/^\uFEFF/, '').trim());
        }
        if (turn !== latest.current) return;
        // The portal exports a page of rules at a time, so one list can come as several files.
        const joined = (list: string[]) => (list.length > 1 ? `[\n${list.join(',\n')}\n]` : list[0]);
        setUnread(failed);
        if (texts.analytics.length + texts.automation.length === 0) return;
        setPasted((now) => ({ analytics: joined(texts.analytics) ?? now?.analytics ?? '', automation: joined(texts.automation) ?? now?.automation ?? '' }));
    }

    const actions = { ...tool, changed: tool.changed || pasted !== null || unread.length > 0, reset: () => { latest.current += 1; setPasted(null); setUnread([]); tool.reset(); } };
    const NOT_JSON = 'This is not JSON. Paste the whole file, from the first bracket to the last.';

    return (
        <>
            <h2>Your rules</h2>
            <div className="tool-grid">
                <ToolArea label="Automation rules" rows={8} wrap="off" value={boxes.automation} onChange={(v) => paste({ automation: v })}
                    onFocus={(e) => { if (!pasted) e.currentTarget.select(); }} error={automation.invalid ? NOT_JSON : undefined}
                    hint={pasted ? 'JSON from the portal or the API.' : 'A made-up export. Paste yours over it.'} />
                <ToolArea label="Analytics rules" rows={8} wrap="off" value={boxes.analytics} onChange={(v) => paste({ analytics: v })}
                    onFocus={(e) => { if (!pasted) e.currentTarget.select(); }} error={analytics.invalid ? NOT_JSON : undefined}
                    hint={pasted ? 'JSON from the portal or the API.' : 'A made-up export. Paste yours over it.'} />
            </div>
            <div className="tool-actions">
                <button type="button" className="tool-button" onClick={() => picker.current?.click()}>
                    <FileJson size={14} aria-hidden="true" /><span>Choose files</span>
                </button>
                <span className="tool-hint">Several at once is fine. They stay in this tab.</span>
                <input ref={picker} type="file" multiple hidden accept=".json,application/json" aria-label="Exported rules" onChange={(e) => {
                    const files = [...(e.target.files ?? [])];
                    e.target.value = '';
                    if (files.length) void open(files);
                }} />
            </div>
            {unread.length > 0 && (
                <div role="alert"><ToolNote kind="bad" title={unread.length === 1 ? '1 file was not read' : `${unread.length} files were not read`}><p>{unread.join(', ')}: not JSON. Export the rules again, or choose another file.</p></ToolNote></div>
            )}
            <details>
                <summary>Export the rules</summary>
                <div className="tool-body">
                    <p>In the Azure portal, open <strong>Microsoft Sentinel</strong>, then <strong>Analytics</strong> or <strong>Automation</strong>. Tick the box in the header row and select <strong>Export</strong>. You get one page of rules at a time.</p>
                    <ToolCode title="Azure CLI (Bash)" what="the Azure CLI commands" code={LIST_COMMANDS} />
                </div>
            </details>
            <div className="tool-grid">
                <ToolSelect label="Workspace after the move" value={setup.workspace} onChange={(v) => tool.set({ workspace: v })} options={WORKSPACES}
                    hint="Defender XDR alerts and incidents go to the primary workspace only." />
                <ToolSelect label="Microsoft alerts today" value={setup.alerts} onChange={(v) => tool.set({ alerts: v })} options={ALERTS}
                    hint="How alerts from Defender for Endpoint, Identity, Office 365 and Cloud Apps and from Entra ID Protection reach this workspace." />
            </div>
            <ToolActions tool={actions} />

            <h2>{pasted ? 'What changes' : 'What changes in the example'}</h2>
            <div className="tool-body" role="status">
                {rules.length > 0
                    ? <p>{summary(rules, findings)}</p>
                    : <ToolNote kind="info" title="No rules read"><p>Paste exported rules above, or choose the files.</p></ToolNote>}
                {rules.length > 0 && findings.length === 0 && (
                    <ToolNote kind="info" title="None of the checks matched"><p>The table below has what was checked in each kind of rule. Playbooks, workbooks and saved functions were not.</p></ToolNote>
                )}
                {skipped.length > 0 && (
                    <ToolNote kind="warn" title="Some of the JSON is not a rule, and was left out">
                        <ul className="tool-changes">{skipped.slice(0, SHOWN).map((s, i) => <li key={i}>{s.count.toLocaleString('en-GB')} x <code>{s.what}</code></li>)}</ul>
                    </ToolNote>
                )}
                {readings.some((r) => r.more) && <ToolNote kind="warn" title="This is one page of a longer list"><p>The answer has a <code>nextLink</code>. Call that address for the next page and check it too.</p></ToolNote>}
                {silent > 0 && <ToolNote kind="warn" title={`${silent.toLocaleString('en-GB')} ${silent === 1 ? 'rule does' : 'rules do'} not say whether incidents are created`}><p>The export has no <code>createIncident</code> for {silent === 1 ? 'it' : 'them'}. Look on the <strong>Incident settings</strong> step of the rule.</p></ToolNote>}
            </div>

            {LEVELS.map(({ id, title }) => {
                const mine = findings.filter((f) => f.level === id);
                return mine.length > 0 && (
                    <section key={id} className="tool-body">
                        <h2>{title} ({mine.length})</h2>
                        {mine.map((f) => (
                            <ToolNote key={f.id} kind={id === 'change' ? 'warn' : 'info'} title={f.title}>
                                <Rules rules={f.rules} />
                                <p>{f.change}</p>
                                {f.fields.length > 0 && <ul className="tool-changes" style={{ gap: '.25rem' }}>{f.fields.map((x) => <li key={x.name}><code>{x.name}</code>: {x.text}</li>)}</ul>}
                                <p><strong>To do:</strong> {f.action}</p>
                                <p><a href={f.source.url}>{f.source.name}</a></p>
                            </ToolNote>
                        ))}
                    </section>
                );
            })}

            {rules.length > 0 && (
                <>
                    <ToolNote kind="info" title="Every rule">
                        <ul className="tool-changes" style={{ gap: '.25rem' }}>{EVERY_RULE.map((e) => <li key={e.text}>{e.text} <a href={e.source.url}>{e.source.name}</a></li>)}</ul>
                    </ToolNote>
                    <ToolCode title="List for the change request" what="the list" code={markdown(rules, findings)} filename="defender-portal-move.md" />
                </>
            )}
            <h2>What was checked</h2>
            <ToolTable caption="Kinds of rule, how many were read and what is checked in each" columns={COLUMNS} rows={tally(rules, findings)} rowId={(k) => `kind-${k.id.toLowerCase()}`} />
        </>
    );
}
