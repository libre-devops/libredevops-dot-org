// Reads the Azure operations out of an error, a log or a list, and finds the built-in roles that
// grant all of them. No imports, so scripts/fetch-azure-roles.mjs and node --test use it as it is.
//
// The matching follows Microsoft's description of role definitions: names ignore case, "*" matches
// across slashes, NotActions are taken off the Actions of the same permission set only, and a role
// grants the sum of its sets. https://learn.microsoft.com/en-us/azure/role-based-access-control/role-definitions

export interface PermissionSet {
    actions: string[];
    notActions: string[];
    dataActions: string[];
    notDataActions: string[];
    /** The set applies only when a condition holds. */
    condition: boolean;
}

export interface Role {
    name: string;
    id: string;
    description: string;
    /** '' for a role that is not on Microsoft's built-in roles pages. */
    category: string;
    /** Operations it grants today, on both planes. */
    grants: number;
    /** Microsoft's definition of a privileged administrator role. */
    privileged: boolean;
    /** Ids in WAYS. */
    ways: string[];
    sets: PermissionSet[];
}

export interface Operation { name: string; data: boolean }

/** public/data/azure-roles.json, one role and one resource provider to a line. */
export interface RoleFile {
    read: string;
    sources: { url: string; commit: string; licence: string }[];
    /** Built-in roles on Microsoft's pages: all, those with other permissions there, and those missing here. */
    documented: { roles: number; differ: number; missing: string[] };
    categories: string[];
    roles: [name: string, id: string, description: string, category: number, grants: number, privileged: 0 | 1, ways: string, ...sets: string[][][]][];
    operations: string[];
    dataOperations: string[];
}

export interface RoleData extends Pick<RoleFile, 'read' | 'documented'> {
    roles: Role[];
    /** By lower-case name. No name is on both planes. */
    operations: Map<string, Operation>;
}

// ---- The data file ----

/** Sorted names as one string: "3 rest" keeps the first three parts of the name before it. */
export function packNames(names: string[]): string {
    let before: string[] = [];
    return names.map((name) => {
        const parts = name.split('/');
        let same = 0;
        while (same < parts.length - 1 && parts[same] === before[same]) same++;
        before = parts;
        return `${same} ${parts.slice(same).join('/')}`;
    }).join('|');
}

export function unpackNames(packed: string): string[] {
    let before: string[] = [];
    return packed.split('|').map((entry) => {
        const gap = entry.indexOf(' ');
        before = [...before.slice(0, Number(entry.slice(0, gap))), ...entry.slice(gap + 1).split('/')];
        return before.join('/');
    });
}

export function readRoleFile(file: RoleFile): RoleData {
    const operations = new Map<string, Operation>();
    for (const [blocks, data] of [[file.operations, false], [file.dataOperations, true]] as const) {
        for (const name of blocks.flatMap(unpackNames)) operations.set(name.toLowerCase(), { name, data });
    }
    const roles = file.roles.map(([name, id, description, category, grants, privileged, ways, ...sets]): Role => ({
        name, id, description, grants,
        category: file.categories[category] ?? '',
        privileged: privileged === 1,
        ways: ways ? ways.split(' ') : [],
        sets: sets.map(([actions = [], notActions = [], dataActions = [], notDataActions = [], condition = []]) => ({
            actions, notActions, dataActions, notDataActions, condition: condition.length > 0,
        })),
    }));
    return { read: file.read, documented: file.documented, roles, operations };
}

// ---- Matching ----

