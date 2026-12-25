// Single source of truth for the cards on the landing pages: the cheatsheet
// index, the documents index, the docs hub, the homepage and the projects page.
// Add a page here (and to the folder's _meta.ts) and every listing picks it up.

import type { IconName } from '@/components/brand-icon';

import terraformModules from '@/lib/generated/terraform-modules.json';

/** Non-archived terraform-azurerm modules, from the snapshot refreshed on each build. */
export const ACTIVE_MODULES = terraformModules.modules.filter((m) => !m.archived).length;

export type Badge = 'New' | 'Updated' | 'Experimental';

export interface CatalogItem {
    title: string;
    href: string;
    description: string;
    tags: string[];
    icon: IconName;
    category: string;
    badge?: Badge;
}

export const CHEATSHEET_CATEGORIES = [
    'AI',
    'Cloud',
    'IaC',
    'CI/CD',
    'Security',
    'Languages',
    'Platforms',
    'Tools',
] as const;

export const CHEATSHEETS: CatalogItem[] = [
    {
        title: 'AI',
        href: '/docs/cheatsheets/ai-cheatsheet',
        description: 'Claude, GPT, Gemini and open-weight models, Microsoft Foundry, Copilot, Security Copilot agents, Microsoft Perception and MDASH, MCP, grounding and fallbacks, responsible AI policy, and sovereign AI in the UK and Scotland.',
        tags: ['LLM', 'MCP', 'Sovereign AI'],
        icon: 'ai',
        category: 'AI',
        badge: 'Updated',
    },
    {
        title: 'Ansible',
        href: '/docs/cheatsheets/ansible-cheatsheet',
        description: 'Inventory, ad-hoc commands, playbooks, roles, variables and precedence, Jinja2 templates, vault, collections and the common modules.',
        tags: ['IaC', 'Automation', 'Linux'],
        icon: 'ansible',
        category: 'IaC',
    },
    {
        title: 'AWS',
        href: '/docs/cheatsheets/aws-cheatsheet',
        description: 'AWS CLI v2 with IAM Identity Center profiles, S3, EC2, IAM, EKS access entries, Lambda, CloudFormation, GitHub OIDC and cost guardrails.',
        tags: ['AWS CLI', 'EKS', 'IAM'],
        icon: 'aws',
        category: 'Cloud',
    },
    {
        title: 'Azure',
        href: '/docs/cheatsheets/azure-cheatsheet',
        description: 'The az CLI end to end: sign-in and context, JMESPath queries, RBAC, Entra ID, Key Vault, VMs, App Service, AKS, ACR, storage, networking, Monitor, Policy, deployments and cost.',
        tags: ['Az CLI', 'AKS', 'Policy'],
        icon: 'azure',
        category: 'Cloud',
    },
    {
        title: 'Azure DevOps',
        href: '/docs/cheatsheets/azure-devops-cheatsheet',
        description: 'az devops CLI, YAML pipelines, templates and extends governance, workload identity federation, agent and container jobs, environments and approvals, and the permission model.',
        tags: ['Pipelines', 'YAML', 'OIDC'],
        icon: 'azuredevops',
        category: 'CI/CD',
    },
    {
        title: 'Bash',
        href: '/docs/cheatsheets/bash-cheatsheet',
        description: 'Script boilerplate, logging and colour helpers, argument parsing, bats testing, health checks, cloud CLI patterns, Kubernetes helpers, deployment and rollback, and one-liners.',
        tags: ['Shell', 'bats', 'Linux'],
        icon: 'bash',
        category: 'Languages',
    },
    {
        title: 'Bicep',
        href: '/docs/cheatsheets/bicep-cheatsheet',
        description: 'Azure-native IaC: .bicepparam files, modules and the private registry, loops and conditions, scopes, user-defined types, Key Vault passthrough, what-if, deployment stacks and CI/CD.',
        tags: ['Azure', 'ARM', 'Stacks'],
        icon: 'bicep',
        category: 'IaC',
    },
    {
        title: 'CLI Utilities',
        href: '/docs/cheatsheets/cli-utilities-cheatsheet',
        description: 'jq for JSON, yq for YAML, sed and awk, plus the PowerShell and Windows equivalents for the same jobs.',
        tags: ['jq', 'yq', 'sed', 'awk'],
        icon: 'terminal',
        category: 'Tools',
    },
    {
        title: 'Containers',
        href: '/docs/cheatsheets/containers-cheatsheet',
        description: 'Docker, Dockerfile patterns, BuildKit and multi-platform builds, Compose, Podman and Quadlet, kubectl, Helm 4, container security and AKS-specific patterns.',
        tags: ['Docker', 'Kubernetes', 'Helm'],
        icon: 'docker',
        category: 'Platforms',
    },
    {
        title: 'Defender XDR',
        href: '/docs/cheatsheets/defender-xdr-cheatsheet',
        description: 'Licensing (E5, E7, Defender Suite), free and granted Sentinel data, default tables, retention and the data lake, primary vs secondary workspaces, plus automation for mdatp, the Graph Security API and advanced hunting.',
        tags: ['Sentinel', 'Licensing', 'Graph'],
        icon: 'defender',
        category: 'Security',
        badge: 'Updated',
    },
    {
        title: 'Developer Environment',
        href: '/docs/cheatsheets/developer-environment-cheatsheet',
        description: 'VS Code and JetBrains Toolbox setup: extensions, settings.json, Terraform and Python integration, Copilot, keybindings, WSL and Linux quirks.',
        tags: ['VS Code', 'JetBrains', 'WSL'],
        icon: 'vscode',
        category: 'Tools',
    },
    {
        title: '.NET',
        href: '/docs/cheatsheets/dotnet-cheatsheet',
        description: 'dotnet CLI, records, pattern matching, LINQ, async, dependency injection, Azure SDK auth, Key Vault, Blob Storage, Kusto, Log Analytics and xUnit v3.',
        tags: ['C#', 'Azure SDK', 'Kusto'],
        icon: 'dotnet',
        category: 'Languages',
    },
    {
        title: 'Git',
        href: '/docs/cheatsheets/git-cheatsheet',
        description: 'Config and commit signing, everyday operations, branching, remotes, undoing changes, history, stashing, tags and bulk automation for GitHub and Azure DevOps.',
        tags: ['Git', 'GitHub', 'Signing'],
        icon: 'git',
        category: 'CI/CD',
    },
    {
        title: 'GitHub Actions',
        href: '/docs/cheatsheets/github-actions-cheatsheet',
        description: 'Workflow syntax, triggers, expressions, least-privilege GITHUB_TOKEN, OIDC cloud auth, reusable workflows, runners, caching, environments and supply-chain hardening.',
        tags: ['Workflows', 'OIDC', 'YAML'],
        icon: 'githubactions',
        category: 'CI/CD',
    },
    {
        title: 'GitLab',
        href: '/docs/cheatsheets/gitlab-cheatsheet',
        description: '.gitlab-ci.yml, the needs DAG, rules, variables, OIDC and Vault, components, runners, Docker-in-Docker, environments, security scanners and OpenTofu.',
        tags: ['GitLab CI', 'OIDC', 'OpenTofu'],
        icon: 'gitlab',
        category: 'CI/CD',
    },
    {
        title: 'Go',
        href: '/docs/cheatsheets/go-cheatsheet',
        description: 'Modules and the tool directive, types, interfaces, errors, generics, goroutines and channels, HTTP servers, slog, testing and the Azure SDK.',
        tags: ['Go', 'Concurrency', 'Azure SDK'],
        icon: 'go',
        category: 'Languages',
    },
    {
        title: 'KQL',
        href: '/docs/cheatsheets/kql-cheatsheet',
        description: 'KQL fundamentals, time filtering, aggregations and joins, then threat hunting across Defender and Sentinel tables: processes, network, identity, email, alerts and incidents.',
        tags: ['Sentinel', 'Hunting', 'ADX'],
        icon: 'kql',
        category: 'Security',
    },
    {
        title: 'Libre DevOps (ldo)',
        href: '/docs/cheatsheets/ldo-cheatsheet',
        description: 'The ldo CLI and the LibreDevOpsHelpers PowerShell module: change-day device checks, SOC triage, detection-as-code tests, Sentinel ingestion health, PIM reviews and Terraform pipelines.',
        tags: ['ldo', 'Defender', 'PowerShell'],
        icon: 'ldo',
        category: 'Tools',
        badge: 'New',
    },
    {
        title: 'Linux',
        href: '/docs/cheatsheets/linux-cheatsheet',
        description: 'Permissions and ACLs, users and sudo, processes, systemd units and timers, journald, packages, networking, firewalls, SSH hardening, LVM, performance triage and WSL2.',
        tags: ['systemd', 'SSH', 'Hardening'],
        icon: 'linux',
        category: 'Platforms',
    },
    {
        title: 'Nginx',
        href: '/docs/cheatsheets/nginx-cheatsheet',
        description: 'Production reverse proxy: hardened TLS, proxying and WebSockets, upstreams, security headers, rate limiting, caching, structured logs and location matching.',
        tags: ['Reverse Proxy', 'TLS'],
        icon: 'nginx',
        category: 'Platforms',
    },
    {
        title: 'PowerShell',
        href: '/docs/cheatsheets/powershell-cheatsheet',
        description: 'PowerShell 7.6 boilerplate, logging streams, advanced functions, REST, parallelism, Azure auth and resources, Microsoft Graph, Policy, Pester, Sentinel and module management.',
        tags: ['PowerShell 7', 'Az', 'Graph'],
        icon: 'powershell',
        category: 'Languages',
    },
    {
        title: 'Python',
        href: '/docs/cheatsheets/python-cheatsheet',
        description: 'uv and tooling, the core language, pathlib, subprocess, HTTP, FastAPI, concurrency, testing, Azure authentication and SDK patterns, CLI tools and DevOps utilities.',
        tags: ['uv', 'FastAPI', 'Azure SDK'],
        icon: 'python',
        category: 'Languages',
    },
    {
        title: 'Security',
        href: '/docs/cheatsheets/security-cheatsheet',
        description: 'nmap, netcat, curl, openssl, PowerShell recon, secret hunting with gitleaks, ripgrep patterns, ffuf, SSH tunnelling, socat and SQLMap.',
        tags: ['nmap', 'ffuf', 'gitleaks'],
        icon: 'kali',
        category: 'Security',
    },
    {
        title: 'Terraform',
        href: '/docs/cheatsheets/terraform',
        description: 'azurerm 5.x providers and auth, state, variables, data sources, dynamic blocks, functions, lifecycle, ephemeral values and write-only arguments, modules, testing and CI/CD.',
        tags: ['HCL', 'azurerm', 'OpenTofu'],
        icon: 'terraform',
        category: 'IaC',
    },
    {
        title: 'TypeScript',
        href: '/docs/cheatsheets/typescript-cheatsheet',
        description: 'TypeScript 7 and tsconfig, core and utility types, generics, discriminated unions, async, Next.js 16 App Router, server actions and Vitest.',
        tags: ['TS 7', 'Next.js', 'Vitest'],
        icon: 'typescript',
        category: 'Languages',
    },
    {
        title: 'Windows',
        href: '/docs/cheatsheets/windows-cheatsheet',
        description: 'winget and Scoop, inventory, services, networking and firewall, storage, scheduled tasks, event logs, registry, DISM and sfc, remoting, WSL2 and Sysinternals.',
        tags: ['winget', 'WSL2', 'Sysinternals'],
        icon: 'windows',
        category: 'Platforms',
    },
];

