'use client';

import { Component, type ReactNode } from 'react';

/** Shows a message in place of a tool that failed to load or stopped. */
export class ToolBoundary extends Component<{ title: string; children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() { return { failed: true }; }
    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <div className="tool-error" role="alert">
                <p><strong>{this.props.title} stopped working.</strong> Reload the page to start again. If it happens twice, report it, and leave out what you entered.</p>
                <button type="button" className="tool-button" onClick={() => window.location.reload()}>Reload the page</button>
            </div>
        );
    }
}
