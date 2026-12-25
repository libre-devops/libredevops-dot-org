import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    AUDIENCE, azureCli, build, compareSubjects, DEFAULTS, EXAMPLE_CURRENT, EXAMPLE_ERROR, explain, fieldsFrom, githubLookup, GITHUB_ISSUER, notes, parseSubject, readLogin, terraform,
} from '../../lib/federated-credential-builder.ts';

const NAMES = { ...DEFAULTS, format: 'names' };
const subject = (settings) => build({ ...DEFAULTS, ...settings }).credential.subject;
const filled = (login) => build({ ...DEFAULTS, ...fieldsFrom(login) });

// The examples in https://docs.github.com/en/actions/reference/security/oidc
const GITHUB = [
    ['repo:octo-org/octo-repo:environment:Production', { ...NAMES, entity: 'environment', value: 'Production' }],
    ['repo:octo-org/octo-repo:pull_request', { ...NAMES, entity: 'pull-request' }],
    ['repo:octo-org/octo-repo:ref:refs/heads/demo-branch', { ...NAMES, entity: 'branch', value: 'demo-branch' }],
    ['repo:octo-org/octo-repo:ref:refs/tags/demo-tag', { ...NAMES, entity: 'tag', value: 'demo-tag' }],
    ['repo:octo-org/octo-repo:environment:Production%3AV1', { ...NAMES, entity: 'environment', value: 'Production:V1' }],
    ['repo:octo-org@123456/octo-repo@456789:ref:refs/heads/main', { entity: 'branch', value: 'main' }],
];
for (const [text, settings] of GITHUB) {
    test(`GitHub subject ${text}`, () => {
        assert.equal(subject(settings), text);
        const { credential, missing, errors } = filled({ subject: text });
        assert.deepEqual([credential.subject, credential.issuer, missing, errors], [text, GITHUB_ISSUER, [], {}]);
    });
}

test('GitLab subjects build and read back', () => {
    // https://docs.gitlab.com/ci/cloud_services/ and .../azure/
    assert.equal(subject({ platform: 'gitlab', project: 'gitlab-group/gitlab-project' }), 'project_path:gitlab-group/gitlab-project:ref_type:branch:ref:main');
    const tag = 'project_path:mygroup/sub/app:ref_type:tag:ref:1.0';
    const { credential, errors } = filled({ subject: tag, issuer: 'https://gitlab.example.com' });
    assert.deepEqual([credential.subject, credential.issuer, errors], [tag, 'https://gitlab.example.com', {}]);
});

test('a subject in no default format is used as it was sent', () => {
    for (const text of ['repo:octo-org/octo-repo:environment:prod:job_workflow_ref:octo-org/w/.github/workflows/a.yml@refs/heads/main', 'project_id:57382910:ref_type:branch:ref:main', 'system:serviceaccount:erp:api']) {
        assert.equal(filled({ subject: text, issuer: 'https://issuer.example.com' }).credential.subject, text);
    }
    assert.equal(fieldsFrom({ subject: 'repo:octo-org/octo-repo:custom' }).issuer, GITHUB_ISSUER);
});

// Error wording: the azure/login README, the Azure DevOps troubleshooting page and the GitLab page for Azure.
test('each error gives up its code, issuer, subject and audience', () => {
    assert.deepEqual(readLogin(EXAMPLE_ERROR), { code: '700213', subject: 'repo:octo-org@123456/octo-repo@456789:environment:production' });
    assert.deepEqual(
        readLogin("Error: AADSTS7002138: No matching federated identity record found for presented assertion subject 'repo:Octo-Org/octo-repo:ref:refs/heads/main'. The subject matches with case-insensitive comparison, but not with case-sensitive comparison."),
        { code: '7002138', subject: 'repo:Octo-Org/octo-repo:ref:refs/heads/main' },
    );
    assert.deepEqual(readLogin("AADSTS700211: No matching federated identity record found for presented assertion issuer 'https://gitlab.example.com'."), { code: '700211', issuer: 'https://gitlab.example.com' });
    assert.deepEqual(readLogin("ERROR: AADSTS700212: No matching federated identity record found for presented assertion audience 'https://gitlab.com'"), { code: '700212', audience: 'https://gitlab.com' });
    const id = '00000000-0000-0000-0000-000000000000';
    assert.deepEqual(
        readLogin(`AADSTS70021: No matching federated identity record found for presented assertion. Assertion Issuer:  https://login.microsoftonline.com/${id}. Assertion Subject: sc://contoso/My project/azure-dev.`),
        { code: '70021', issuer: `https://login.microsoftonline.com/${id}`, subject: 'sc://contoso/My project/azure-dev' },
    );
    assert.deepEqual(
        readLogin(`AADSTS70021: No matching federated identity record found for presented assertion. Assertion Issuer: '${GITHUB_ISSUER}'. Assertion Subject: 'repo:octo-org/octo-repo:pull_request'. Assertion Audience: '${AUDIENCE}'. https://learn.microsoft.com/entra Trace ID: 1`),
        { code: '70021', issuer: GITHUB_ISSUER, subject: 'repo:octo-org/octo-repo:pull_request', audience: AUDIENCE },
    );
});

