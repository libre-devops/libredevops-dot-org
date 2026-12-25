// The module call check: reads Terraform, and compares each call to a Libre DevOps module with the
// inputs that module declares. No imports, so it runs in the browser, in the build script that reads
// the modules' own variables (scripts/fetch-module-inputs.mjs) and under node --test.
//
// The reader knows only what the check needs of HCL: blocks, arguments, objects, lists, "for" and
// "? :". Everything else is kept as an expression that nobody here works out.
// Syntax: https://github.com/hashicorp/hcl/blob/main/hclsyntax/spec.md

// ---------------------------------------------------------------------------------------------
// Reader

interface Span { line: number; start: number; end: number }
interface Item extends Span { key: string | null; value: Expr }
export type Expr = Span & (
    | { kind: 'object'; items: Item[] }
    | { kind: 'list'; items: Expr[] }
    | { kind: 'text'; value: string }
    | { kind: 'word'; value: string }
    | { kind: 'for'; object: boolean; value: Expr }
    | { kind: 'if'; then: Expr; else: Expr }
    | { kind: 'call'; name: string; args: Expr[] }
    | { kind: 'other' }
);
export interface Attr extends Span { name: string; value: Expr }
export interface Block extends Span { type: string; labels: string[]; body: Body }
export interface Body { attrs: Attr[]; blocks: Block[] }

/** The Terraform cannot be read from this line on. */
export class ReadError extends Error {
    line: number;
    constructor(line: number, message: string) { super(message); this.line = line; }
}

type TokenKind = 'word' | 'number' | 'text' | 'mark' | 'newline' | 'end';
interface Token extends Span { kind: TokenKind; raw: string; /** The value of a string with no template in it. */ value?: string }

const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };

const MAX_DEPTH = 200;
const TOO_DEEP = 'the values are nested too deep to read';

