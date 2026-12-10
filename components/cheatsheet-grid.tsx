import { CatalogGrid } from '@/components/catalog-grid';
import { CHEATSHEET_CATEGORIES, CHEATSHEETS } from '@/lib/catalog';

// Imported by content/docs/cheatsheets/index.mdx. The card data lives in
// lib/catalog.ts so the homepage, docs hub and this index stay in step.
export function CheatsheetGrid() {
    return <CatalogGrid items={CHEATSHEETS} categories={CHEATSHEET_CATEGORIES} noun="cheatsheets" />;
}