export const DOCUMENT_GROUPS = ['Standards', 'Reference'] as const;

export const DOCUMENTS: CatalogItem[] = [
    {
        title: 'Azure Logic App Standards',
        href: '/docs/documents/azure-logic-app-standards',
        description: 'Hosting model decision tree, Sentinel incident triggers, HTTP and KQL patterns, networking and outbound IPs, retries, error handling, Terraform and azapi deployment, and observability.',
        tags: ['Logic Apps', 'Sentinel', 'Terraform'],
        icon: 'azure',
        category: 'Standards',
    },
    {
        title: 'Bash Standards',
        href: '/docs/documents/bash-standards',
        description: 'Bash 4.4+ strict mode and safety, style and naming, quoting, functions, traps, structured logging, telemetry, ShellCheck and bats testing, and CI/CD.',
        tags: ['Bash', 'ShellCheck', 'bats'],
        icon: 'bash',
        category: 'Standards',
    },
    {
        title: 'CI/CD Standards',
        href: '/docs/documents/cicd-standards',
        description: 'Pipeline stages, trunk-based branching and PR gates, OIDC identity, secret scanning, SAST and dependency scanning, supply-chain hardening, build-once artifacts and gated deployment.',
        tags: ['DevSecOps', 'OIDC', 'GitHub Actions'],
        icon: 'githubactions',
        category: 'Standards',
    },
    {
        title: 'Copilot Agent Standards',
        href: '/docs/documents/copilot-agent-standards',
        description: 'Building agents across Microsoft 365 Copilot, Security Copilot and GitHub Copilot: instructions vs knowledge, grounding, prompt injection, the autonomy ladder, governance and testing.',
        tags: ['Copilot', 'Agents', 'Governance'],
        icon: 'copilot',
        category: 'Standards',
    },
    {
        title: 'Logging Standards',
        href: '/docs/documents/logging-standards',
        description: 'Structured JSON over stdout, OpenTelemetry severity and semantic conventions, UTC timestamps, trace correlation, PII hygiene, and export to OTel, Azure Monitor and CloudWatch.',
        tags: ['OpenTelemetry', 'Observability'],
        icon: 'otel',
        category: 'Standards',
    },
    {
        title: 'PowerShell Standards',
        href: '/docs/documents/powershell-standards',
        description: 'PowerShell 7.6: style and approved verbs, strict mode, structured errors, logging, OpenTelemetry tracing, Azure Monitor sync, Pester, module publishing and CI/CD.',
        tags: ['PowerShell 7', 'Pester', 'OTel'],
        icon: 'powershell',
        category: 'Standards',
    },
    {
        title: 'Python Standards',
        href: '/docs/documents/python-standards',
        description: 'Python 3.12+ with uv, Ruff and mypy strict: style, typing, errors, structured logging, OpenTelemetry, pytest, packaging, supply-chain security and CI/CD.',
        tags: ['uv', 'Ruff', 'pytest'],
        icon: 'python',
        category: 'Standards',
    },
    {
        title: 'Terraform Policy Standards',
        href: '/docs/documents/terraform-policy-standards',
        description: 'Writing, testing and rolling out Terraform policy with tfpolicy: conditions that fail on null, azapi and Microsoft Graph bodies, tests that prove every rule, CI/CD and policy sets.',
        tags: ['Terraform', 'tfpolicy', 'Testing'],
        icon: 'terraform',
        category: 'Standards',
        badge: 'New',
    },
    {
        title: 'Terraform Standards',
        href: '/docs/documents/terraform-standards',
        description: 'File structure, provider pinning, variables and outputs, dynamic and check blocks, state, terraform test, pipelines and registry publishing, grounded in the HashiCorp style guide.',
        tags: ['Terraform', 'Modules', 'Testing'],
        icon: 'terraform',
        category: 'Standards',
    },
    {
        title: 'Azure Naming Convention',
        href: '/docs/documents/azure-naming-convention',
        description: 'Searchable Azure resource abbreviations and naming patterns, backed by a terraform-compliance policy you can fork for your own organisation.',
        tags: ['Azure', 'Naming', 'Policy'],
        icon: 'azure',
        category: 'Reference',
    },
    {
        title: 'Defender XDR & Sentinel Tables',
        href: '/docs/documents/defender-xdr-sentinel-tables',
        description: 'All 315 Defender XDR and Sentinel security tables plus 70 common custom connector tables: what each holds, where the data comes from, the licence behind it, Sentinel cost, what ISOC changes and default retention.',
        tags: ['Sentinel', 'KQL', 'Licensing'],
        icon: 'defender',
        category: 'Reference',
        badge: 'Updated',
    },
    {
        title: 'ISOC Cost Estimator',
        href: '/docs/documents/isoc-cost-estimator',
        description: 'Paste a month of Usage data and compare what Sentinel costs you today, grants and commitment tier included, with what the same data would cost under ISOC, at your region\'s prices.',
        tags: ['Sentinel', 'ISOC', 'Cost'],
        icon: 'defender',
        category: 'Reference',
        badge: 'New',
    },
];

