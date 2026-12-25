import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
    azureCli, buildIndex, buildSearch, commandCall, findTemplate, narrower, normalise, permissionList, powerful, powershell, problem, readPaste, remarks, resolveCall, searchCalls, terraform,
} from '../../lib/graph-permission-finder.ts';
import { cutCommands, cutNames, cutPermissions, parseMark, readReference } from '../fetch-graph-permissions.mjs';

// The real files, so a refresh that breaks an answer below fails here.
const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}.json`, import.meta.url), 'utf8'));
const data = read('graph-permissions');
const index = buildIndex(data);
const commands = read('graph-commands');

const results = (text, access = 'application', chosen = {}) => {
    const paste = readPaste(text);
    return [...paste.calls, ...paste.commands.map((c) => commandCall(c, commands) ?? { method: '', path: '', command: c.name })]
        .map((call) => { const r = resolveCall(index, call, access); return chosen[r.key] ? resolveCall(index, call, access, chosen[r.key]) : r; });
};
const need = (text, access) => results(text, access).map((r) => r.need.join(' and ') || r.status);
const list = (text, access = 'application', chosen) => permissionList(index, results(text, access, chosen), access).map((n) => n.name);
const calls = (text) => readPaste(text).calls.map((c) => `${c.method} ${normalise(c.path)}${c.assumed ? ' ?' : ''}`);

// The fixtures of the graph-permission-lookup skill (good-calls.txt, bad-calls.txt and its tests).

test('the good calls of the skill resolve as they do there', () => {
    const text = `# Calls the lookup resolves. One per line, METHOD /path.
GET /users/{id}/manager
GET /users
POST /users/{id}/sendMail
GET https://graph.microsoft.com/v1.0/groups/{id}/members?$select=id
GET /sites/{id}/lists/{id}/items`;
    assert.deepEqual(results(text).map((r) => [`${r.method} ${r.path}`, r.need[0]]).sort(), [
        ['GET /groups/{id}/members', 'GroupMember.ReadBasic.All'],
        ['GET /sites/{id}/lists/{id}/items', 'Sites.Read.All'],
        ['GET /users', 'User.ReadBasic.All'],
        ['GET /users/{id}/manager', 'User.Read.All'],
        ['POST /users/{id}/sendMail', 'Mail.Send'],
    ]);
});

test('the bad calls of the skill are reported, never dropped', () => {
    const found = results("GET /useres/{id}/manager\nPATCH /users/{id}/manager\nGET /users('someone@example.com')/manager");
    assert.deepEqual(found.map((r) => r.status), ['path', 'method', 'ok']);
    assert.match(problem(found[0]), /^Not found\. The permission data does not have this address/);
    assert.match(problem(found[1]), /for DELETE, GET and PUT, not PATCH/);
    assert.equal(found[2].path, '/users/{id}/manager');
});

test('/me needs delegated access', () => {
    const [app] = results('GET /me/events');
    assert.equal(app.status, 'me');
    assert.match(problem(app), /needs delegated access/);
    assert.deepEqual(need('GET /me/events', 'delegated'), ['Calendars.ReadBasic']);
});

test('path addressing, the version and the query are read the way the published paths are written', () => {
    assert.equal(normalise('https://graph.microsoft.com/v1.0/me/drive/root:/a/b.xlsx:/content?x=1'), '/me/drive/root:/{id}:/content');
    assert.equal(normalise('/beta/users/:userId/manager#top'), '/users/{id}/manager');
    assert.equal(findTemplate(index, 'GET', "/servicePrincipals(appId='abc')").template.path, '/serviceprincipals(appid={value})');
});

// The permission tables on the reference pages of these calls, read on 25 December 2026.

test('security calls match their reference pages', () => {
    for (const access of ['application', 'delegated']) {
        assert.deepEqual(need('GET /security/incidents\nPATCH /security/incidents/1\nPOST /security/runHuntingQuery\nGET /security/alerts_v2', access),
            ['SecurityIncident.Read.All', 'SecurityIncident.ReadWrite.All', 'ThreatHunting.Read.All', 'SecurityAlert.Read.All']);
    }
});

test('a read is not given a permission that writes, whatever level the data has for it', () => {
    // The data puts Calendars.ReadWrite below Calendars.Read, and gives Calendars.ReadBasic no level. The application form of that is the .All.
    assert.deepEqual(need('GET /users/{id}/events'), ['Calendars.ReadBasic.All']);
    assert.deepEqual(need('GET /users/{id}/events', 'delegated'), ['Calendars.ReadBasic']);
    assert.deepEqual(need('GET /applications'), ['Application.Read.All']);
    // The data marks TeamMember.ReadWrite.All for an application here.
    const [members] = results('GET /teams/{id}/members');
    assert.equal(members.need[0], 'TeamMember.Read.All');
    assert.match(remarks(members)[0], /marks TeamMember\.ReadWrite\.All as least privileged, but that one writes as well/);
    // Nothing is marked here, and Group.Read.All has the lower level.
    assert.deepEqual(need('GET /teams/{id}/channels/{id}/messages'), ['ChannelMessage.Read.All']);
});

test('the wider permission reads everybody, not only the person signed in', () => {
    assert.match(remarks(results('GET /users/{id}', 'delegated')[0]).join(' '), /choose User\.Read\.All\./);
});

test('a function or a type cast is not taken for an id', () => {
    assert.deepEqual(results(`GET /users/{id}/onlineMeetings/getAllRecordings(meetingOrganizerUserId='x',startDateTime=2026-12-01T00:00:00Z)
