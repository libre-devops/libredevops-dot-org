import type { Metadata } from 'next';
import Image from 'next/image';
import { ArrowUpRight } from 'lucide-react';

import { CodeBlock } from '@/components/code-block';

import styles from './page.module.css';

const STORE = 'https://apps.microsoft.com/detail/9MWN4SMS4LLQ';
const REPO = 'https://github.com/libre-devops/my-soc-shift';
const FILES = `${REPO}/blob/main`;
const PICTURES = '/assets/my-soc-shift';

const DESCRIPTION =
    "A free Windows app that runs a security team's daily checks as runbooks: PIM, Defender XDR incidents and hunts, devices, Conditional Access and Jira. A proof of concept, MIT licensed.";

export const metadata: Metadata = {
    title: 'My SOC Shift',
    description: DESCRIPTION,
    alternates: { canonical: '/my-soc-shift/' },
    openGraph: {
        type: 'website',
        siteName: 'Libre DevOps',
        locale: 'en_GB',
        url: '/my-soc-shift/',
        images: [{ url: `${PICTURES}/social-card.png`, width: 1200, height: 630, alt: 'My SOC Shift after a run of its Windows 11 daily checks' }],
    },
    twitter: { card: 'summary_large_image' },
};

const STRUCTURED_DATA = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'My SOC Shift',
    description: DESCRIPTION,
    applicationCategory: 'SecurityApplication',
    operatingSystem: 'Windows 10, Windows 11',
    url: 'https://libredevops.org/my-soc-shift/',
    downloadUrl: STORE,
    license: 'https://opensource.org/license/mit',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
    publisher: { '@id': 'https://libredevops.org/#organization' },
};

interface AppPage {
    name: string;
    what: string;
}

const PAGES: { group: string; pages: AppPage[] }[] = [
    {
        group: 'Daily checks',
        pages: [
            { name: 'Runbooks', what: "The team's checks as a diagram of steps, run with one button, or on a schedule while the app is open. Preview sends nothing." },
            { name: 'My runbooks', what: 'Drag steps into a runbook of your own and try each step before you save it.' },
            { name: 'Jira', what: 'Search issues, change several at once, and have a runbook write its results on one.' },
            { name: 'Diagnostics', what: 'Every request the app sent, how long it took and what came back. Any of them copies as a curl command.' },
        ],
    },
    {
        group: 'Identity',
        pages: [
            { name: 'PIM', what: 'Your roles in Azure, Entra and groups. Activate or deactivate several at once.' },
            { name: 'Approvals', what: 'The PIM requests waiting on you: who asked, for what, and approve or deny.' },
            { name: 'Users', what: 'An account, its groups, its directory roles and its recent sign-ins.' },
            { name: 'Conditional Access', what: 'Every policy in full, with those changed in the last week marked.' },
            { name: 'Expiry', what: 'App secrets, certificates and Key Vault items, soonest to end first.' },
        ],
    },
    {
        group: 'Defender XDR',
        pages: [
            { name: 'Incidents', what: "The queue, Sentinel's included, most severe first. Take, resolve, classify, tag or comment on several at once." },
            { name: 'Cases', what: 'Each case against its service levels, with its tasks, comments and audit log.' },
            { name: 'Alerts', what: 'What Defender for Endpoint raised in the last day, week or month.' },
            { name: 'Hunting', what: 'A KQL editor that checks the query as you type, then runs it in advanced hunting or a Log Analytics workspace.' },
            { name: 'Pivot', what: 'Where an IP address, file hash or user was seen, in every table with a column for it.' },
            { name: 'Detections', what: 'Custom detection rules, with those Defender turned off marked, and each one as YAML for Terraform.' },
            { name: 'Indicators', what: 'Custom indicators in Defender for Endpoint, with those expired or about to expire marked.' },
        ],
    },
    {
        group: 'Devices',
        pages: [
            { name: 'Devices', what: 'One name, a pasted list, or everything not seen for 7, 30 or 90 days, across Defender, Entra and Intune.' },
            { name: 'Device checks', what: 'A list of devices against what you expect of them: onboarded, active, tagged, compliant, antivirus up to date.' },
            { name: 'Timeline', what: "One device's processes, network, files, logons and alerts, newest first." },
            { name: 'Client analyzer', what: 'MDE Client Analyzer zips from Windows, Linux or macOS, read on your computer, errors first.' },
        ],
    },
];