export interface Project {
    title: string;
    description: string;
    icon: IconName;
    language: string;
    repo: string;
    install?: string;
    links: { label: string; href: string }[];
    badge?: Badge;
}

export const PROJECTS: Project[] = [
    {
        title: 'ldo CLI',
        description: 'A fast CLI and Python helpers for Entra ID, Defender XDR, Sentinel, Intune, Azure, Microsoft Graph, PIM and Logic Apps. It signs in as you, and reads unless given --write.',
        icon: 'ldo',
        language: 'Python',
        repo: 'https://github.com/libre-devops/ldo-cli',
        install: 'uv tool install libre-devops-helpers',
        links: [
            { label: 'Cheatsheet', href: '/docs/cheatsheets/ldo-cheatsheet' },
            { label: 'PyPI', href: 'https://pypi.org/project/libre-devops-helpers/' },
        ],
    },
    {
        title: 'LibreDevOpsHelpers',
        description: 'The Ldo-prefixed PowerShell module for Azure, Terraform, Microsoft Graph, Defender and DevOps tooling, with logging and OpenTelemetry built in.',
        icon: 'powershell',
        language: 'PowerShell',
        repo: 'https://github.com/libre-devops/powershell-helpers',
        install: 'Install-PSResource LibreDevOpsHelpers',
        links: [
            { label: 'Cheatsheet', href: '/docs/cheatsheets/ldo-cheatsheet' },
            { label: 'Gallery', href: 'https://www.powershellgallery.com/packages/LibreDevOpsHelpers' },
        ],
    },
    {
        title: 'Terraform modules for Azure',
        description: `${ACTIVE_MODULES} opinionated azurerm modules for compute, networking, identity, storage, monitoring and more, built to the Libre DevOps standards and naming convention.`,
        icon: 'terraform',
        language: 'HCL',
        repo: 'https://github.com/orgs/libre-devops/repositories?q=terraform-azurerm',
        links: [
            { label: 'Browse modules', href: '/docs/terraform-modules' },
            { label: 'Registry', href: 'https://registry.terraform.io/namespaces/libre-devops' },
            { label: 'Standards', href: '/docs/documents/terraform-standards' },
        ],
    },
    {
        title: 'Terraform policies',
        description: 'Policies for tfpolicy and HCP Terraform, ready to copy: a folder for each Azure, Microsoft Entra and Defender resource, with a few good policies for it and their tests.',
        icon: 'terraform',
        language: 'HCL',
        repo: 'https://github.com/libre-devops/terraform-tfpolicy-policies',
        links: [
            { label: 'All policies', href: 'https://github.com/libre-devops/terraform-tfpolicy-policies/blob/main/policies/README.md' },
            { label: 'Standards', href: '/docs/documents/terraform-policy-standards' },
        ],
    },
    {
        title: 'Azure naming convention',
        description: 'The Azure naming convention as terraform-compliance features generated from its published JSON, so naming is checked in the pipeline rather than in review, and cannot drift from the standard.',
        icon: 'azure',
        language: 'Gherkin',
        repo: 'https://github.com/libre-devops/terraform-policy-as-code-azure',
        links: [
            { label: 'Reference', href: '/docs/documents/azure-naming-convention' },
            { label: 'JSON', href: 'https://libredevops.org/standards/azure-naming.json' },
        ],
    },
    {
        title: 'Copilot agents',
        description: 'Microsoft 365 Copilot declarative agents as code: a growing collection of custom agents composed from reusable instruction blocks and shipped through review.',
        icon: 'copilot',
        language: 'Python',
        repo: 'https://github.com/libre-devops/copilot-agents',
        links: [{ label: 'Standards', href: '/docs/documents/copilot-agent-standards' }],
    },
    {
        title: 'Security News',
        description: 'A GitHub Pages feed aggregator that collects the latest security and threat intelligence news into one page.',
        icon: 'news',
        language: 'Python',
        repo: 'https://github.com/libre-devops/security-news',
        links: [{ label: 'Open the feed', href: 'https://security.libredevops.org' }],
    },
    {
        title: 'ldo (Go)',
        description: 'An experimental port of the ldo CLI to Go, for a single static binary with no Python runtime.',
        icon: 'go',
        language: 'Go',
        repo: 'https://github.com/libre-devops/ldo-go-cli',
        install: 'go install github.com/libre-devops/ldo-go-cli/cmd/ldo-go@latest',
        links: [{ label: 'Releases', href: 'https://github.com/libre-devops/ldo-go-cli/releases' }],
        badge: 'Experimental',
    },
    {
        title: 'My SOC Shift',
        description: "A Windows app in C# on .NET 10 that runs a SOC analyst's daily checks as runbooks, in one window: PIM, Defender XDR incidents and hunts, Entra users, Conditional Access and Jira. It signs in as you, and reads unless you choose to change something. An experiment and a proof of concept, finished and released: install it free from the Microsoft Store, or download it from Releases, and give it a try.",
        icon: 'windows',
        language: 'C#',
        repo: 'https://github.com/libre-devops/my-soc-shift',
        links: [
            { label: 'About the app', href: '/my-soc-shift' },
            { label: 'Microsoft Store', href: 'https://apps.microsoft.com/detail/9MWN4SMS4LLQ' },
            { label: 'Releases', href: 'https://github.com/libre-devops/my-soc-shift/releases' },
            { label: 'Privacy', href: 'https://github.com/libre-devops/my-soc-shift/blob/main/PRIVACY.md' },
        ],
        badge: 'Experimental',
    },
    {
        title: 'libredevops.org',
        description: 'This site: Next.js and Nextra, statically exported to GitHub Pages, with Pagefind search. Corrections and new pages are welcome as pull requests.',
        icon: 'github',
        language: 'TypeScript',
        repo: 'https://github.com/libre-devops/libredevops-dot-org',
        links: [{ label: 'About', href: '/about' }],
    },
];