DELETE /servicePrincipals/{id}/microsoft.graph.agentIdentity
GET /groups/{id}/members/microsoft.graph.user`).map((r) => r.status), ['path', 'path', 'ok']);
});

test('the root folder of a drive is one of its items', () => {
    assert.deepEqual(need('GET /sites/{id}/drive/root/children\nPUT /drives/{id}/root:/a/b.txt:/content\nGET /users/jim@contoso.com/drive/root:/a/b.txt:/content'),
        ['Files.Read.All', 'Files.ReadWrite.All', 'Files.Read.All']);
});

test('a call that needs two permissions gets both', () => {
    assert.deepEqual(need('POST /servicePrincipals/{id}/appRoleAssignedTo'), ['AppRoleAssignment.ReadWrite.All and Application.Read.All']);
    // The data marks Policy.Read.All alone for these two. Their pages ask for both.
    for (const access of ['application', 'delegated']) {
        for (const r of results('PATCH /identity/conditionalAccess/policies/{id}\nPOST /identity/conditionalAccess/policies', access)) {
            assert.deepEqual(r.need, ['Policy.Read.All', 'Policy.ReadWrite.ConditionalAccess']);
            assert.match(remarks(r)[0], /needs both/);
        }
    }
});

test('a change that is marked with a permission that only reads says so', () => {
    const [r] = results('DELETE /search/acronyms/{id}');
    assert.equal(r.need[0], 'SearchConfiguration.Read.All');
    assert.match(remarks(r).join(' '), /only reads.*choose SearchConfiguration\.ReadWrite\.All/);
    assert.deepEqual(remarks(results('POST /security/runHuntingQuery')[0]), [], 'a query sent with POST changes nothing');
});

test('equal marks, no mark and a partial permission are said, not settled in silence', () => {
    assert.match(remarks(results('POST /applications')[0]).join(' '), /AppRegistration\.Create and Application\.ReadWrite\.OwnedBy are marked equal/);
    assert.match(remarks(results('GET /policies/crossTenantAccessPolicy/partners/{id}')[0]).join(' '), /marks none/);
    assert.match(remarks(results('GET /users/{id}')[0]).join(' '), /basic properties only.*User\.Read\.All/);
    assert.match(remarks(results('PATCH /groups/{id}')[0]).join(' '), /one set of properties only.*Group\.ReadWrite\.All/);
});

test('calls the data leaves out or marks wrongly are as their pages have them', () => {
    for (const access of ['application', 'delegated']) assert.deepEqual(need(`POST /users