test('a run log, a wrapped message and a bare subject are read too', () => {
    const time = '2026-12-25T10:00:00.0000000Z ';
    // The lines azure/login prints: https://github.com/Azure/login/blob/master/src/common/LoginConfig.ts
    const log = `${time}Federated token details:\n${time} issuer - ${GITHUB_ISSUER}\n${time} subject claim - repo:octo-org/octo-repo:environment:prod uk\n${time} audience - ${AUDIENCE}\n${time} job_workflow_ref - octo-org/octo-repo/.github/workflows/a.yml@refs/heads/main`;
    assert.deepEqual(readLogin(log), { issuer: GITHUB_ISSUER, subject: 'repo:octo-org/octo-repo:environment:prod uk', audience: AUDIENCE });
    assert.equal(readLogin("│ Error: AADSTS700213: No matching federated identity record found for\n│ presented assertion subject 'repo:octo-org/octo-repo:pull_request'.").subject, 'repo:octo-org/octo-repo:pull_request');
    assert.equal(readLogin('"error_description":"AADSTS700213: No matching federated identity record found for presented assertion subject \\u0027repo:octo-org/octo-repo:pull_request\\u0027. Trace ID: 1').subject, 'repo:octo-org/octo-repo:pull_request');
    assert.equal(readLogin(' repo:octo-org/octo-repo:pull_request\n').subject, 'repo:octo-org/octo-repo:pull_request');
    assert.deepEqual(readLogin('The job failed.'), {});
    assert.equal(fieldsFrom({ code: '70025' }), null);
    assert.equal(readLogin(log.replaceAll('\n', '\r\n')).subject, 'repo:octo-org/octo-repo:environment:prod uk');
    assert.equal(parseSubject('repo:octo-org@123456/octo-repo:pull_request'), null);
    const start = performance.now();
    readLogin(`${' '.repeat(300_000)}x`);
    assert.ok(performance.now() - start < 2000, 'a long run of spaces takes too long to read');
});

test('the credential takes the audience the run sent, and the usual one when the error gives none', () => {
    const run = { issuer: 'https://gitlab.com', subject: 'project_path:g/p:ref_type:branch:ref:main' };
    assert.equal(filled({ ...run, audience: 'https://gitlab.com' }).credential.audience, 'https://gitlab.com');
    assert.equal(fieldsFrom(run).audience, AUDIENCE);
    assert.deepEqual(fieldsFrom({ code: '700212', audience: 'https://gitlab.com' }), { audience: 'https://gitlab.com' });
});

test('an issuer on its own picks the pipeline and clears the example', () => {
    const azure = fieldsFrom({ issuer: 'https://vstoken.dev.azure.com/00000000-0000-0000-0000-000000000000' });
    assert.equal(azure.platform, 'azure-devops');
    const github = filled({ issuer: 'https://token.actions.githubusercontent.com/octo-org' });
    assert.equal(github.credential.issuer, 'https://token.actions.githubusercontent.com/octo-org');
    assert.deepEqual(github.missing, ['owner', 'repository', 'owner id', 'repository id', 'environment']);
});

