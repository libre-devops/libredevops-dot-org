'use client';

import { Check, Copy, Download, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { announce } from '@/lib/announce';

type Content = string | (() => string | Promise<string>);

export interface CopyButtonProps {
    /** The text, or a function when it is long or has to be worked out. */
    text: Content;
    /** What is copied. It finishes the message "Copied ...": "the subnet plan". */
    what: string;
    /** Words on the button. */
    label?: string;
    /** The name a screen reader gives the button. Starts with the label, and is label plus what by default. */
    name?: string;
    /** Icon alone, for table rows. */
    compact?: boolean;
    disabled?: boolean;
}

/** Copies text, and says whether it worked. */
export function CopyButton({ text, what, label = 'Copy', name = `${label} ${what}`, compact, disabled }: CopyButtonProps) {
    const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);

    async function copy() {
        clearTimeout(timer.current);
        try {
            const value = typeof text === 'function' ? await text() : text;
            await navigator.clipboard.writeText(value);
            setState('copied');
            announce(`Copied ${what}.`);
        } catch (err) {
            setState('failed');
            announce(err instanceof Error && err.message === 'too long'
                ? `Could not copy ${what}: it is over 8,000 characters. Download the result and send that.`
                : `Could not copy ${what}. Select the text and copy it with the keyboard.`, true);
        }
        timer.current = setTimeout(() => setState('idle'), 2000);
    }

    const Icon = { idle: Copy, copied: Check, failed: TriangleAlert }[state];
    return (
        <button
            type="button"
            className={compact ? 'tool-button tool-button--compact' : 'tool-button'}
            data-state={state}
            disabled={disabled}
            aria-label={name}
            title={compact ? name : undefined}
            onClick={copy}
        >
            <Icon size={14} aria-hidden="true" />
            {!compact && <span>{{ idle: label, copied: 'Copied', failed: 'Not copied' }[state]}</span>}
        </button>
    );
}

export interface DownloadButtonProps {
    content: Content;
    what: string;
    /** With its extension: subnet-plan.tf */
    filename: string;
    label?: string;
    type?: string;
}

export function DownloadButton({ content, what, filename, label = 'Download', type = 'text/plain' }: DownloadButtonProps) {
    async function save() {
        const value = typeof content === 'function' ? await content() : content;
        const url = URL.createObjectURL(new Blob([value], { type: `${type};charset=utf-8` }));
        const a = Object.assign(document.createElement('a'), { href: url, download: filename });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        announce(`Saved ${what} as ${filename}.`);
    }
    return (
        <button type="button" className="tool-button" aria-label={`${label} ${what}`} onClick={save}>
            <Download size={14} aria-hidden="true" /><span>{label}</span>
        </button>
    );
}