export function tokens(src: string): Token[] {
    const out: Token[] = [];
    let at = 0;
    let line = 1;
    let templates = 0;
    const fail = (message: string, on = line): never => { throw new ReadError(on, message); };

    // Steps over a quoted string, templates and the strings inside them included.
    function quoted(): string | undefined {
        const from = line;
        let value: string | undefined = '';
        at++;
        for (;;) {
            const c = src[at];
            if (c === undefined || c === '\n') fail('a string is not closed', from);
            if (c === '"') { at++; return value; }
            if (c === '\\') {
                const escaped = ESCAPES[src[at + 1]];
                value = escaped === undefined || value === undefined ? undefined : value + escaped;
                at += 2;
            } else if ((c === '$' || c === '%') && src[at + 1] === c && src[at + 2] === '{') {
                if (value !== undefined) value += `${c}{`;
                at += 3;
            } else if ((c === '$' || c === '%') && src[at + 1] === '{') {
                value = undefined;
                template();
            } else {
                if (value !== undefined) value += c;
                at++;
            }
        }
    }
    function template() {
        const from = line;
        let depth = 0;
        if (++templates > MAX_DEPTH) fail(TOO_DEEP);
        at++;
        for (;;) {
            const c = src[at];
            if (c === undefined) fail('a "${" is not closed', from);
            if (c === '"') { quoted(); continue; }
            if (c === '\n') line++;
            if (c === '{') depth++;
            at++;
            if (c === '}' && --depth === 0) { templates--; return; }
        }
    }

    while (at < src.length) {
        const start = at;
        const on = line;
        const c = src[at];
        const rest = (re: RegExp) => { re.lastIndex = at; return re.exec(src); };
        const push = (kind: TokenKind, value?: string) => out.push({ kind, raw: src.slice(start, at), value, line: on, start, end: at });

        if (c === '\n') { at++; push('newline'); line++; continue; }
        if (/[\s\ufeff]/.test(c)) { at++; continue; }
        if (c === '#' || (c === '/' && src[at + 1] === '/')) { while (at < src.length && src[at] !== '\n') at++; continue; }
        if (c === '/' && src[at + 1] === '*') {
            const close = src.indexOf('*/', at + 2);
            if (close < 0) fail('a comment is not closed');
            line += src.slice(at, close).split('\n').length - 1;
            at = close + 2;
            continue;
        }
        if (c === '"') { const value = quoted(); push('text', value); continue; }
        const doc = rest(/<<(-?)([\p{L}_][\p{L}\p{N}_-]*)[ \t\r]*\n/uy);
        if (doc) {
            const close = new RegExp(`^[ \\t]*${doc[2]}[ \\t\\r]*$`, 'm');
            const bodyAt = at + doc[0].length;
            const found = close.exec(src.slice(bodyAt));
            if (!found) return fail(`the text that starts with <<${doc[1]}${doc[2]} is not closed`);
            const raw = src.slice(bodyAt, bodyAt + found.index);
            const indent = doc[1] ? Math.min(...raw.split('\n').filter((l) => l.trim()).map((l) => l.search(/\S/))) : 0;
            at = bodyAt + found.index + found[0].length;
            line += src.slice(start, at).split('\n').length - 1;
            push('text', /[$%]\{/.test(raw) ? undefined : raw.split('\n').map((l) => l.slice(Number.isFinite(indent) ? indent : 0)).join('\n'));
            continue;
        }
        const word = rest(/[\p{L}_][\p{L}\p{N}_-]*(::[\p{L}_][\p{L}\p{N}_-]*)*/uy);
        if (word) { at += word[0].length; push('word'); continue; }
        const number = rest(/\d+(\.\d+)?([eE][+-]?\d+)?/y);
        if (number) { at += number[0].length; push('number'); continue; }
        at += rest(/\.\.\.|=>|==|!=|<=|>=|&&|\|\|/y)?.[0].length ?? 1;
        push('mark');
    }
    out.push({ kind: 'end', raw: '', line, start: at, end: at });
    return out;
}

const CLOSES: Record<string, string> = { '{': '}', '[': ']', '(': ')' };

export function readTerraform(src: string): Body {
    const list = tokens(src);
    let at = 0;
    let depth = 0;
    // Inside ( ) and [ ] a new line is only space. Inside { } it ends an item.
    let newlines = true;

    const peek = () => { if (!newlines) while (list[at].kind === 'newline') at++; return list[at]; };
    const next = () => { const t = peek(); if (t.kind !== 'end') at++; return t; };
    const is = (raw: string) => { const t = peek(); return t.kind === 'mark' && t.raw === raw; };
    const take = (raw: string) => { if (!is(raw)) return false; next(); return true; };
    const show = (t: Token) => (t.kind === 'end' ? 'the text ends' : t.kind === 'newline' ? 'the line ends' : `there is ${t.raw.split('\n')[0].slice(0, 30)}`);
    const fail = (t: Token, message: string): never => { throw new ReadError(t.line, message); };
    const need = (raw: string, open: Token) => {
        if (!take(raw)) fail(open, peek().kind === 'end' ? `the "${open.raw}" is not closed` : `"${raw}" is expected on line ${peek().line}, and ${show(peek())}`);
    };
    const skipLines = () => { while (list[at].kind === 'newline') at++; };
    const deeper = (t: Token) => { if (++depth > MAX_DEPTH) fail(t, TOO_DEEP); };
    function inside<T>(keepNewlines: boolean, read: () => T): T {
        const before = newlines;
        newlines = keepNewlines;
        deeper(list[at]);
        const result = read();
        depth--;
        newlines = before;
        return result;
    }
    const span = (from: Span): Span => ({ line: from.line, start: from.start, end: list[at - 1].end });

    const endsExpr = (t: Token) => t.kind === 'end' || t.kind === 'newline' || (t.kind === 'mark' && [',', ')', ']', '}', ':', '=', '=>', '...'].includes(t.raw));

    function expression(): Expr {
        const first = peek();
        if (endsExpr(first)) fail(first, `a value is expected, and ${show(first)}`);
        let value = primary();
        for (;;) {
            const t = peek();
            // The "if" that ends a "for". A name can be "if" too, after a dot.
            if (endsExpr(t) || (t.raw === 'if' && list[at - 1].raw !== '.')) return value;
            if (t.kind === 'mark' && t.raw === '?') {
                next();
                deeper(t);
                const yes = expression();
                need(':', t);
                const no = expression();
                depth--;
                return { kind: 'if', then: yes, else: no, ...span(first) };
            }
            if (t.kind === 'mark' && CLOSES[t.raw]) skipBrackets(); else next();
            value = { kind: 'other', ...span(first) };
        }
    }

    function skipBrackets() {
        const open = next();
        inside(false, () => {
            while (!is(CLOSES[open.raw])) {
                const t = peek();
                if (t.kind === 'end') fail(open, `the "${open.raw}" is not closed`);
                if (t.kind === 'mark' && CLOSES[t.raw]) skipBrackets(); else next();
            }
            next();
        });
    }

    function primary(): Expr {
        const t = next();
        if (t.kind === 'text') return t.value === undefined ? { kind: 'other', ...span(t) } : { kind: 'text', value: t.value, ...span(t) };
        if (t.kind === 'word') {
            if (!is('(')) return { kind: 'word', value: t.raw, ...span(t) };
            const open = next();
            const args = inside(false, () => {
                const found: Expr[] = [];
                while (!is(')')) {
                    found.push(expression());
                    take('...');
                    if (!take(',')) break;
                }
                need(')', open);
                return found;
            });
            return { kind: 'call', name: t.raw, args, ...span(t) };
        }
        if (t.kind === 'mark' && t.raw === '(') return inside(false, () => { const e = expression(); need(')', t); return e; });
        if (t.kind === 'mark' && t.raw === '[') return inside(false, () => {
            if (peek().raw === 'for') return forValue(t, false);
            const items: Expr[] = [];
            while (!is(']')) { items.push(expression()); if (!take(',')) break; }
            need(']', t);
            return { kind: 'list', items, ...span(t) };
        });
        if (t.kind === 'mark' && t.raw === '{') return inside(true, () => {
            const from = at;
            skipLines();
            if (list[at].kind === 'word' && list[at].raw === 'for' && list[at + 1].kind === 'word') return inside(false, () => forValue(t, true));
            at = from;
            return objectValue(t);
        });
        return { kind: 'other', ...span(t) };
    }

    function forValue(open: Token, object: boolean): Expr {
        do next(); while (next().kind === 'word' && is(','));
        if (next().raw !== 'in') fail(list[at - 1], '"in" is expected in this "for"');
        expression();
        need(':', open);
        let value = expression();
        if (object) { need('=>', open); value = expression(); }
        if (take('...')) value = { kind: 'other', ...span(value) };
        if (peek().raw === 'if') { next(); expression(); }
        need(CLOSES[open.raw], open);
        return { kind: 'for', object, value, ...span(open) };
    }

    function objectValue(open: Token): Expr {
        const items: Item[] = [];
        for (;;) {
            skipLines();
            if (take('}')) return { kind: 'object', items, ...span(open) };
            const t = peek();
            if (t.kind === 'end') fail(open, 'the "{" is not closed');
            const computed = is('(');
            const key = expression();
            const name = !computed && (key.kind === 'word' || key.kind === 'text') ? key.value : /^\d+$/.test(t.raw) && key.end === t.end ? t.raw : null;
            const keySpan = span(t);
            if (!take('=') && !take(':')) fail(peek(), `"=" is expected after ${src.slice(t.start, key.end)}, and ${show(peek())}`);
            items.push({ key: name, value: expression(), ...keySpan });
            if (!take(',') && peek().kind !== 'newline' && !is('}')) fail(peek(), `a comma or a new line is expected, and ${show(peek())}`);
        }
    }

    function body(open?: Token): Body {
        const found: Body = { attrs: [], blocks: [] };
        for (;;) {
            skipLines();
            const t = peek();
            if (t.kind === 'end') { if (open) fail(open, 'the "{" is not closed'); return found; }
            if (open && take('}')) return found;
            if (t.kind !== 'word') fail(t, `an argument or a block is expected, and ${show(t)}`);
            next();
            const name = span(t);
            if (take('=')) {
                found.attrs.push({ name: t.raw, value: expression(), ...name });
                if (peek().kind !== 'newline' && peek().kind !== 'end' && !is('}')) fail(peek(), `a new line is expected, and ${show(peek())}`);
                continue;
            }
            const labels: string[] = [];
            while (peek().kind === 'text' || peek().kind === 'word') { const l = next(); labels.push(l.value ?? l.raw); }
            const brace = peek();
            if (!take('{')) fail(brace, `"=" or "{" is expected after ${t.raw}, and ${show(brace)}`);
            found.blocks.push({ type: t.raw, labels, body: inside(true, () => body(brace)), ...name });
        }
    }
    return body();
}

// ---------------------------------------------------------------------------------------------
// What a module takes

/** A type in the smallest form that says which attributes an object has. */
export type InputType =
    | string
    | { of: InputType; as: 'list' | 'set' | 'map' }
    | { tuple: InputType[] }
    | { object: Record<string, InputSpec> };
export interface InputSpec {
    type: InputType;
    optional?: true;
    /** The default as the module writes it, when it is short enough to print. */
    default?: string;
    description?: string;
}
export interface ModuleInputs { version: string; versions: string[]; inputs: Record<string, InputSpec> }
export interface ModuleIndex { read: string; /** The newest version of each, by "provider/name". */ modules: Record<string, string> }

/** The inputs in a module's Terraform. */
export function inputsOf(src: string): Record<string, InputSpec> {
    const short = (e: Expr) => {
        const text = src.slice(e.start, e.end);
        return text.length <= 60 && !text.includes('\n') ? text : undefined;
    };
    function typeOf(e: Expr): InputType {
        if (e.kind === 'word') return ['string', 'number', 'bool'].includes(e.value) ? e.value : 'any';
        const arg = e.kind === 'call' ? e.args[0] : undefined;
        if (e.kind !== 'call' || !arg) return 'any';
        if (e.name === 'list' || e.name === 'set' || e.name === 'map') return { of: typeOf(arg), as: e.name };
        if (e.name === 'tuple' && arg.kind === 'list') return { tuple: arg.items.map(typeOf) };
        if (e.name === 'object' && arg.kind === 'object') {
            return { object: Object.fromEntries(arg.items.filter((i) => i.key !== null).map((i) => [i.key, attribute(i.value)])) };
        }
        return 'any';
    }
    function attribute(e: Expr): InputSpec {
        if (e.kind !== 'call' || e.name !== 'optional') return { type: typeOf(e) };
        const [type, fallback] = e.args;
        return { type: typeOf(type), optional: true, default: fallback ? short(fallback) : 'null' };
    }
    const found: Record<string, InputSpec> = {};
    for (const b of readTerraform(src).blocks) {
        if (b.type !== 'variable' || b.labels.length !== 1) continue;
        const attr = (name: string) => b.body.attrs.find((a) => a.name === name)?.value;
        const type = attr('type');
        const fallback = attr('default');
        const about = attr('description');
        const text = about?.kind === 'text' ? about.value.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim() : '';
        // The first sentence says what the input is. The Registry has the rest.
        const sentence = /^.*?[.](?=\s+[A-Z]|$)/.exec(text)?.[0] ?? text;
        found[b.labels[0]] = {
            type: type ? typeOf(type) : 'any',
            ...(fallback && { optional: true as const, default: short(fallback) }),
            ...(sentence && { description: sentence.length > 200 ? `${sentence.slice(0, 197).trimEnd()}...` : sentence }),
        };
    }
    return found;
}

/** Whether an object somewhere in the type could drop an attribute. */
const hasObject = (t: InputType): boolean => typeof t === 'object' && ('object' in t || ('of' in t ? hasObject(t.of) : t.tuple.some(hasObject)));

const typeName = (t: InputType): string =>
    typeof t === 'string' ? t : 'of' in t ? `${t.as}(${typeName(t.of)})` : 'object' in t ? 'object' : 'tuple';

// ---------------------------------------------------------------------------------------------
// Versions: https://developer.hashicorp.com/terraform/language/expressions/version-constraints

interface Version { parts: number[]; written: number; pre: string }

function version(text: string): Version | null {
    const m = /^v?(\d+(?:\.\d+){0,2})(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(text.trim());
    if (!m) return null;
    const parts = m[1].split('.').map(Number);
    return { parts: [...parts, 0, 0].slice(0, 3), written: parts.length, pre: m[2] ?? '' };
}

export function compareVersions(a: string, b: string): number {
    const [x, y] = [version(a), version(b)];
    if (!x || !y) return 0;
    return compare(x, y);
}
function compare(x: Version, y: Version): number {
    for (let i = 0; i < 3; i++) if (x.parts[i] !== y.parts[i]) return x.parts[i] - y.parts[i];
    if (x.pre === y.pre) return 0;
    if (!x.pre || !y.pre) return x.pre ? -1 : 1;
    return x.pre.localeCompare(y.pre, 'en', { numeric: true });
}

/** The newest version a constraint allows. undefined when none does, null when it is not a constraint. */
export function newestAllowed(constraint: string, versions: string[]): string | undefined | null {
    const rules: { op: string; than: Version }[] = [];
    for (const part of constraint.split(',')) {
        const m = /^\s*(=|!=|>=|<=|>|<|~>)?\s*([0-9v][^\s]*)\s*$/.exec(part);
        const than = m && version(m[2]);
        if (!m || !than) return null;
        rules.push({ op: m[1] ?? '=', than });
    }
    const allowed = versions.filter((text) => {
        const v = version(text);
        if (!v) return false;
        // A pre-release has to be asked for by its exact name.
        if (v.pre && !rules.some((r) => r.op === '=' && compare(v, r.than) === 0)) return false;
        return rules.every(({ op, than }) => {
            const c = compare(v, than);
            if (op === '=') return c === 0;
            if (op === '!=') return c !== 0;
            if (op === '>') return c > 0;
            if (op === '>=') return c >= 0;
            if (op === '<') return c < 0;
            if (op === '<=') return c <= 0;
            if (than.pre && !v.pre) return false;
            return c >= 0 && than.parts.slice(0, than.written - 1).every((n, i) => v.parts[i] === n);
        });
    });
    return allowed.sort(compareVersions).at(-1);
}

// ---------------------------------------------------------------------------------------------
// The check

/** Arguments every module call takes: https://developer.hashicorp.com/terraform/language/block/module */
const META = new Set(['source', 'version', 'count', 'for_each', 'depends_on', 'providers', 'ignore_nested_deprecations']);

export interface Call extends Span {
    name: string;
    /** As written, or null when it is not a plain string. */
    source: string | null;
    /** "azurerm/storage-account", when the source names a Libre DevOps module. */
    module: string | null;
    /** The tag or commit in a Git address. */
    ref: string | null;
    git: boolean;
    body: Body;
}

const REGISTRY = /^(?:registry\.terraform\.io\/)?libre-devops\/([a-z0-9-]+)\/([a-z0-9-]+)$/;
const GIT = /(?:^|\/|@|::)(?:www\.)?github\.com[/:]libre-devops\/terraform-([a-z0-9]+)-([a-z0-9-]+?)(?:\.git)?(?:\?(.*))?$/;

/** A source as it is printed: a Git or archive address can hold a password or a signed query. */
const printed = (source: string | null) => source?.replace(/\/\/[^/@]*@/, '//').replace(/\?.*$/s, '') ?? '';

/** Every module call in the text, in the order it is written. Throws a ReadError. */
export function readCalls(src: string): Call[] {
    return readTerraform(src).blocks.filter((b) => b.type === 'module').map((b) => {
        const value = b.body.attrs.find((a) => a.name === 'source')?.value;
        const source = value?.kind === 'text' ? value.value : null;
        const registry = source?.match(REGISTRY);
        const git = source?.match(GIT);
        return {
            name: b.labels[0] ?? '', source, git: Boolean(git),
            module: registry ? `${registry[2]}/${registry[1]}` : git ? `${git[1]}/${git[2]}` : null,
            ref: git ? new URLSearchParams(git[3] ?? '').get('ref') : null,
            body: b.body, line: b.line, start: b.start, end: b.end,
        };
    });
}

/**
 * ignored  Terraform drops it and says nothing
 * refused  Terraform stops with an error
 * version  what the version says, or does not
 * newer    differs from the latest version, and the call takes an older one
 * unread   an expression that only Terraform can work out
 */
export type FindingKind = 'ignored' | 'refused' | 'newer' | 'version' | 'unread';
export interface Finding extends Span { kind: FindingKind; title: string; text: string }

export interface CallResult {
    call: Call;
    /** The version the arguments were compared with. Not set when nothing was compared. */
    against?: string;
    /** The version this call takes, when that can be told. */
    takes?: string;
    findings: Finding[];
}

function distance(a: string, b: string): number {
    const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) rows[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
        }
    }
    return rows[a.length][b.length];
}

