// The azurerm 5 upgrade check: reads Terraform written for azurerm 4 and lists what stops on 5.0, and
// which defaults change under it. No imports from React, so it runs in the browser and under node --test.
//
// What changed is in public/data/azurerm-upgrade.json, which scripts/fetch-azurerm-upgrade.mjs writes
// from the two provider schemas and the provider's 5.0 upgrade guide.
import { ReadError, newestAllowed, readCalls, readTerraform, tokens, type Block, type Body, type Expr } from './module-call-check.ts';

// ---------------------------------------------------------------------------------------------
// What changed

/** Arguments are dotted paths: "site_config.min_tls_version". */
export interface Changes {
    /** The whole resource or data source was removed. What the guide says about it. */
    gone?: string;
    /** What the guide, and the deprecation message of 4.x, say about each argument that was removed. */
    removed?: Record<string, string[]>;
    /** Required in 5.0, and not in 4.x. */
    required?: Record<string, string>;
    /** Removed arguments whose replacement means the opposite, and the replacement. */
    inverted?: Record<string, string>;
    /** Among the removed: still there to read. */
    readable?: string[];
    /** Anything else the guide says. `unset` applies when the code leaves the argument out. */
    changed?: { path: string; text: string; unset?: true; values?: string[] }[];
}
export interface UpgradeData {
    read: string;
    from: string;
    to: string;
    guide: string;
    resource: Record<string, Changes>;
    data: Record<string, Changes>;
    provider: Changes;
}

export const UNSAID = 'The upgrade guide does not say what replaces it.';

// ---------------------------------------------------------------------------------------------
// Files

export interface SourceFile {
    /** Empty for text that was pasted without a name. */
    name: string;
    /** The line of the whole text that its first line is on. */
    from: number;
    text: string;
}

export const fileHeader = (name: string) => `==> ${name.replace(/\s+/g, ' ')} <==`;

/** Splits text at the headers `tail -n +1 *.tf` prints. The files a reader opens are joined the same way. */
export function splitFiles(text: string): SourceFile[] {
    const files: SourceFile[] = [{ name: '', from: 1, text: '' }];
    text.split('\n').forEach((line, i) => {
        const name = /^==> (.+) <==\r?$/.exec(line)?.[1];
        if (name) files.push({ name, from: i + 2, text: '' });
        else files.at(-1)!.text += `${line}\n`;
    });
    return files.filter((f) => f.name || f.text.trim());
}

// ---------------------------------------------------------------------------------------------
// The check

/**
 * stops    azurerm 5 refuses it
 * default  not set here, and the default changes
 * check    set here, and what it accepts or does changes
 * skipped  not checked
 */
export type FindingKind = 'stops' | 'default' | 'check' | 'skipped';
export interface Finding {
    kind: FindingKind;
    title: string;
    /** "azurerm_key_vault.this", or what the line is in when it is not a resource. */
    address: string;
    /** Sentences, with names in backticks and Markdown links. */
    text: string[];
    /** Set when the replacement means the opposite. */
    warning?: string;
    /** The Registry page of a module. */
    url?: string;
    /** In the file, and in the whole text. */
    file: string;
    line: number;
    at: number;
}
export interface Result { findings: Finding[]; /** azurerm resource, data and provider blocks that were read, and the module calls that were judged. */ blocks: number }

/** What one block or object sets, and the line it starts on. */
interface Group { line: number; entries: Entry[] }
/** An argument or a nested block, with each block or object inside it. */
interface Entry { name: string; line: number; value?: Expr; inner: Group[] }

function entries(body: Body): Entry[] {
    const group = (b: Block): Group => ({ line: b.line, entries: entries(b.body) });
    return [
        ...body.attrs.map((a) => ({ name: a.name, line: a.line, value: a.value, inner: objects(a.value) })),
        ...body.blocks.map((b) => (b.type === 'dynamic'
            ? { name: b.labels[0] ?? '', line: b.line, inner: b.body.blocks.filter((c) => c.type === 'content').map(group) }
            : { name: b.type, line: b.line, inner: [group(b)] })),
    ];
}
/** The objects a value can be made of: `subnet = [{ ... }]` sets the same arguments as `subnet { ... }`. */
function objects(e: Expr): Group[] {
    if (e.kind === 'object') return [{ line: e.line, entries: e.items.flatMap((i) => (i.key === null ? [] : [{ name: i.key, line: i.line, value: i.value, inner: objects(i.value) }])) }];
    if (e.kind === 'list') return e.items.flatMap(objects);
    if (e.kind === 'for') return objects(e.value);
    if (e.kind === 'if') return [...objects(e.then), ...objects(e.else)];
    return [];
}

