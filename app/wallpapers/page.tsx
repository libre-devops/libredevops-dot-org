import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { Metadata } from 'next';

import { WallpaperMaker } from '@/components/wallpaper-maker';
import { siteConfig } from '@/lib/site';
import type { Catalogue } from '@/lib/wallpapers';

import styles from './page.module.css';

const ART = '/assets/wallpapers';

const DESCRIPTION =
    'Wallpapers of the Libre DevOps unicorn. Pick a design, a background, a set of colours and a screen, then download a PNG at that exact size.';

export const metadata: Metadata = {
    title: 'Wallpaper maker',
    description: DESCRIPTION,
    alternates: { canonical: '/wallpapers/' },
    openGraph: {
        type: 'website',
        siteName: 'Libre DevOps',
        locale: 'en_GB',
        url: '/wallpapers/',
        images: [{ url: `${ART}/social-card.png`, width: 1200, height: 630, alt: 'The Libre DevOps unicorn on a hill over a lake, in front of a low sun' }],
    },
    twitter: { card: 'summary_large_image' },
};

/** The totals come from the catalogue the maker loads, read here as the page is built. */
function counts() {
    const catalogue = JSON.parse(readFileSync(path.join(process.cwd(), 'public', ART, 'catalogue.json'), 'utf8')) as Catalogue;
    const [designs, grounds, manes] = [catalogue.designs.length, catalogue.grounds.length, catalogue.manes.length];
    return { designs, grounds, manes, wallpapers: (designs * grounds * manes).toLocaleString('en-GB') };
}

export default function WallpapersPage() {
    const { designs, grounds, manes, wallpapers } = counts();
    return (
        <main id="main-content">
            <article className="content-section" data-pagefind-body>
                <div className={`content-container ${styles.page}`}>
                    <header className={styles.head}>
                        <h1 className="content-title">Wallpaper maker</h1>
                        <p className={styles.lead}>
                            {designs} designs, {grounds} backgrounds and {manes} sets of colours: {wallpapers} wallpapers, at any size.
                        </p>
                        <p>
                            This one is just a bit of fun. Each wallpaper is drawn in your browser at the size you ask for. The{' '}
                            <a href={`${siteConfig.repo}/tree/main/wallpapers`} target="_blank" rel="noopener noreferrer" className={styles.link}>
                                Python that draws the art
                            </a>{' '}
                            is in the repository.
                        </p>
                    </header>
                    <div data-pagefind-ignore>
                        <WallpaperMaker />
                    </div>
                </div>
            </article>
        </main>
    );
}
