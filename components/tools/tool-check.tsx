import { ClipboardCheck } from 'lucide-react';

/** The reminder on every tool. ToolShell prints it. A tool on a page of its own puts it first in its .tool-shell. */
export function ToolCheck() {
    return (
        <p className="tool-check">
            <ClipboardCheck size={14} aria-hidden="true" /> Always validate the output yourself before you use it.
        </p>
    );
}
