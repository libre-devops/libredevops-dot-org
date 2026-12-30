import Link from 'next/link';

import { siteConfig } from '@/lib/site';

const LINKS = [
    { href: '/docs/cheatsheets', label: 'Cheatsheets' },
    { href: '/docs/documents', label: 'Standards' },
    { href: '/docs/tools', label: 'Tools' },
    { href: '/docs/terraform-modules', label: 'Terraform modules' },
    { href: '/projects', label: 'Projects' },
    { href: '/wallpapers', label: 'Wallpapers' },
    { href: '/about', label: 'About' },
];

export function SiteFooter() {
    return (
        <footer className="site-footer">
            <div className="site-footer-inner">
                <p>
                    Libre DevOps. Content and code under the{' '}
                    <a href={`${siteConfig.repo}/blob/main/LICENSE`}>MIT licence</a>.
                </p>
                <nav aria-label="Footer">
                    {LINKS.map((l) => (
                        <Link key={l.href} href={l.href} prefetch={false}>{l.label}</Link>
                    ))}
                    <a href={siteConfig.securityNews}>Security news</a>
                    <a href={siteConfig.repo}>Source</a>
                </nav>
            </div>
        </footer>
    );
}
