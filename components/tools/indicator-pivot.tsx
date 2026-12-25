'use client';

import { Eraser } from 'lucide-react';
import { useMemo } from 'react';

import { EmptyState, ToolActions } from '@/components/tools/tool-controls';
import { ToolArea, ToolCode, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { ToolTable, type ToolColumn } from '@/components/tools/tool-table';
import { useToolState } from '@/components/tools/use-tool-state';
import { countKinds, DEFAULT_RANGE, KINDS, MAX_INDICATORS, pivotQuery, RANGES, readPaste, searched, type Kind } from '@/lib/indicator-pivot';

const EXAMPLE = `Reported phish, seen 24 December
From: billing@invoices.example
Link: hxxps://login.invoices[.]example/session?id=42
Also cdn[.]invoices[.]example, 198.51.100[.]24 and 2001:db8::5
Range 203.0.113.0/24
Payload: update.exe
SHA256: 50d858e0985ecc7f60418aaf0cc5ab587f42c2570a884095a9e8ccacd0f6545c
Uses CVE-2021-44228`;

const SPEC = { range: { default: DEFAULT_RANGE }, paste: { default: EXAMPLE, entry: true } };

const SHOWN = 10;
const number = (n: number) => n.toLocaleString('en-GB');
const more = (total: number) => (total > SHOWN ? `, and ${number(total - SHOWN)} more` : '');

interface Row { kind: Kind; label: string; values: string[]; tables: string }
const COLUMNS: ToolColumn<Row>[] = [
    { key: 'kind', header: 'Kind', width: '11rem', cell: (r) => r.label },
    { key: 'values', header: 'Searched as', cell: (r) => <><code>{r.values.slice(0, SHOWN).join(', ')}</code>{more(r.values.length)}</> },
    { key: 'tables', header: 'Tables', width: '6rem', cell: (r) => r.tables },
];

export function IndicatorPivot() {
    const tool = useToolState(SPEC);
    const { paste, range } = tool.state;
    const read = useMemo(() => readPaste(paste), [paste]);
    const { indicators, refused } = read;
    const query = useMemo(() => pivotQuery(indicators, range), [indicators, range]);
    const kinds = KINDS.filter(({ kind }) => indicators.some((i) => i.kind === kind));
    const places = searched(kinds.map((k) => k.kind));
    const rows: Row[] = kinds.map(({ kind, one, many }) => {
        const values = indicators.filter((i) => i.kind === kind).map((i) => i.value);
        const label = values.length === 1 ? one : many;
        return { kind, label: label[0].toUpperCase() + label.slice(1), values, tables: String(searched([kind]).length) };
    });
    const dropped = [
        read.repeats && `${number(read.repeats)} ${read.repeats === 1 ? 'repeat' : 'repeats'} dropped`,
        read.words && `${number(read.words)} plain ${read.words === 1 ? 'word' : 'words'} ignored`,
    ].filter(Boolean).join(', ');

    return (
        <>
            <ToolArea label="Indicators" value={paste} onChange={(v) => tool.set({ paste: v })} rows={9}
                placeholder="203.0.113.7"
                hint="IP addresses, domains, URLs, email addresses, file hashes and CVE ids, in any order, with or without the text round them." />
            <div className="tool-grid">
                <ToolSelect label="Time range" value={RANGES.some((r) => r.value === range) ? range : DEFAULT_RANGE}
                    onChange={(v) => tool.set({ range: v })} options={RANGES} />
            </div>
            <ToolActions tool={tool}>
                <button type="button" className="tool-button" disabled={paste === ''} onClick={() => tool.set({ paste: '' })}>
                    <Eraser size={14} aria-hidden="true" /><span>Clear</span>
                </button>
            </ToolActions>

            <p className="tool-count" role="status">
                {[countKinds(indicators) || 'No indicators', dropped].filter(Boolean).join('. ')}.
            </p>

            {refused.length > 0 && (
                <ToolNote kind="warn" title={`${number(refused.length)} not searched`}>
                    <ul>
                        {refused.slice(0, SHOWN).map((r) => <li key={r.text}><code>{r.text}</code>: {r.reason}</li>)}
                        {refused.length > SHOWN && <li>{number(refused.length - SHOWN)} more.</li>}
                    </ul>
                </ToolNote>
            )}

            {indicators.length === 0 && <EmptyState>Nothing to search for. Paste at least one indicator.</EmptyState>}
            {indicators.length > MAX_INDICATORS && (
                <ToolNote kind="bad" title={`${number(indicators.length)} indicators is too many for one query`}>
                    <p>One query takes {number(MAX_INDICATORS)}. Split the list and run it in parts.</p>
                </ToolNote>
            )}

            {query && (
                <>
                    <ToolCode title="Advanced hunting query" code={query} what="the query" filename="indicator-pivot.kql" />
                    <ToolTable caption="Indicators read from the paste" columns={COLUMNS} rows={rows} rowId={(r) => `kind-${r.kind}`} />
                    <details>
                        <summary>{number(places.length)} {places.length === 1 ? 'table' : 'tables'} searched</summary>
                        <ul>
                            {places.map((p) => <li key={p.table}><code>{p.table}</code>: {[...p.exact, ...p.web].join(', ')}</li>)}
                        </ul>
                    </details>
                </>
            )}
        </>
    );
}
