// Reads the output of `terraform show -json tfplan` and sorts the changes for a reviewer.
// No imports, so it runs under node --test.
//
// The format is internal/command/jsonplan in hashicorp/terraform, read at v1.17.3, and
// https://developer.hashicorp.com/terraform/internals/json-format. A plan holds secrets in plain
// text, so what leaves this file is display text only: a value marked sensitive on either side of a
// change is replaced here, and prior_state, planned_values, variables and configuration are never read.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Tree = Record<string, unknown>;
type Path = (string | number)[];

export const SENSITIVE = '(sensitive)';
export const UNKNOWN = '(known after apply)';
export const NOT_SET = '(not set)';
export const SHOW_COMMAND = 'terraform show -json tfplan > plan.json';

export type Kind = 'destroy' | 'replace' | 'forget' | 'other' | 'update' | 'create' | 'read' | 'none';

/** One attribute that differs, as text to show. */
export interface Diff { path: Path; name: string; now: string; next: string; unknown: boolean }

export interface Change {
    id: string;
    address: string;
    kind: Kind;
    /** "Replace", "Destroy". The words Terraform uses, when this page does not know the action. */
    label: string;
    /** What happens to the object, for the changes that lose one. */
    effect: string;
    reason: string;
    /** Names of the attributes that force a replace. */
    forcedBy: string[];
    /** The same attributes with their values, then everything else that differs. */
    forced: Diff[];
    diffs: Diff[];
    /** An update with nothing to list says why. */
    note: string;
    previous?: string;
    /** The import id, or '' when the import has none. */
    importId?: string;
}

export interface Output { name: string; label: string; now: string; next: string }

export interface Plan {
    terraform: string;
    format: string;
    errored: boolean;
    incomplete: boolean;
    deferred: number;
    changes: Change[];
    drift: Change[];
    outputs: Output[];
    /** Actions of a provider that the apply runs, by address. */
    actions: string[];
}

export interface Refusal { title: string; text: string; command?: string }
export type Reading = { plan: Plan; refused?: undefined } | { refused: Refusal; plan?: undefined };

const isObject = (v: unknown): v is Tree => typeof v === 'object' && v !== null && !Array.isArray(v);
const own = (v: unknown, key: string | number): unknown => (typeof v === 'object' && v !== null && Object.hasOwn(v, key) ? (v as Tree)[key] : undefined);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const objects = (v: unknown): Tree[] => (Array.isArray(v) ? v.filter(isObject) : []);
const keysOf = (...trees: unknown[]) => [...new Set(trees.flatMap((t) => (isObject(t) ? Object.keys(t) : [])))].sort();
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// before_sensitive, after_sensitive and after_unknown have the shape of the value, with true where the
// mark is. False, {} and [] sit in the same places and mean nothing is marked.
const marked = (mask: unknown): boolean => mask === true || (typeof mask === 'object' && mask !== null && Object.values(mask).some(marked));

function merge(a: unknown, b: unknown): unknown {
    if (a === true || b === true) return true;
    if (Array.isArray(a) || Array.isArray(b)) {
        // A list on one side and an object on the other: no key matches, so a mark on either hides both.
        if (isObject(a) || isObject(b)) return marked(a) || marked(b);
        const [x, y] = [a, b].map((v) => (Array.isArray(v) ? v : []));
        return Array.from({ length: Math.max(x.length, y.length) }, (_, i) => merge(x[i], y[i]));
    }
    const keys = keysOf(a, b);
    return keys.length ? Object.fromEntries(keys.map((k) => [k, merge(own(a, k), own(b, k))])) : false;
}
/** The mark on one element. An insert moves every element after it, so a mark on one covers them all. */
const element = (mask: unknown): unknown => (Array.isArray(mask) ? mask.reduce(merge, false) : mask);

/** Shortest marked string looked for in the rest of its resource. A shorter one is likely to be there by chance. */
const SHORTEST = 6;

/** The strings under a mark. */
function markedStrings(value: unknown, mask: unknown, out: Set<string>): Set<string> {
    if (typeof value === 'string') { if (mask === true && value.length >= SHORTEST) out.add(value); }
    else if (typeof value === 'object' && value !== null && mask) for (const [k, v] of Object.entries(value)) markedStrings(v, mask === true || own(mask, k), out);
    return out;
}

