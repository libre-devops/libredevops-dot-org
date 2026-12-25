// Names for every resource in a workload, and the Terraform locals that build the same names. No React.
//
// Each name comes from fillName in lib/naming.ts, which the generator on the naming convention page
// uses too. The locals come from the same call, with ${var.short} in place of "ldo" and so on, so a
// name and its expression cannot follow different patterns.
import {
    PARENT_ASSETS, azureRule, checkName, fillName, matchesFilter, nameRule, scopeOf, tokenLabel, tokenPatterns, tokensOf, uniqueNote, wrongTokens,
    type AzureNameRule, type AzureResource, type TokenRule,
} from './naming.ts';

export interface Convention {
    resources: readonly AzureResource[];
    tokens: Record<string, TokenRule>;
    rules: readonly AzureNameRule[];
}

export interface Workload { short: string; region: string; environment: string; number: string }

/** One resource. `values` holds its own parts by token: a purpose, a number, or the id of the row it is named after. */
export interface Row { id: string; type: string; values: Record<string, string> }

export interface NamedRow {
    row: Row;
    resource: AzureResource;
    name: string;
    /** The name as Terraform text, without its quotes. */
    expression: string;
    /** The name of its local value: kv_name. */
    local: string;
    /** What is wrong and what to do. The name is one to use when this is empty. */
    problems: string[];
    /** Its length, and what else to know before using it. */
    facts: string[];
}

const TERRAFORM = { infix: '${var.short}', outfix: '${var.loc}', suffix: '${terraform.workspace}', optional: '' };

/** A token's label on this page. */
export function fieldLabel(token: string): string {
    if (token === 'infix') return 'Short code';
    if (token === 'numbering') return 'Number';
    return isParent(token) ? tokenLabel(token).replace(/ name$/, '') : tokenLabel(token);
}

/** Whether a token is the name of another resource. "resource_name" can be any of them. */
export const isParent = (token: string) => token === 'resource_name' || token in PARENT_ASSETS;

export const hasNumber = (resource: AzureResource) => tokensOf(resource.construct).includes('numbering');

/** The parts a row has of its own, apart from its number. */
export const ownTokens = (resource: AzureResource) =>
    tokensOf(resource.construct).filter((t) => !['infix', 'outfix', 'suffix', 'numbering'].includes(t));

/** Whether a row may take its name from this resource. One that is itself named after any resource may not, so no two rows can wait for each other. */
export function canBeParent(token: string, resource: AzureResource, resources: readonly AzureResource[]): boolean {
    if (token === 'resource_name') return !tokensOf(resource.construct).includes('resource_name');
    return resources.find((r) => r.asset === PARENT_ASSETS[token])?.namespace === resource.namespace;
}

export const numberError = (value: string) => (/^\d{1,3}$/.test(value) && Number(value) > 0 ? undefined : 'Use a number from 1 to 999.');

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** Azure keeps some names apart by something the list does not hold: the queue a rule is on, or the scope of a lock. */
const mustDiffer = (resource: AzureResource, scope: string | undefined) => {
    const tokens = tokensOf(resource.construct);
    return tokens.some(isParent) || (tokens.length > 0 && resource.namespace.split('/').length === 2 && !scope?.startsWith('scope of'));
};

/** Every row with its name, in the order given. A row whose type is not in the convention is left out. */
export function nameWorkload(workload: Workload, rows: readonly Row[], { resources, tokens, rules }: Convention): NamedRow[] {
    const patterns = tokenPatterns(tokens);
    const done = new Map<string, NamedRow>();
    const locals = new Set<string>();
    const names = new Set<string>();

    const known = rows.flatMap((row) => {
        const resource = resources.find((r) => r.asset === row.type);
        return resource ? [{ row, resource }] : [];
    });
    // A name that others are built from is worked out before them.
    const rank = ({ construct }: AzureResource) => (tokensOf(construct).includes('resource_name') ? 2 : tokensOf(construct).some(isParent) ? 1 : 0);

    for (const { row, resource } of [...known].sort((a, b) => rank(a.resource) - rank(b.resource))) {
        const problems: string[] = [];
        const values: Record<string, string> = {};
        const references: Record<string, string> = {};
        const free: string[] = [];
        const after: string[] = [];
        for (const token of ownTokens(resource)) {
            if (!isParent(token)) {
                values[token] = references[token] = (row.values[token] ?? '').trim();
                free.push(values[token]);
                continue;
            }
            const parent = done.get(row.values[token]);
            if (!parent || !canBeParent(token, parent.resource, resources)) {
                const any = known.some((k) => canBeParent(token, k.resource, resources));
                const label = fieldLabel(token);
                problems.push(any ? `Choose a value for ${label}.` : `Add the resource it is named after to the list (${label}).`);
                continue;
            }
            values[token] = parent.name;
            references[token] = `\${local.${parent.local}}`;
            after.push(parent.local.replace(/_name$/, ''));
            if (parent.problems.length) problems.push(`Correct ${parent.resource.asset} first: this name is built from it.`);
        }

        const own = (row.values.numbering ?? '').trim();
        const number = own || workload.number;
        const parts = {
            infix: workload.short, outfix: workload.region, suffix: workload.environment, optional: '',
            number: numberError(number) ? 1 : Number(number), extra: values,
        };
        const { construct } = resource;
        const { name, missing } = fillName(construct, parts);
        const wrong = wrongTokens(construct, parts, [], tokens);
        if (hasNumber(resource) && numberError(number)) wrong.push('numbering');
        const empty = missing.filter((t) => !isParent(t));
        if (empty.length) problems.push(`Fill in ${empty.map(fieldLabel).join(' and ')}.`);
        if (wrong.length) problems.push(`Correct ${wrong.map(fieldLabel).join(' and ')}.`);

        const scope = scopeOf(resource, rules);
        const change = hasNumber(resource) ? 'its number' : 'one of its parts';
        const facts: string[] = [];
        if (!problems.length) {
            const checks = checkName(name, nameRule(construct, resource.length, patterns), azureRule(resource, rules));
            problems.push(...checks.filter((c) => !c.ok).map((c) => c.text));
            facts.push(...checks.slice(0, 1).filter((c) => c.ok).map((c) => c.text)); // its length
            const key = `${resource.namespace} ${name}`.toLowerCase();
            if (names.has(key) && mustDiffer(resource, scope)) problems.push(`Another row has this name. Change ${change}.`);
            names.add(key);
        }
        const unique = uniqueNote(scope);
        if (unique) facts.push(`${unique}. If it is taken, change ${change}.`);
        facts.push(...[resource.stricter, resource.note].flatMap((text) => (text ? [`${text}.`] : [])));

        // snet_pe_name, pep_vault_kv_name, nic_vm_web_name. The parent is named where nothing else tells two rows apart.
        const base = [resource.abbr || resource.asset, ...free, ...(construct.includes('${resource_name}') || !free.length ? after : [])].map(words).filter(Boolean).join('_');
        let local = `${base}_name`;
        for (let i = 2; locals.has(local); i++) local = `${base}_${i}_name`;
        locals.add(local);

        const { name: expression } = fillName(construct, { ...TERRAFORM, number: parts.number, extra: references });
        done.set(row.id, { row, resource, name, expression, local, problems, facts });
    }
    return known.map(({ row }) => done.get(row.id)!);
}