/** The name the writer most likely meant, or undefined when nothing is close. */
export function nearest(name: string, names: string[]): string | undefined {
    const far = Math.min(3, Math.ceil(name.length / 4));
    const close = names.map((n) => ({ n, d: distance(name.toLowerCase(), n) })).filter((c) => c.d <= far).sort((a, b) => a.d - b.d)[0];
    return close?.n ?? names.filter((n) => name.length > 3 && (n.startsWith(`${name}_`) || n.endsWith(`_${name}`))).sort((a, b) => a.length - b.length)[0];
}

const shortName = (module: string) => module.split('/')[1];

/** The nearest module the site knows, for a source that names none. */
export function nearestModule(module: string, index: ModuleIndex): string | undefined {
    const [provider, name] = module.split('/');
    const source = (key: string) => `libre-devops/${key.split('/')[1]}/${key.split('/')[0]}`;
    const elsewhere = Object.keys(index.modules).find((k) => k.endsWith(`/${name}`));
    if (elsewhere) return source(elsewhere);
    const same = Object.keys(index.modules).filter((k) => k.startsWith(`${provider}/`)).map(shortName);
    const close = nearest(name, same);
    return close && source(`${provider}/${close}`);
}

/** What a written-out value is, or undefined when only Terraform can tell. */
function literal(e: Expr): string | undefined {
    if (e.kind === 'text') return 'a string';
    if (e.kind === 'object' || (e.kind === 'for' && e.object)) return 'an object, { }';
    if (e.kind === 'list' || e.kind === 'for') return 'a list, [ ]';
}