/** Marks every copy of those strings. Terraform prints them: terraform_data.output repeats input without its marks. */
function copies(value: unknown, secrets: Set<string>): unknown {
    if (typeof value === 'string') return secrets.has(value);
    if (Array.isArray(value)) return value.map((v) => copies(v, secrets));
    return isObject(value) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copies(v, secrets)])) : false;
}

const attribute = (key: string) => (/^[A-Za-z_][\w-]*$/.test(key) ? key : JSON.stringify(key));

export function pathName(path: Path): string {
    return path.map((step, i) => {
        if (typeof step === 'number') return `[${step}]`;
        const name = attribute(step);
        return name !== step ? `[${name}]` : i ? `.${step}` : step;
    }).join('');
}

function show(value: unknown, secret: unknown, unknown: unknown, nested = false): string {
    if (secret === true) return SENSITIVE;
    if (unknown === true) return UNKNOWN;
    if (value === null || value === undefined) return nested ? 'null' : NOT_SET;
    if (Array.isArray(value)) return `[${value.map((v, i) => show(v, element(secret), own(unknown, i), true)).join(', ')}]`;
    if (isObject(value)) {
        const keys = keysOf(value, unknown).filter((k) => Object.hasOwn(value, k) || marked(own(unknown, k)));
        return keys.length ? `{ ${keys.map((k) => `${attribute(k)} = ${show(own(value, k), secret && own(secret, k), own(unknown, k), true)}`).join(', ')} }` : '{}';
    }
    return JSON.stringify(value);
}

/** Longest value shown whole. */
export const MAX_SHOWN = 240;

/** Cuts long values to the part round the first difference. */
function clip(now: string, next: string): [string, string] {
    let at = 0;
    while (at < now.length && now[at] === next[at]) at += 1;
    const from = Math.max(0, at - 40);
    return [now, next].map((t) => (t.length <= MAX_SHOWN ? t
        : `${from ? '... ' : ''}${t.slice(from, from + MAX_SHOWN)} ... (${t.length.toLocaleString('en-GB')} characters)`)) as [string, string];
}

function compare(path: Path, before: unknown, after: unknown, secret: unknown, unknown: unknown, out: Diff[]): void {
    if (!marked(unknown) && same(before, after)) return;
    const push = (to: Path, b: unknown, a: unknown, mask: unknown, later: unknown) => {
        const [now, next] = clip(show(b, mask, false), later === true ? UNKNOWN : show(a, mask, later));
        out.push({ path: to, name: pathName(to), now, next, unknown: later === true });
    };
    if (secret === true || unknown === true) return push(path, before, after, secret, unknown);
    if (isObject(before) && isObject(after)) {
        for (const key of keysOf(before, after, unknown)) {
            compare([...path, key], own(before, key), own(after, key), own(secret, key), own(unknown, key), out);
        }
        return;
    }
    if (!Array.isArray(before) || !Array.isArray(after) || ![...before, ...after].every(isObject)) return push(path, before, after, secret, unknown);

    // Blocks. Drop the ones that are on both sides wherever they sit, then compare what is left.
    const mask = element(secret);
    const [was, will] = [before, after].map((list) => list.map((v) => JSON.stringify(v)));
    const left = [...before.keys()];
    const kept: number[] = [];
    const added = [...after.keys()].filter((i) => {
        if (marked(own(unknown, i))) return true;
        const match = left.findIndex((j) => was[j] === will[i]);
        if (match >= 0) kept.push(...left.splice(match, 1));
        return match < 0;
    });
    // Same blocks in another order. Order counts in a list, and a set is always written in one order.
    if (kept.some((j, i) => j < kept[i - 1])) return push(path, before, after, secret, unknown);
    if (before.length === after.length && same(left, added)) {
        for (const i of left) compare([...path, i], before[i], after[i], mask, own(unknown, i), out);
        return;
    }
    for (const i of left) push([...path, i], before[i], undefined, mask, false);
    for (const i of added) push([...path, i], undefined, after[i], mask, own(unknown, i));
}

/**
 * A path from replace_paths, as far as it names attributes. A step into a set is the element itself,
 * which can be a secret, so the path stops at the set. It also stops at anything marked sensitive.
 */
function attributePath(steps: unknown, before: unknown, after: unknown, secret: unknown): Path {
    const path: Path = [];
    for (const step of Array.isArray(steps) ? steps : []) {
        const inList = Array.isArray(before) || Array.isArray(after);
        if (secret === true || typeof step !== (inList ? 'number' : 'string')) break;
        path.push(step);
        [before, after] = [own(before, step), own(after, step)];
        secret = inList ? element(secret) : own(secret, step);
    }
    return path;
}

