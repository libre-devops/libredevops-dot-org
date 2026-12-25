import { ClipboardCheck, Lock } from 'lucide-react';
import type { ReactNode } from 'react';

import { ToolBoundary } from '@/components/tools/tool-boundary';
import { toolBySlug } from '@/lib/tools';

export interface ToolShellProps {
    /** A slug in lib/tools.ts. */
    slug: string;
    /** The tool, from components/tools/lazy.tsx. */
    children: ReactNode;
}

const day = (iso: string) =>
    new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));

/** What every tool page has in common: purpose, privacy line, the reminder to check the output, the tool, and where its rules came from. */
export function ToolShell({ slug, children }: ToolShellProps) {
    const tool = toolBySlug(slug);
    return (
        <div className="tool-shell" data-tool={slug}>
            {/* The browser itself refuses a request to any other server from this page. */}
            <meta httpEquiv="Content-Security-Policy" content="connect-src 'self'; form-action 'none'" />
            <p className="tool-purpose" data-pagefind-weight="10">{tool.purpose}</p>
            {tool.takes === 'entries' && (
                <p className="tool-privacy">
                    <Lock size={14} aria-hidden="true" /> Runs in your browser. Nothing you type or paste is sent anywhere.
                </p>
            )}
            <p className="tool-check">
                <ClipboardCheck size={14} aria-hidden="true" /> Always validate the output yourself before you use it.
            </p>
            <ToolBoundary title={tool.title}>
                <div className="tool-body">{children}</div>
            </ToolBoundary>
            {tool.sources && tool.checked && (
                <section className="tool-sources" aria-labelledby="sources">
                    <h2 id="sources">Sources</h2>
                    <p>Checked {day(tool.checked)}.</p>
                    <ul>
                        {tool.sources.map((s) => (
                            <li key={s.url}><a href={s.url}>{s.name}</a>{s.licence && ` (${s.licence})`}</li>
                        ))}
                    </ul>
                </section>
            )}
            <p className="tool-keywords" data-pagefind-weight="10">Also searched for as: {tool.keywords.join(', ')}.</p>
        </div>
    );
}
