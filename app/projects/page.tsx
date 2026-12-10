import { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';

import { BrandIcon } from '@/components/brand-icon';
import { BadgePill } from '@/components/catalog-card';
import { ScrollNav } from '@/components/scroll-nav';
import { StandardsBand } from '@/components/standards-band';
import { PROJECTS } from '@/lib/catalog';

export const metadata: Metadata = {
    title: 'Projects',
    description:
        'Open-source software from Libre DevOps: the ldo CLI, the LibreDevOpsHelpers PowerShell module, Terraform modules for Azure, the Azure naming convention policy, Copilot agents and more.',
};

function isExternal(href: string) {
    return href.startsWith('http');
}

export default function ProjectsPage() {
    return (
        <main>
            <section className="content-section">
                <div className="content-container content-container--wide">
                    <h1 className="content-title">Projects</h1>
                    <p className="content-intro">
                        Open-source tools, modules and automation, all on GitHub and built for real
                        platform and security work. The standards they follow are further down.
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
                                    <code className="project-tile-install">{project.install}</code>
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
                    <p className="content-intro content-intro--tight">
                        The written standards behind these projects live with the rest of the documentation.
                    </p>
                    <StandardsBand />
                </div>
            </section>
            <ScrollNav />
        </main>
    );
}