PATCH /organization/{id}
POST /deviceManagement/managedDevices/{id}/wipe
GET /directory/deviceLocalCredentials/{id}
POST /directory/administrativeUnits/{id}/members/$ref`, access), [
        'User.Create', 'Organization.ReadWrite.All', 'DeviceManagementManagedDevices.PrivilegedOperations.All', 'DeviceLocalCredential.ReadBasic.All', 'AdministrativeUnit.ReadWrite.All',
    ]);
    const [update] = results('PATCH /users/{id}');
    assert.equal(update.need[0], 'User.ReadUpdate.All');
    assert.doesNotMatch(remarks(update).join(' '), /only reads/);
    assert.match(remarks(update).join(' '), /accountEnabled takes User\.EnableDisableAccount\.All and User\.Read\.All/);
    assert.match(remarks(results('POST /groups/{id}/members/$ref')[0]).join(' '), /service principal needs a second permission/);
    assert.deepEqual(need('POST /groups/{id}/members/$ref\naz rest -m post -u "https://graph.microsoft.com/v1.0/groups/$G/members/\\$ref"'), ['GroupMember.ReadWrite.All', 'GroupMember.ReadWrite.All']);
});

test('a permission from a Teams manifest is offered beside the others, never as the one to grant', () => {
    const [r] = results('GET /teams/{id}/channels/{id}/tabs/{id}');
    assert.equal(r.need[0], 'TeamsTab.Read.All');
    assert.deepEqual(r.teams, ['TeamsTab.Read.Group', 'TeamsTab.ReadWrite.Group']);
    assert.ok(!r.options.some((o) => o.name.endsWith('.Group')));
});

// What a script looks like.

test('command lines: flags, defaults, continued lines and pipes', () => {
    assert.deepEqual(calls(`curl -X PATCH -H "Accept: a; b" https://graph.microsoft.com/v1.0/security/incidents/$ID -d '{}' | jq .
curl -s -G "https://graph.microsoft.com/v1.0/security/incidents" \\
  --data-urlencode "\\$filter=status eq 'active'"
curl https://graph.microsoft.com/v1.0/security/runHuntingQuery -d '{"Query":"x"}'
az rest -m delete -u "https://graph.microsoft.com/v1.0/groups/$(az ad group show -g x --query id -o tsv)/owners/1/\\$ref"
az rest --url https://graph.microsoft.com/v1.0/users
Invoke-MgGraphRequest -Uri "v1.0/users/$($user.Id)/revokeSignInSessions" \`
    -Method POST`).sort(), [
        'DELETE /groups/{id}/owners/1/$ref',
        'GET /security/incidents', 'GET /users', 'PATCH /security/incidents/{id}', 'POST /security/runHuntingQuery', 'POST /users/{id}/revokeSignInSessions',
    ].sort());
});

test('a method given in another place: an object, a function, a variable', () => {
    assert.deepEqual(calls(`$p = @{ Method = 'Patch'
    Uri = "https://graph.microsoft.com/beta/groups/$id" }
$uri = "https://graph.microsoft.com/v1.0/users/$upn"
Invoke-MgGraphRequest -Method DELETE -Uri $uri`), ['PATCH /groups/{id}', 'DELETE /users/{id}']);
    assert.deepEqual(calls(`GRAPH = "https://graph.microsoft.com/v1.0"
r = requests.get(f"{GRAPH}/security/alerts_v2", headers=h)
session.request("POST", f"{GRAPH}/users/{user['id']}/sendMail", json=x)
requests.patch(GRAPH + "/groups/" + gid, json={})
fetch("https://graph.microsoft.com/v1.0/users/" + id + "/manager", { method: 'PUT', body })
token = credential.get_token("https://graph.microsoft.com/.default")`),
    ['GET /security/alerts_v2', 'POST /users/{id}/sendMail', 'PATCH /groups/{id}', 'PUT /users/{id}/manager']);
});

