import type { Metadata } from 'next';
import Link from 'next/link';

import { HeroLogo } from '@/components/hero-logo';
import { Terminal } from '@/components/terminal';
import { StandardsBand } from '@/components/standards-band';
import { RotatingTitle } from '@/components/rotating-title';
import { RecentUpdates, SectionTiles } from '@/components/site-sections';
import { siteConfig } from '@/lib/site';

export const metadata: Metadata = {
    description: siteConfig.description,
    alternates: { types: { 'application/atom+xml': [{ url: '/feed.xml', title: 'Libre DevOps updates' }] } },
};

export default function HomePage() {
    return (
        <main id="main-content">
            <section className="hero">
                <div className="hero-content hero-grid">
                    <div className="hero-copy">
                        <div className="hero-logo">
                            <HeroLogo />
                        </div>
                        <RotatingTitle />
                        <p className="hero-subtitle">{siteConfig.description}</p>
                        <div className="hero-actions">
                            <Link href="/docs/cheatsheets" className="btn-primary">Browse cheatsheets</Link>
                            <Link href="/docs/documents" className="btn-secondary">Read the standards</Link>
                        </div>
                    </div>
                    <div className="hero-visual">
                        <Terminal />
                    </div>
                </div>
            </section>
            <section className="home-sections">
                <div className="home-sections-inner">
                    <SectionTiles />
                    <StandardsBand />
                    <RecentUpdates />
                </div>
            </section>
        </main>
    );
}
