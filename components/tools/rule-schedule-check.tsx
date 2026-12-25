'use client';

import type { CSSProperties } from 'react';

import { ToolActions } from '@/components/tools/tool-controls';
import { ToolCode, ToolInput, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { ToolTable, type ToolColumn } from '@/components/tools/tool-table';
import { useToolState } from '@/components/tools/use-tool-state';
import {
    clock, DELAY_QUERY, example, faults, findings, fix, NRT_DELAY, parseSpan, queryLines, suppressionGap, terraform, toPortal, toWords,
    type Run, type Schedule,
} from '@/lib/rule-schedule-check';

// Five minutes, five minutes and two minutes late is the example on the ingestion delay page.
const SPEC = {
    frequency: { default: '5m', entry: true },
    lookback: { default: '5m', entry: true },
    delay: { default: '2m', entry: true },
    suppression: { default: '0', entry: true },
    filter: { default: false },
};
const NOT_A_TIME = 'Cannot be read. Use whole minutes, hours or days, such as 5m, 1h or 2d.';

const STATUS: Record<Run['status'], { text: string; colour: string }> = {
    waiting: { text: 'Not arrived yet', colour: 'var(--tool-line)' },
    seen: { text: 'Counted', colour: 'var(--tool-ok)' },
    repeat: { text: 'Counted again', colour: 'var(--tool-warn)' },
    filtered: { text: 'Left out by the filter', colour: 'var(--tool-line)' },
    outside: { text: 'Missed, too old', colour: 'var(--tool-bad)' },
};

/** One event against the runs after it: a bar for each lookback, a line for each time that matters. */
function Example({ schedule }: { schedule: Schedule }) {
    const { created, arrives, runs } = example(schedule);
    const from = Math.min(created, runs[0].at - schedule.lookback);
    const last = Math.max(arrives, runs[runs.length - 1].at);
    const to = last + (last - from) / 100; // room for a line at the end
    const days = last >= 14 * 60; // past midnight
    const left = (minute: number) => `${((minute - from) / (to - from)) * 100}%`;
    const line = (minute: number, style: string): CSSProperties => ({ position: 'absolute', top: 0, bottom: 0, left: left(minute), borderLeft: `2px ${style} var(--text-primary)` });
    return (
        <section style={{ display: 'grid', gap: '.6rem' }} aria-labelledby="one-event">
            <h2 id="one-event">One event, run by run</h2>
            <p>
                Created at {clock(created, days)} (solid line), in the table at {clock(arrives, days)} (dashed line). Each bar is the lookback of one run.
            </p>
            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '.6rem' }}>
                {runs.map(({ at, status, more }) => (
                    <li key={at} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.3rem 1rem', fontSize: '.88rem' }}>
                        <span style={{ flex: '0 0 20.5rem', display: 'grid', gridTemplateColumns: '10rem 1fr', gap: '.5rem' }}>
                            <span>Run at {clock(at, days)}</span>
                            <strong style={{ color: 'var(--text-primary)' }}>{STATUS[status].text}</strong>
                        </span>
                        <span aria-hidden="true" style={{ flex: '1 1 16rem', position: 'relative', height: '1.5rem', background: 'var(--bg-secondary)', overflow: 'hidden' }}>
                            <span style={{ position: 'absolute', top: '.4rem', bottom: '.4rem', left: left(at - schedule.lookback), right: `calc(100% - ${left(at)})`, minWidth: 2, borderRadius: 3, background: STATUS[status].colour }} />
                            <span style={line(created, 'solid')} />
                            <span style={line(arrives, 'dashed')} />
                        </span>
                        {more > 0 && <span style={{ flexBasis: '100%' }}>{more === 1 ? 'The next run is the same.' : `The next ${more.toLocaleString('en-GB')} runs are the same.`}</span>}
                    </li>
                ))}
            </ol>
        </section>
    );
}

interface Row { setting: string; now: string; next: string }
const COLUMNS: ToolColumn<Row>[] = [
    { key: 'setting', header: 'Setting', cell: (r) => r.setting },
    { key: 'now', header: 'Now', cell: (r) => r.now },
    { key: 'next', header: 'Change to', cell: (r) => (r.next === r.now ? 'No change' : <strong>{r.next}</strong>) },
];
// The limit is given as 24 hours, so a day stays in hours here.
const suppressed = (minutes: number) => (minutes === 0 ? 'Off' : minutes === 1440 ? '24 hours' : toPortal(minutes));
const filters = (on: boolean) => (on ? 'TimeGenerated and ingestion_time()' : 'TimeGenerated only');