const isNull = (e?: Expr) => e?.kind === 'word' && e.value === 'null';
const own = <T>(table: Record<string, T> | undefined, key: string): T | undefined => (table && Object.hasOwn(table, key) ? table[key] : undefined);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
const last = (path: string) => path.split('.').at(-1)!;

/** The code with every comment and every plain string blanked out, so that a search finds only what Terraform reads. */
function codeOnly(src: string): string {
    let out = '';
    for (const t of tokens(src)) {
        if (t.kind === 'text' && t.value !== undefined) continue;
        out += src.slice(out.length, t.start).replace(/[^\n]/g, ' ') + src.slice(t.start, t.end);
    }
    return out;
}

const INDEX = String.raw`\[(?:[^\[\]]|\[[^\[\]]*\])*\]`;
const REFERENCE = new RegExp(String.raw`(?<![\w.-])(data\.)?(azurerm_\w+)\.[\w-]+((?:\.[\w*-]+|${INDEX})+)`, 'g');
const pathOf = (steps: string) => steps.replace(new RegExp(INDEX, 'g'), '').split('.').filter((s) => s && !/^(\d+|\*)$/.test(s));

function checkFile(file: SourceFile, data: UpgradeData, modules: Record<string, string>, result: Result) {
    const found = new Map<string, Finding>();
    const add = (kind: FindingKind, line: number, address: string, title: string, text: string[], warning?: string) => {
        const key = `${kind} ${line} ${address} ${title}`;
        if (!found.has(key)) found.set(key, { kind, title, address, text: text.filter(Boolean), ...(warning && { warning }), file: file.name, line, at: file.from + line - 1 });
        return found.get(key)!;
    };

    const said = (changes: Changes, path: string) => (changes.removed![path].length ? changes.removed![path] : [UNSAID]);

    function walk({ entries: list, line: blockLine }: Group, changes: Changes, address: string, parent = '') {
        const at = (name: string) => (parent ? `${parent}.${name}` : name);
        const replaced: Finding[] = [];
        for (const e of list) {
            const path = at(e.name);
            const texts = own(changes.removed, path);
            if (texts) {
                // The guide says where the arguments of a removed block went, one by one.
                const inside = (groups: Group[], p: string): string[] => groups.flatMap((g) => g.entries).flatMap((i) => [...(own(changes.removed, `${p}.${i.name}`) ?? []), ...inside(i.inner, `${p}.${i.name}`)]);
                const all = [...new Set([...texts, ...inside(e.inner, path)])];
                replaced.push(add('stops', e.line, address, `Removed: ${path}`, all.length ? all : [UNSAID], inverse(own(changes.inverted, path), e.value)));
                continue;
            }
            for (const c of changes.changed ?? []) {
                if (c.path !== path || c.unset || isNull(e.value)) continue;
                const literal = e.value?.kind === 'text' ? e.value.value : undefined;
                if (c.values && literal !== undefined) {
                    if (c.values.includes(literal)) add('stops', e.line, address, `Value refused: ${path}`, [c.text]);
                } else add('check', e.line, address, `Check: ${path}`, [c.text]);
            }
            for (const inner of e.inner) walk(inner, changes, address, path);
        }
        const isSet = (path: string) => list.some((e) => at(e.name) === path && !isNull(e.value));
        const here = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('.'))) === parent;
        for (const [path, text] of Object.entries(changes.required ?? {})) {
            if (!here(path) || isSet(path)) continue;
            // One change, not two: the old name is set, and this replaces it. The guide often leaves the block out.
            const old = replaced.find((f) => f.text.some((t) => t.includes(`\`${last(path)}\``) || t.includes(`.${last(path)}\``)));
            if (old) old.text.push(`\`${last(path)}\` is required.`);
            else add('stops', blockLine, address, `Now required: ${path}`, [text]);
        }
        for (const c of changes.changed ?? []) {
            if (c.unset && here(c.path) && !isSet(c.path)) add('default', blockLine, address, `Default changes: ${c.path}`, [c.text]);
        }
    }

    for (const block of readTerraform(file.text).blocks) {
        const [type = '', name = ''] = block.labels;
        const kind = block.type === 'resource' || block.type === 'data' ? block.type : undefined;
        if (block.type === 'provider' && type === 'azurerm') {
            result.blocks++;
            walk({ line: block.line, entries: entries(block.body) }, data.provider, 'provider "azurerm"');
        }
        if (!kind || !type.startsWith('azurerm_')) continue;
        result.blocks++;
        const address = `${kind === 'data' ? 'data.' : ''}${type}.${name}`;
        const changes = own(data[kind], type);
        if (changes?.gone !== undefined) add('stops', block.line, address, `Removed: ${type}`, [changes.gone || UNSAID]);
        else if (changes) {
            walk({ line: block.line, entries: entries(block.body) }, changes, address);
            // Terraform checks the names in ignore_changes as well.
            for (const rule of block.body.blocks.filter((b) => b.type === 'lifecycle').flatMap((b) => b.body.attrs)) {
                if (rule.name !== 'ignore_changes' || rule.value.kind !== 'list') continue;
                for (const item of rule.value.items) {
                    const hit = lostIn(changes, pathOf(file.text.slice(item.start, item.end)));
                    if (hit) add('stops', item.line, address, `Removed: ${hit}`, ['It is named in `ignore_changes`.', ...said(changes, hit)]);
                }
            }
        }
    }

    const code = codeOnly(file.text);
    let line = 1;
    let from = 0;
    for (const m of code.matchAll(REFERENCE)) {
        const changes = own(data[m[1] ? 'data' : 'resource'], m[2]);
        const hit = changes && lostIn(changes, pathOf(m[3]));
        if (!hit) continue;
        for (; from < m.index; from++) if (code[from] === '\n') line++;
        add('stops', line, `${m[1] ?? ''}${m[2]}`, `Removed: ${hit}`, ['The expression on this line reads it.', ...said(changes, hit)],
            inverse(own(changes.inverted, hit)));
    }

    for (const call of readCalls(file.text)) {
        const address = `module.${call.name}`;
        const newest = call.module ? own(modules, call.module) : undefined;
        const [provider, name] = call.module?.split('/') ?? [];
        if (provider !== 'azurerm' || !newest) {
            const local = call.source && /^\.\.?\//.test(call.source);
            add('skipped', call.line, address, 'Module not checked', [local ? 'Add the files of the module to this text.' : 'Check which azurerm versions its release allows.']);
            continue;
        }
        const version = call.git ? call.ref : call.body.attrs.find((a) => a.name === 'version')?.value;
        const pin = typeof version === 'string' ? version.replace(/^v/, '') : version?.kind === 'text' ? version.value : undefined;
        const major = pin === undefined ? undefined : majorOf(pin);
        const url = `https://registry.terraform.io/modules/libre-devops/${name}/azurerm/latest`;
        if (major !== undefined && major >= 4 && Number(newest.split('.')[0]) >= 5) result.blocks++;
        if (major !== undefined && major >= 5) continue;
        if (Number(newest.split('.')[0]) < 5) {
            add('skipped', call.line, address, 'Module not checked', [`The newest ${name} is ${newest}. Check which azurerm versions it allows.`]).url = url;
        } else if (major === 4) {
            add('stops', call.line, address, `Module for azurerm 4: ${name}`,
                [`The version is ${pin}. The major version of a Libre DevOps module follows the provider: 5.x is for azurerm 5, and the newest is ${newest}. Its inputs can differ from 4.x.`]).url = url;
        } else {
            add('skipped', call.line, address, major ? 'Module not checked' : 'Module version not read', [`Its 5.x releases are for azurerm 5, and the newest is ${newest}.`]).url = url;
        }
    }
    for (const f of [...found.values()].sort((a, b) => a.at - b.at)) result.findings.push(f);
}

