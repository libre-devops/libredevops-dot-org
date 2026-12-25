'use client';

import { CornerDownRight } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';

import { CopyButton } from '@/components/tools/copy-button';
import { EmptyState } from '@/components/tools/tool-controls';
import { ToolArea, ToolNote } from '@/components/tools/tool-fields';
import {
    KIND_ORDER, ReadError, checkCall, readCalls, report, summary,
    type Call, type CallResult, type FindingKind, type ModuleIndex, type ModuleInputs,
} from '@/lib/module-call-check';

const EXAMPLE = `module "storage" {
  source  = "libre-devops/storage-account/azurerm"
  version = "~> 5.0"

  resource_group_id = module.rg.ids["rg-ldo-uks-dev-001"]
  location          = "uksouth"
  tags              = module.tags.tags

  storage_accounts = {
    saldouksdev001 = {
      # One letter short, so public network access stays on
      public_network_access_enable = false
    }
  }
}

module "log_analytics" {
  source = "libre-devops/log-analytics-workspace/azurerm"

  resource_group_id = module.rg.ids["rg-ldo-uks-dev-001"]

  log_analytics_workspaces = {
    log-ldo-uks-dev-001 = { retention_in_days = 30 }
  }
}
`;

const DATA = '/data/module-inputs';
const NOTE: Record<FindingKind, 'bad' | 'warn' | 'info'> = { ignored: 'bad', refused: 'bad', newer: 'warn', version: 'warn', unread: 'info' };
// An address such as storage_accounts["name"].attribute is one long word, and has to break on a phone.
const column = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start', gap: '.6rem', overflowWrap: 'anywhere' } as const;
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

async function load<T>(path: string): Promise<T> {
    const res = await fetch(`${DATA}/${path}.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

type Read = { calls: Call[]; error?: { line: number; message: string } };

function read(text: string): Read {
    try {
        return { calls: readCalls(text) };
    } catch (err) {
        if (err instanceof ReadError) return { calls: [], error: err };
        throw err;
    }
}

export function ModuleCallCheck() {
    const [text, setText] = useState(EXAMPLE);
    const [index, setIndex] = useState<ModuleIndex>();
    const [inputs, setInputs] = useState<Record<string, ModuleInputs>>({});
    const [failed, setFailed] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    const heading = useId();

    const checkedText = useDeferredValue(text);
    const { calls, error } = useMemo(() => read(checkedText), [checkedText]);
    // The names of the modules in the text, and nothing else from it, go into the address of a file.
    const wanted = index ? [...new Set(calls.flatMap((c) => (c.module && index.modules[c.module] ? [c.module] : [])))].filter((m) => !inputs[m]).join() : '';

    useEffect(() => {
        if (failed) return;
        let current = true;
        const fail = () => { if (current) setFailed(true); };
        if (!index) load<ModuleIndex>('index').then((i) => { if (current) setIndex(i); }, fail);
        else if (wanted) {
            Promise.all(wanted.split(',').map(async (m) => [m, await load<ModuleInputs>(m)] as const))
                .then((found) => { if (current) setInputs((have) => ({ ...have, ...Object.fromEntries(found) })); }, fail);
        }
        return () => { current = false; };
    }, [index, wanted, failed]);

    const results = useMemo(
        () => (index && !wanted ? calls.map((c) => checkCall(c, index, c.module ? inputs[c.module] : undefined)) : null),
        [calls, index, inputs, wanted],
    );

    function show(line: number) {
        const area = box.current?.querySelector('textarea');
        if (!area) return;
        const lines = text.split('\n');
        const start = lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
        area.focus();
        area.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
        area.scrollTop = Math.max(0, (line - 4) * parseFloat(getComputedStyle(area).lineHeight));
    }
    const lineButton = (line: number) => (
        <button type="button" className="tool-button" onClick={() => show(line)}>
            <CornerDownRight size={14} aria-hidden="true" /><span>Line {line}</span>
        </button>
    );
    const example = <button type="button" className="tool-button" onClick={() => setText(EXAMPLE)}>Load the example</button>;

    let status = 'Loading the module inputs.';
    if (failed) status = '';
    else if (error) status = 'Nothing was checked.';
    else if (!calls.length) status = '';
    else if (results) status = summary(results);

    return (
        <div className="tool-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 24rem), 1fr))' }}>
            <div ref={box} style={column}>
                <ToolArea label="Terraform" value={text} onChange={setText} rows={24} wrap="off"
                    hint="Whole module blocks. Several files can go in one after the other." />
                <div className="tool-actions" role="group" aria-label="Terraform text">
                    <button type="button" className="tool-button" disabled={!text} onClick={() => setText('')}>Clear</button>
                    {text !== EXAMPLE && example}
                </div>
            </div>

            <section aria-labelledby={heading} style={column}>
                <h2 id={heading} className="tool-sr-only">Findings</h2>
                <p className="tool-count" role="status">{status}</p>
                {failed && (
                    <EmptyState action={<button type="button" className="tool-button" onClick={() => setFailed(false)}>Try again</button>}>
                        The module inputs did not load. Check the connection and try again.
                    </EmptyState>
                )}
                {error && (
                    <ToolNote kind="bad" title={`Line ${error.line} cannot be read: ${error.message}`}>
                        <p>Correct it and the check runs again.</p>
                        {lineButton(error.line)}
                    </ToolNote>
                )}
                {!error && !calls.length && (
                    <EmptyState action={text === EXAMPLE ? undefined : example}>
                        There is no module block here. Paste one, from <code>{'module "name" {'}</code> to its closing brace.
                    </EmptyState>
                )}
                {results?.map((r) => <CallFindings key={r.call.start} result={r} lineButton={lineButton} />)}
                {results && results.length > 0 && index && (
                    <div className="tool-actions">
                        <CopyButton text={() => report(results)} label="Copy report" what="the report" name="Copy report as Markdown" />
                        <span className="tool-hint">Modules read from the Registry on {day.format(new Date(index.read))}.</span>
                    </div>
                )}
            </section>
        </div>
    );
}

function CallFindings({ result, lineButton }: { result: CallResult; lineButton: (line: number) => ReactNode }) {
    const { call, against, takes, findings } = result;
    const ordered = KIND_ORDER.flatMap((k) => findings.filter((f) => f.kind === k));
    return (
        <section aria-label={`module ${call.name}`} style={column}>
            <h3 style={{ fontSize: '.95rem', fontWeight: 650, color: 'var(--text-primary)' }}>
                module &quot;{call.name}&quot;{against && <span className="tool-hint"> {call.module?.split('/')[1]} {takes ?? against}</span>}
            </h3>
            {ordered.map((f) => (
                <ToolNote key={`${f.start}${f.title}`} kind={NOTE[f.kind]} title={f.title}>
                    <p>{f.text}</p>
                    {lineButton(f.line)}
                </ToolNote>
            ))}
            {!findings.length && <ToolNote kind="good" title="No findings" />}
        </section>
    );
}
