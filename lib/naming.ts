/**
 * The Azure naming convention's logic: what a construct such as sa${infix}${outfix}${suffix}${numbering}
 * accepts, how to fill it in, and what Azure itself allows. The data is in components/azure-naming-data.ts.
 *
 * The published patterns use only syntax that Go (RE2, so Rego), Python and JavaScript all read the
 * same way: no lookahead or backreferences. A resource's length range is published beside its pattern.
 * A construct with no hyphens cannot tell its parts apart: "saluksprd001" passes as the infix "lu"
 * and the region "ks".
 */

export interface AzureResource {
    asset: string;
    namespace: string;
    /** The azurerm resource types that create this ARM type, where Terraform can manage it. */
    azurerm?: string[];
    /** The prefix. Empty when the name has none, as for a DNS zone. */
    abbr: string;
    position: string;
    entropy: string;
    /** Azure's shortest and longest name, such as 3-24. */
    length: string;
    construct: string;
    example: string;
    note?: string;
    /** Why the row asks for less than Azure's general rules allow. */
    stricter?: string;
    /** Where the name must be unique, when lib/generated/azure-name-rules.json has no row for the type. */
    scope?: string;
    /** Azure no longer offers it. */
    retired?: boolean;
}

export type OtherResource = Omit<AzureResource, 'namespace'> & { namespace?: undefined };

export type TokenRule = { readonly pattern?: string; readonly values?: readonly string[] };

/** A row of lib/generated/azure-name-rules.json. Null means Azure's page does not say. */
export interface AzureNameRule {
    type: string;
    scope: string;
    shortest: number | null;
    longest: number | null;
    length?: string;
    hyphens: boolean | null;
    capitals: boolean | null;
    underscores: boolean | null;
    periods: boolean | null;
}

/** What a token the convention gives no rule for (a purpose, a parent resource's name) may hold. */
export const FREE_TOKEN = '.+';

