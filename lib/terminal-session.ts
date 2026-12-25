// The home page's terminal. Every command is one a visitor can run, and every output is one line that
// command prints, with made-up numbers. Checked on 25 December 2026 with Terraform 1.17.3 and ldo
// 0.21.1. `ldo terraform sort` and `terraform plan` were run; the others need a tenant, so their lines
// come from ldo's source, the same at v0.21.1 and v0.22.0 (cli/commands/az.py, incidents.py, logs.py,
// pim.py).
export interface TerminalEntry { cmd: string; output: string }

/** On screen from the start. */
export const HISTORY: TerminalEntry[] = [
    { cmd: 'ldo az whoami', output: 'Profile       contoso' },
    { cmd: 'ldo xdr incidents top --severity high -n 5', output: '5 of 9 incident(s) created today' },
];

/** Typed out once, in this order. */
export const COMMANDS: TerminalEntry[] = [
    { cmd: 'terraform plan -out=tfplan', output: 'Plan: 12 to add, 0 to change, 0 to destroy.' },
    { cmd: 'ldo logs ingestion --quiet-after 6h', output: 'warning: 1 table(s) quiet for over 6h' },
    { cmd: 'ldo terraform sort --check', output: '0 of 2 not in order' },
    { cmd: 'ldo pim active --permanent-only', output: '0 active role(s), 0 of them permanent' },
];
