'use client';

import './tools.css';

import { RotateCcw, Search } from 'lucide-react';
import { useId, type ReactNode } from 'react';

import { CopyButton } from '@/components/tools/copy-button';
import type { ToolState } from '@/components/tools/use-tool-state';
import type { StateSpec } from '@/lib/tool-state';

/** Search box with a visible label. */
export function ToolSearch({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
    const id = useId();
    return (
        <div className="tool-search">
            <label htmlFor={id}>{label}</label>
            <span className="tool-search-box">
                <Search size={16} aria-hidden="true" />
                <input id={id} type="search" value={value} placeholder={placeholder} autoComplete="off" spellCheck={false}
                    onChange={(e) => onChange(e.target.value)} />
            </span>
        </div>
    );
}

export interface FilterOption { value: string; label: string; count?: number }

/** Buttons that narrow a list. `multiple` allows several at once. */
export function FilterChips({ label, options, value, onChange }: { label: string; options: FilterOption[]; value: string[]; onChange: (v: string[]) => void }) {
    const id = useId();
    return (
        <div className="tool-chips" role="group" aria-labelledby={id}>
            <span id={id} className="tool-chips-label">{label}</span>
            {options.map((o) => {
                const on = value.includes(o.value);
                return (
                    <button key={o.value} type="button" className="tool-chip" aria-pressed={on}
                        onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}>
                        {o.label}{o.count !== undefined && <span className="tool-chip-count">{o.count}</span>}
                    </button>
                );
            })}
        </div>
    );
}

/** "Showing 12 of 372 tables", read out when it changes. */
export function ResultCount({ shown, total, noun }: { shown: number; total: number; noun: string }) {
    return (
        <p className="tool-count" role="status">
            {shown === total ? `${total.toLocaleString('en-GB')} ${noun}` : `Showing ${shown.toLocaleString('en-GB')} of ${total.toLocaleString('en-GB')} ${noun}`}
        </p>
    );
}

/** When nothing matches, or before the reader has entered anything. */
export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
    return <div className="tool-empty"><p>{children}</p>{action}</div>;
}

/** Reset and the link buttons, then whatever the tool exports. */
export function ToolActions<S extends StateSpec>({ tool, children }: { tool: ToolState<S>; children?: ReactNode }) {
    return (
        <div className="tool-actions" role="group" aria-label="Copy, download and reset">
            {children}
            <CopyButton text={() => tool.link()} label="Copy link" name="Copy link to these settings" what="the link" />
            {tool.hasEntries && <CopyButton text={() => tool.link(true)} label="Copy link with my entries" name="Copy link with my entries" what="the link" />}
            <button type="button" className="tool-button" disabled={!tool.changed} onClick={tool.reset}>
                <RotateCcw size={14} aria-hidden="true" /><span>Reset</span>
            </button>
        </div>
    );
}
