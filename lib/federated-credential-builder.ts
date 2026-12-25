// Reads a failed OIDC login, and builds the federated credential that Microsoft Entra ID would accept.
// Entra compares issuer, subject and audience with the token character by character, so nothing here
// changes the case of a value or guesses one.
//
// Subject formats: GitHub https://docs.github.com/en/actions/reference/security/oidc
//                  GitLab https://docs.gitlab.com/ci/cloud_services/
//                  Azure DevOps https://learn.microsoft.com/en-us/azure/devops/pipelines/release/troubleshoot-workload-identity

export const GITHUB_ISSUER = 'https://token.actions.githubusercontent.com';
export const GITLAB_ISSUER = 'https://gitlab.com';
export const AUDIENCE = 'api://AzureADTokenExchange';

/** `entry: true` is something the reader typed. It stays out of the address. */
export const SPEC = {
    platform: { default: 'github' },
    identity: { default: 'managed-identity' },
    format: { default: 'ids' },
    entity: { default: 'environment' },
    refType: { default: 'branch' },
    owner: { default: 'octo-org', entry: true },
    ownerId: { default: '123456', entry: true },
    repo: { default: 'octo-repo', entry: true },
    repoId: { default: '456789', entry: true },
    value: { default: 'production', entry: true },
    githubIssuer: { default: GITHUB_ISSUER, entry: true },
    project: { default: 'my-group/my-project', entry: true },
    ref: { default: 'main', entry: true },
    gitlabIssuer: { default: GITLAB_ISSUER, entry: true },
    issuer: { default: '', entry: true },
    subject: { default: '', entry: true },
    audience: { default: AUDIENCE, entry: true },
};
export type Settings = Record<keyof typeof SPEC, string>;
export type Field = keyof Settings;

export const DEFAULTS = Object.fromEntries(Object.entries(SPEC).map(([k, v]) => [k, v.default])) as Settings;

/** The error the page opens with, and the credential it failed against. */
export const EXAMPLE_ERROR = "Error: AADSTS700213: No matching federated identity record found for presented assertion subject 'repo:octo-org@123456/octo-repo@456789:environment:production'.";
export const EXAMPLE_CURRENT = 'repo:octo-org/octo-repo:environment:production';

// Subjects

interface Subject { platform: 'github' | 'azure-devops' | 'gitlab' | 'kubernetes'; parts: Record<string, string> }

const ENTITY_NAMES: Record<string, string> = { environment: 'environment', branch: 'branch', tag: 'tag', 'pull-request': 'pull request' };

/** The parts of a subject in a format this file knows, or null. */
export function parseSubject(subject: string): Subject | null {
    const github = subject.match(/^repo:([^/:@]+)(?:@(\d+))?\/([^/:@]+)(?:@(\d+))?:(?:(pull_request)|environment:([^:]+)|ref:refs\/(heads|tags)\/([^:]+))$/);
    if (github) {
        const [, owner, ownerId = '', repo, repoId = '', pull, environment, refs, ref] = github;
        if (!ownerId !== !repoId) return null;
        const entity = pull ? 'pull-request' : environment ? 'environment' : refs === 'heads' ? 'branch' : 'tag';
        return { platform: 'github', parts: { owner, ownerId, repo, repoId, entity, value: (environment ?? ref ?? '').replaceAll('%3A', ':') } };
    }
    const gitlab = subject.match(/^project_path:([^:]+):ref_type:(branch|tag):ref:(.+)$/);
    if (gitlab) return { platform: 'gitlab', parts: { project: gitlab[1], refType: gitlab[2], ref: gitlab[3] } };
    const connection = subject.match(/^sc:\/\/([^/]+)\/([^/]+)\/(.+)$/);
    if (connection) return { platform: 'azure-devops', parts: { organisation: connection[1], devopsProject: connection[2], connection: connection[3] } };
    const entra = subject.match(/^(.+)\/sc\/([0-9a-f-]{36})\/([0-9a-f-]{36})$/i);
    if (entra) return { platform: 'azure-devops', parts: { prefix: entra[1], organisationId: entra[2], connectionId: entra[3] } };
    const kubernetes = subject.match(/^system:serviceaccount:([^:]+):([^:]+)$/);
    if (kubernetes) return { platform: 'kubernetes', parts: { namespace: kubernetes[1], serviceAccount: kubernetes[2] } };
    return null;
}

