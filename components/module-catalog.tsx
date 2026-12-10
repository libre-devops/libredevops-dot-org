'use client';

import { useMemo, useState } from 'react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';

import data from '@/lib/generated/terraform-modules.json';

export interface TerraformModule {
    name: string;
    repo: string;
    repoUrl: string;
    description: string;
    archived: boolean;
    pushedAt: string | null;
    version?: string;
    publishedAt?: string;
    downloads?: number;
    registryUrl?: string;
    source?: string;
}

const MODULES = data.modules as TerraformModule[];

// First match wins, so the more specific families come first.
const CATEGORY_RULES: [string, RegExp][] = [
    ['Security', /^(sentinel|defender|key-?vault|role-assignment|custom-roles|user-assigned-managed-identity|vm-entra-login)/],
    ['Monitoring', /^(log-analytics|application-insights|monitor-|diagnostic-settings|data-collection)/],
    ['Containers', /(^aks$|container)/],
    ['Networking', /(network|vnet|subnet|nsg|^lb$|-lb$|nat-gateway|public-ip|route-table|private-dns|private-endpoint|private-link|front-door|agfw|bastion)/],
    ['Compute', /(vm|scale-set|availability-set|image|compute-gallery|ssh-key|os-sku|avd|automanage|machine-configuration|powershell-dsc)/],
    ['App platform', /(app-service|service-plan|function-app|web-app|api-management|app-configuration|logic-app)/],
    ['Integration', /(event-?hub|event-?grid|service-bus)/],
    ['Data & AI', /(cosmosdb|mssql|redis|databricks|search-service|ai-foundry|cognitive|machine-learning|storage-account)/],
    ['Governance', /^(rg|tags|caf|cost-management|shared-vars|policy|custom-policies|automation-account)$/],
];

function categoryOf(name: string): string {
    return CATEGORY_RULES.find(([, re]) => re.test(name))?.[0] ?? 'Other';
}

const CATEGORIES = [...CATEGORY_RULES.map(([c]) => c), 'Other'];

type Sort = 'name' | 'downloads' | 'published';

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const fmtDate = (iso?: string | null) => (iso ? dateFmt.format(new Date(iso)) : null);
const fmtDownloads = (n?: number) =>
    n === undefined ? null : n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k downloads` : `${n} downloads`;

/** `~> X.Y.0`, the Libre DevOps Terraform standard's constraint for workspace configs. */
function moduleBlock(m: TerraformModule): string {
    const [major, minor] = (m.version ?? '0.0.0').split('.');
    return [
        `module "${m.name.replace(/-/g, '_')}" {`,
        `  source  = "${m.source}"`,
        `  version = "~> ${major}.${minor}.0"`,
        `}`,
    ].join('\n');
}

function CopyBlock({ text }: { text: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <div className="module-snippet">
            <pre><code>{text}</code></pre>
            <button
                type="button"
                className="module-snippet-copy"
                aria-label={copied ? 'Copied' : 'Copy module block'}
                onClick={async () => {
                    await navigator.clipboard.writeText(text);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                }}
            >
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            </button>
        </div>
    );
}

export function ModuleCatalog() {
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState('');
    const [sort, setSort] = useState<Sort>('name');
    const [showArchived, setShowArchived] = useState(false);

    const modules = useMemo(() => MODULES.map((m) => ({ ...m, category: categoryOf(m.name) })), []);
    const visible = useMemo(() => modules.filter((m) => showArchived || !m.archived), [modules, showArchived]);

    const counts = useMemo(() => {
        const c: Record<string, number> = {};
        for (const m of visible) c[m.category] = (c[m.category] ?? 0) + 1;
        return c;
    }, [visible]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        const rows = visible.filter(
            (m) =>
                (!category || m.category === category) &&
                (!q || m.name.includes(q) || m.description.toLowerCase().includes(q)),
        );
        if (sort === 'downloads') return [...rows].sort((a, b) => (b.downloads ?? -1) - (a.downloads ?? -1));
        if (sort === 'published')
            return [...rows].sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
        return rows;
    }, [visible, category, query, sort]);

    const onRegistry = visible.filter((m) => m.version).length;

    return (
        <div className="catalog module-catalog">
            <p className="module-catalog-summary">
                {visible.length} modules, {onRegistry} published to the Terraform Registry. Updated on every site
                build from GitHub and the Registry.
            </p>

            <div className="cheatsheet-search-wrapper">
                <svg className="cheatsheet-search-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16"
                    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
                </svg>
                <input
                    type="search"
                    className="cheatsheet-search-input"
                    placeholder={`Filter ${visible.length} modules - e.g. key-vault, private endpoint, sentinel`}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    aria-label="Filter Terraform modules"
                />
            </div>

            <div className="catalog-chips" role="group" aria-label="Filter by category">
                <button type="button" className="catalog-chip" aria-pressed={category === ''} onClick={() => setCategory('')}>
                    All <span className="catalog-chip-count">{visible.length}</span>
                </button>
                {CATEGORIES.filter((c) => counts[c]).map((c) => (
                    <button key={c} type="button" className="catalog-chip" aria-pressed={category === c}
                        onClick={() => setCategory(category === c ? '' : c)}>
                        {c} <span className="catalog-chip-count">{counts[c]}</span>
                    </button>
                ))}
            </div>

            <div className="module-catalog-options">
                <label>
                    <span>Sort</span>
                    <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                        <option value="name">Name</option>
                        <option value="downloads">Most downloaded</option>
                        <option value="published">Recently published</option>
                    </select>
                </label>
                <label className="security-tables-check">
                    <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                    <span>Show archived</span>
                </label>
            </div>

            <div className="catalog-grid">
                {filtered.map((m) => (
                    <article key={m.name} className="catalog-card module-card" id={`module-${m.name}`}>
                        <div className="catalog-card-head">
                            <h3 className="catalog-card-title module-card-title">{m.name}</h3>
                            {m.archived && <span className="catalog-badge catalog-badge--experimental">Archived</span>}
                            {m.version
                                ? <span className="catalog-tag module-version">v{m.version}</span>
                                : <span className="catalog-tag">GitHub only</span>}
                        </div>
                        <p className="catalog-card-desc">{m.description || 'No description yet - see the README on GitHub.'}</p>
                        <p className="module-card-meta">
                            {[m.category, fmtDownloads(m.downloads), m.publishedAt ? `published ${fmtDate(m.publishedAt)}` : null]
                                .filter(Boolean)
                                .join(' · ')}
                        </p>
                        {m.source && <CopyBlock text={moduleBlock(m)} />}
                        <div className="project-tile-links">
                            {m.registryUrl && (
                                <a className="project-card-link" href={m.registryUrl} target="_blank" rel="noopener noreferrer">
                                    Registry <ArrowUpRight size={13} aria-hidden="true" />
                                </a>
                            )}
                            <a className="project-card-link" href={m.repoUrl} target="_blank" rel="noopener noreferrer">
                                GitHub <ArrowUpRight size={13} aria-hidden="true" />
                            </a>
                        </div>
                    </article>
                ))}
            </div>
            {filtered.length === 0 && <p className="cheatsheet-search-empty">No modules match.</p>}
        </div>
    );
}