/** `inputs` is undefined when the site does not know the module. */
export function checkCall(call: Call, index: ModuleIndex, inputs?: ModuleInputs): CallResult {
    const at: Span = { line: call.line, start: call.start, end: call.end };
    const findings: Finding[] = [];
    const add = (kind: FindingKind, where: Span, title: string, text: string) =>
        findings.push({ kind, title, text, line: where.line, start: where.start, end: where.end });
    const sourceAt = call.body.attrs.find((a) => a.name === 'source') ?? at;

    if (!call.module) {
        const ours = call.source?.includes('libre-devops/');
        const text = call.source === null
            ? 'The source is missing or is not a plain string.'
            : ours ? `${printed(call.source)} is not the address of a module on the Registry or of its repository.`
                : `${printed(call.source)} is not a Libre DevOps module.`;
        add('unread', sourceAt, 'Call not checked', text);
        return { call, findings };
    }
    if (!inputs) {
        const close = nearestModule(call.module, index);
        add(call.git ? 'unread' : 'refused', sourceAt, call.git ? 'Call not checked' : 'No such module', `${printed(call.source)} is not in the list of modules read from the Terraform Registry.${close ? ` Did you mean ${close}?` : ' Find the module on the Terraform modules page and copy its source.'}`);
        return { call, findings };
    }

    const label = `${shortName(call.module)} ${inputs.version}`;
    const latest = inputs.version;
    const versionAttr = call.body.attrs.find((a) => a.name === 'version');
    let takes: string | undefined;
    const pin = `version = "~> ${latest.split('.').slice(0, 2).join('.')}.0"`;
    if (call.git) {
        const tag = call.ref?.replace(/^v/, '');
        if (!call.ref) add('version', sourceAt, 'No ref', `The call takes whatever is on the default branch. Add ?ref=${latest}.`);
        else if (tag && inputs.versions.includes(tag)) takes = tag;
        else add('version', sourceAt, 'Version not known', `The ref ${call.ref} is not a release this check knows. The arguments are compared with ${latest}.`);
        if (versionAttr) add('refused', versionAttr, 'Version with a Git source', 'Only a source on the Registry takes a version. Remove it: the ref in the address sets the version.');
    } else if (!versionAttr) {
        takes = latest;
        add('version', at, 'No version', `A clean terraform init takes the newest release, ${latest} at the last check. Add ${pin}.`);
    } else if (versionAttr.value.kind !== 'text') {
        add('version', versionAttr, 'Version not read', `It is not a plain string. The arguments are compared with ${latest}.`);
    } else {
        const wanted = versionAttr.value.value;
        const found = newestAllowed(wanted, inputs.versions);
        if (found) takes = found;
        else {
            add('refused', versionAttr, found === null ? 'Not a version constraint' : 'No such version',
                `${found === null ? `"${wanted}" cannot be read as one.` : `No release matches "${wanted}".`} The newest known here is ${latest}: use ${pin}. The arguments are compared with ${latest}.`);
        }
    }
    const older = takes !== undefined && takes !== latest;
    if (older) {
        add('version', versionAttr ?? sourceAt, `Behind: ${takes}`, `The newest release is ${latest}, and the arguments are compared with that one. A difference below is something to change when you upgrade.`);
    }
    const sure = !older && takes !== undefined;
    const meant = (name: string, spec: Record<string, InputSpec>, set: Set<string | null>) => {
        const close = nearest(name, Object.keys(spec).filter((n) => !set.has(n)));
        if (!close) return '';
        const { optional, default: d } = spec[close];
        return ` Did you mean ${close}?${optional && d !== undefined ? ` It is not set here, so it is ${d}.` : ''}`;
    };
    const aboutOf = (s: InputSpec) => `Type: ${typeName(s.type)}.${s.description ? ` ${s.description}` : ''}`;

    function walk(type: InputType, e: Expr, path: string) {
        if (!hasObject(type) || typeof type === 'string') return;
        if (e.kind === 'if') { walk(type, e.then, path); walk(type, e.else, path); return; }
        if (e.kind === 'word' && e.value === 'null') return;
        if ('object' in type && e.kind === 'object') {
            const set = new Set(e.items.map((i) => i.key));
            for (const item of e.items) {
                if (item.key === null) { add('unread', item, `Not checked: ${path}`, 'A name in it is an expression.'); continue; }
                const spec = Object.hasOwn(type.object, item.key) ? type.object[item.key] : undefined;
                if (spec) { walk(spec.type, item.value, `${path}.${item.key}`); continue; }
                add(sure ? 'ignored' : 'newer', item, `${sure ? 'Ignored' : `Not in ${latest}`}: ${path}.${item.key}`,
                    `${label} has no such attribute${sure ? ', and Terraform drops it without an error' : ''}.${meant(item.key, type.object, set)}`);
            }
            if (set.has(null)) return;
            for (const [name, spec] of Object.entries(type.object)) {
                if (!spec.optional && !set.has(name)) {
                    add(sure ? 'refused' : 'newer', e, `${sure ? 'Missing' : `Required in ${latest}`}: ${path}.${name}`, aboutOf(spec));
                }
            }
            return;
        }
        if ('of' in type) {
            if (e.kind === 'object' && type.as === 'map') { for (const i of e.items) walk(type.of, i.value, i.key === null ? `${path}[...]` : `${path}["${i.key}"]`); return; }
            if (e.kind === 'list' && type.as !== 'map') { e.items.forEach((i, n) => walk(type.of, i, `${path}[${n}]`)); return; }
            if (e.kind === 'for' && e.object === (type.as === 'map')) { walk(type.of, e.value, `${path}[...]`); return; }
        }
        if ('tuple' in type && e.kind === 'list') { type.tuple.forEach((t, n) => { if (e.items[n]) walk(t, e.items[n], `${path}[${n}]`); }); return; }
        const given = literal(e);
        if (given) {
            add(sure ? 'refused' : 'newer', e, `${sure ? 'Wrong type' : `Wrong type for ${latest}`}: ${path}`, `${label} takes ${typeName(type)} here, and the value is ${given}.`);
            return;
        }
        add('unread', e, `Not checked: ${path}`, 'The value is an expression. Only Terraform can work out what is in it.');
    }

    const written = new Set<string | null>([...call.body.attrs.map((a) => a.name), ...call.body.blocks.map((b) => b.type)]);
    for (const a of call.body.attrs) {
        if (META.has(a.name)) continue;
        const spec = Object.hasOwn(inputs.inputs, a.name) ? inputs.inputs[a.name] : undefined;
        if (spec) walk(spec.type, a.value, a.name);
        else {
            add(sure ? 'refused' : 'newer', a, `${sure ? 'No such input' : `Not in ${latest}`}: ${a.name}`,
                `${label} has no input with that name.${meant(a.name, inputs.inputs, written)}`);
        }
    }
    for (const b of call.body.blocks) {
        const known = Object.hasOwn(inputs.inputs, b.type);
        add('refused', b, `Written as a block: ${b.type}`, `A module call takes arguments only. ${known ? `Write ${b.type} = ... with its value.` : `${label} has no input with that name either.`}`);
    }
    for (const [name, spec] of Object.entries(inputs.inputs)) {
        if (!spec.optional && !written.has(name)) add(sure ? 'refused' : 'newer', at, `${sure ? 'Missing' : `Required in ${latest}`}: ${name}`, aboutOf(spec));
    }
    return { call, against: latest, takes, findings };
}