const covers = (a: Path, b: Path) => a.every((step, i) => i >= b.length || step === b[i]);

const KINDS: Record<string, { kind: Kind; label: string; effect?: string }> = {
    'delete,create': { kind: 'replace', label: 'Replace', effect: 'Destroyed first, then created again.' },
    'create,delete': { kind: 'replace', label: 'Replace', effect: 'The new one is created first, then the old one is destroyed.' },
    'forget,create': { kind: 'replace', label: 'Replace', effect: 'The old one is dropped from the state and left in place, then a new one is created.' },
    'create,forget': { kind: 'replace', label: 'Replace', effect: 'A new one is created, then the old one is dropped from the state and left in place.' },
    delete: { kind: 'destroy', label: 'Destroy' },
    forget: { kind: 'forget', label: 'Forget', effect: 'Dropped from the state and left in place. Terraform no longer manages it.' },
    update: { kind: 'update', label: 'Change' },
    create: { kind: 'create', label: 'Create' },
    read: { kind: 'read', label: 'Read' },
    'no-op': { kind: 'none', label: 'No change' },
};

const REASONS: Record<string, string> = {
    replace_because_cannot_update: '',
    replace_because_tainted: 'It is marked as tainted.',
    replace_by_request: 'Asked for with -replace.',
    replace_by_triggers: 'Something in its replace_triggered_by changes.',
    delete_because_no_resource_config: 'It is no longer in the configuration.',
    delete_because_wrong_repetition: 'The resource changed between count, for_each and neither, so this address is gone.',
    delete_because_count_index: 'Its index is past the end of count.',
    delete_because_each_key: 'Its key is no longer in for_each.',
    delete_because_no_module: 'Its module instance is no longer in the configuration.',
    delete_because_no_move_target: 'It was moved to an address that is not in the configuration.',
    read_because_config_unknown: 'Its arguments are known only after apply.',
    read_because_dependency_pending: 'It depends on a resource that changes.',
    read_because_check_nested: 'A check block reads it again.',
};

function readChange(raw: Tree, id: string): Change {
    const change = isObject(raw.change) ? raw.change : {};
    const { before, after, after_unknown: unknown } = change;
    const declared = merge(change.before_sensitive, change.after_sensitive);
    const secrets = markedStrings(after, declared, markedStrings(before, declared, new Set()));
    const secret = secrets.size ? merge(declared, merge(copies(before, secrets), copies(after, secrets))) : declared;
    const words = (Array.isArray(change.actions) ? change.actions : []).map(String);
    const known = Object.hasOwn(KINDS, words.join()) ? KINDS[words.join()] : undefined;
    const kind = known?.kind ?? 'other';
    const code = text(raw.action_reason);
    const deposed = text(raw.deposed);

    const all: Diff[] = [];
    // The other kinds have only one side, or two that are equal.
    if (kind === 'replace' || kind === 'update') compare([], before, after, secret, unknown, all);
    const paths = kind === 'replace' && Array.isArray(change.replace_paths)
        ? change.replace_paths.map((p) => attributePath(p, before, after, secret)).filter((p) => p.length) : [];
    const forces = (d: Diff) => paths.some((p) => covers(p, d.path));
    const note = kind !== 'update' || all.length ? ''
        : same(change.before_sensitive || {}, change.after_sensitive || {}) ? 'No difference found in the values. Read this one with terraform show tfplan.'
            : 'The values stay the same. Only what is marked sensitive changes.';
    const importing = isObject(change.importing) ? change.importing : undefined;
    return {
        id,
        address: text(raw.address) || '(no address)',
        kind,
        label: known?.label ?? (words.join(' and ') || 'Unknown action'),
        effect: known?.effect ?? '',
        reason: [
            deposed && `It is left over from a replace that did not finish (deposed object ${deposed}).`,
            code && (Object.hasOwn(REASONS, code) ? REASONS[code] : `Reason: ${code}.`),
        ].filter(Boolean).join(' '),
        forcedBy: [...new Set(paths.map(pathName))],
        forced: all.filter(forces),
        diffs: all.filter((d) => !forces(d)),
        note,
        previous: text(raw.previous_address) || undefined,
        // The import id of a random_password is the password.
        importId: importing && (secrets.has(text(importing.id)) ? SENSITIVE : text(importing.id)),
    };
}

