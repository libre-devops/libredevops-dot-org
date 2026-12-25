import Image from 'next/image';
import Link from 'next/link';

import { MoreMenu } from './more-menu';
import { SiteSearch } from './site-search';
import { iconMap } from './social-links';
import { ThemeToggle } from './theme-toggle';
import { siteConfig } from '@/lib/site';

export function Navbar() {
    return (
        <header className="site-header">
            <nav className="site-nav" aria-label="Site">
                <Link href="/" className="nav-logo" aria-label="Libre DevOps home">
                    <Image
                        src="/assets/libre-devops-white.png"
                        alt=""
                        width={36}
                        height={36}
                        priority
                    />
                    <span className="nav-logo-text">Libre DevOps</span>
                </Link>

                <div className="nav-right">
                    <div className="nav-scroll">
                        <Link href="/docs" className="nav-link">Docs</Link>
                        <Link href="/docs/tools" className="nav-link">Tools</Link>
                        <Link href="/projects" className="nav-link">Projects</Link>
                        <Link href="/about" className="nav-link nav-link--wide">About</Link>
                        <a
                            href={siteConfig.github}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="GitHub"
                            className="social-link nav-github"
                        >
                            {iconMap.github}
                        </a>
                        <SiteSearch />
                        <MoreMenu />
                        <ThemeToggle />
                    </div>
                </div>
            </nav>
        </header>
    );
}