/** In the order they are shown, with the words the summary counts them in. */
const KINDS: Record<FindingKind, string> = {
    ignored: 'ignored', refused: 'refused', version: 'about the version', newer: 'different in the newest release', unread: 'not checked',
};
export const KIND_ORDER = Object.keys(KINDS) as FindingKind[];

/** "2 of 2 calls checked: 1 ignored, 1 refused." */
export function summary(results: CallResult[]): string {
    const checked = results.filter((r) => r.against).length;
    const found = results.flatMap((r) => r.findings);
    const parts = KIND_ORDER.map((k) => ({ k, n: found.filter((f) => f.kind === k).length })).filter(({ n }) => n).map(({ k, n }) => `${n} ${KINDS[k]}`);
    return `${checked} of ${results.length} ${results.length === 1 ? 'call' : 'calls'} checked: ${parts.join(', ') || 'no findings'}.`;
}

/** The result as Markdown, for a pull request. It holds names, versions and line numbers, and none of the values. */
export function report(results: CallResult[]): string {
    const lines = ['## Module call check', '', summary(results)];
    for (const r of results) {
        if (!r.findings.length) continue;
        lines.push('', `### module "${r.call.name}" (line ${r.call.line})`, '');
        for (const k of KIND_ORDER) for (const f of r.findings) if (f.kind === k) lines.push(`- Line ${f.line}. \`${f.title}\` ${f.text}`);
    }
    return `${lines.join('\n')}\n`;
}
