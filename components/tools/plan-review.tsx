'use client';

import { FileJson } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react';

import { CopyButton } from '@/components/tools/copy-button';
import { ToolActions } from '@/components/tools/tool-controls';
import { ToolArea, ToolCode, ToolInput, ToolNote } from '@/components/tools/tool-fields';
import { ToolTable, type ToolColumn } from '@/components/tools/tool-table';
import { useToolState } from '@/components/tools/use-tool-state';
import {
    counts, DEFAULT_IGNORED, EXAMPLE, readPlan, readPlanFile, review, SHOW_COMMAND, summary, tagKeys, type Change, type Diff, type Output, type Reading,
} from '@/lib/plan-review';

// The address can hold the tag keys. The plan is not in this list, so no link can carry it.
const SPEC = { ignore: { default: DEFAULT_IGNORED, entry: true } };

const number = (n: number) => n.toLocaleString('en-GB');
const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;

/** A value in the plan is quoted or bare, so a mark in brackets is never one of them. */
const value = (shown: string) => (shown.startsWith('(') ? shown : <code>{shown}</code>);

const DIFFS: ToolColumn<Diff>[] = [
    { key: 'name', header: 'Attribute', width: '30%', cell: (d) => <code>{d.name}</code> },
    { key: 'now', header: 'Now', cell: (d) => value(d.now) },
    { key: 'next', header: 'After', cell: (d) => value(d.next) },
];
const DRIFT = DIFFS.map((c) => ({ ...c, header: { now: 'In the state', next: 'Now' }[c.key] ?? c.header }));
const OUTPUTS: ToolColumn<Output>[] = [
    { key: 'name', header: 'Output', width: '30%', cell: (o) => <code>{o.name}</code> },
    { key: 'label', header: 'Action', width: '6rem', cell: (o) => o.label },
    { key: 'now', header: 'Now', cell: (o) => value(o.now) },
    { key: 'next', header: 'After', cell: (o) => value(o.next) },
];

const Diffs = ({ id, rows, address, columns = DIFFS }: { id: string; rows: Diff[]; address: string; columns?: ToolColumn<Diff>[] }) => (
    <ToolTable caption={`Attributes of ${address}`} columns={columns} rows={rows} rowId={(d) => `${id}-${rows.indexOf(d)}`} />
);

const Addresses = ({ items, children }: { items: Change[]; children?: (c: Change) => ReactNode }) => (
    <ul className="tool-changes">{items.map((c) => <li key={c.id}><code>{c.address}</code>{children?.(c)}</li>)}</ul>
);

const Section = ({ title, count, children }: { title: string; count: number; children: ReactNode }) =>
    count === 0 ? null : <section className="tool-body"><h2>{title} ({number(count)})</h2>{children}</section>;

/** A change that destroys, replaces or forgets, open, with what forces it. */
function Loss({ change }: { change: Change }) {
    const known = change.diffs.filter((d) => !d.unknown);
    const later = change.diffs.filter((d) => d.unknown);
    return (
        <ToolNote kind={change.kind === 'forget' ? 'warn' : 'bad'} title={`${change.label} ${change.address}`}>
            {(change.effect || change.reason) && <p>{[change.effect, change.reason].filter(Boolean).join(' ')}</p>}
            {change.forcedBy.length > 0 && <p>Forced by {change.forcedBy.map((name, i) => <span key={name}>{i > 0 && ', '}<code>{name}</code></span>)}.</p>}
            {change.forced.length > 0 && <Diffs id={`forced-${change.id}`} rows={change.forced} address={change.address} />}
            {change.diffs.length > 0 && (
                <details>
                    <summary>{plural(change.diffs.length, 'other attribute')}</summary>
                    {known.length > 0 && <Diffs id={`also-${change.id}`} rows={known} address={change.address} />}
                    {later.length > 0 && <p>Known after apply: {later.map((d) => d.name).join(', ')}.</p>}
                </details>
            )}
        </ToolNote>
    );
}