const METACHARACTERS = new Set('.^$*+?{}[]\\|()'.split(''));
const PART = /\[([^\]]*)\]|(-?)\$\{(\w+)\}|((?:(?!-?\$\{)[^[])+)/g;

type Part = { optional: string } | { token: string; dash: string } | { text: string };

/** A construct as its parts: optional groups in square brackets, tokens and literal text. */
function parse(construct: string): Part[] {
    const parts: Part[] = [];
    let position = 0;
    for (const [whole, optional, dash, token, text] of construct.matchAll(PART)) {
        parts.push(optional !== undefined ? { optional } : token !== undefined ? { token, dash } : { text });
        position += whole.length;
    }
    if (position !== construct.length) throw new Error(`cannot read the construct ${construct} at ${position}`);
    return parts;
}

/** Whether a construct separates its parts with hyphens, so the optional outfix needs one too. */
export const isDashed = (construct: string) => construct.includes('-${suffix}') || construct.split('-').length > 2;

/** The tokens in a construct, in order. */
export const tokensOf = (construct: string) => Array.from(construct.matchAll(/\$\{(\w+)\}/g), (m) => m[1]);

/** Each token with a rule in the convention, as a regular expression. */
export function tokenPatterns(tokens: Record<string, TokenRule>): Record<string, string> {
    const patterns: Record<string, string> = {};
    for (const [name, rule] of Object.entries(tokens)) {
        patterns[name] = rule.pattern ?? `(?:${(rule.values ?? []).join('|')})`;
    }
    return patterns;
}

/** A literal part of a construct, with any regular expression metacharacters escaped. */
export function literal(text: string): string {
    return [...text].map((ch) => (METACHARACTERS.has(ch) ? `\\${ch}` : ch)).join('');
}

/**
 * The body of the regular expression for a construct, without anchors or length.
 *
 * A part in square brackets is optional, as in datadisk[${numbering}]-${vm_name}. Numbering is
 * optional too, since it is added only when there is more than one of a resource, and the optional
 * outfix may follow the environment suffix, as the convention's full construct says.
 */
export function constructPattern(construct: string, patterns: Record<string, string>): string {
    const separator = isDashed(construct) ? '-' : '';
    const pattern = (name: string) => patterns[name] ?? FREE_TOKEN;
    return parse(construct).map((part) => {
        if ('optional' in part) return `(?:${constructPattern(part.optional, patterns)})?`;
        if ('text' in part) return literal(part.text);
        const token = literal(part.dash) + pattern(part.token);
        if (part.token === 'numbering') return `(?:${token})?`;
        return part.token === 'suffix' ? `${token}(?:${separator}${pattern('optional')})?` : token;
    }).join('');
}

/** A length such as 3-24 as its bounds, or null when the convention gives no range. */
export function lengthRange(length: string): { min: number; max: number } | null {
    const match = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(length ?? '');
    return match ? { min: Number(match[1]), max: Number(match[2]) } : null;
}

export interface NameRule {
    pattern: string;
    min_length: number | null;
    max_length: number | null;
}

/** The anchored pattern for a construct, plus its length bounds, as the naming export publishes them. */
export function nameRule(construct: string, length: string, patterns: Record<string, string>): NameRule {
    const range = lengthRange(length);
    return {
        pattern: `^${constructPattern(construct, patterns)}$`,
        min_length: range?.min ?? null,
        max_length: range?.max ?? null,
    };
}

/** Whether a name follows a published rule. */
export function fitsRule(name: string, rule: NameRule): boolean {
    return name.length >= (rule.min_length ?? 0) && name.length <= (rule.max_length ?? Infinity) && new RegExp(rule.pattern).test(name);
}

/** What goes into a name. `extra` holds the tokens only some resources have, such as vm_purpose. */
export interface NameParts {
    infix: string;
    outfix: string;
    suffix: string;
    optional: string;
    /** 1 to 999, or null for a name with no number. */
    number: number | null;
    extra: Record<string, string>;
}

const OPTIONAL_TOKENS = new Set(['optional', 'numbering']);

function valueOf(token: string, parts: NameParts): string {
    switch (token) {
        case 'infix': return parts.infix;
        case 'outfix': return parts.outfix;
        case 'suffix': return parts.suffix;
        case 'optional': return parts.optional;
        case 'numbering': return parts.number === null ? '' : String(parts.number).padStart(3, '0');
        default: return parts.extra[token] ?? '';
    }
}

/** A construct filled in, and the tokens that still need a value. A missing one shows as {vm_purpose}. */
export function fillName(construct: string, parts: NameParts): { name: string; missing: string[] } {
    const missing: string[] = [];
    const separator = isDashed(construct) ? '-' : '';
    const name = parse(construct).map((part) => {
        if ('optional' in part) return tokensOf(part.optional).every((t) => valueOf(t, parts)) ? fillName(part.optional, parts).name : '';
        if ('text' in part) return part.text;
        const value = valueOf(part.token, parts);
        if (!value) {
            if (OPTIONAL_TOKENS.has(part.token)) return '';
            missing.push(part.token);
            return `${part.dash}{${part.token}}`;
        }
        return part.dash + value + (part.token === 'suffix' && parts.optional ? separator + parts.optional : '');
    }).join('');
    return { name, missing };
}

/** The resource a token takes its name from, by `asset`, so osdisk-${vm_name} follows the VM's own name. */
export const PARENT_ASSETS: Record<string, string> = {
    vm_name: 'Virtual Machine (Linux)',
    vnet_name: 'Virtual Network',
    bot_service_name: 'Bot Service',
    app_insights_name: 'Application Insights',
    bp_name: 'Blueprint',
    keyvault_name: 'Key Vault',
};

/**
 * Fills a construct, taking the name of a parent resource from the parent's own row when `extra`
 * does not give it. The tokens the parent still needs are in `missing`.
 */
export function resolveName(construct: string, parts: NameParts, rows: readonly AzureResource[]): { name: string; missing: string[] } {
    const extra = { ...parts.extra };
    const missing: string[] = [];
    for (const token of tokensOf(construct)) {
        const parent = rows.find((r) => r.asset === PARENT_ASSETS[token]);
        if (extra[token] || !parent) continue;
        const resolved = resolveName(parent.construct, parts, rows);
        if (resolved.missing.length) missing.push(...resolved.missing);
        extra[token] = resolved.name;
    }
    const filled = fillName(construct, { ...parts, extra });
    return { name: filled.name, missing: [...missing, ...filled.missing] };
}

/**
 * The tokens a name takes its values from. A parent resource's own tokens count only while `extra` does
 * not give the parent's name.
 */
export function tokensUsed(construct: string, extra: Record<string, string>, rows: readonly AzureResource[]): string[] {
    return [...new Set(tokensOf(construct).flatMap((token) => {
        const parent = rows.find((r) => r.asset === PARENT_ASSETS[token]);
        return parent && !extra[token] ? tokensUsed(parent.construct, extra, rows) : [token];
    }))];
}

/**
 * The tokens whose value breaks its own rule. The pattern of the whole name cannot find these where the
 * parts have nothing between them: "saluksprd001" passes with an infix of one letter.
 */
export function wrongTokens(construct: string, parts: NameParts, rows: readonly AzureResource[], tokens: Record<string, TokenRule>): string[] {
    const used = tokensUsed(construct, parts.extra, rows);
    return [...used, ...(used.includes('suffix') ? ['optional'] : [])]
        .filter((token) => token !== 'numbering' && tokenError(token, valueOf(token, parts), tokens[token]));
}

const TOKEN_LABELS: Record<string, string> = {
    infix: 'Infix',
    outfix: 'Region code',
    suffix: 'Environment',
    optional: 'Optional outfix',
    numbering: 'Instance',
    vm_purpose: 'VM purpose',
    vm_name: 'VM name',
    vnet_name: 'Virtual network name',
    api_name: 'API name',
    bp_name: 'Blueprint name',
    dns_zone_name: 'DNS zone name',
    keyvault_name: 'Key vault name',
    operation_id: 'Operation ID',
    schema_id: 'Schema ID',
    api_release_name: 'API release name',
    cert_name: 'Certificate name',
    oidc_provider_name: 'OpenID Connect provider name',
};

/** A token as a field label: vm_purpose is "VM purpose". */
export function tokenLabel(token: string): string {
    const words = token.replace(/_/g, ' ');
    return TOKEN_LABELS[token] ?? words[0].toUpperCase() + words.slice(1);
}

const TOKEN_HELP: Record<string, string> = {
    infix: 'Use 2 to 4 lower-case letters.',
    outfix: 'Use a code such as uks or eus2: 2 to 4 lower-case letters, then a number if the region has one.',
    optional: 'Use 2 to 4 lower-case letters, or leave it empty.',
    dns_zone_name: 'Use the whole zone, such as privatelink.blob.core.windows.net.',
};

/** What is wrong with one value and what to do, or undefined when it fits. An empty value is not checked. */
export function tokenError(token: string, value: string, rule: TokenRule | undefined): string | undefined {
    if (!value || !rule) return undefined;
    if (new RegExp(`^(?:${tokenPatterns({ rule }).rule})$`).test(value)) return undefined;
    return `"${value}" does not fit. ${TOKEN_HELP[token] ?? (rule.values ? `Use one of ${rule.values.join(', ')}.` : 'Change it.')}`;
}

const CHARACTERS = [
    ['hyphens', /-/],
    ['capitals', /[A-Z]/],
    ['underscores', /_/],
    ['periods', /\./],
] as const;

/** The kinds of character in a name that Azure does not take for its type. */
export function refusedCharacters(name: string, rule: AzureNameRule | undefined): string[] {
    return CHARACTERS.filter(([kind, found]) => rule?.[kind] === false && found.test(name))
        .map(([kind]) => ({ hyphens: 'hyphens', capitals: 'capital letters', underscores: 'underscores', periods: 'full stops' })[kind]);
}

export interface NameCheck { ok: boolean; text: string }

/** Whether a finished name is one to use: its length, Azure's characters and the published pattern. */
export function checkName(name: string, rule: NameRule, azure: AzureNameRule | undefined): NameCheck[] {
    const checks: NameCheck[] = [];
    const { min_length: min, max_length: max } = rule;
    if (min !== null && max !== null) {
        const n = name.length;
        checks.push(n > max ? { ok: false, text: `${n} characters. The limit is ${max}: shorten a part.` }
            : n < min ? { ok: false, text: `${n} characters. The shortest is ${min}: use longer parts.` }
            : { ok: true, text: `${n} characters, of ${min} to ${max}` });
    }
    if (/[^A-Za-z0-9._-]/.test(name)) checks.push({ ok: false, text: 'The name has a space or a symbol in it. Use letters, digits and hyphens.' });
    // Azure takes a hyphen, a full stop or an underscore at the end of some names. Most types refuse one or more of them.
    if (/[._-]$/.test(name)) checks.push({ ok: false, text: 'The name ends with a hyphen, a full stop or an underscore. End it with a letter or a digit.' });
    const refused = refusedCharacters(name, azure);
    if (refused.length) checks.push({ ok: false, text: `Azure takes no ${refused.join(' or ')} here: remove them.` });
    checks.push(new RegExp(rule.pattern).test(name)
        ? { ok: true, text: 'Matches the published pattern' }
        : { ok: false, text: 'Does not match the published pattern: check each part against the convention.' });
    return checks;
}

/** Azure's own rule for a resource, by ARM type. */
export function azureRule(resource: AzureResource, rules: readonly AzureNameRule[]): AzureNameRule | undefined {
    const type = resource.namespace.toLowerCase();
    return rules.find((r) => r.type.toLowerCase() === type);
}

/** Where a resource's name must be unique: "global", "resource group", or the parent resource. */
export const scopeOf = (resource: AzureResource, rules: readonly AzureNameRule[]) => resource.scope ?? azureRule(resource, rules)?.scope;

/** What to check before a deployment when a name must be unique beyond the subscription, by its scope. */
export function uniqueNote(scope: string | undefined): string | undefined {
    if (scope === 'global') return 'Must be unique across Azure: check it is free before you deploy';
    if (scope === 'global or per domain') return 'Must be unique across Azure, or in its App Service Environment: check it is free before you deploy';
    return undefined;
}

/** Whether a resource matches every word of a filter: "disk data", "kv" or "azurerm_key_vault". */
export function matchesFilter(resource: AzureResource, query: string): boolean {
    const text = [resource.asset, resource.namespace, resource.abbr, ...(resource.azurerm ?? [])].join(' ').toLowerCase();
    return query.trim().toLowerCase().split(/\s+/).every((word) => text.includes(word));
}