/** The removed argument that a list of names leads to, if any. One that can still be read does not count. */
function lostIn(changes: Changes, names: string[]): string | undefined {
    // No path in the data has more than seven names.
    const paths = names.slice(0, 7).map((_, i) => names.slice(0, i + 1).join('.'));
    return paths.find((p) => own(changes.removed, p) && !changes.readable?.includes(p));
}

function inverse(replacement?: string, value?: Expr): string | undefined {
    if (!replacement) return undefined;
    const set = value?.kind === 'word' && (value.value === 'true' || value.value === 'false') ? value.value : undefined;
    return set
        ? `The meaning is reversed. Write \`${last(replacement)} = ${set === 'true' ? 'false' : 'true'}\`. With ${set} kept, terraform validate passes and the setting is the wrong way round.`
        : `The meaning is reversed. Negate the value for \`${last(replacement)}\`. With it unchanged, terraform validate passes and the setting is the wrong way round.`;
}

/** The major version a constraint or a tag leads to, or undefined when it cannot be told. */
function majorOf(pin: string): number | undefined {
    // The releases of a module are not known here. Those the constraint names and the edges of each major are enough.
    const edges = [...(pin.match(/\d+(?:\.\d+){0,2}/g) ?? []), '3.999.999', '4.999.999', '5.0.0', '5.999.999'].map((v) => [...v.split('.'), '0', '0'].slice(0, 3).join('.'));
    const newest = newestAllowed(pin, [...new Set(edges)]);
    return newest ? Number(newest.split('.')[0]) : undefined;
}