const GALLERY = [
    { file: 'incidents', alt: 'The incident queue: six open incidents, the most severe first, and the first one opened beside the list', caption: 'The incident queue, with one incident opened beside it.' },
    { file: 'incident-changes', alt: 'A dialog listing four changes to two incidents, with a button that applies them', caption: 'Changing two incidents. The changes are listed before anything is sent.' },
    { file: 'hunting', alt: 'The hunting page: a six-line KQL query on device logons and its four rows of results', caption: 'A hunt, checked as it is typed, and its results.' },
    { file: 'runbook-builder', alt: 'The runbook builder: five steps drawn as a flow, one of them opened, and the steps that can be added on the right', caption: 'Building a runbook out of steps.' },
    { file: 'device-checks', alt: 'Device checks: five devices down the side and six checks across the top, one device passing all of them', caption: 'Five devices checked against Entra, Defender and Intune.' },
    { file: 'pim', alt: 'The PIM page: eligible and active roles grouped into Azure, Entra and groups, each with an Activate or Deactivate button', caption: 'PIM roles for Azure, Entra and groups in one list.' },
];

function Out({ href, children }: { href: string; children: React.ReactNode }) {
    return (
        <a href={href} target="_blank" rel="noopener noreferrer" className={styles.link}>
            {children}
        </a>
    );
}