/** The rows with one more at the end, its parts filled in where the list settles them. */
export function addRow(rows: readonly Row[], type: string, workload: Workload, { resources, tokens }: Convention): Row[] {
    const resource = resources.find((r) => r.asset === type);
    if (!resource) return [...rows];
    const values: Record<string, string> = {};
    for (const token of ownTokens(resource)) {
        const parent = isParent(token) && [...rows].reverse().find((row) => {
            const other = resources.find((r) => r.asset === row.type);
            return other && canBeParent(token, other, resources);
        });
        if (parent) values[token] = parent.id;
        else if (tokens[token]?.values) values[token] = tokens[token].values[0];
    }
    // Linux and Windows machines are two entries of one Azure type, with one pattern.
    const same = rows.filter((row) => {
        const other = resources.find((r) => r.asset === row.type);
        return other?.construct === resource.construct && other.namespace === resource.namespace;
    });
    if (same.length && hasNumber(resource)) {
        const used = same.map((row) => Number(row.values.numbering || workload.number)).filter(Number.isInteger);
        values.numbering = String(Math.max(0, ...used) + 1).padStart(3, '0');
    }
    const id = String(Math.max(0, ...rows.map((row) => Number(row.id)).filter(Number.isInteger)) + 1);
    return [...rows, { id, type, values }];
}

/** The resources that match a filter, the closest first: its prefix, then its name, then anything else about it. */
export function findResources(resources: readonly AzureResource[], query: string): AzureResource[] {
    const text = query.trim().toLowerCase();
    if (!text) return [];
    const rank = ({ asset, abbr }: AzureResource) => {
        const name = asset.toLowerCase();
        return abbr.replace(/-$/, '') === text || name === text ? 0 : name.startsWith(text) ? 1 : name.includes(text) ? 2 : 3;
    };
    return resources.filter((r) => matchesFilter(r, query)).sort((a, b) => rank(a) - rank(b) || a.asset.localeCompare(b.asset, 'en-GB'));
}

/** The names that passed, as a locals block laid out as terraform fmt would. */
export function terraformLocals(named: readonly NamedRow[], literal = false): string {
    const good = named.filter((n) => !n.problems.length);
    const width = Math.max(0, ...good.map((n) => n.local.length));
    return ['locals {', ...good.map((n) => `  ${n.local.padEnd(width)} = "${literal ? n.name : n.expression}"`), '}'].join('\n');
}

/** The names that passed, as a Markdown table. */
export function markdownTable(named: readonly NamedRow[]): string {
    return ['| Resource | Name | Azure type |', '|:--|:--|:--|',
        ...named.filter((n) => !n.problems.length).map((n) => `| ${n.resource.asset} | \`${n.name}\` | \`${n.resource.namespace}\` |`)].join('\n');
}

/** A row as text for a link, and back. */
export const printRow = ({ id, type, values }: Row) => new URLSearchParams({ id, type, ...values }).toString();
export function readRows(texts: readonly string[]): Row[] {
    const seen = new Set<string>();
    return texts.flatMap((text) => {
        const { id = '', type = '', ...values } = Object.fromEntries(new URLSearchParams(text));
        if (!id || !type || seen.has(id)) return [];
        seen.add(id);
        return [{ id, type, values }];
    });
}

export const EXAMPLE = {
    workload: { short: 'ldo', region: 'uks', environment: 'prd', number: '001' } satisfies Workload,
    rows: [
        { id: '1', type: 'Resource Group', values: {} },
        { id: '2', type: 'Virtual Network', values: {} },
        { id: '3', type: 'Subnet', values: { subnet_purpose: 'app', vnet_name: '2' } },
        { id: '4', type: 'Subnet', values: { subnet_purpose: 'pe', vnet_name: '2' } },
        { id: '5', type: 'Key Vault', values: {} },
        { id: '6', type: 'Private Endpoint', values: { subresource: 'vault', resource_name: '5' } },
        { id: '7', type: 'Storage Account', values: {} },
        { id: '8', type: 'Log Analytics Workspace', values: {} },
        { id: '9', type: 'Function App', values: {} },
    ] as Row[],
};
