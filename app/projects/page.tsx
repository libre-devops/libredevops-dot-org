import { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';

import { BrandIcon } from '@/components/brand-icon';
import { BadgePill } from '@/components/catalog-card';
import { InstallCommand } from '@/components/install-command';
import { ScrollNav } from '@/components/scroll-nav';
import { StandardsBand } from '@/components/standards-band';
import { PROJECTS } from '@/lib/catalog';

export const metadata: Metadata = {
    title: 'Projects',
    description:
        'Open source from Libre DevOps: the ldo CLI, a PowerShell module, Terraform modules and policies, Copilot agents and My SOC Shift.',
};

function isExternal(href: string) {
    return href.startsWith('http');
}

export default function ProjectsPage() {
    return (
        <main id="main-content">
            <section className="content-section">
                <div className="content-container content-container--wide">
                    <h1 className="content-title">Projects</h1>
                    <p className="content-intro">
                        Tools, modules and policies, all open source on GitHub.
                    </p>

                    <div className="project-tiles">
                        {PROJECTS.map((project) => (
                            <article key={project.title} className="project-tile">
                                <div className="project-tile-head">
                                    <span className="catalog-card-icon">
                                        <BrandIcon name={project.icon} size={26} />
                                    </span>
                                    <h2 className="project-tile-title">{project.title}</h2>
                                    {project.badge && <BadgePill badge={project.badge} />}
                                    <span className="project-tile-lang">{project.language}</span>
                                </div>

                                <p className="project-tile-desc">{project.description}</p>

                                {project.install && (
                                    <InstallCommand command={project.install} title={project.title} />
                                )}

                                <div className="project-tile-links">
                                    <a
                                        href={project.repo}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="project-card-link"
                                        aria-label={`${project.title} on GitHub`}
                                    >
                                        GitHub
                                        <ArrowUpRight size={13} aria-hidden="true" />
                                    </a>
                                    {project.links.map((link) =>
                                        isExternal(link.href) ? (
                                            <a
                                                key={link.href}
                                                href={link.href}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="project-card-link project-card-link--docs"
                                            >
                                                {link.label}
                                                <ArrowUpRight size={13} aria-hidden="true" />
                                            </a>
                                        ) : (
                                            <Link
                                                key={link.href}
                                                href={link.href}
                                                className="project-card-link project-card-link--docs"
                                            >
                                                {link.label}
                                            </Link>
                                        ),
                                    )}
                                </div>
                            </article>
                        ))}
                    </div>

                    <h2 className="content-heading content-heading--section">Standards</h2>
                    <StandardsBand />
                </div>
            </section>
            <ScrollNav />
        </main>
    );
}
