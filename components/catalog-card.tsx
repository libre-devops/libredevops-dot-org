import { BrandIcon } from '@/components/brand-icon';
import { CardLink } from '@/components/card-link';
import type { CatalogItem } from '@/lib/catalog';

import styles from './catalog-card.module.css';

export function BadgePill({ badge }: { badge: string }) {
    return <span className={`catalog-badge catalog-badge--${badge.toLowerCase()}`}>{badge}</span>;
}

export function CatalogCard({ item, headingLevel = 2 }: { item: CatalogItem; headingLevel?: 2 | 3 }) {
    const Heading = headingLevel === 2 ? 'h2' : 'h3';
    return (
        <CardLink href={item.href} className="catalog-card">
            <div className="catalog-card-head">
                <span className="catalog-card-icon">
                    <BrandIcon name={item.icon} size={26} />
                </span>
                <Heading className="catalog-card-title">{item.title}</Heading>
                {item.badge && <BadgePill badge={item.badge} />}
            </div>
            <p className={`catalog-card-desc ${styles.description}`}>{item.description}</p>
            <div className="catalog-card-tags">
                {item.tags.map((tag) => (
                    <span key={tag} className="catalog-tag">{tag}</span>
                ))}
            </div>
        </CardLink>
    );
}

/** Static grid, grouped by category, for short lists such as the documents index. */
export function GroupedCatalog({ items, groups }: { items: CatalogItem[]; groups: readonly string[] }) {
    return (
        <div className="catalog-groups">
            {groups.map((group) => {
                const groupItems = items.filter((i) => i.category === group);
                if (groupItems.length === 0) return null;
                return (
                    <section key={group} className="catalog-group" aria-label={group}>
                        <h2 className="catalog-group-title">
                            {group}
                            <span className="catalog-group-count">{groupItems.length}</span>
                        </h2>
                        <div className="catalog-grid">
                            {groupItems.map((item) => (
                                <CatalogCard key={item.href} item={item} headingLevel={3} />
                            ))}
                        </div>
                    </section>
                );
            })}
        </div>
    );
}
