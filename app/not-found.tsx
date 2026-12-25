import type { Metadata } from 'next';
import Link from 'next/link';

import { OpenSearch } from '@/components/open-search';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
    return (
        <main id="main-content">
            <section className="content-section">
                <div className="content-container">
                    <h1 className="content-title">Page not found</h1>
                    <p className="content-intro">There is no page at this address. It may have moved: search for it, or start from one of the lists.</p>
                    <div className="hero-actions">
                        <OpenSearch />
                        <Link href="/docs/cheatsheets" className="btn-secondary">Cheatsheets</Link>
                        <Link href="/docs/documents" className="btn-secondary">Standards</Link>
                        <Link href="/docs/tools" className="btn-secondary">Tools</Link>
                    </div>
                </div>
            </section>
        </main>
    );
}