const patterns = new Map<string, RegExp>();
function pattern(text: string): RegExp {
    let found = patterns.get(text);
    if (!found) {
        found = new RegExp(`^${text.toLowerCase().split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
        patterns.set(text, found);
    }
    return found;
}

/** True when `granted` takes in everything `wanted` can mean. Only a wildcard takes in a wildcard. */
export const covers = (granted: string, wanted: string) => pattern(granted).test(wanted.toLowerCase().replaceAll('*', '\0'));

/** True when two patterns have a name in common, so one can take something off the other. */
function overlap(a: string, b: string): boolean {
    if (a[0] === '*') return overlap(a.slice(1), b) || (b !== '' && overlap(a, b.slice(1)));
    if (b[0] === '*') return overlap(b, a);
    return a === '' || b === '' ? a === b : a[0] === b[0] && overlap(a.slice(1), b.slice(1));
}

/** 'part' when the operation is granted only under a condition. */
export function grants(role: Pick<Role, 'sets'>, op: Operation): 'yes' | 'part' | 'no' {
    let result: 'yes' | 'part' | 'no' = 'no';
    for (const set of role.sets) {
        const allowed = op.data ? set.dataActions : set.actions;
        const taken = op.data ? set.notDataActions : set.notActions;
        if (!allowed.some((a) => covers(a, op.name))) continue;
        // A wildcard that NotActions cut into is not granted whole.
        if (taken.some((n) => (op.name.includes('*') ? overlap(n.toLowerCase(), op.name.toLowerCase()) : covers(n, op.name)))) continue;
        if (!set.condition) return 'yes';
        result = 'part';
    }
    return result;
}

export interface Match { role: Role; others: number; conditional: boolean }

const RETIRED = /\((deprecated|legacy)\)/i;

/**
 * The roles that grant every operation, fewest other operations first. After them come the roles that
 * Microsoft's pages leave out, most of which are for its own services, then the retired ones and those
 * that grant an operation only under a condition.
 */
export function findRoles(data: RoleData, wanted: Operation[]): Match[] {
    if (!wanted.length) return [];
    const asked = new Set(wanted.flatMap((w) => (w.name.includes('*') ? expand(data.operations.values(), w) : [w.name.toLowerCase()])));
    const rank = (m: Match) => (m.conditional || RETIRED.test(m.role.name) ? 2 : m.role.category ? 0 : 1);
    return data.roles.flatMap((role): Match[] => {
        let conditional = false;
        for (const op of wanted) {
            const answer = grants(role, op);
            if (answer === 'no') return [];
            if (answer === 'part') conditional = true;
        }
        return [{ role, others: role.grants - asked.size, conditional }];
    }).sort((a, b) => rank(a) - rank(b) || a.others - b.others || a.role.name.localeCompare(b.role.name));
}

const GENERAL = ['Reader', 'Contributor', 'Owner'];

/** The start of the list, and the general roles from the rest of it: for a common operation they are far down. */
export const shortList = (matches: Match[], length: number) => matches.filter((m, i) => i < length || GENERAL.includes(m.role.name));

/** The known operations a wildcard means, in lower case. */
export function expand(operations: Iterable<Operation>, wanted: Operation): string[] {
    const test = pattern(wanted.name);
    const out: string[] = [];
    for (const { name, data } of operations) if (data === wanted.data && test.test(name.toLowerCase())) out.push(name.toLowerCase());
    return out;
}

// ---- Privileged roles, and ways to more access ----

// https://learn.microsoft.com/en-us/azure/role-based-access-control/role-definitions#privileged-administrator-role-definition
export const PRIVILEGED = [
    '*', '*/delete', '*/write',
    'Microsoft.Authorization/denyAssignments/delete', 'Microsoft.Authorization/denyAssignments/write',
    'Microsoft.Authorization/roleAssignments/delete', 'Microsoft.Authorization/roleAssignments/write',
    'Microsoft.Authorization/roleDefinitions/delete', 'Microsoft.Authorization/roleDefinitions/write',
];

export interface Way { id: string; label: string; reason: string; source: string; test: RegExp }

// Control plane operations that let an identity reach more than its roles say. From the rules in
// Libre DevOps' copilot-agents (MIT): m365/skills/rbac-role-check/references/escalation.json. The PIM
// requests and the federated credential are added. generateUserDelegationKey is taken out: a link
// signed with that key never opens more than the roles of the identity that asked for it.
export const WAYS: Way[] = [
    {
        id: 'grant', label: 'Assign roles',
        reason: 'The identity can give itself another role, or add operations to a custom role it already has.',
        source: 'https://learn.microsoft.com/en-us/azure/role-based-access-control/role-definitions#privileged-administrator-role-definition',
        test: /^microsoft\.authorization\/((roleassignments|roledefinitions|roleassignmentschedulerequests|roleeligibilityschedulerequests)\/write|elevateaccess\/action)$/,
    },
    {
        id: 'identity', label: 'Use other identities',
        reason: 'The identity can attach a managed identity to a resource it controls, or add a federated credential that trusts its own workload. Either way it gets every role that managed identity has.',
        source: 'https://learn.microsoft.com/en-us/entra/identity/managed-identities-azure-resources/managed-identity-best-practice-recommendations',
        test: /^microsoft\.managedidentity\/userassignedidentities\/(assign\/action|federatedidentitycredentials\/write)$/,
    },
    {
        id: 'code', label: 'Run code',
        reason: 'Code that runs on a resource can use every managed identity attached to that resource.',
        source: 'https://learn.microsoft.com/en-us/entra/identity/managed-identities-azure-resources/managed-identity-best-practice-recommendations',
        test: /\/(diagnostic)?runcommands?\/(action|write)$|^microsoft\.compute\/virtualmachines\/extensions\/write$|^microsoft\.compute\/virtualmachinescalesets\/(virtualmachines\/)?extensions\/write$|^microsoft\.hybridcompute\/machines\/extensions\/write$|^microsoft\.resources\/deploymentscripts\/write$/,
    },
    {
        id: 'keys', label: 'Read or change keys',
        reason: 'A key or a token works without a role, so it opens data that the role itself does not grant.',
        source: 'https://learn.microsoft.com/en-us/azure/role-based-access-control/role-definitions#data-actions-example',
        test: /\/(?!generateuserdelegationkey\/)(list|get|fetch|generate|retrieve|regenerate|rotate)[a-z]*(keys?|secrets?|credentials?|passwords?|sas|sasuris?|sasurl|tokens?|connectionstrings?)(\/action)?$/,
    },
];

/** The ways an operation opens. A wildcard opens those of everything it means. */
export function waysOf(data: Pick<RoleData, 'operations'>, op: Operation): Way[] {
    if (op.data) return [];
    const names = op.name.includes('*') ? expand(data.operations.values(), op) : [op.name.toLowerCase()];
    return WAYS.filter((w) => names.some((n) => w.test.test(n)));
}

// ---- What was pasted ----

export interface Paste {
    operations: Operation[];
    /** Looks like an operation of a known resource provider, but is not on the list. */
    unknown: string[];
    /** Granted by a role and blocked by a deny assignment. */
    denied: string[];
    /** Where the errors were: "a resource group". Never a name or an id. */
    scopes: string[];
    /** A storage error that names no operation. */
    storage: boolean;
    /** A pasted role definition has NotActions or NotDataActions. */
    subtracts: boolean;
}

// The lists in a role definition, as JSON, Bicep or Terraform.
const LISTS = /\b(not_?)?(data_?)?actions"? ?[:=] ?\[([^\][]*)(?:\]|$)/gi;
const OPERATION = /(?<![\w/.*-])(?:[A-Za-z][\w-]*(?:\.[\w-]+)+(?:\/[\w.:{}$*-]+)+|\*\/(?:read|write|delete|action)(?![\w/]))/g;

// A log puts a time, a colour code or Terraform's bar in front of a line, and JSON escapes quotes and line ends.
const flatten = (text: string) => text
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/\\u0027/gi, "'").replace(/\\[rnt]/g, ' ').replace(/\\"/g, '"')
    .replace(/^[ \t]*(?:\d{4}-\d\d-\d\dT[\d:.]+Z)?[ \t]*[│|╷╵]?/gm, ' ')
    .replace(/\s+/g, ' ');

/** "a resource group", from the scope in an error. */
export function scopeLevel(scope: string): string {
    // An error about a role assignment gives the address of the assignment, not of what it is on.
    const path = scope.trim().replace(/\/(providers\/)?Microsoft\.Authorization\/.*$/i, '');
    const resource = path.match(/^\/subscriptions\/[^/]*\/(?:resourceGroups\/[^/]*\/)?providers\/(.+)$/i)?.[1];
    if (resource) {
        const parts = resource.split('/providers/').at(-1)!.split('/');
        return `a resource (${[parts[0], ...parts.slice(1).filter((_, i) => i % 2 === 0)].join('/')})`;
    }
    if (/^\/providers\/Microsoft\.Management\/managementGroups\//i.test(path)) return 'a management group';
    if (/^\/subscriptions\/[^/]*\/resourceGroups\//i.test(path)) return 'a resource group';
    if (/^\/subscriptions\//i.test(path)) return 'a subscription';
    return path === '' || path === '/' ? 'the root scope' : '';
}

export function readPaste(text: string, data: RoleData): Paste {
    const denied: string[] = [];
    // "has permission to perform action 'A' on scope 'B'; however, ..." names one the identity already has.
    let flat = flatten(text).replace(
        /has permission to perform action '([^']+)' on scope '[^']*' ?; however, (it does|it doesn't|the access is denied because of the deny assignment)/gi,
        (_, held: string, why: string) => {
            if (/deny/i.test(why)) denied.push(data.operations.get(held.toLowerCase())?.name ?? held);
            return ` however, ${why}`;
        },
    );

    const operations = new Map<string, Operation>();
    const unknown = new Map<string, string>();
    let providers: Set<string> | undefined;
    /** `plane` is set for a name out of a role definition: the list it is in says which plane it is on. */
    const add = (name: string, plane?: boolean) => {
        const key = name.toLowerCase();
        const known = data.operations.get(key);
        if (known) { operations.set(key, known); return; }
        if (name.split('*').length === 2) {
            // One wildcard is the most an action string can have. It is read on the plane where it matches something.
            const op = (plane === undefined ? [false, true] : [plane]).map((d) => ({ name, data: d }))
                .find((o) => expand(data.operations.values(), o).length);
            if (op) { operations.set(`${key} ${op.data}`, op); return; }
        }
        if (plane === undefined) {
            if (!/\/(read|write|delete|action|\*)$/.test(key)) return;
            providers ??= new Set([...data.operations.keys()].map((k) => k.slice(0, k.indexOf('/'))));
            if (!key.startsWith('microsoft.') && !providers.has(key.slice(0, key.indexOf('/')))) return;
        }
        unknown.set(key, name);
    };

    let subtracts = false;
    flat = flat.replace(LISTS, (_, not: string | undefined, plane: string | undefined, list: string) => {
        const entries = (list.match(/[^\s,"']+/g) ?? []).filter((name) => name === '*' || name.includes('/'));
        if (not) subtracts ||= entries.length > 0;
        else for (const name of entries) add(name, Boolean(plane));
        return ' ';
    });
    for (const [raw] of flat.matchAll(OPERATION)) add(raw.replace(/[.:]+$/, ''));

    const scopes = [...flat.matchAll(/(?:over scope|linked scope ?\(?s?\)?|Resource:) ?'([^']*)'/gi)]
        .flatMap(([, list]) => list.split(/,(?=\/)/)).map(scopeLevel).filter(Boolean);
    return {
        operations: [...operations.values()],
        unknown: [...unknown.values()],
        denied: [...new Set(denied)],
        scopes: [...new Set(scopes)],
        storage: /AuthorizationPermissionMismatch|not authorized to perform this operation using this permission/i.test(flat),
        subtracts,
    };
}

/** An operation as text that readPaste reads back the same. A wildcard says its plane, because its name does not. */
export const asText = (op: Operation) => (op.data && op.name.includes('*') ? `dataActions = ["${op.name}"]` : op.name);

// ---- What to paste ----

export const CUSTOM = 'Custom Pipeline Operator';
export type Choice = { role: string } | { operations: Operation[] };

/** Roles the module stops from being handed on, by itself: constrained_delegation_role_ids in its variables. */
export const GUARDED = ['Owner', 'User Access Administrator', 'Role Based Access Control Administrator'];

const quote = (text: string) => `"${text.replace(/[\\"]/g, '\\$&').replace(/([$%])\{/g, '$1$1{')}"`;
const label = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(?=\d)/, 'role_');
const names = (operations: Operation[], data: boolean) => operations.filter((o) => o.data === data).map((o) => o.name).sort((a, b) => a.localeCompare(b));