function readOutput(name: string, change: Tree): Output {
    const secret = merge(change.before_sensitive, change.after_sensitive);
    const words = (Array.isArray(change.actions) ? change.actions : []).join();
    const [now, next] = clip(show(change.before, secret, false), change.after_unknown === true ? UNKNOWN : show(change.after, secret, change.after_unknown));
    const label = { create: 'Add', update: 'Change', delete: 'Remove' }[words] ?? words;
    return { name, label, now: words === 'create' ? NOT_SET : now, next: words === 'delete' ? NOT_SET : next };
}

const refuse = (title: string, rest: string, command?: string): Reading => ({ refused: { title, text: `Nothing was read. ${rest}`, command } });
const BINARY = refuse('This is the binary plan file', 'Turn it into JSON and drop that file here:', SHOW_COMMAND);

/** Reads the text of a plan. */
export function readPlan(source: string): Reading {
    if (!source.trim()) return refuse('The file is empty', 'Make it again:', SHOW_COMMAND);
    if (source.startsWith('PK\u0003\u0004')) return BINARY;
    const log = refuse('This is the log of terraform plan -json, not the plan', 'Save the plan with terraform plan -out tfplan, then run:', SHOW_COMMAND);
    let raw: unknown;
    try {
        raw = JSON.parse(source);
    } catch {
        return /^\s*\{"@level"/.test(source) ? log : refuse('This is not JSON, or part of it is missing', 'Make the file again:', SHOW_COMMAND);
    }
    const has = (key: string) => isObject(raw) && Object.hasOwn(raw, key);
    if (has('@level')) return log;
    if (has('remote_plan_format')) return refuse('This is a saved HCP Terraform plan, which only points at the run', 'In the folder you planned in, run:', SHOW_COMMAND);
    const isPlan = ['resource_changes', 'planned_values', 'output_changes', 'configuration'].some(has);
    if (has('lineage') || (has('values') && !isPlan)) return refuse('This is a state file, not a plan', 'Make a plan and drop the output of:', SHOW_COMMAND);
    if (!isObject(raw) || !isPlan || !has('format_version')) return refuse('This is JSON, but not a plan', 'Drop the output of:', SHOW_COMMAND);
    const format = text(raw.format_version);
    if (format.split('.')[0] !== '1') {
        return refuse(`This page does not read plan format ${format || 'unknown'}`, 'It reads format 1, which Terraform 1.1 and later write. Read this plan with:', 'terraform show tfplan');
    }
    const outputs = isObject(raw.output_changes) ? raw.output_changes : {};
    return {
        plan: {
            terraform: text(raw.terraform_version),
            format,
            errored: raw.errored === true,
            incomplete: raw.complete === false,
            deferred: objects(raw.deferred_changes).length,
            changes: objects(raw.resource_changes).map((c, i) => readChange(c, `${i}`)),
            drift: objects(raw.resource_drift).map((c, i) => readChange(c, `drift-${i}`)),
            outputs: Object.keys(outputs).sort().map((name) => readOutput(name, isObject(outputs[name]) ? outputs[name] : {})).filter((o) => o.label !== 'no-op'),
            actions: objects(raw.action_invocations).map((a) => text(a.address)).filter(Boolean),
        },
    };
}

/** Reads a file. Windows PowerShell 5.1 writes UTF-16 when it redirects with ">". */
export function readPlanFile(bytes: Uint8Array): Reading {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) return BINARY;
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
    return readPlan(new TextDecoder(encoding).decode(bytes));
}

export const DEFAULT_IGNORED = 'LastUpdated';
export const tagKeys = (typed: string) => typed.split(',').map((k) => k.trim()).filter(Boolean);

export interface Review {
    /** What the apply destroys, replaces or forgets, and any action this page does not know. */
    losses: Change[];
    updates: Change[];
    /** Updates where every difference is an ignored tag key. */
    tagOnly: Change[];
    creates: Change[];
    moves: Change[];
    imports: Change[];
    reads: Change[];
    /** Changed outside Terraform. */
    drift: Change[];
    unchanged: number;
}

const LOSSES: Kind[] = ['destroy', 'replace', 'forget', 'other'];

