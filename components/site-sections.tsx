import Link from 'next/link';
import { ArrowRight, ArrowUpRight, BookOpen, Boxes, FileText, Layers, Newspaper, Wrench, type LucideIcon } from 'lucide-react';

import { BrandIcon } from '@/components/brand-icon';
import { BadgePill, GroupedCatalog } from '@/components/catalog-card';
import { ACTIVE_MODULES, COUNTS, DOCUMENT_GROUPS, DOCUMENTS, LAST_FULL_REVIEW, RECENT_UPDATES } from '@/lib/catalog';
import { siteConfig } from '@/lib/site';
import { TOOLS } from '@/lib/tools';

interface Tile {
    href: string;
    title: string;
    stat: string;
    blurb: string;
    Icon: LucideIcon;
    external?: boolean;
}

const TILES: Tile[] = [
    {
        href: '/docs/cheatsheets',
        title: 'Cheatsheets',
        stat: String(COUNTS.cheatsheets),
        blurb: 'Quick references for cloud, IaC, CI/CD, security and languages.',
        Icon: BookOpen,
    },
    {
        href: '/docs/documents',
        title: 'Standards & references',
        stat: String(COUNTS.documents),
        blurb: `${COUNTS.standards} production standards, plus the naming convention and table reference.`,
        Icon: FileText,
    },
    {
        href: '/docs/tools',
        title: 'Tools',
        stat: String(TOOLS.length),
        blurb: 'For Azure, Terraform, Sentinel and Defender XDR. They run in your browser.',
        Icon: Wrench,
    },
    {
        href: '/projects',
        title: 'Projects',
        stat: String(COUNTS.projects),
        blurb: `The ldo CLI, the PowerShell module, ${ACTIVE_MODULES} Terraform modules and more.`,
        Icon: Boxes,
    },
    {
        href: '/docs/terraform-modules',
        title: 'Terraform modules',
        stat: String(ACTIVE_MODULES),
        blurb: 'Every azurerm module with its latest version and a module block to copy.',
        Icon: Layers,
    },
    {
        href: siteConfig.securityNews,
        title: 'Security news',
        stat: 'Feed',
        blurb: 'Curated security and threat intelligence headlines in one feed.',
        Icon: Newspaper,
        external: true,
    },
];

/** Big link tiles with counts. `only` limits which tiles show (by title). */
export function SectionTiles({ only }: { only?: string[] }) {
    const tiles = only ? TILES.filter((t) => only.includes(t.title)) : TILES;
    return (
        <div className="section-tiles">
            {tiles.map(({ href, title, stat, blurb, Icon, external }) => {
                const body = (
                    <>
                        <span className="section-tile-icon"><Icon size={20} aria-hidden="true" /></span>
                        <span className={/^\d/.test(stat) ? 'section-tile-stat' : 'section-tile-stat section-tile-stat--word'}>{stat}</span>
                        <span className="section-tile-title">
                            {title}
                            {external ? <ArrowUpRight size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
                        </span>
                        <span className="section-tile-blurb">{blurb}</span>
                    </>
                );
                return external ? (
                    <a key={title} href={href} className="section-tile" target="_blank" rel="noopener noreferrer">{body}</a>
                ) : (
                    <Link key={title} href={href} className="section-tile">{body}</Link>
                );
            })}
        </div>
    );
}

export function RecentUpdates() {
    return (
        <section className="recent-updates" aria-labelledby="recent-updates-title">
            <div className="recent-updates-head">
                <h2 id="recent-updates-title" className="recent-updates-title">Recently updated</h2>
                <span className="recent-updates-note">Every page fact-checked in {LAST_FULL_REVIEW}</span>
            </div>
            <div className="recent-updates-grid">
                {RECENT_UPDATES.map((u) => (
                    <Link key={u.href} href={u.href} className="recent-update">
                        <span className="recent-update-icon"><BrandIcon name={u.icon} size={22} /></span>
                        <span className="recent-update-text">
                            <span className="recent-update-title">
                                {u.title}
                                <BadgePill badge={u.badge} />
                            </span>
                            <span className="recent-update-summary">{u.summary}</span>
                        </span>
                    </Link>
                ))}
            </div>
        </section>
    );
}

/** The documents index (content/docs/documents/index.mdx). */
export function DocumentGrid() {
    return <GroupedCatalog items={DOCUMENTS} groups={DOCUMENT_GROUPS} />;
}

/** The /docs landing page (content/docs/index.mdx). */
export function DocsHub() {
    return (
        <div className="docs-hub">
            <SectionTiles only={['Cheatsheets', 'Standards & references', 'Tools', 'Terraform modules']} />
            <p className="docs-hub-search">
                Looking for something specific? Press <kbd>Ctrl</kbd> <kbd>K</kbd> (or <kbd>⌘</kbd> <kbd>K</kbd>) to
                search every page, including every table in the Defender XDR &amp; Sentinel reference.
            </p>
            <RecentUpdates />
        </div>
    );
}
