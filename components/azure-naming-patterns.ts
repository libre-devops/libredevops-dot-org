/**
 * Turns a naming construct, such as sa${infix}${outfix}${suffix}${numbering}, into a regular
 * expression a tool can check a name against. The naming export publishes one per resource, so the
 * Gherkin and Rego checks read the same patterns rather than each interpreting the constructs.
 *
 * The patterns use only syntax that Go (RE2, so Rego), Python and JavaScript all read the same way:
 * no lookahead or backreferences. A resource's length range is published beside its pattern.
 */

export type TokenRule = { readonly pattern?: string; readonly values?: readonly string[] };

/** What a token the convention gives no rule for (a purpose, a parent resource's name) may hold. */
export const FREE_TOKEN = '.+';

const METACHARACTERS = new Set('.^$*+?{}[]\\|()'.split(''));
const PART = /\[([^\]]*)\]|(-?)\$\{(\w+)\}|([^[$]+|\$)/g;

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
 * qualifier may follow the environment suffix, as the convention's full construct says.
 */
export function constructPattern(construct: string, patterns: Record<string, string>): string {
    const dashed = construct.includes('-${suffix}') || construct.split('-').length > 2;
    const separator = dashed ? '-' : '';
    const token = (name: string) => patterns[name] ?? FREE_TOKEN;
    const out: string[] = [];
    let position = 0;
    for (const part of construct.matchAll(PART)) {
        if (part.index !== position) {
            throw new Error(`cannot read the construct ${construct} at ${position}`);
        }
        const [whole, optionalBody, dash, name, text] = part;
        if (optionalBody !== undefined) {
            out.push(`(?:${constructPattern(optionalBody, patterns)})?`);
        } else if (name === 'numbering') {
            out.push(`(?:${literal(dash)}${token(name)})?`);
        } else if (name !== undefined) {
            out.push(literal(dash) + token(name));
            if (name === 'suffix') {
                out.push(`(?:${separator}${token('optional')})?`);
            }
        } else {
            out.push(literal(text));
        }
        position += whole.length;
    }
    if (position !== construct.length) {
        throw new Error(`cannot read the construct ${construct} at ${position}`);
    }
    return out.join('');
}

/** A length such as 3-24 as its bounds, or null when the convention gives no range. */
export function lengthRange(length: string): { min: number; max: number } | null {
    const match = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(length ?? '');
    return match ? { min: Number(match[1]), max: Number(match[2]) } : null;
}

/** The anchored pattern for a construct, plus its length bounds, as the naming export publishes them. */
export function nameRule(
    construct: string,
    length: string,
    patterns: Record<string, string>,
): { pattern: string; min_length: number | null; max_length: number | null } {
    const range = lengthRange(length);
    return {
        pattern: `^${constructPattern(construct, patterns)}$`,
        min_length: range?.min ?? null,
        max_length: range?.max ?? null,
    };
}
