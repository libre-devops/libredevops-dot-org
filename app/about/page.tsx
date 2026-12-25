import { Metadata } from 'next';
import Image from 'next/image';

import { SectionTiles } from '@/components/site-sections';

export const metadata: Metadata = {
    title: 'About',
    description: 'Who is behind Libre DevOps, the licence, and how to report a mistake.',
};

interface Contributor {
    login: string;
    type?: string;
    avatar_url: string;
    html_url: string;
    contributions: number;
}

function isSafeGitHubUrl(url: string): boolean {
    try {
        const { hostname } = new URL(url);
        return hostname === 'avatars.githubusercontent.com' || hostname === 'github.com';
    } catch {
        return false;
    }
}

async function getContributors(): Promise<Contributor[]> {
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);

        const res = await fetch(
            'https://api.github.com/repos/libre-devops/libredevops-dot-org/contributors',
            {
                headers: { Accept: 'application/vnd.github+json' },
                next: { revalidate: 86400 },
                signal: controller.signal,
            }
        );
        clearTimeout(timeout);

        if (!res.ok) return [];

        const data: Contributor[] = await res.json();
        return data.filter(
            (c) =>
                typeof c.login === 'string' &&
                typeof c.contributions === 'number' &&
                // Leave out automation accounts such as dependabot[bot].
                c.type !== 'Bot' &&
                !c.login.endsWith('[bot]') &&
                isSafeGitHubUrl(c.avatar_url) &&
                isSafeGitHubUrl(c.html_url)
        );
    } catch {
        return [];
    }
}

export default async function AboutPage() {
    const contributors = await getContributors();

    return (
        <main id="main-content">
            <section className="content-section">
                <div className="content-container">
                    <h1 className="content-title">About</h1>

                    <div className="content-body">
                        <p>
                            I&apos;m{' '}
                            <a
                                href="https://www.craigthacker.dev"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="content-link"
                            >
                                Craig Thacker
                            </a>
                            , and Libre DevOps is where I publish my work on cloud infrastructure, DevOps and
                            security: Terraform modules, Azure platform patterns, CI/CD automation, Defender
                            XDR and Sentinel engineering, and tools for AI and security.
                        </p>

                        <p>
                            Everything I write here is free and open source under the MIT licence, this site
                            included, and it is all on{' '}
                            <a
                                href="https://github.com/libre-devops"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="content-link"
                            >
                                GitHub
                            </a>
                            . Fork it, copy and paste it, tweak it, completely up to you.
                        </p>

                        <p>
                            If something is wrong, out of date or missing, raise a pull request or an issue.
                            That is the quickest way to get it fixed.
                        </p>

                        <h2 className="content-heading">What is here</h2>
                    </div>

                    <SectionTiles />

                    <div className="content-body">
                        <h2 className="content-heading">Stack</h2>

                        <p>
                            The site is built with Next.js and Nextra, searched with Pagefind, and
                            deployed to GitHub Pages by GitHub Actions on every push to main. The source is{' '}
                            <a
                                href="https://github.com/libre-devops/libredevops-dot-org"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="content-link"
                            >
                                libre-devops/libredevops-dot-org
                            </a>
                            .
                        </p>
                    </div>

                    {contributors.length > 0 && (
                        <div className="contributors-section">
                            <h2 className="content-heading">Contributors</h2>
                            <p className="contributors-note">
                                Everyone who has committed to this repository (automation accounts left out).
                            </p>
                            <div className="contributors-grid">
                                {contributors.map((c) => (
                                    <a
                                        key={c.login}
                                        href={c.html_url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="contributor-card"
                                        title={`${c.login} - ${c.contributions} commit${c.contributions !== 1 ? 's' : ''}`}
                                    >
                                        <Image
                                            src={c.avatar_url}
                                            alt={c.login}
                                            width={48}
                                            height={48}
                                            className="contributor-avatar"
                                            unoptimized
                                        />
                                        <span className="contributor-login">{c.login}</span>
                                        <span className="contributor-commits">
                                            {c.contributions} commit{c.contributions !== 1 ? 's' : ''}
                                        </span>
                                    </a>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </section>
        </main>
    );
}