const PART_NAMES: Record<string, string> = {
    owner: 'Owner', ownerId: 'Owner id', repo: 'Repository', repoId: 'Repository id', value: 'Name', project: 'Project', refType: 'Ref type', ref: 'Ref',
    organisation: 'Organisation', devopsProject: 'Project', connection: 'Service connection', prefix: 'Prefix', organisationId: 'Organisation id',
    connectionId: 'Service connection id', namespace: 'Namespace', serviceAccount: 'Service account',
};

const sameLetters = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Why Entra does not match these two. [] when they are the same. */
export function compareSubjects(presented: string, credential: string): string[] {
    if (presented === credential) return [];
    if (presented === credential.trim()) return ['The credential has a space before or after the subject.'];

    const [run, held] = [parseSubject(presented), parseSubject(credential.trim())];
    if (run && held && run.platform === held.platform) {
        const [a, b] = [run.parts, held.parts];
        const out: string[] = [];
        const skip = new Set<string>();
        if (run.platform === 'github') {
            if (a.ownerId && !b.ownerId) out.push('The run sends the owner and repository ids, and the credential has only the names. GitHub adds the ids for a repository created, renamed or transferred after 15 July 2026, and for one that has opted in.');
            if (!a.ownerId && b.ownerId) out.push('The credential has the owner and repository ids, and the run sends only the names. Turn on immutable subject claims in the OIDC settings of the repository or organisation, or take the ids out of the credential.');
            if (!a.ownerId || !b.ownerId) { skip.add('ownerId'); skip.add('repoId'); }
            if (a.entity !== b.entity) {
                const why = a.entity === 'environment' ? ' A job with an environment sends the environment, whatever branch it runs on.'
                    : b.entity === 'environment' ? ' A job sends its environment only when it names one with "environment:".'
                        : a.entity === 'pull-request' ? ' A pull request sends "pull_request" in place of the branch.' : '';
                const kind = (p: Record<string, string>) => `${ENTITY_NAMES[p.entity]}${p.value && ` "${p.value}"`}`;
                out.push(`The run sends the ${kind(a)}, and the credential has the ${kind(b)}.${why}`);
                skip.add('value');
            }
            skip.add('entity');
        }
        if (Object.keys(a).join() === Object.keys(b).join()) {
            for (const key of Object.keys(a)) {
                if (skip.has(key) || a[key] === b[key]) continue;
                out.push(`${PART_NAMES[key]}: the run sends "${a[key]}", and the credential has "${b[key]}".${sameLetters(a[key], b[key]) ? ' Only upper and lower case differ, and the match is case-sensitive.' : ''}`);
            }
        } else {
            out.push('One subject is in the format of the Microsoft Entra issuer, and the other in the older format of the Azure DevOps issuer. Copy both the issuer and the subject from the service connection.');
        }
        if (out.length) return out;
    }
    if (run?.platform === 'github' && /:pull-request$/.test(credential.trim())) return ['GitHub writes "pull_request" with an underscore, and the credential has a hyphen.'];
    if (sameLetters(presented, credential.trim())) return ['Only upper and lower case differ, and the match is case-sensitive.'];
    let at = 0;
    while (at < presented.length && presented[at] === credential[at]) at++;
    const rest = (text: string) => (at < text.length ? `"${text.slice(at, at + 40)}${text.length > at + 40 ? '...' : ''}"` : 'nothing');
    return [`${at ? `They are the same for ${at} characters. Then the` : 'The'} run sends ${rest(presented)}, and the credential has ${rest(credential)}.`];
}

// The pasted error

export interface Login { code?: string; issuer?: string; subject?: string; audience?: string }

