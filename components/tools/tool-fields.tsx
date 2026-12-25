'use client';

import './tools.css';

import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';

import { CopyButton, DownloadButton } from '@/components/tools/copy-button';

interface FieldProps {
    label: string;
    /** What to enter, when the label does not say it. */
    hint?: ReactNode;
    /** What is wrong with the value, then what to do. */
    error?: string;
}

function Field({ label, hint, error, children }: FieldProps & { children: (p: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode }) {
    const id = useId();
    const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
    return (
        <div className="tool-field">
            <label htmlFor={id}>{label}</label>
            {children({ id, 'aria-describedby': described, 'aria-invalid': error ? true : undefined })}
            {hint && <p id={`${id}-hint`} className="tool-hint">{hint}</p>}
            {error && <p id={`${id}-error`} className="tool-hint is-bad">{error}</p>}
        </div>
    );
}

type InputProps = FieldProps & { value: string; onChange: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'id'>;

/** One line of text, or a number with `type="number"`. */
export function ToolInput({ label, hint, error, onChange, ...input }: InputProps) {
    return (
        <Field label={label} hint={hint} error={error}>
            {(p) => <input {...p} type="text" autoComplete="off" spellCheck={false} {...input} onChange={(e) => onChange(e.target.value)} />}
        </Field>
    );
}

type AreaProps = FieldProps & { value: string; onChange: (v: string) => void } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'id'>;

/** A box to paste into. */
export function ToolArea({ label, hint, error, onChange, ...area }: AreaProps) {
    return (
        <Field label={label} hint={hint} error={error}>
            {(p) => <textarea {...p} rows={8} autoComplete="off" autoCapitalize="off" spellCheck={false} {...area} onChange={(e) => onChange(e.target.value)} />}
        </Field>
    );
}

export interface SelectOption { value: string; label: string }

export function ToolSelect({ label, hint, error, value, onChange, options }: FieldProps & { value: string; onChange: (v: string) => void; options: SelectOption[] }) {
    return (
        <Field label={label} hint={hint} error={error}>
            {(p) => (
                <select {...p} value={value} onChange={(e) => onChange(e.target.value)}>
                    {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
            )}
        </Field>
    );
}

/** Text to take away: a title, copy, an optional download, and the text itself. `preview` is shown in place of a very long text: the buttons still take all of it. */
export function ToolCode({ title, code, what, filename, preview }: { title: string; code: string; what: string; filename?: string; preview?: string }) {
    const id = useId();
    return (
        <section className="tool-code" aria-labelledby={id}>
            <div className="tool-code-head">
                <h3 id={id}>{title}</h3>
                <div className="tool-actions">
                    <CopyButton text={code} what={what} />
                    {filename && <DownloadButton content={code} what={what} filename={filename} />}
                </div>
            </div>
            <pre tabIndex={0} aria-labelledby={id}><code>{preview ?? code}</code></pre>
        </section>
    );
}

const NOTE_ICONS = { good: CircleCheck, warn: TriangleAlert, bad: CircleAlert, info: Info };

/** One finding. The title says it in words: the colour only repeats it. */
export function ToolNote({ kind, title, children }: { kind: keyof typeof NOTE_ICONS; title: string; children?: ReactNode }) {
    const Icon = NOTE_ICONS[kind];
    return (
        <div className={`tool-note is-${kind}`}>
            <Icon size={18} aria-hidden="true" />
            <div><p className="tool-note-title">{title}</p>{children}</div>
        </div>
    );
}
