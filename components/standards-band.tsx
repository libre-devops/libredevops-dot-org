import fs from 'node:fs';
import path from 'node:path';

import { Fragment } from 'react';

import { ArrowRight } from 'lucide-react';

import { CardLink } from '@/components/card-link';
import { PlayInView } from '@/components/play-in-view';
import { DOCUMENTS } from '@/lib/catalog';

import styles from './home-motion.module.css';

interface Standard {
    label: string;
    href: string;
}

const DOCS_DIR = path.join(process.cwd(), 'content', 'docs', 'documents');

// Allowlists. Filenames and frontmatter are repo-controlled, but validating
// them anyway keeps only known-safe characters flowing into the href/label
// (and stops untrusted values reaching the DOM - see js/stored-xss).
const SLUG_PATTERN = /^[a-z0-9-]+$/;
const TITLE_PATTERN = /^[A-Za-z0-9 .,&/()+-]+$/;

/** Derive a display label from a validated slug, e.g. "azure-logic-app". */
function slugToLabel(slug: string): string {
    return slug
        .replace(/-standards$/, '')
        .split('-')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
}

/**
 * Discover every `*-standards.mdx` doc at build time so new standards appear
 * automatically. The pill label is the frontmatter title with the trailing
 * "Standards" removed (e.g. "Terraform Standards" -> "Terraform"); titles that
 * contain anything outside the allowlist fall back to the slug-derived label.
 */
function getStandards(): Standard[] {
    return fs
        .readdirSync(DOCS_DIR)
        .filter((file) => file.endsWith('-standards.mdx'))
        .map((file): Standard | null => {
            const slug = file.replace(/\.mdx$/, '');
            // Reject any slug that isn't a plain lowercase/digit/hyphen name.
            if (!SLUG_PATTERN.test(slug)) return null;

            const source = fs.readFileSync(path.join(DOCS_DIR, file), 'utf8');
            const rawTitle = source.match(/^title:\s*(.+)$/m)?.[1].trim() ?? '';
            const label = TITLE_PATTERN.test(rawTitle)
                ? rawTitle.replace(/\s*Standards$/i, '').trim()
                : slugToLabel(slug);

            return { label, href: `/docs/documents/${slug}` };
        })
        .filter((s): s is Standard => s !== null)
        .sort((a, b) => a.label.localeCompare(b.label));
}

export function StandardsBand() {
    const standards = getStandards();
    const references = DOCUMENTS.filter((d) => d.category === 'Reference');

    return (
        <>
        <PlayInView className={`standards-band ${styles.band}`}>
            <div className="standards-band-inner">
                <div className="standards-band-copy">
                    <span className="standards-band-eyebrow">Libre DevOps Standards</span>
                    <p className="standards-band-tagline">
                        The rules Libre DevOps code is written to. Adopt them or fork them.
                    </p>
                </div>

                <div className="standards-band-pills">
                    {standards.map((s) => (
                        <CardLink key={s.href} href={s.href} className="standards-band-pill">
                            {s.label}
                        </CardLink>
                    ))}
                </div>

                <CardLink href="/docs/documents" className="standards-band-cta">
                    Browse standards
                    <ArrowRight size={16} aria-hidden="true" />
                </CardLink>
            </div>
        </PlayInView>
        <p className="standards-band-seealso">
            Reference:{' '}
            {references.map((d, i) => (
                <Fragment key={d.href}>
                    {i > 0 && <span className="standards-band-seealso-sep" aria-hidden="true">·</span>}
                    <CardLink href={d.href} className="standards-band-seealso-link">
                        {d.title}
                        <ArrowRight size={14} aria-hidden="true" />
                    </CardLink>
                </Fragment>
            ))}
        </p>
        </>
    );
}