/** What a pasted error or run log says about the token. */
export function readLogin(text: string): Login {
    const lines = text.replaceAll('\\u0027', "'");
    // A terminal wraps a long message, and Terraform puts a bar in front of each line.
    const flat = lines.split('\n').map((l) => l.trim().replace(/^[\s│|]+/, '')).join(' ');
    const quoted = (what: string) => flat.match(new RegExp(`presented assertion ${what} '(.+?)'(?=[.\\s"]|$)`, 'i'))?.[1];
    const labelled = (what: string) =>
        (flat.match(new RegExp(`Assertion ${what}: *'(.+?)'(?=[.\\s"]|$)`, 'i'))
            ?? flat.match(new RegExp(`Assertion ${what}: *([^'\\s].*?)\\.?(?= +Assertion |[. ]+https?://|[. ]+Trace ID|\\s*$)`, 'i')))?.[1];
    // The azure/login action prints "issuer - ", "subject claim - " and "audience - ", one to a line.
    const logged = (what: string) => lines.match(new RegExp(`(?:^|\\s)${what} - (\\S.*?)\\s*$`, 'im'))?.[1];
    const alone = lines.split('\n').map((l) => l.trim().replace(/^['"]|['",]+$/g, '')).find((l) => parseSubject(l));
    const codes = [...flat.matchAll(/AADSTS(\d+)/g)].map((m) => m[1]);
    const login: Login = {
        code: codes.find((c) => CODES[c]) ?? codes[0],
        issuer: quoted('issuer') ?? labelled('Issuer') ?? logged('issuer'),
        subject: quoted('subject') ?? labelled('Subject') ?? logged('subject claim') ?? alone,
        audience: quoted('audience') ?? labelled('Audience') ?? logged('audience'),
    };
    return Object.fromEntries(Object.entries(login).filter(([, v]) => v)) as Login;
}

/** The old issuer of Azure DevOps service connections. */
const OLD_DEVOPS_HOST = 'app.vstoken.visualstudio.com';
const DEVOPS_HOSTS = ['vstoken.dev.azure.com', OLD_DEVOPS_HOST, 'login.microsoftonline.com'];

const hostOf = (issuer = '') => { try { return new URL(issuer).hostname; } catch { return ''; } };

function platformOf(issuer = '') {
    const host = hostOf(issuer);
    if (host === hostOf(GITHUB_ISSUER) || /^token\.actions\.[^/]+\.ghe\.com$/.test(host) || issuer.endsWith('/_services/token')) return 'github';
    if (DEVOPS_HOSTS.includes(host)) return 'azure-devops';
    return issuer === GITLAB_ISSUER ? 'gitlab' : 'other';
}

/** Clears the example. */
export const EMPTY: Partial<Settings> = { owner: '', ownerId: '', repo: '', repoId: '', value: '', project: '', ref: '', issuer: '', subject: '' };

/** The builder's fields for a pasted login, or null when it says nothing about the token. */
export function fieldsFrom({ issuer, subject, audience }: Login): Partial<Settings> | null {
    if (!subject && !issuer) return audience ? { audience } : null;
    return { ...EMPTY, ...tokenFields(issuer, subject), audience: audience ?? AUDIENCE };
}

function tokenFields(issuer?: string, subject?: string): Partial<Settings> {
    const parsed = subject ? parseSubject(subject) : null;
    if (parsed?.platform === 'github') {
        const { owner, ownerId, repo, repoId, entity, value } = parsed.parts;
        return { platform: 'github', format: ownerId && repoId ? 'ids' : 'names', owner, ownerId, repo, repoId, entity, value, githubIssuer: issuer ?? GITHUB_ISSUER };
    }
    if (parsed?.platform === 'gitlab') return { platform: 'gitlab', ...parsed.parts, gitlabIssuer: issuer ?? GITLAB_ISSUER };
    const platform = platformOf(issuer);
    if (!subject && platform === 'github') return { platform, githubIssuer: issuer };
    if (!subject && platform === 'gitlab') return { platform, gitlabIssuer: issuer };
    // A subject in no default format is used as it was sent, with GitHub's issuer when it is GitHub's.
    const known = issuer ?? (subject?.startsWith('repo:') ? GITHUB_ISSUER : '');
    return { platform: parsed?.platform === 'azure-devops' || platform === 'azure-devops' ? 'azure-devops' : 'other', issuer: known, subject: subject ?? '' };
}

export interface Finding { kind: 'good' | 'warn' | 'bad' | 'info'; title: string; text: string[] }

const CODES: Record<string, { title: string; text: string }> = {
    '70021': { title: 'No credential matches the token', text: 'The issuer, subject or audience differs. The same error can appear for a few minutes after a credential is added: wait, then run the job again.' },
    '700211': { title: 'No credential has this issuer', text: 'Compare the issuer on the credential with the one the run sent. They must be the same, character by character.' },
    '700212': { title: 'No credential has this audience', text: `Ask for ${AUDIENCE} in the pipeline, or change the audience on the credential to the one the run sent.` },
    '700213': { title: 'No credential has this subject', text: 'Add the credential below to the identity the pipeline signs in as.' },
    '7002138': { title: 'A credential matches except for upper and lower case', text: 'The match is case-sensitive. Replace the subject on the credential with the one below.' },
    '70025': { title: 'The identity has no federated credentials', text: 'Check that the client ID in the pipeline belongs to the identity you expect, then add the credential to it.' },
    '700016': { title: 'The application is not in this tenant', text: 'Check the client ID and the tenant ID in the pipeline. A federated credential does not fix this.' },
    '700223': { title: 'The tenant restricts workload identity federation', text: 'A new credential does not fix this. Ask the Entra administrators to allow it, or try a user-assigned managed identity: the restriction may cover app registrations only.' },
    '700238': { title: 'The tenant restricts workload identity federation', text: 'A new credential does not fix this. Ask the Entra administrators to allow federation for this issuer.' },
    '501661': { title: 'Entra could not reach the issuer', text: 'The OIDC endpoints of the issuer must be reachable from the internet. Check the firewall in front of it.' },
};

/** What a pasted login means. `current` is the subject on the credential now, when the reader has it. */
export function explain(login: Login, current: string): Finding[] {
    const out: Finding[] = [];
    const { code, subject, audience } = login;
    if (code) {
        const known = CODES[code];
        out.push(known
            ? { kind: 'bad', title: `${known.title} (AADSTS${code})`, text: [known.text] }
            : { kind: 'warn', title: `AADSTS${code} is not a federated credential error this tool knows`, text: ['Look the code up in the Microsoft Entra error codes.'] });
    } else if (!login.issuer && !subject) {
        return [{ kind: 'warn', title: 'No error code or subject found', text: ['Paste the line with the AADSTS code, or the "subject claim" line from the azure/login step.'] }];
    }
    if (code && !subject && /^7002(1|5|11|12|13|138)$/.test(code)) {
        out.push({ kind: 'info', title: 'The error does not give the subject', text: ['Fill in the fields below, or paste the "subject claim" line from the azure/login step.'] });
    }
    if (audience && audience !== AUDIENCE && code !== '700212') {
        out.push({ kind: 'warn', title: `The run asked for the audience ${audience}`, text: [`The usual value is ${AUDIENCE}. The credential below has the audience the run sent, because the two must be the same.`] });
    }
    if (hostOf(login.issuer) === OLD_DEVOPS_HOST) {
        out.push({ kind: 'warn', title: 'The service connection has an old issuer', text: ['Edit and save the service connection, then copy the issuer and subject it shows.'] });
    }
    if (subject && current.trim()) {
        const reasons = compareSubjects(subject, current);
        out.push(reasons.length
            ? { kind: 'warn', title: 'The two subjects differ', text: reasons }
            : { kind: 'good', title: 'The two subjects are the same', text: ['Check the issuer, the audience and that the credential is on the identity the pipeline signs in as. If the credential is new, wait a few minutes and run the job again.'] });
    }
    return out;
}

// The credential

export interface Credential { name: string; issuer: string; subject: string; audience: string }

const encode = (value: string) => value.replaceAll(':', '%3A');

/** The credential for these settings, the fields still empty, and what is wrong with the others. */
export function build(settings: Settings): { credential: Credential; missing: string[]; errors: Partial<Record<Field, string>> } {
    const s = Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, v.trim()])) as Settings;
    const missing: string[] = [];
    const errors: Partial<Record<Field, string>> = {};
    const need = (field: Field, label: string, bad?: RegExp, message?: string) => {
        if (!s[field]) missing.push(label);
        else if (s[field].includes('*')) errors[field] = 'A federated credential takes no wildcards. If a log shows ***, it has masked the value: enter the real one.';
        else if (/\p{C}/u.test(s[field])) errors[field] = 'The value has a hidden character in it. Delete it and type it again.';
        else if (bad?.test(s[field])) errors[field] = message;
    };
    const url = (field: Field) => {
        need(field, 'issuer', /^(?!https:\/\/[^/\s]+\S*$)/, 'Enter a full address that starts with https://');
        // Some issuers do end with a slash, AKS for one, so this is for the two that never do.
        if (field !== 'issuer' && !errors[field] && s[field].endsWith('/')) errors[field] = 'Remove the slash at the end. The token does not have it.';
    };

    let { issuer, subject } = s;
    let name: string;
    if (s.platform === 'github') {
        const ids = s.format === 'ids';
        url('githubIssuer');
        need('owner', 'owner', /[/:@\s]/, 'Enter the user or organisation alone, without the repository.');
        need('repo', 'repository', /[/:@\s]/, 'Enter the repository name alone, without the owner.');
        if (ids) {
            need('ownerId', 'owner id', /\D/, 'Enter digits only.');
            need('repoId', 'repository id', /\D/, 'Enter digits only.');
        }
        if (s.entity !== 'pull-request') need('value', ENTITY_NAMES[s.entity] ?? 'name', s.entity === 'environment' ? undefined : /^refs\//, 'Enter the short name, without refs/heads/ or refs/tags/.');
        issuer = s.githubIssuer;
        const context = s.entity === 'pull-request' ? 'pull_request'
            : s.entity === 'environment' ? `environment:${encode(s.value)}`
                : `ref:refs/${s.entity === 'tag' ? 'tags' : 'heads'}/${encode(s.value)}`;
        subject = `repo:${s.owner}${ids ? `@${s.ownerId}` : ''}/${s.repo}${ids ? `@${s.repoId}` : ''}:${context}`;
        name = `github-${s.repo}-${s.entity}${s.entity === 'pull-request' ? '' : `-${s.value}`}`;
    } else if (s.platform === 'gitlab') {
        url('gitlabIssuer');
        need('project', 'project', /^(?![^/\s:]+(\/[^/\s:]+)+$)/, 'Enter the group and the project, such as my-group/my-project.');
        need('ref', s.refType, /^refs\//, 'Enter the short name, without refs/heads/ or refs/tags/.');
        issuer = s.gitlabIssuer;
        subject = `project_path:${s.project}:ref_type:${s.refType}:ref:${s.ref}`;
        name = `gitlab-${s.project.split('/').pop()}-${s.refType}-${s.ref}`;
    } else {
        url('issuer');
        need('subject', 'subject');
        const parts = parseSubject(s.subject)?.parts;
        name = s.platform === 'azure-devops'
            ? `azure-devops-${parts?.connection ?? parts?.connectionId ?? 'service-connection'}`
            : parts?.serviceAccount ? `kubernetes-${parts.namespace}-${parts.serviceAccount}` : 'federated-credential';
    }
    need('audience', 'audience');
    if (subject.length > 600) errors[s.platform === 'github' ? 'value' : s.platform === 'gitlab' ? 'ref' : 'subject'] = 'The subject is over the limit of 600 characters.';
    // 3 to 120 letters, digits, dashes and underscores, and a letter or digit first.
    name = name.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/-{2,}/g, '-').slice(0, 120).replace(/[-_]+$/, '');
    return { credential: { name, issuer, subject, audience: s.audience }, missing, errors };
}

/** What to know about the credential before it is added. */
export function notes(settings: Settings, { issuer, subject }: Credential): Finding[] {
    const out: Finding[] = [];
    if (settings.platform === 'github') {
        const server = issuer.endsWith('/_services/token');
        if (server && settings.format === 'ids') out.push({ kind: 'bad', title: 'GitHub Enterprise Server does not send the ids', text: ['Choose the subject format Names only.'] });
        if (settings.format === 'names') out.push({ kind: 'warn', title: 'This subject trusts names', text: [server
            ? 'Whoever holds the owner and repository names next can send the same subject. Delete the credential when the repository is renamed, moved or deleted.'
            : 'Whoever holds the owner and repository names next can send the same subject. Add a second credential with the ids, turn on immutable subject claims in the OIDC settings of the repository or organisation, and delete this one after a run has passed.'] });
        if (settings.entity === 'environment') out.push({ kind: 'info', title: 'The branch is not checked', text: ['A job with an environment sends the environment and leaves the branch out. Limit the branches that can deploy in the settings of the environment.'] });
        if (settings.entity === 'branch' || settings.entity === 'tag') out.push({ kind: 'info', title: 'Jobs with an environment do not match', text: ['They send the environment in place of the branch or tag, and need a credential of their own.'] });
        if (settings.entity === 'pull-request') out.push({ kind: 'warn', title: 'Every pull request matches', text: ['The subject does not say which pull request or branch it is. Give this identity no more than read access.'] });
    }
    if (settings.platform === 'gitlab') out.push({ kind: 'info', title: 'The job sets the audience', text: ['Under id_tokens in the job, set aud to the audience of the credential. The subject holds the project path, so change the credential when the project is renamed or moved.'] });
    if (/^https:\/\/vstoken\.dev\.azure\.com\//.test(issuer)) out.push({ kind: 'warn', title: 'The Azure DevOps issuer retires on 1 July 2027', text: ['Convert the service connection to the Microsoft Entra issuer, then use the issuer and subject it shows.'] });
    if (settings.platform === 'azure-devops' && subject.startsWith('sc://')) out.push({ kind: 'info', title: 'A rename breaks this subject', text: ['It holds the names of the organisation, the project and the service connection. Change the credential when one of them is renamed.'] });
    if (settings.platform === 'other' && subject.startsWith('repo:')) out.push({ kind: 'info', title: 'This is a custom GitHub subject', text: ['It is not in the default format, so it is used as it is. A subject template on the repository or organisation can do this.'] });
    return out;
}

// What the reader takes away

const hcl = (text: string) => `"${text.replace(/[\\"]/g, '\\$&').replace(/([$%])\{/g, '$1$1{')}"`;
const sh = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/** The module that makes the identity takes its federated credentials with it. */
export const MODULES = {
    'managed-identity': { name: 'user-assigned-managed-identity', provider: 'azurerm' },
    app: { name: 'service-principal', provider: 'azuread' },
} as const;

export function terraform(identity: string, c: Credential): string {
    const app = identity === 'app';
    const { name, provider } = MODULES[app ? 'app' : 'managed-identity'];
    // Both modules set the standard audience on their own.
    const custom = c.audience !== AUDIENCE;
    const width = app ? 12 : custom ? 8 : 7;
    const field = (key: string, value: string) => `          ${key.padEnd(width)} = ${value}`;
    return [
        `module "${name.replaceAll('-', '_')}" {`,
        `  source  = "libre-devops/${name}/${provider}"`,
        `  version = "~> ${app ? 4 : 5}.0"`,
        '',
        ...(app ? ['  service_principals = {', '    "svp-${var.short}-${var.loc}-${terraform.workspace}-001" = {'] : [
            '  resource_group_id = module.rg.ids[local.rg_name]',
            '  location          = local.location',
            '  tags              = module.tags.tags',
            '',
            '  user_assigned_identities = {',
            '    "id-${var.short}-${var.loc}-${terraform.workspace}-001" = {',
        ]),
        '      federated_credentials = {',
        `        ${hcl(c.name)} = {`,
        ...(app ? [field('display_name', hcl(c.name))] : []),
        field('issuer', hcl(c.issuer)),
        field('subject', hcl(c.subject)),
        ...(custom ? [field(app ? 'audiences' : 'audience', `[${hcl(c.audience)}]`)] : []),
        '        }',
        '      }',
        '    }',
        '  }',
        '}',
        '',
    ].join('\n');
}

export function azureCli(identity: string, c: Credential): string {
    if (identity === 'app') {
        const body = { name: c.name, issuer: c.issuer, subject: c.subject, audiences: [c.audience] };
        return `az ad app federated-credential create --id "$APP_ID" --parameters ${sh(JSON.stringify(body, null, 2))}\n`;
    }
    return `az identity federated-credential create \\
  --name ${sh(c.name)} \\
  --identity-name "$IDENTITY_NAME" \\
  --resource-group "$RESOURCE_GROUP" \\
  --issuer ${sh(c.issuer)} \\
  --subject ${sh(c.subject)} \\
  --audiences ${sh(c.audience)}
`;
}

/** Prints the two ids, then the subject format the repository uses today. */
export function githubLookup(owner: string, repo: string, issuer: string): string {
    const path = `${owner.trim() || 'OWNER'}/${repo.trim() || 'REPO'}`;
    // The issuer names the host when the repository is not on github.com.
    const host = issuer.trim().match(/^https:\/\/(?:([^/]+)\/_services\/token|token\.actions\.([^/]+\.ghe\.com)(?:\/.*)?)$/);
    const gh = host ? `gh api --hostname ${sh(host[1] ?? host[2])}` : 'gh api';
    return `${gh} ${sh(`repos/${path}`)} --jq '"owner id \\(.owner.id), repository id \\(.id)"'
${gh} ${sh(`repos/${path}/actions/oidc/customization/sub`)}
`;
}