test('a Logic Apps action has its method after the address, and the host again as the audience', () => {
    assert.deepEqual(calls(`{ "type": "Http", "inputs": {
  "uri": "https://graph.microsoft.com/v1.0/users/@{triggerBody()?['upn']}/revokeSignInSessions", "method": "POST",
  "authentication": { "type": "ManagedServiceIdentity", "audience": "https://graph.microsoft.com" } } }`), ['POST /users/{id}/revokeSignInSessions']);
});

test('the metadata address of a reply is not a call', () => {
    assert.deepEqual(calls('"@odata.context": "https://graph.microsoft.com/v1.0/$metadata#users",'), []);
});

test('an address with no method is read as GET, and says so', () => {
    const [r] = results('The page is https://graph.microsoft.com/v1.0/users.');
    assert.equal(r.need[0], 'User.ReadBasic.All');
    assert.match(remarks(r)[0], /no method/);
});

test('the calls inside a batch are read, and the batch itself needs nothing', () => {
    const text = 'POST https://graph.microsoft.com/v1.0/$batch\n{"requests":[{"id":"1","method":"GET","url":"/users/jim@contoso.com/messages"},{"id":"2","method":"POST","url":"/users/jim@contoso.com/sendMail"}]}';
    assert.deepEqual(need(text), ['batch', 'Mail.ReadBasic.All', 'Mail.Send']);
});

test('a msgraph resource makes every request of its life', () => {
    assert.deepEqual(calls(`resource "msgraph_resource" "app" {
  url  = "applications"
  body = { displayName = "x" }
}
resource "msgraph_resource" "member" {
  url = "groups/\${msgraph_resource.g.output.id}/members/$ref"
}
resource "msgraph_resource_action" "mail" {
  resource_url = "users/\${var.user_id}"
  action       = "sendMail"
  method       = "POST"
}`), ['POST /applications', 'GET /applications/{id}', 'PATCH /applications/{id}', 'DELETE /applications/{id}',
        'POST /groups/{id}/members/$ref', 'GET /groups/{id}/members', 'DELETE /groups/{id}/members/{id}/$ref', 'POST /users/{id}/sendMail']);
});

test('a request whose address is not in the text is counted', () => {
    assert.equal(readPaste('Invoke-MgGraphRequest -Method GET -Uri $elsewhere').unread, 1);
    assert.equal(readPaste('$u = "https://graph.microsoft.com/v1.0/users"\nInvoke-MgGraphRequest -Uri $u').unread, 0);
});

test('Microsoft Graph PowerShell commands become the call behind them', () => {
    assert.deepEqual(results(`Connect-MgGraph -Scopes 'User.Read.All'
Get-MgUser -All
get-mguser -UserId $u.Id | Select-Object Id
Update-MgSecurityIncident -IncidentId $i -BodyParameter $x
Get-MgBetaIdentityConditionalAccessPolicy
Get-MgWibble`).map((r) => (r.method ? `${r.method} ${r.path}` : problem(r))), [
        'GET /users', 'GET /users/{id}', 'PATCH /security/incidents/{id}', 'GET /identity/conditionalAccess/policies',
        'Not found. Run Find-MgGraphCommand -Command Get-MgWibble to see the call behind it, and paste that.',
    ]);
});

test('ids and secrets in the text are not shown again', () => {
    const guid = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    for (const r of results(`GET /users/${guid}/manager\nGET /wibble/${guid}/jim@contoso.com/eyJ0eXAiOiJKV1Qi/things\nGET https://graph.microsoft.com/v1.0/users/jim@contoso.com?token=abc123`)) {
        assert.doesNotMatch(JSON.stringify({ ...r, options: [] }), /3f2504e0|contoso|eyJ0|abc123/);
    }
});

