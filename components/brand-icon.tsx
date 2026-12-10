import Image from 'next/image';
import { Bot, Cloud, Database, Newspaper, SquareTerminal, type LucideIcon } from 'lucide-react';

// Brand logos are self-hosted under public/assets/icons (devicon v2.18.0, MIT -
// see LICENSE-devicon.txt there) so a CDN change can't break the cards. Logos
// that are dark on transparent get `invert` so they stay visible in dark mode.
const FILE_ICONS = {
    ansible: { src: '/assets/icons/ansible-original.svg', invert: true },
    azure: { src: '/assets/icons/azure-original.svg' },
    azuredevops: { src: '/assets/icons/azuredevops-original.svg' },
    bash: { src: '/assets/icons/bash-original.svg', invert: true },
    bicep: { src: '/assets/bicep-logo.svg' },
    copilot: { src: '/assets/icons/githubcopilot-original.svg', invert: true },
    defender: { src: '/assets/defender-logo.svg' },
    docker: { src: '/assets/icons/docker-original.svg' },
    dotnet: { src: '/assets/icons/dotnetcore-original.svg' },
    git: { src: '/assets/icons/git-original.svg' },
    github: { src: '/assets/icons/github-original.svg', invert: true },
    githubactions: { src: '/assets/icons/githubactions-original.svg' },
    gitlab: { src: '/assets/icons/gitlab-original.svg' },
    go: { src: '/assets/icons/go-original.svg' },
    kali: { src: '/assets/icons/kalilinux-original.svg' },
    ldo: { src: '/assets/libre-devops-favicon.png', invert: true },
    linux: { src: '/assets/icons/linux-original.svg' },
    nginx: { src: '/assets/icons/nginx-original.svg' },
    otel: { src: '/assets/icons/opentelemetry-original.svg' },
    powershell: { src: '/assets/icons/powershell-original.svg' },
    python: { src: '/assets/icons/python-original.svg' },
    terraform: { src: '/assets/icons/terraform-original.svg' },
    typescript: { src: '/assets/icons/typescript-original.svg' },
    vscode: { src: '/assets/icons/vscode-original.svg' },
    windows: { src: '/assets/icons/windows11-original.svg' },
} satisfies Record<string, { src: string; invert?: boolean }>;

// Generic glyphs where there is no usable logo (devicon dropped the AWS marks).
const GLYPH_ICONS = {
    ai: { Icon: Bot, color: 'var(--brand-accent)' },
    aws: { Icon: Cloud, color: '#ff9900' },
    kql: { Icon: Database, color: '#0078d4' },
    news: { Icon: Newspaper, color: 'var(--brand-accent)' },
    terminal: { Icon: SquareTerminal, color: 'var(--brand-accent)' },
} satisfies Record<string, { Icon: LucideIcon; color: string }>;

export type IconName = keyof typeof FILE_ICONS | keyof typeof GLYPH_ICONS;

export function BrandIcon({ name, size = 28 }: { name: IconName; size?: number }) {
    if (name in GLYPH_ICONS) {
        const { Icon, color } = GLYPH_ICONS[name as keyof typeof GLYPH_ICONS];
        return <Icon size={size} color={color} strokeWidth={1.75} aria-hidden="true" className="brand-icon" />;
    }
    const file: { src: string; invert?: boolean } = FILE_ICONS[name as keyof typeof FILE_ICONS];
    return (
        <Image
            src={file.src}
            alt=""
            aria-hidden="true"
            width={size}
            height={size}
            className={file.invert ? 'brand-icon brand-icon--invert' : 'brand-icon'}
        />
    );
}