export interface RecentUpdate {
    title: string;
    href: string;
    summary: string;
    icon: IconName;
    badge: Badge;
}

/** Shown on the homepage and the docs hub. Newest first; keep it to four. */
export const RECENT_UPDATES: RecentUpdate[] = [
    {
        title: 'My SOC Shift',
        href: '/my-soc-shift',
        summary: "A free Windows app that runs a SOC's daily checks as runbooks. A proof of concept.",
        icon: 'windows',
        badge: 'New',
    },
    {
        title: 'Terraform Policy Standards',
        href: '/docs/documents/terraform-policy-standards',
        summary: 'Write policies that catch what they say they catch, and tests that prove it.',
        icon: 'terraform',
        badge: 'New',
    },
    {
        title: 'ISOC Cost Estimator',
        href: '/docs/documents/isoc-cost-estimator',
        summary: 'Paste your Usage data and compare Sentinel today with ISOC, at your region\'s prices.',
        icon: 'defender',
        badge: 'New',
    },
    {
        title: 'Terraform Modules',
        href: '/docs/terraform-modules',
        summary: 'Every azurerm module, its latest version and a module block to copy.',
        icon: 'terraform',
        badge: 'New',
    },
];

/** Month of the last full fact-check of every page. */
export const LAST_FULL_REVIEW = 'December 2026';

export const COUNTS = {
    cheatsheets: CHEATSHEETS.length,
    documents: DOCUMENTS.length,
    standards: DOCUMENTS.filter((d) => d.category === 'Standards').length,
    projects: PROJECTS.length,
};
