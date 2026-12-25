'use client';

import './tools/tools.css';

import { CopyButton } from '@/components/tools/copy-button';

import styles from './install-command.module.css';

export function InstallCommand({ command, title }: { command: string; title: string }) {
    return (
        <div className={`tool-shell ${styles.row}`}>
            <code className={`project-tile-install ${styles.command}`}>{command}</code>
            <CopyButton compact text={command} what={`the install command for ${title}`} />
        </div>
    );
}
