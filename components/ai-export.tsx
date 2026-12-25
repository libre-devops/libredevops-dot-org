import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Bot, Download, FileText } from 'lucide-react';

// The files are generated at build time by scripts/build-ai-exports.mjs.
const APPLIES_TO: Record<string, string> = {
    'azure-logic-app': 'workflow.json, connections.json and workflow templates',
    bash: 'shell scripts',
    cicd: 'GitHub Actions, Azure Pipelines and GitLab CI files',
    'copilot-agent': 'agent and instruction files',
    logging: 'every file',
    powershell: 'PowerShell scripts, modules and manifests',
    python: 'Python files and pyproject.toml',
    terraform: '.tf, .tfvars and test files',
    'terraform-policy': 'Terraform policies and their tests',
};

/** Size of the standard, read from its source at build time. Tokens are estimated at four characters each. */
function sizeOf(topic: string): string | null {
    try {
        const src = readFileSync(join(process.cwd(), 'content', 'docs', 'documents', `${topic}-standards.mdx`), 'utf8');
        const chars = src.replace(/^---[\s\S]*?---/, '').length;
        const tokens = Math.round(chars / 4 / 1000);
        return `${Math.round(chars / 1024)} KB, about ${tokens}k tokens`;
    } catch {
        return null;
    }
}

/** "Use this standard with your AI assistant" panel for a standards page. */
export function AiExport({ topic }: { topic: string }) {
    const base = `/ai/${topic}`;
    const size = sizeOf(topic);
    return (
        <aside className="ai-export" aria-label="Use this standard with an AI assistant">
            <div className="ai-export-head">
                <Bot size={18} aria-hidden="true" />
                <strong>Use this standard with your AI assistant</strong>
            </div>
            <div className="ai-export-options">
                <a className="ai-export-option" href={`${base}/${topic}.instructions.md`} download>
                    <Download size={15} aria-hidden="true" />
                    <span>
                        <span className="ai-export-label">GitHub Copilot instructions</span>
                        <span className="ai-export-hint">
                            Save as <code>.github/instructions/<wbr />{topic}.instructions.md</code> - applies to {APPLIES_TO[topic] ?? 'matching files'}
                        </span>
                    </span>
                </a>
                <a className="ai-export-option" href={`${base}/AGENTS.md`} download>
                    <Download size={15} aria-hidden="true" />
                    <span>
                        <span className="ai-export-label">AGENTS.md</span>
                        <span className="ai-export-hint">
                            Put it at the repository root, or in the folder it governs - Copilot&apos;s cloud agent and code review read it, as do most coding agents
                        </span>
                    </span>
                </a>
                <a className="ai-export-option" href={`/md/docs/documents/${topic}-standards.md`} target="_blank" rel="noopener noreferrer">
                    <FileText size={15} aria-hidden="true" />
                    <span>
                        <span className="ai-export-label">Plain Markdown</span>
                        <span className="ai-export-hint">To paste into a chat or a prompt</span>
                    </span>
                </a>
            </div>
            <p className="ai-export-note">
                These carry the whole standard{size ? ` (${size})` : ''}. Instructions are sent with every request, so cut the sections that don&apos;t apply to your repository.
            </p>
        </aside>
    );
}