export function review(plan: Plan, ignored: string[]): Review {
    const of = (kind: Kind) => plan.changes.filter((c) => c.kind === kind);
    // tags_all is the AWS provider's copy of tags with the default tags added.
    const isNoise = (c: Change) => c.diffs.length > 0
        && c.diffs.every(({ path }) => path.length === 2 && (path[0] === 'tags' || path[0] === 'tags_all') && ignored.includes(String(path[1])));
    const updates = of('update');
    return {
        losses: LOSSES.flatMap(of),
        updates: updates.filter((c) => !isNoise(c)),
        tagOnly: updates.filter(isNoise),
        creates: of('create'),
        // A -refresh-only plan lists its moves with the drift.
        moves: [...plan.changes, ...plan.drift.filter((c) => c.kind === 'none')].filter((c) => c.previous),
        imports: plan.changes.filter((c) => c.importId !== undefined),
        reads: of('read'),
        drift: plan.drift.filter((c) => c.kind !== 'none'),
        unchanged: of('none').filter((c) => !c.previous && c.importId === undefined).length,
    };
}

export interface Count { label: string; count: number }

/** What there is, in the order of the review. Zeros are left out. */
export function counts(plan: Plan, found: Review): Count[] {
    const losses = (kind: Kind) => found.losses.filter((c) => c.kind === kind).length;
    return [
        { label: 'destroyed', count: losses('destroy') },
        { label: 'replaced', count: losses('replace') },
        { label: 'forgotten', count: losses('forget') },
        { label: 'with an unknown action', count: losses('other') },
        { label: 'changed', count: found.updates.length },
        { label: 'changed in ignored tags only', count: found.tagOnly.length },
        { label: 'created', count: found.creates.length },
        { label: 'moved', count: found.moves.length },
        { label: 'imported', count: found.imports.length },
        { label: 'changed outside Terraform', count: found.drift.length },
        { label: plan.outputs.length === 1 ? 'output changed' : 'outputs changed', count: plan.outputs.length },
    ].filter((c) => c.count > 0);
}

/** Most rows in the summary. GitHub takes 65,536 characters in one comment. */
export const MAX_ROWS = 200;