function Result({ schedule }: { schedule: Schedule }) {
    const refused = Object.keys(faults(schedule)).length > 0;
    const found = refused ? [] : findings(schedule);
    const next = fix(schedule);
    const misses = found.some((f) => f.kind === 'bad');
    const turnedOff = schedule.suppression > 0 && next.suppression === 0;
    const rows: Row[] = [
        { setting: 'Run query every', now: toPortal(schedule.frequency), next: toPortal(next.frequency) },
        { setting: 'Lookup data from the last', now: toPortal(schedule.lookback), next: toPortal(next.lookback) },
        ...(schedule.suppression ? [{ setting: 'Stop running query for', now: suppressed(schedule.suppression), next: suppressed(next.suppression) }] : []),
        { setting: 'Time filter in the query', now: filters(schedule.filter), next: filters(next.filter) },
    ];
    return (
        <>
            <div role="status" style={{ display: 'grid', gap: '.6rem' }}>
                {refused && <ToolNote kind="bad" title="Sentinel does not take this schedule"><p>The settings below are the nearest that it takes and that check every event.</p></ToolNote>}
                {found.map((f) => <ToolNote key={f.title} kind={f.kind} title={f.title}><p>{f.text}</p></ToolNote>)}
            </div>
            {!refused && <Example schedule={schedule} />}
            <h2>{!next.changed ? 'Settings' : refused || misses ? 'What to change' : 'To count each event once'}</h2>
            <ToolTable caption="Rule settings, now and after the change" columns={COLUMNS} rows={rows} rowId={(r) => r.setting.toLowerCase().replaceAll(' ', '-')} />
            <ToolCode title="Terraform" code={terraform(next, turnedOff)} what="the Terraform lines" />
            <p className="tool-hint">
                For the rule&apos;s entry in <code>scheduled_alert_rules</code>, in the{' '}
                <a href="https://registry.terraform.io/modules/libre-devops/sentinel-alert-rule/azurerm/latest">Libre DevOps Sentinel alert rule module</a>.
            </p>
            <ToolCode title="Start of the query" code={queryLines(next)} what="the query lines" />
            {next.filter && (
                <ToolNote kind="info" title="Leave the ingestion_time() line out of a baseline">
                    <p>It keeps only what arrived since the run before. A query that counts over the whole lookback, or compares with older events, needs the overlap.</p>
                </ToolNote>
            )}
            {turnedOff && (refused || suppressionGap(schedule) === 0) && (
                <ToolNote kind="info" title="Turn suppression off">
                    <p>After a stop, the next run {next.filter ? `reads only what arrived in the last ${toWords(next.frequency)}` : `looks back ${toWords(next.lookback)}`}, so events are left unchecked. To get fewer incidents, group the alerts into one incident.</p>
                </ToolNote>
            )}
            {misses && (schedule.delay < NRT_DELAY ? (
                <ToolNote kind="info" title="Or use a near-real-time (NRT) rule">
                    <p>It runs every minute on ingestion time, so late events are not missed. It has no lookback to set, it raises at most 30 alerts a run, and you can have 50 NRT rules enabled.</p>
                </ToolNote>
            ) : (
                <ToolNote kind="info" title="A near-real-time (NRT) rule does not fit"><p>It needs a delay of less than 12 hours.</p></ToolNote>
            ))}
        </>
    );
}

export function RuleScheduleCheck() {
    const tool = useToolState(SPEC);
    const { state, set } = tool;
    const [frequency, lookback, suppression] = [state.frequency, state.lookback, state.suppression].map((text) => parseSpan(text));
    const delay = parseSpan(state.delay, true);
    const schedule = frequency === null || lookback === null || delay === null || suppression === null
        ? null : { frequency, lookback, delay, suppression, filter: state.filter };
    const errors = schedule ? faults(schedule) : {};
    const error = (field: 'frequency' | 'lookback' | 'delay' | 'suppression', value: number | null) => (value === null ? NOT_A_TIME : errors[field]);
    return (
        <>
            <div className="tool-grid">
                <ToolInput label="Run query every" hint="The frequency: 5m, 1h, 2d or PT5M." value={state.frequency} onChange={(v) => set({ frequency: v })} error={error('frequency', frequency)} />
                <ToolInput label="Lookup data from the last" hint="The lookback." value={state.lookback} onChange={(v) => set({ lookback: v })} error={error('lookback', lookback)} />
                <ToolInput label="Longest ingestion delay" hint="How late an event can reach the table: 2m or 00:01:37." value={state.delay} onChange={(v) => set({ delay: v })} error={error('delay', delay)} />
                <ToolInput label="Stop running query for" hint="Suppression after an alert. 0 when it is off." value={state.suppression} onChange={(v) => set({ suppression: v })} error={error('suppression', suppression)} />
                <ToolSelect label="Time filter in the query" value={state.filter ? 'both' : 'created'} onChange={(v) => set({ filter: v === 'both' })}
                    options={[{ value: 'created', label: filters(false) }, { value: 'both', label: filters(true) }]} />
            </div>
            <ToolActions tool={tool} />
            {schedule && !errors.delay
                ? <Result schedule={schedule} />
                : <ToolNote kind="info" title="No result"><p>A time above cannot be read or is out of range. Correct it to see the result.</p></ToolNote>}
            <ToolCode title="Query to measure the delay" code={DELAY_QUERY} what="the delay query" />
        </>
    );
}