export default function MySocShiftPage() {
    return (
        <main id="main-content">
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }} />
            <article className="content-section" data-pagefind-body>
                <div className={`content-container content-container--wide ${styles.page}`}>
                    <header className={styles.head}>
                        <p className={styles.badge}>
                            <span className="catalog-badge catalog-badge--experimental">Proof of concept</span>
                        </p>
                        <h1 className="content-title">My SOC Shift</h1>
                        <p className={styles.lead}>
                            A Windows app that runs a security team&apos;s daily checks as runbooks, in one window: sign in,
                            activate a role in PIM, run the hunts, look at the incidents and write it up in Jira.
                        </p>
                        <p className={styles.plain}>
                            This is a small proof of concept that got finished. It is free and MIT licensed, and there is
                            nothing to buy. Use it, fork it, or copy the bits you like.
                        </p>
                        <div className={styles.actions}>
                            <a href={STORE} target="_blank" rel="noopener noreferrer" className={`btn-primary ${styles.button}`}>
                                Get it from the Microsoft Store
                                <ArrowUpRight size={15} aria-hidden="true" />
                            </a>
                            <a href={REPO} target="_blank" rel="noopener noreferrer" className={`btn-secondary ${styles.button}`}>
                                Source on GitHub
                                <ArrowUpRight size={15} aria-hidden="true" />
                            </a>
                        </div>
                    </header>

                    <figure className={styles.figure}>
                        <a href={`${PICTURES}/runbook.webp`} className={styles.picture}>
                            <Image
                                src={`${PICTURES}/runbook.webp`}
                                alt="A runbook after a run: sign in, activate a role, four checks side by side, then a comment on a Jira issue"
                                width={1280}
                                height={800}
                                priority
                            />
                        </a>
                        <figcaption>
                            A runbook after a run. Each step opens to show what it sent and what came back. A step that fails
                            stops only the steps that need it, and a second run does only what did not finish.
                        </figcaption>
                    </figure>

                    <section aria-labelledby="demo">
                        <h2 id="demo" className={styles.heading}>Try it without a tenant</h2>
                        <p>
                            The first time you start it, before there is a settings file, choose <strong>Open the demo</strong> on
                            the welcome page. It opens a second window on a made-up tenant called Contoso, and no requests are
                            sent. From the zip, <code>LibreDevOps.Ldo.Desktop.exe --demo</code> opens it at any time. Every picture
                            on this page comes from the demo.
                        </p>
                    </section>

                    <section aria-labelledby="pages">
                        <h2 id="pages" className={styles.heading}>What it does</h2>
                        <div className={styles.groups}>
                            {PAGES.map(({ group, pages }) => (
                                <section key={group} className={styles.group}>
                                    <h3>{group}</h3>
                                    <dl>
                                        {pages.map((p) => (
                                            <div key={p.name}>
                                                <dt>{p.name}</dt>
                                                <dd>{p.what}</dd>
                                            </div>
                                        ))}
                                    </dl>
                                </section>
                            ))}
                        </div>
                        <div className={styles.gallery}>
                            {GALLERY.map((g) => (
                                <figure key={g.file} className={styles.figure}>
                                    <a href={`${PICTURES}/${g.file}.webp`} className={styles.picture}>
                                        <Image src={`${PICTURES}/${g.file}.webp`} alt={g.alt} width={1280} height={800} />
                                    </a>
                                    <figcaption>{g.caption}</figcaption>
                                </figure>
                            ))}
                        </div>
                    </section>

                    <section aria-labelledby="changes">
                        <h2 id="changes" className={styles.heading}>What it changes, and what it sends</h2>
                        <ul>
                            <li>It signs in as you, and can do only what you can.</li>
                            <li>
                                It reads unless you ask it to change something. Then it reads what is there, lists the changes,
                                and sends each one once when you confirm. In a runbook, pressing Run is the go-ahead.
                            </li>
                            <li>
                                Nothing comes to Libre DevOps. The app has no server behind it, no analytics and no tracking. The{' '}
                                <Out href={`${FILES}/PRIVACY.md`}>privacy page</Out> says what it reads and what stays on your computer.
                            </li>
                            <li>Tokens are never shown or logged, and a Jira token is kept in Windows Credential Manager.</li>
                        </ul>
                    </section>

                    <section aria-labelledby="install">
                        <h2 id="install" className={styles.heading}>Install</h2>
                        <p>It needs Windows 10 version 1809 or later, on x64.</p>
                        <ul>
                            <li>
                                <strong>From the <Out href={STORE}>Microsoft Store</Out>.</strong> The Store keeps it up to date, and
                                the package brings its own .NET runtime.
                            </li>
                            <li>
                                <strong>From <Out href={`${REPO}/releases`}>GitHub Releases</Out>.</strong> Unzip it and run{' '}
                                <code>LibreDevOps.Ldo.Desktop.exe</code>. It needs the{' '}
                                <Out href="https://dotnet.microsoft.com/download/dotnet/10.0">.NET 10 Desktop Runtime</Out>. The
                                zip is not code-signed, so SmartScreen may warn the first time.
                            </li>
                        </ul>
                        <p>To check that GitHub Actions built the zip you have, put its version in this:</p>
                        <div className={styles.command}>
                            <CodeBlock data-language="powershell" tabIndex={0}>
                                <code>gh attestation verify my-soc-shift-1.0.2-win-x64.zip --repo libre-devops/my-soc-shift</code>
                            </CodeBlock>
                        </div>
                    </section>

                    <section aria-labelledby="tenant">
                        <h2 id="tenant" className={styles.heading}>On your own tenant</h2>
                        <p>
                            The welcome page asks for a tenant ID and how to sign in, then writes the settings file. No secret goes
                            in it. The built-in Setup check changes nothing and says what is missing.
                        </p>
                        <ul>
                            <li>
                                <strong>Azure CLI sign-in</strong> is the quick way in. It covers devices, alerts, indicators, users,
                                expiry, Key Vault, Defender for Cloud, Log Analytics queries and PIM for Azure roles.
                            </li>
                            <li>
                                <strong>Browser sign-in with your own app registration</strong> is needed for incidents, cases,
                                detections, hunting in Defender XDR (with pivot and timeline), Conditional Access, Intune, and PIM
                                for Entra roles and groups. The repository has{' '}
                                <Out href={`${REPO}/tree/main/deploy/app-registration`}>Terraform that makes one</Out>, with no secret.
                            </li>
                        </ul>
                        <p>
                            <Out href={`${FILES}/docs/profiles.md`}>Profiles</Out> lists every permission and what uses it.
                        </p>
                    </section>

                    <section aria-labelledby="limits">
                        <h2 id="limits" className={styles.heading}>Before you rely on it</h2>
                        <ul>
                            <li>
                                Its tests run against the made-up tenant, and it has been run on a real one with Microsoft 365 E5.
                                Try it on a test tenant first.
                            </li>
                            <li>
                                There is no support desk. If something is wrong,{' '}
                                <Out href={`${REPO}/issues`}>raise an issue</Out> or send a pull request.
                            </li>
                            <li>
                                It is Windows only. <Out href="https://github.com/libre-devops/ldo-cli">ldo</Out> (Python),{' '}
                                <Out href="https://github.com/libre-devops/ldo-go-cli">ldo-go</Out> (one binary) and{' '}
                                <Out href="https://github.com/libre-devops/powershell-helpers">LibreDevOpsHelpers</Out> (PowerShell)
                                do much of the same work from a terminal.
                            </li>
                        </ul>
                    </section>

                    <footer className={styles.foot}>
                        <p>
                            <Out href={`${REPO}#docs`}>Documentation</Out>
                            <Out href={`${REPO}/releases`}>Releases</Out>
                            <Out href={`${FILES}/LICENSE`}>MIT licence</Out>
                            <Out href={`${FILES}/THIRD-PARTY-NOTICES.md`}>Third-party notices</Out>
                            <Out href={`${FILES}/PRIVACY.md`}>Privacy</Out>
                        </p>
                        <p>
                            Microsoft, Azure, Defender and Entra are trademarks of the Microsoft group of companies, and Jira is a
                            trademark of Atlassian. My SOC Shift is not made or endorsed by either.
                        </p>
                    </footer>
                </div>
            </article>
        </main>
    );
}
