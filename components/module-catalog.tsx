'use client';

import { ArrowUpRight } from 'lucide-react';

import { CopyButton } from '@/components/tools/copy-button';
import { ToolCheck } from '@/components/tools/tool-check';
import { EmptyState, FilterChips, ResultCount, ToolActions, ToolSearch } from '@/components/tools/tool-controls';
import { useToolState } from '@/components/tools/use-tool-state';
import { matchesWords } from '@/lib/filter';
import data from '@/lib/generated/terraform-modules.json';
import { CATEGORIES, categoryOf, moduleBlock, moduleId, moduleText, providersOf, type TerraformModule } from '@/lib/terraform-modules';

import styles from './module-catalog.module.css';

const MODULES = (data.modules as TerraformModule[]).map((m) => ({ ...m, category: categoryOf(m) }));
const PROVIDERS = providersOf(MODULES);

const SETTINGS = {
    provider: { default: [] as string[] },
    category: { default: [] as string[] },
    sort: { default: 'name' },
    archived: { default: false },
    filter: { default: '', entry: true },
};

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const fmtDate = (iso?: string | null) => (iso ? dateFmt.format(new Date(iso)) : null);
const fmtDownloads = (n?: number) =>
    n === undefined ? null : n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k downloads` : `${n} download${n === 1 ? '' : 's'}`;

/** Values with nothing to show are left out, unless one is switched on and has to be switched off again. */
const chips = (values: string[], on: string[], count: (value: string) => number) =>
    values.map((value) => ({ value, label: value, count: count(value) })).filter((o) => o.count > 0 || on.includes(o.value));

export function ModuleCatalog() {
    const tool = useToolState(SETTINGS);
    const { sort, archived, filter } = tool.state;
    // A link can name a provider or a category that is not in the list.
    const provider = tool.state.provider.filter((p) => PROVIDERS.includes(p));
    const category = tool.state.category.filter((c) => CATEGORIES.includes(c));

    const listed = archived ? MODULES : MODULES.filter((m) => !m.archived);
    const inProvider = listed.filter((m) => !provider.length || provider.includes(m.provider));
    const wanted = (m: (typeof MODULES)[number]) =>
        (!category.length || category.includes(m.category)) && matchesWords(moduleText(m), filter.trim());

    const filtered = inProvider.filter(wanted);
    if (sort === 'downloads') filtered.sort((a, b) => (b.downloads ?? -1) - (a.downloads ?? -1));
    if (sort === 'published') filtered.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));

    const onRegistry = listed.filter((m) => m.version).length;
    const hidden = archived || filtered.length > 0 ? 0
        : MODULES.filter((m) => m.archived && (!provider.length || provider.includes(m.provider)) && wanted(m)).length;

    return (
        <div className="tool-shell module-catalog">
            <ToolCheck />
            <div className="tool-body">
                <ToolSearch label="Filter" value={filter} placeholder="For example: key vault, private endpoint, sentinel"
                    onChange={(v) => tool.set({ filter: v })} />
                <FilterChips label="Provider" value={provider} onChange={(v) => tool.set({ provider: v })}
                    options={chips(PROVIDERS, provider, (p) => listed.filter((m) => m.provider === p).length)} />
                <FilterChips label="Category" value={category} onChange={(v) => tool.set({ category: v })}
                    options={chips(CATEGORIES, category, (c) => inProvider.filter((m) => m.category === c).length)} />
                <div className="module-catalog-options">
                    <label>
                        <span>Sort</span>
                        <select value={sort} onChange={(e) => tool.set({ sort: e.target.value })}>
                            <option value="name">Name</option>
                            <option value="downloads">Most downloaded</option>
                            <option value="published">Recently published</option>
                        </select>
                    </label>
                    <label className="tool-inline">
                        <input type="checkbox" checked={archived} onChange={(e) => tool.set({ archived: e.target.checked })} />
                        <span>Show archived</span>
                    </label>
                    <ToolActions tool={tool} />
                </div>
                <ResultCount shown={filtered.length} total={listed.length} noun="modules" />
            </div>

            <div className="catalog-grid">
                {filtered.map((m) => (
                    <article key={m.repo} className={`catalog-card module-card ${styles.card}`} id={moduleId(m)}>
                        <div className="catalog-card-head">
                            <h2 className="catalog-card-title module-card-title">{m.name}</h2>
                            {m.archived && <span className="catalog-badge catalog-badge--experimental">Archived</span>}
                            {m.version
                                ? <span className="catalog-tag module-version">v{m.version}</span>
                                : <span className="catalog-tag">GitHub only</span>}
                        </div>
                        <p className="catalog-card-desc">{m.description || 'No description. Read the README on GitHub.'}</p>
                        <p className="module-card-meta">
                            {[m.provider, m.category, fmtDownloads(m.downloads), m.publishedAt ? `published ${fmtDate(m.publishedAt)}` : null]
                                .filter(Boolean)
                                .join(' · ')}
                        </p>
                        {m.source && (
                            <div className={`module-snippet ${styles.snippet}`}>
                                <pre><code>{moduleBlock(m)}</code></pre>
                                <span className={styles.copy}>
                                    <CopyButton compact text={moduleBlock(m)} what={`the ${m.name} module block`} />
                                </span>
                            </div>
                        )}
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
            {filtered.length === 0 && (
                <EmptyState action={hidden > 0
                    ? <button type="button" className="tool-button" onClick={() => tool.set({ archived: true })}>Show archived</button>
                    : <button type="button" className="tool-button" onClick={tool.reset}>Reset</button>}>
                    {hidden > 0
                        ? `No current module matches. ${hidden} archived ${hidden === 1 ? 'module does' : 'modules do'}.`
                        : 'No module matches. Try fewer words, or reset the filters.'}
                </EmptyState>
            )}
            <p className={styles.source}>
                {onRegistry} of {listed.length} are on the Terraform Registry. Data from the Registry and GitHub, {fmtDate(data.generatedAt)}.
            </p>
        </div>
    );
}