/** Changes that keep the object, closed, with the attribute names in view. */
const Updates = ({ items, id, columns }: { items: Change[]; id: string; columns?: ToolColumn<Diff>[] }) => (
    <ul className="tool-changes">
        {items.map((c) => (
            <li key={c.id}>
                {c.diffs.length === 0 ? <><code>{c.address}</code>: {c.note}</> : (
                    <details>
                        <summary><code>{c.address}</code>: {c.diffs.map((d) => d.name).slice(0, 5).join(', ')}{c.diffs.length > 5 && ` and ${number(c.diffs.length - 5)} more`}</summary>
                        <Diffs id={`${id}-${c.id}`} rows={c.diffs} address={c.address} columns={columns} />
                    </details>
                )}
            </li>
        ))}
    </ul>
);

const START: { reading: Reading; from: string } = { reading: readPlan(EXAMPLE), from: '' };

export function PlanReview() {
    const tool = useToolState(SPEC);
    // The plan lives here and nowhere else. Only what lib/plan-review.ts keeps of it: text to show, secrets already out.
    const [{ reading, from }, setLoaded] = useState(START);
    const [over, setOver] = useState(false);
    const latest = useRef(0);
    const picker = useRef<HTMLInputElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const { plan, refused } = reading;

    const ignored = useMemo(() => tagKeys(tool.state.ignore), [tool.state.ignore]);
    const found = useMemo(() => plan && review(plan, ignored), [plan, ignored]);
    const markdown = useMemo(() => (plan && found ? summary(plan, found) : ''), [plan, found]);

    useEffect(() => {
        if (!from) return;
        heading.current?.focus({ preventScroll: true });
        heading.current?.scrollIntoView({ block: 'start' });
    }, [reading, from]);

    async function open(file: File) {
        const turn = ++latest.current;
        let next: Reading;
        try {
            next = readPlanFile(new Uint8Array(await file.arrayBuffer()));
        } catch {
            next = { refused: { title: 'The file could not be read', text: 'Check that it is a file and that you can open it, then try again.' } };
        }
        if (turn === latest.current) setLoaded({ reading: next, from: file.name });
    }
    function paste(source: string) {
        latest.current += 1;
        setLoaded({ reading: readPlan(source), from: 'the pasted text' });
    }
    function onPaste(e: ClipboardEvent) {
        e.preventDefault();
        const file = e.clipboardData.files[0];
        if (file) void open(file);
        else paste(e.clipboardData.getData('text/plain'));
    }
    function onDrop(e: DragEvent) {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file) void open(file);
        else if (e.dataTransfer.getData('text/plain')) paste(e.dataTransfer.getData('text/plain'));
    }

    const actions = {
        ...tool,
        changed: tool.changed || from !== '',
        reset: () => { latest.current += 1; setLoaded(START); tool.reset(); },
    };
    const safe = found && found.losses.length === 0;
    const partial = plan && (plan.errored || plan.incomplete);

    return (
        <div className="tool-body" onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDrop={onDrop}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}>
            <div className="tool-grid">
                <div className="tool-empty" style={over ? { borderStyle: 'solid', borderColor: 'var(--tool-accent)' } : undefined}>
                    <p>Drop <code>plan.json</code> here, or choose it. Make it with:</p>
                    <p><code>terraform plan -out tfplan</code><br /><code>{SHOW_COMMAND}</code></p>
                    <button type="button" className="tool-button" onClick={() => picker.current?.click()}>
                        <FileJson size={14} aria-hidden="true" /><span>Choose file</span>
                    </button>
                    <input ref={picker} type="file" hidden aria-label="Plan file" onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void open(file);
                    }} />
                </div>
                <div className="tool-body">
                    <ToolArea label="Plan JSON" rows={2} value="" onPaste={onPaste} placeholder="Paste the plan here"
                        // Some phone keyboards paste without a paste event. One character is a slip of the key.
                        onChange={(typed) => { if (typed.length > 1) paste(typed); }}
                        hint="Read as you paste it. The box stays empty." />
                    <ToolInput label="Ignored tag keys" value={tool.state.ignore} onChange={(ignore) => tool.set({ ignore })}
                        hint="Separate them with commas. A link can hold these keys, never the plan." />
                </div>
            </div>
            <ToolActions tool={actions}>
                <CopyButton text={markdown} what="the summary for the pull request" label="Copy summary" name="Copy summary for the pull request" disabled={!plan} />
            </ToolActions>

            <div className="tool-body" role="status">
                <h2 ref={heading} tabIndex={-1} style={{ scrollMarginTop: 'calc(var(--tool-top) + 1rem)' }}>{from ? `Review of ${from}` : 'Review of an example plan'}</h2>
                {refused && (
                    <ToolNote kind="bad" title={refused.title}>
                        <p>{refused.text}</p>
                        {refused.command && <p><code>{refused.command}</code></p>}
                    </ToolNote>
                )}
                {plan && found && (
                    <>
                        {plan.errored && <ToolNote kind="bad" title="Terraform reported an error while planning"><p>The changes below are incomplete, and this plan cannot be applied. Fix the error and plan again.</p></ToolNote>}
                        {!plan.errored && plan.incomplete && (
                            <ToolNote kind="warn" title="Terraform marks this plan as incomplete">
                                <p>Another plan and apply is needed after this one. That is normal with <code>-target</code>.{plan.deferred > 0 && ` ${plural(plan.deferred, 'change is', 'changes are')} deferred and not listed.`}</p>
                            </ToolNote>
                        )}
                        {safe && <ToolNote kind={partial ? 'info' : 'good'} title={partial ? 'Nothing is destroyed, replaced or forgotten in this part of the plan' : 'Nothing is destroyed, replaced or forgotten'} />}
                        <p>{counts(plan, found).map((c, i) => <span key={c.label}>{i > 0 && ', '}<strong>{number(c.count)}</strong> {c.label}</span>)}{counts(plan, found).length ? '.' : 'No changes.'}</p>
                        <p className="tool-count">{plan.terraform && `Terraform ${plan.terraform}, `}plan format {plan.format}, {plural(plan.changes.length, 'resource')}, {number(found.unchanged)} unchanged.</p>
                    </>
                )}
            </div>

            {plan && found && (
                <>
                    <Section title="Destroy, replace or forget" count={found.losses.length}>{found.losses.map((c) => <Loss key={c.id} change={c} />)}</Section>
                    <Section title="Change" count={found.updates.length + found.tagOnly.length}>
                        <Updates items={found.updates} id="update" />
                        {found.tagOnly.length > 0 && (
                            <details>
                                <summary>{plural(found.tagOnly.length, 'resource changes', 'resources change')} only in {ignored.join(', ')}</summary>
                                <Addresses items={found.tagOnly} />
                            </details>
                        )}
                    </Section>
                    <Section title="Create" count={found.creates.length}><Addresses items={found.creates} /></Section>
                    <Section title="Actions" count={plan.actions.length}>
                        <p>The apply also runs these provider actions.</p>
                        <ul className="tool-changes">{plan.actions.map((a, i) => <li key={i}><code>{a}</code></li>)}</ul>
                    </Section>
                    <Section title="Move" count={found.moves.length}><Addresses items={found.moves}>{(c) => <>, from <code>{c.previous}</code></>}</Addresses></Section>
                    <Section title="Import" count={found.imports.length}><Addresses items={found.imports}>{(c) => c.importId && <>, from id <code>{c.importId}</code></>}</Addresses></Section>
                    <Section title="Read during the apply" count={found.reads.length}><Addresses items={found.reads}>{(c) => c.reason && <>: {c.reason}</>}</Addresses></Section>
                    <Section title="Changed outside Terraform" count={found.drift.length}>
                        <Updates items={found.drift.map((c) => ({ ...c, note: c.kind === 'destroy' ? 'It no longer exists.' : c.note }))} id="drift" columns={DRIFT} />
                    </Section>
                    <Section title="Outputs" count={plan.outputs.length}>
                        <ToolTable caption="Output changes" columns={OUTPUTS} rows={plan.outputs} rowId={(o) => `output-${o.name}`} />
                    </Section>
                    <ToolCode title="Summary for the pull request" code={markdown} what="the summary" />
                </>
            )}
        </div>
    );
}