test('a paste with too many calls says that it was cut', () => {
    assert.equal(readPaste('GET https://graph.microsoft.com/v1.0/users\n'.repeat(1_500)).cut, true);
    assert.equal(readPaste('GET https://graph.microsoft.com/v1.0/users\n'.repeat(300)).cut, false);
});

test('hostile text is read quickly', () => {
    const start = performance.now();
    for (const text of ["GET /" + "('".repeat(90_000), 'GET /users('.repeat(18_000), 'https://graph.microsoft.com/v1.0/{'.repeat(5_000), '{'.repeat(150_000) + 'https://graph.microsoft.com/v1.0/users', 'a = "https://graph.microsoft.com/v1.0/users"\n'.repeat(4_000)]) readPaste(text);
    assert.ok(performance.now() - start < 5_000, `${performance.now() - start} ms`);
});

// The list to grant.

test('a permission another one in the list makes unnecessary is left out', () => {
    assert.deepEqual(list('GET /security/incidents\nPATCH /security/incidents/1'), ['SecurityIncident.ReadWrite.All']);
    assert.deepEqual(list('GET /groups/1/members\nDELETE /groups/1/members/2/$ref'), ['GroupMember.ReadWrite.All']);
    assert.deepEqual(list('GET /security/incidents\nGET /security/alerts_v2'), ['SecurityAlert.Read.All', 'SecurityIncident.Read.All']);
    // Application.Read.All is listed for changing a policy, and does not do it alone.
    assert.deepEqual(list('GET /applications\nPATCH /identity/conditionalAccess/policies/1'), ['Application.Read.All', 'Policy.Read.All', 'Policy.ReadWrite.ConditionalAccess']);
});

test('the reader can choose another permission, and the list follows', () => {
    assert.deepEqual(list('GET /users/{id}\nGET /users/{id}/manager', 'application', { 'GET /users/{id}': 'User.Read.All' }), ['User.Read.All']);
});

test('an administrator consents to every application permission, and to some delegated ones', () => {
    const admin = (text, access) => permissionList(index, results(text, access), access).map((n) => n.admin);
    assert.deepEqual(admin('GET /users/{id}/messages', 'application'), [true]);
    assert.deepEqual(admin('GET /users/{id}/messages', 'delegated'), [false]);
    assert.deepEqual(admin('GET /security/incidents', 'delegated'), [true]);
    assert.deepEqual(admin('GET /me/events', 'delegated'), [false], 'the reference, and not the data, decides');
});

test('warnings and narrower options', () => {
    for (const name of ['AppRoleAssignment.ReadWrite.All', 'RoleManagement.ReadWrite.Directory', 'Application.ReadWrite.All']) assert.ok(powerful(name));
    assert.equal(powerful('User.Read.All'), undefined);
    const lines = (text, access = 'application') => permissionList(index, results(text, access), access).flatMap((n) => narrower(n, access)).join(' ');
    assert.match(lines('POST /users/{id}/sendMail'), /RBAC for Applications in Exchange Online/);
    assert.equal(lines('POST /me/sendMail', 'delegated'), '');
    assert.match(lines('GET /sites/{id}/lists/{id}/items'), /Sites\.Selected/);
    assert.match(lines('GET /teams/{id}/channels/{id}/tabs/{id}'), /TeamsTab\.Read\.Group/);
    assert.equal(lines('GET /security/incidents'), '');
    assert.equal(lines('POST /applications'), '', 'an equal is not a narrower one');
});

// What is pasted into the job.