test('the comparison says what differs', () => {
    const has = (a, b, ...words) => {
        const text = compareSubjects(a, b).join('\n');
        for (const word of words) assert.ok(text.includes(word), `${word} is not in: ${text}`);
    };
    const ids = 'repo:octo-org@123456/octo-repo@456789:environment:production';
    assert.deepEqual(compareSubjects(ids, ids), []);
    assert.equal(compareSubjects(ids, EXAMPLE_CURRENT).length, 1);
    has(ids, EXAMPLE_CURRENT, 'has only the names', '15 July 2026');
    has(EXAMPLE_CURRENT, ids, 'the run sends only the names');
    has(ids, `${ids} `, 'space');
    has(ids, ids.replace('456789', '456780'), 'Repository id: the run sends "456789"');
    has('repo:Octo-Org/r:environment:PRD', 'repo:octo-org/r:environment:prd', 'Owner: the run sends "Octo-Org"', 'Name: the run sends "PRD"', 'case-sensitive');
    has(EXAMPLE_CURRENT, 'repo:octo-org/octo-repo:ref:refs/heads/main', 'the environment "production"', 'the branch "main"', 'whatever branch');
    has('repo:o/r:pull_request', 'repo:o/r:pull-request', 'underscore');
    has('sc://contoso/new/azure-dev', 'sc://contoso/old/azure-dev', 'Project: the run sends "new"');
    has('repo:o/r:ref:refs/heads/main', 'repo:o/r:refs/heads/main', 'same for 12 characters');
    assert.match(compareSubjects('sc://contoso/web/azure-dev', 'repo:o/r:pull_request')[0], /^The run sends "sc:/);
    has('project_id:1:ref:Main', 'project_id:1:ref:main', 'Only upper and lower case differ');
    assert.ok(!compareSubjects('repo:o/r:environment:a', 'repo:o/r:environment:b').join().includes('case'));
});

test('an error is explained, and an unknown one says so', () => {
    const [first, second] = explain(readLogin(EXAMPLE_ERROR), EXAMPLE_CURRENT);
    assert.match(first.title, /AADSTS700213/);
    assert.equal(second.title, 'The two subjects differ');
    assert.equal(explain({}, '')[0].title, 'No error code or subject found');
    assert.equal(explain({ code: '50058' }, '')[0].kind, 'warn');
    assert.ok(explain({ code: '70025' }, '').some((f) => f.title.includes('does not give the subject')));
    assert.ok(!explain({ code: '700223' }, '').some((f) => f.title.includes('does not give the subject')));
    assert.ok(explain({ subject: 'x', audience: 'https://gitlab.com' }, '').some((f) => f.title === 'The run asked for the audience https://gitlab.com'));
    const old = (issuer) => explain({ subject: 'x', issuer }, '').some((f) => f.title === 'The service connection has an old issuer');
    assert.ok(old('https://app.vstoken.visualstudio.com/00000000-0000-0000-0000-000000000000'));
    assert.ok(!old('https://app.vstoken.visualstudio.com.example.net/'));
});

test('values that cannot work are refused', () => {
    const errors = (settings) => Object.keys(build({ ...DEFAULTS, ...settings }).errors);
    assert.deepEqual(errors({}), []);
    assert.deepEqual(errors({ owner: 'octo-org/octo-repo' }), ['owner']);
    assert.deepEqual(errors({ ownerId: 'octo' }), ['ownerId']);
    assert.deepEqual(errors({ ownerId: 'octo', format: 'names' }), []);
    assert.deepEqual(errors({ value: 'release/*' }), ['value']);
    assert.deepEqual(errors({ entity: 'branch', value: 'refs/heads/main' }), ['value']);
    assert.deepEqual(errors({ entity: 'branch', value: 'release/1.0' }), []);
    assert.deepEqual(errors({ githubIssuer: 'token.actions.githubusercontent.com' }), ['githubIssuer']);
    assert.deepEqual(errors({ githubIssuer: `${GITHUB_ISSUER}/` }), ['githubIssuer']);
    assert.deepEqual(errors({ githubIssuer: `${GITHUB_ISSUER}/octo-org` }), []);
    assert.deepEqual(errors({ platform: 'other', subject: 'system:serviceaccount:a:b', issuer: 'https://oidc.example.com/id/' }), []);
    assert.deepEqual(errors({ repo: 'octo-repo\u200b' }), ['repo']);
    assert.deepEqual(errors({ value: 'x'.repeat(600) }), ['value']);
    assert.deepEqual(errors({ platform: 'gitlab', project: 'my-project' }), ['project']);
    assert.deepEqual(errors({ platform: 'gitlab', project: '/my-group/my-project' }), ['project']);
    assert.deepEqual(build({ ...DEFAULTS, platform: 'azure-devops' }).missing, ['issuer', 'subject']);
});

test('spaces round a value are dropped and case is kept', () => assert.equal(subject({ owner: ' Octo-Org ', value: ' PRD ' }), 'repo:Octo-Org@123456/octo-repo@456789:environment:PRD'));

test('a name is one Azure accepts', () => {
    // 3 to 120 letters, digits, dashes and underscores, and a letter or digit first.
    for (const settings of [{}, { value: 'prod uk/west: 1' }, { value: 'x'.repeat(200) }, { entity: 'branch', value: 'fix/--' }, { platform: 'gitlab' }, { platform: 'azure-devops', subject: 'sc://contoso/a b/dev (uk)' }, { platform: 'other' }]) {
        assert.match(build({ ...DEFAULTS, ...settings }).credential.name, /^[A-Za-z0-9][A-Za-z0-9_-]{2,119}$/);
    }
    assert.equal(build(DEFAULTS).credential.name, 'github-octo-repo-environment-production');
});

test('the credential survives every quote in Terraform, Bash and JSON', () => {
    const awkward = { name: 'n-1', issuer: 'https://i.example.com', subject: 'a\'b"c\\d${e}%{f}', audience: AUDIENCE };
    assert.ok(terraform('managed-identity', awkward).includes('"a\'b\\"c\\\\d$${e}%%{f}"'));
    assert.ok(azureCli('managed-identity', awkward).includes("--subject 'a'\\''b\"c\\d${e}%{f}'"));
    const json = azureCli('app', awkward).match(/--parameters '([\s\S]*)'\n$/)[1].replaceAll("'\\''", "'");
    assert.deepEqual(JSON.parse(json), { name: 'n-1', issuer: awkward.issuer, subject: awkward.subject, audiences: [AUDIENCE] });
});

test('each identity gets its own module and command', () => {
    const { credential } = build(DEFAULTS);
    for (const [identity, module, input] of [
        ['managed-identity', 'user-assigned-managed-identity/azurerm', 'user_assigned_identities'],
        ['app', 'service-principal/azuread', 'service_principals'],
    ]) {
        const code = terraform(identity, credential);
        assert.ok(code.includes(`source  = "libre-devops/${module}"`) && code.includes(`  ${input} = {`), code);
        assert.doesNotMatch(code, /^resource /m);
        assert.doesNotMatch(code, /audience/);
        assert.match(terraform(identity, { ...credential, audience: 'api://other' }), /audiences? += \["api:\/\/other"\]/);
    }
    assert.match(azureCli('app', credential), /^az ad app federated-credential create /);
    assert.match(azureCli('managed-identity', credential), /^az identity federated-credential create /);
    assert.match(githubLookup('', '', GITHUB_ISSUER), /^gh api 'repos\/OWNER\/REPO'/);
    assert.match(githubLookup('o', 'r', 'https://github.example.com/_services/token'), /^gh api --hostname 'github\.example\.com' 'repos\/o\/r'/);
    assert.match(githubLookup('o', 'r', 'https://token.actions.octocorp.ghe.com'), /^gh api --hostname 'octocorp\.ghe\.com' /);
});

test('notes follow the credential', () => {
    const titles = (settings) => { const s = { ...DEFAULTS, ...settings }; return notes(s, build(s).credential).map((n) => n.title).join('|'); };
    assert.equal(titles({}), 'The branch is not checked');
    assert.match(titles({ format: 'names' }), /trusts names/);
    const server = { githubIssuer: 'https://github.example.com/_services/token' };
    assert.match(titles(server), /does not send the ids/);
    assert.doesNotMatch(notes({ ...DEFAULTS, ...server, format: 'names' }, { issuer: server.githubIssuer, subject: '' })[0].text[0], /immutable/);
    assert.match(titles({ entity: 'pull-request' }), /Every pull request matches/);
    assert.match(titles({ platform: 'azure-devops', issuer: 'https://vstoken.dev.azure.com/1', subject: 'sc://a/b/c' }), /1 July 2027.*rename/);
    assert.equal(titles({ platform: 'azure-devops', issuer: 'https://login.microsoftonline.com/1/v2.0', subject: 'p/sc/1/2' }), '');
});

test('a service connection subject is read in both formats', () => {
    assert.equal(parseSubject('sc://contoso/web/azure-dev').parts.connection, 'azure-dev');
    const id = '00000000-0000-0000-0000-00000000000';
    assert.equal(parseSubject(`/prefix/x/sc/${id}1/${id}2`).parts.connectionId, `${id}2`);
    assert.match(compareSubjects(`/prefix/x/sc/${id}1/${id}2`, 'sc://contoso/web/azure-dev')[0], /Microsoft Entra issuer/);
});
