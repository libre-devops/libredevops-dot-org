'use client';

import { useMemo, useState } from 'react';

import { CopyButton } from '@/components/tools/copy-button';
import { EmptyState, ToolActions } from '@/components/tools/tool-controls';
import { ToolArea, ToolCode, ToolInput, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { ToolTable } from '@/components/tools/tool-table';
import { useToolState } from '@/components/tools/use-tool-state';
import {
    AUDIENCE, azureCli, build, DEFAULTS, EMPTY, EXAMPLE_CURRENT, EXAMPLE_ERROR, explain, fieldsFrom, githubLookup, GITHUB_ISSUER, GITLAB_ISSUER,
    MODULES, notes, readLogin, SPEC, terraform, type Field, type Finding, type Settings,
} from '@/lib/federated-credential-builder';

const EXAMPLE = build(DEFAULTS).credential;

const PLATFORMS = [
    { value: 'github', label: 'GitHub Actions' },
    { value: 'azure-devops', label: 'Azure DevOps' },
    { value: 'gitlab', label: 'GitLab CI/CD' },
    { value: 'other', label: 'Other issuer' },
];
const IDENTITIES = [
    { value: 'managed-identity', label: 'User-assigned managed identity' },
    { value: 'app', label: 'App registration' },
];
const ENTITIES = [
    { value: 'environment', label: 'Environment' },
    { value: 'branch', label: 'Branch' },
    { value: 'tag', label: 'Tag' },
    { value: 'pull-request', label: 'Pull request' },
];
const FORMATS = [
    { value: 'ids', label: 'Names and ids (immutable)' },
    { value: 'names', label: 'Names only' },
];

const Findings = ({ items }: { items: Finding[] }) => items.map((f) => (
    <ToolNote key={f.title} kind={f.kind} title={f.title}>{f.text.map((t) => <p key={t}>{t}</p>)}</ToolNote>
));

export function FederatedCredentialBuilder() {
    const tool = useToolState(SPEC);
    const s: Settings = tool.state;
    // A pasted log stays here and never goes in a link. null until the reader changes the box.
    const [pasted, setPasted] = useState<string | null>(null);
    const [held, setHeld] = useState<string | null>(null);

    const { credential, missing, errors } = useMemo(() => build(s), [s]);
    const isExample = credential.subject === EXAMPLE.subject && credential.issuer === EXAMPLE.issuer;
    const text = pasted ?? (isExample ? EXAMPLE_ERROR : '');
    const current = held ?? (pasted === null && isExample ? EXAMPLE_CURRENT : '');
    const login = readLogin(text);
    const ready = missing.length === 0 && Object.keys(errors).length === 0;

    function paste(value: string) {
        const found = readLogin(value);
        setPasted(value);
        if (held === null) setHeld('');
        // A login that names no subject still replaces the example, so nobody copies the example's.
        tool.set({ ...(found.code && isExample ? EMPTY : {}), ...fieldsFrom(found) });
    }

    const bind = (field: Field) => ({ value: s[field], onChange: (value: string) => tool.set({ [field]: value }), error: errors[field] });
    const actions = {
        ...tool,
        changed: tool.changed || pasted !== null || held !== null,
        reset: () => { setPasted(null); setHeld(null); tool.reset(); },
    };

    const libre = MODULES[s.identity === 'app' ? 'app' : 'managed-identity'];
    const portal = [
        { label: 'Issuer', value: credential.issuer },
        { label: 'Subject identifier', value: credential.subject },
        { label: 'Name', value: credential.name },
        { label: 'Audience', value: credential.audience },
    ];

    return (
        <>
            <h2>Failed login</h2>
            <ToolArea label="Error or run log" rows={4} value={text} onChange={paste}
                onFocus={(e) => { if (pasted === null) e.currentTarget.select(); }}
                hint="The line with the AADSTS code, or what the azure/login step prints under Federated token details. It fills in the fields below." />
            <ToolInput label="Subject on the credential now" value={current} onChange={setHeld}
                hint="Optional. Compared with the subject in the error." />
            {text.trim() && <div className="tool-body" role="status"><Findings items={explain(login, current)} /></div>}

            <h2>Credential</h2>
            <div className="tool-grid">
                <ToolSelect label="Pipeline" options={PLATFORMS} {...bind('platform')} />
                <ToolSelect label="Identity" options={IDENTITIES} {...bind('identity')} />
                {s.platform === 'github' && <>
                    <ToolSelect label="Subject format" options={FORMATS} {...bind('format')}
                        hint="GitHub sends the ids for a repository created, renamed or transferred after 15 July 2026, or opted in." />
                    <ToolSelect label="Entity type" options={ENTITIES} {...bind('entity')} />
                    <ToolInput label="Owner" {...bind('owner')} />
                    {s.format === 'ids' && <ToolInput label="Owner id" inputMode="numeric" {...bind('ownerId')} />}
                    <ToolInput label="Repository" {...bind('repo')} />
                    {s.format === 'ids' && <ToolInput label="Repository id" inputMode="numeric" {...bind('repoId')} />}
                    {s.entity !== 'pull-request' && <ToolInput label={`${ENTITIES.find((e) => e.value === s.entity)?.label ?? 'Entity'} name`} {...bind('value')} />}
                    <ToolInput label="Issuer" placeholder={GITHUB_ISSUER} {...bind('githubIssuer')} />
                </>}
                {s.platform === 'gitlab' && <>
                    <ToolInput label="Project path" {...bind('project')} />
                    <ToolSelect label="Ref type" options={ENTITIES.slice(1, 3)} {...bind('refType')} />
                    <ToolInput label={s.refType === 'tag' ? 'Tag name' : 'Branch name'} {...bind('ref')} />
                    <ToolInput label="Issuer" placeholder={GITLAB_ISSUER} hint="The address of your GitLab instance." {...bind('gitlabIssuer')} />
                </>}
                {(s.platform === 'azure-devops' || s.platform === 'other') && <>
                    <ToolInput label="Issuer" placeholder="https://" {...bind('issuer')}
                        hint={s.platform === 'azure-devops' ? 'Copy it from the service connection.' : 'The iss claim in the token.'} />
                    <ToolInput label="Subject identifier" {...bind('subject')}
                        hint={s.platform === 'azure-devops' ? 'Copy it from the service connection. Azure DevOps makes it.' : 'The sub claim in the token. For Kubernetes: system:serviceaccount:<namespace>:<service account>.'} />
                </>}
                <ToolInput label="Audience" placeholder={AUDIENCE} {...bind('audience')} />
            </div>

            {s.platform === 'github' && (
                <ToolCode title="Find the ids and the subject format" what="the GitHub CLI commands" code={githubLookup(s.owner, s.repo, s.githubIssuer)} />
            )}
            {ready ? (
                <>
                    <Findings items={notes(s, credential)} />
                    <ToolCode title="Terraform" what="the Terraform" code={terraform(s.identity, credential)} />
                    <p className="tool-hint">
                        The <a href={`https://registry.terraform.io/modules/libre-devops/${libre.name}/${libre.provider}/latest`}>{libre.name} module</a>{' '}
                        makes the {s.identity === 'app' ? 'application, its service principal' : 'identity'} and the credential. If you already call it, add the entry to <code>federated_credentials</code>.
                    </p>
                    <ToolCode title="Azure CLI (Bash)" what="the Azure CLI command" code={azureCli(s.identity, credential)} />
                    <ToolTable
                        caption="Values for the Add credential page in the portal"
                        rows={portal}
                        rowId={(r) => `portal-${r.label.toLowerCase().replace(' ', '-')}`}
                        columns={[
                            { key: 'label', header: 'Portal field', width: '11rem', cell: (r) => r.label },
                            { key: 'value', header: 'Value', cell: (r) => <code>{r.value}</code> },
                            { key: 'copy', header: 'Copy', width: '5rem', cell: (r) => <CopyButton compact text={r.value} what={`the ${r.label.toLowerCase()}`} /> },
                        ]}
                    />
                    <p className="tool-hint">
                        {s.identity === 'app' ? 'App registration > Certificates & secrets > Federated credentials' : 'Managed identity > Settings > Federated credentials'}{' > Add credential, with the scenario Other issuer and the type Explicit subject identifier.'}
                    </p>
                </>
            ) : (
                <EmptyState>{missing.length ? `Enter the ${new Intl.ListFormat('en-GB').format(missing)} to get the credential.` : 'Correct the marked fields to get the credential.'}</EmptyState>
            )}
            <ToolActions tool={actions} />
        </>
    );
}