/** An address as inline code in a Markdown table: a pipe ends a cell, a backtick ends the code. */
function code(value: string): string {
    const fence = '`'.repeat(Math.max(0, ...[...value.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
    const pad = fence.length > 1 ? ' ' : '';
    return `${fence}${pad}${value.replaceAll('|', '\\|')}${pad}${fence}`;
}

/** Markdown for the pull request. Addresses, attribute names and counts, never a value. */
export function summary(plan: Plan, found: Review): string {
    const list = counts(plan, found).map((c) => `${c.count.toLocaleString('en-GB')} ${c.label}`).join(', ');
    const rows = found.losses.slice(0, MAX_ROWS).map((c) => {
        const why = [c.forcedBy.length ? `Forced by ${c.forcedBy.map(code).join(', ')}.` : '', c.reason.replaceAll('|', '\\|')].filter(Boolean).join(' ');
        return `| ${c.label} | ${code(c.address)} | ${why} |`;
    });
    const more = found.losses.length - rows.length;
    return [
        '### Plan review',
        plan.errored ? 'Terraform reported an error while planning, so this is incomplete.' : '',
        !plan.errored && plan.incomplete ? 'Terraform marks this plan as incomplete: another plan and apply is needed after it.' : '',
        list ? `${list}.` : 'No changes.',
        rows.length ? ['| Action | Resource | Why |', '|:--|:--|:--|', ...rows].join('\n') : 'Nothing is destroyed, replaced or forgotten.',
        more > 0 ? `${more.toLocaleString('en-GB')} more are not listed here.` : '',
        plan.actions.length ? `The apply also runs ${plan.actions.length === 1 ? 'an action' : `${plan.actions.length} actions`}: ${plan.actions.slice(0, MAX_ROWS).map(code).join(', ')}.` : '',
    ].filter(Boolean).join('\n\n') + '\n';
}

// Written for this page. The attributes and what forces a replace are from azurerm 5.16.0.
const change = (address: string, actions: string[], before: Json, after: Json, more: Tree = {}, top: Tree = {}): Tree =>
    ({ address, mode: 'managed', change: { actions, before, after, after_unknown: {}, before_sensitive: {}, after_sensitive: {}, ...more }, ...top });
const stamped = (address: string) => change(address, ['update'],
    { tags: { CostCentre: '1234', LastUpdated: '2026-12-18T09:12:44Z' } }, { tags: { CostCentre: '1234', LastUpdated: '2026-12-25T10:02:31Z' } });
const GROUP = '/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-ldo-uks-dev-001';
const ACCOUNT = { account_replication_type: 'ZRS', account_tier: 'Standard', location: 'uksouth', resource_group_name: 'rg-ldo-uks-dev-001' };

export const EXAMPLE = JSON.stringify({
    format_version: '1.2',
    terraform_version: '1.17.3',
    resource_drift: [
        change('azurerm_linux_web_app.api', ['update'], { https_only: true, name: 'app-ldo-uks-dev-001' }, { https_only: false, name: 'app-ldo-uks-dev-001' }),
    ],
    resource_changes: [
        stamped('azurerm_resource_group.this'),
        stamped('azurerm_virtual_network.this'),
        stamped('azurerm_log_analytics_workspace.this'),
        change('azurerm_key_vault_secret.storage', ['update'], { name: 'storage-connection', value: 'made-up-before', version: '0f1e2d3c4b5a' }, { name: 'storage-connection' },
            { after_unknown: { value: true, version: true }, before_sensitive: { value: true }, after_sensitive: { value: true } }),
        change('azurerm_linux_web_app.api', ['update'],
            { app_settings: { LOG_LEVEL: 'Debug' }, https_only: false, site_config: [{ always_on: false, minimum_tls_version: '1.2' }] },
            { app_settings: { LOG_LEVEL: 'Information' }, https_only: true, site_config: [{ always_on: true, minimum_tls_version: '1.2' }] }),
        change('azurerm_log_analytics_workspace.old', ['forget'], { name: 'log-ldo-uks-dev-old' }, null, {}, { action_reason: 'delete_because_no_resource_config' }),
        change('azurerm_private_endpoint.blob', ['create'], null, { name: 'pep-ldo-uks-dev-001' }),
        change('azurerm_role_assignment.old_pipeline', ['delete'], { role_definition_name: 'Contributor' }, null, {}, { action_reason: 'delete_because_no_resource_config' }),
        change('azurerm_storage_management_policy.this', ['create'], null, {}),
        change('azurerm_subnet.app', ['no-op'], { name: 'snet-app' }, { name: 'snet-app' }, { importing: { id: `${GROUP}/providers/Microsoft.Network/virtualNetworks/vnet-ldo-uks-dev-001/subnets/snet-app` } }),
        change('module.identity.azurerm_user_assigned_identity.this', ['no-op'], { name: 'id-ldo-uks-dev-001' }, { name: 'id-ldo-uks-dev-001' }, {}, { previous_address: 'azurerm_user_assigned_identity.api' }),
        change('module.storage.azurerm_storage_account.this["data"]', ['delete', 'create'],
            { ...ACCOUNT, id: `${GROUP}/providers/Microsoft.Storage/storageAccounts/ldodevdata`, name: 'ldodevdata', primary_access_key: 'made-up', primary_blob_endpoint: 'https://ldodevdata.blob.core.windows.net/' },
            { ...ACCOUNT, name: 'saldouksdev001' },
            { after_unknown: { id: true, primary_access_key: true, primary_blob_endpoint: true }, before_sensitive: { primary_access_key: true }, after_sensitive: { primary_access_key: true }, replace_paths: [['name']] },
            { action_reason: 'replace_because_cannot_update' }),
        change('module.storage.azurerm_storage_container.this["raw"]', ['delete', 'create'],
            { container_access_type: 'private', id: `${GROUP}/providers/Microsoft.Storage/storageAccounts/ldodevdata/blobServices/default/containers/raw`, name: 'raw', storage_account_id: `${GROUP}/providers/Microsoft.Storage/storageAccounts/ldodevdata` },
            { container_access_type: 'private', name: 'raw' },
            { after_unknown: { id: true, storage_account_id: true }, replace_paths: [['storage_account_id']] },
            { action_reason: 'replace_because_cannot_update' }),
    ],
    output_changes: {
        blob_endpoint: { actions: ['update'], before: 'https://ldodevdata.blob.core.windows.net/', after_unknown: true, before_sensitive: false, after_sensitive: false },
        storage_account_name: { actions: ['update'], before: 'ldodevdata', after: 'saldouksdev001', after_unknown: false, before_sensitive: false, after_sensitive: false },
        storage_connection_string: { actions: ['update'], before: 'made-up', after_unknown: true, before_sensitive: true, after_sensitive: true },
    },
    applyable: true,
    complete: true,
    errored: false,
});