/** Everything in the text that azurerm 5 changes. `modules` has the newest version of each Libre DevOps module, by "provider/name". */
export function check(text: string, data: UpgradeData, modules: Record<string, string>): Result {
    const result: Result = { findings: [], blocks: 0 };
    for (const file of splitFiles(text)) {
        try {
            checkFile(file, data, modules, result);
        } catch (err) {
            if (!(err instanceof ReadError)) throw err;
            result.findings.push({ kind: 'skipped', title: 'File not read', address: file.name, text: [`Terraform cannot read it from here: ${err.message}. Correct it and the check runs again.`], file: file.name, line: err.line, at: file.from + err.line - 1 });
        }
    }
    return result;
}

// ---------------------------------------------------------------------------------------------
// What is shown

export const GROUPS: { kind: FindingKind; title: string }[] = [
    { kind: 'stops', title: 'Stops on azurerm 5.0' },
    { kind: 'default', title: 'Default changes, and the code does not set it' },
    { kind: 'check', title: 'To check by hand' },
    { kind: 'skipped', title: 'Not checked' },
];

/** "7 changes stop this code on azurerm 5.0. 2 defaults change. 5 blocks read." */
export function summary({ findings, blocks }: Result): string {
    const count = (kind: FindingKind) => findings.filter((f) => f.kind === kind).length;
    const [stops, defaults, checks, skipped] = GROUPS.map((g) => count(g.kind));
    if (!blocks && skipped === findings.length) return 'No azurerm code was checked.';
    return [
        stops ? `${plural(stops, 'change')} ${stops === 1 ? 'stops' : 'stop'} this code on azurerm 5.0.` : 'Nothing found that stops on azurerm 5.0.',
        defaults && `${plural(defaults, 'default')} ${defaults === 1 ? 'changes' : 'change'}.`,
        checks && `${plural(checks, 'setting')} to check by hand.`,
        skipped && `${plural(skipped, 'item')} not checked.`,
        blocks && `${plural(blocks, 'block')} read.`,
    ].filter(Boolean).join(' ');
}

const where = (f: Finding) => `${f.file ? `${f.file.replace(/`/g, '')}:` : 'line '}${f.line}`;

/** The result as Markdown, for a ticket or a pull request. */
export function report(result: Result): string {
    const lines = ['## azurerm 5 upgrade check', '', summary(result)];
    for (const { kind, title } of GROUPS) {
        const group = result.findings.filter((f) => f.kind === kind);
        if (!group.length) continue;
        lines.push('', `### ${title}`, '');
        for (const f of group) lines.push(`- ${where(f)}${f.address && ', '}${f.address && `\`${f.address.replace(/[`\r\n]/g, ' ')}\``}: ${[`**${f.title}**.`, f.warning, ...f.text].filter(Boolean).join(' ')}`);
    }
    return `${lines.join('\n')}\n`;
}

/** Made up. It has one of each finding. */
export const EXAMPLE = `==> main.tf <==
resource "azurerm_log_analytics_workspace" "this" {
  name                = "log-ldo-uks-dev-001"
  resource_group_name = "rg-ldo-uks-dev-001"
  location            = "uksouth"

  # Shared keys are off
  local_authentication_disabled = true
}

resource "azurerm_kubernetes_cluster" "this" {
  name                = "aks-ldo-uks-dev-001"
  resource_group_name = "rg-ldo-uks-dev-001"
  location            = "uksouth"
  dns_prefix          = "ldo"

  default_node_pool {
    name       = "system"
    vm_size    = "Standard_D2s_v5"
    node_count = 2
  }

  identity {
    type = "SystemAssigned"
  }
}

resource "azurerm_app_service_plan" "this" {
  name                = "asp-ldo-uks-dev-001"
  resource_group_name = "rg-ldo-uks-dev-001"
  location            = "uksouth"

  sku {
    tier = "Standard"
    size = "S1"
  }
}

==> modules.tf <==
module "key_vault" {
  source  = "libre-devops/keyvault/azurerm"
  version = "~> 4.0"
}
`;