test('the Terraform calls the Libre DevOps modules by permission name', () => {
    const names = ['Mail.Send', 'User.Read.All'];
    const existing = terraform(names, 'application', 'existing');
    assert.match(existing, /source {2}= "libre-devops\/role-assignment\/azuread"[\s\S]*graph_app_role_grants[\s\S]*role_names = \[\n {8}"Mail\.Send",\n {8}"User\.Read\.All",/);
    assert.match(terraform(names, 'application', 'new'), /source {2}= "libre-devops\/service-principal\/azuread"[\s\S]*microsoft_graph_application_roles = \[/);
    // With delegated access there is no managed identity to grant to, so it is always an app registration.
    for (const identity of ['existing', 'new']) assert.match(terraform(names, 'delegated', identity), /service-principal\/azuread[\s\S]*microsoft_graph_delegated_scopes = \[/);
    for (const access of ['application', 'delegated']) for (const identity of ['existing', 'new']) {
        assert.doesNotMatch(terraform(names, access, identity), /^resource /m);
        assert.doesNotMatch(terraform(names, access, identity), /[0-9a-f]{8}-/, 'a permission id');
    }
    for (const text of [existing, powershell(names, 'application'), powershell(names, 'delegated'), azureCli(names)]) for (const name of names) assert.ok(text.includes(name));
});

// The script that cuts the published files down.

test('the reference decides which forms a permission has', () => {
    const table = (name, app, delegated, admin) => `### ${name}\n\n| Category | Application | Delegated |\n|--|--|--|\n| Identifier | ${app} | ${delegated} |\n| AdminConsentRequired | Yes | ${admin} |\n\n`;
    const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const reference = readReference(`# Reference\n${table('Cal.Basic', '-', id, 'No')}${table('Cal.Basic.All', id, '-', '-')}${table('Gone.Read', '-', id, 'Yes')}`);
    assert.deepEqual([...reference], [['Cal.Basic', { forms: 2, admin: false }], ['Cal.Basic.All', { forms: 1, admin: false }], ['Gone.Read', { forms: 2, admin: true }]]);
    const both = (paths) => ({ schemes: { Application: { privilegeLevel: 1 }, DelegatedWork: { privilegeLevel: 1, requiresAdminConsent: true } }, pathSets: [{ schemeKeys: ['Application', 'DelegatedWork'], methods: ['GET'], paths }] });
    const cut = cutPermissions({ permissions: { 'Cal.Basic': both({ '/cal': 'least=Application,DelegatedWork' }), 'Cal.Basic.All': both({}), 'Gone.Read': both({ '/gone': 'least=Application' }), 'New.Read': both({ '/new': '' }) } }, reference);
    assert.deepEqual(cut.permissions, [['Cal.Basic', 1, 1, 0], ['Cal.Basic.All', 1, 1, 0], ['Gone.Read', 1, 1, 1], ['New.Read', 1, 1, 1, 2]]);
    const small = buildIndex(cut);
    const ask = (path, access) => resolveCall(small, { method: 'GET', path }, access);
    assert.deepEqual(ask('/cal', 'application').need, ['Cal.Basic.All']);
    assert.deepEqual(ask('/cal', 'delegated').need, ['Cal.Basic']);
    assert.equal(ask('/gone', 'application').status, 'access');
    assert.match(remarks(ask('/new', 'application')).join(' '), /reference does not list New\.Read/);
});

test('the published file is cut to calls, permissions and marks', () => {
    assert.deepEqual(parseMark('least=Application;AlsoRequires=A.Read.All,B.Read.All'), { least: 1, also: ['A.Read.All', 'B.Read.All'] });
    const cut = cutPermissions({ permissions: {
        'Thing.Read.All': { schemes: { Application: { privilegeLevel: 3 }, DelegatedWork: { privilegeLevel: 2, requiresAdminConsent: true } },
            pathSets: [{ schemeKeys: ['Application', 'DelegatedWork'], methods: ['GET'], paths: { '/Things': 'least=DelegatedWork,Application', '/things/{id}': 'least=DelegatedWork,Application' } }] },
        'Thing.Read': { schemes: { DelegatedPersonal: { privilegeLevel: 1 } }, pathSets: [{ schemeKeys: ['DelegatedPersonal'], methods: ['GET'], paths: { '/things': '' } }] },
    } }, new Map([['Thing.Read.All', { forms: 3, admin: true }], ['Thing.Read', { forms: 2, admin: false }]]));
    assert.deepEqual(cut, {
        permissions: [['Thing.Read', 0, 0, 0], ['Thing.Read.All', 3, 2, 1]], sets: [[[1, 3, 3]]], paths: { '/things': { GET: 0 }, '/things/{id}': { GET: 0 } },
    });
    assert.deepEqual(cutCommands([
        { Command: 'Get-MgThing', Method: 'GET', Uri: '/things/{thing-id}' }, { Command: 'Get-MgThing', Method: 'GET', Uri: '/things' }, { Command: 'Get-MgOther', Method: 'GET', Uri: '/others' },
    ], buildIndex(cut)), { 'Get-MgThing': 'GET /things|GET /things/{thing-id}' });
});

test('a search finds the call people mean', () => {
    const entries = buildSearch(data);
    const first = (query, access = 'application') => { const [hit] = searchCalls(entries, query, access); return hit && `${hit.method} ${hit.path}`; };
    for (const [query, call] of [
        ['read incidents', 'GET /security/incidents'], ['update incident', 'PATCH /security/incidents/{id}'], ['send mail', 'POST /users/{id}/sendMail'],
        ['read email', 'GET /users/{id}/messages'], ['run hunting query', 'POST /security/runHuntingQuery'], ['sign-in logs', 'GET /auditLogs/signIns'],
        ['add member to group', 'POST /groups/{id}/members/$ref'], ['create user', 'POST /users'], ['Delete a user', 'DELETE /users/{id}'], ['alerts', 'GET /security/alerts_v2'],
        ['conditional access policies', 'GET /identity/conditionalAccess/policies'], ['app secret', 'POST /applications/{id}/addPassword'], ['assign licence', 'POST /users/{id}/assignLicense'],
        ['mfa methods', 'GET /users/{id}/authentication/methods'], ['intune devices', 'GET /deviceManagement/managedDevices'], ['role assignments', 'GET /roleManagement/directory/roleAssignments'],
        ['sharepoint sites', 'GET /sites'], ['invite guest', 'POST /invitations'], ['audit logs', 'GET /auditLogs/directoryAudits'],
    ]) assert.equal(first(query), call, query);
    for (const query of ['', '  ', 'the', 'watchlist', 'constructor', '__proto__ toString', '"><b>zz']) assert.equal(first(query), undefined, query);
});

test('a search leaves /me to delegated access, and every hit can be read back', () => {
    const entries = buildSearch(data);
    assert.ok(!searchCalls(entries, 'mail', 'application').some((h) => h.path.startsWith('/me/')));
    assert.ok(searchCalls(entries, 'mail', 'delegated').some((h) => h.path.startsWith('/me/')));
    for (const { path, shown, methods } of entries) for (const { method } of methods) {
        const [call] = readPaste(`${method} ${shown}\n`).calls;
        assert.equal(call.path, shown);
        assert.equal(findTemplate(index, method, call.path).template.path, path);
    }
    assert.ok(entries.length > 7000, `${entries.length} paths can be searched`);
});

test('paths are spelled as Microsoft Graph writes them', () => {
    assert.deepEqual(data.names, cutNames(read('graph-commands').commands, data.paths));
    assert.ok(data.names.includes('runHuntingQuery') && data.names.includes('sendMail'));
});

test('one group is read with a permission that only reads', () => {
    for (const access of ['application', 'delegated']) assert.deepEqual(resolveCall(index, { method: 'GET', path: '/groups/{id}' }, access).need, ['Group.ReadBasic.All']);
});