function hclList(key: string, values: string[], indent: string): string[] {
    return values.length ? [`${indent}${key} = [`, ...values.map((v) => `${indent}  ${quote(v)},`), `${indent}]`] : [];
}

export function terraform(choice: Choice, principal: string): string {
    const custom = 'operations' in choice;
    const variable = (name: string, description: string) => [`variable "${name}" {`, '  type        = string', `  description = "${description}"`, '}', ''];
    const definition = custom ? [
        '  role_definitions = {',
        `    ${quote(CUSTOM)} = {`,
        '      scope = var.definition_scope_id',
        '      permissions = {',
        ...hclList('actions', names(choice.operations, false), '        '),
        ...hclList('data_actions', names(choice.operations, true), '        '),
        '      }',
        '    }',
        '  }',
        '',
    ] : [];
    const width = custom ? 20 : 14;
    const field = (key: string, value: string) => `      ${key.padEnd(width)} = ${value}`;
    return [
        ...variable('scope_id', 'Resource id to assign the role on: the scope in the error, or one above it.'),
        ...variable('principal_id', 'Object id of the identity that gets the role.'),
        ...(custom ? variable('definition_scope_id', 'Subscription or resource group that holds the custom role.') : []),
        'module "role_assignment" {',
        '  source  = "libre-devops/role-assignment/azurerm"',
        '  version = "~> 5.0"',
        '',
        ...definition,
        '  role_assignments = {',
        `    ${label(custom ? CUSTOM : choice.role)} = {`,
        field('scope', 'var.scope_id'),
        field('principal_ids', '[var.principal_id]'),
        field('principal_type', quote(principal)),
        custom ? field('role_definition_keys', `[${quote(CUSTOM)}]`) : field('role_names', `[${quote(choice.role)}]`),
        '    }',
        '  }',
        '}',
        '',
    ].join('\n');
}

export function azureCli(choice: Choice, principal: string): string {
    const custom = 'operations' in choice;
    const definition = custom ? JSON.stringify({
        Name: CUSTOM,
        Description: 'Only the operations a pipeline needs.',
        Actions: names(choice.operations, false),
        DataActions: names(choice.operations, true),
        AssignableScopes: ['ROLE_SCOPE'],
    }, null, 2).replace(/\$/g, '\\$').replace('ROLE_SCOPE', '$ROLE_SCOPE') : '';
    return [
        'OBJECT_ID="<object id of the identity>"',
        'SCOPE="<resource id to assign the role on>"',
        ...(custom ? [
            'ROLE_SCOPE="/subscriptions/<subscription id>"',
            '',
            'cat > custom-role.json <<EOF',
            definition,
            'EOF',
            'az role definition create --role-definition custom-role.json',
        ] : []),
        '',
        'az role assignment create \\',
        '  --assignee-object-id "$OBJECT_ID" \\',
        `  --assignee-principal-type ${principal} \\`,
        `  --role "${custom ? CUSTOM : choice.role}" \\`,
        '  --scope "$SCOPE"',
        '',
    ].join('\n');
}
