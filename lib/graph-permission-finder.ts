// Finds the Microsoft Graph calls in a script and the permission each one needs. No imports, so it
// runs under node --test, and scripts/fetch-graph-permissions.mjs uses the same matcher.
//
// The matching and ranking rules are ported from the graph-permission-lookup skill in
// libre-devops/copilot-agents (MIT, scripts/lookup.py and references/narrower.json).

export type Access = 'application' | 'delegated';
export const APPLICATION = 1;
export const DELEGATED = 2;
const BIT: Record<Access, number> = { application: APPLICATION, delegated: DELEGATED };

/** [index of the permission, schemes it is allowed for, schemes it is marked least for, needs one of these too] */
export type Row = [number, number, number, number[]?];

export interface GraphData {
    source: { commit: string; read: string };
    /** [name, application level, delegated level, delegated needs an admin, 1 granted in a Teams app manifest or 2 not in the permissions reference] */
    permissions: [string, number, number, number, number?][];
    sets: Row[][];
    paths: Record<string, Record<string, number>>;
    /** The parts of a path that have a capital, as Microsoft Graph writes them: the paths are all in lower case. */
    names: string[];
}
export interface CommandData { commands: Record<string, string> }

// ---- Matching a call to a published path

type Segment = { pattern: RegExp; kind: 'literal' | 'placeholder' | 'mixed'; text: string };
type Template = { path: string; segments: Segment[] };
export interface Index { data: Pick<GraphData, 'permissions' | 'sets' | 'paths'>; byLength: Map<number, Template[]> }

const PLACEHOLDER = /^\{[^}]*\}:?$/;
const split = (path: string) => path.split('/').filter(Boolean);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildIndex(data: Index['data']): Index {
    const byLength: Index['byLength'] = new Map();
    for (const path of Object.keys(data.paths)) {
        const segments = split(path).map((text): Segment => ({
            text,
            kind: !text.includes('{') ? 'literal' : PLACEHOLDER.test(text) ? 'placeholder' : 'mixed',
            pattern: new RegExp(`^${text.split(/(\{[^}]*\})/).map((p) => (p.startsWith('{') ? '[^/]+' : escape(p))).join('')}$`, 'i'),
        }));
        const list = byLength.get(segments.length) ?? [];
        list.push({ path, segments });
        byLength.set(segments.length, list);
    }
    return { data, byLength };
}

/** The call as the published paths write it: no host, version or query, and {id} for a key. */
export function normalise(raw: string): string {
    let path = raw.trim();
    try { path = decodeURIComponent(path); } catch { /* a stray % stays as it is */ }
    path = path.replace(/^https:\/\/[^/]+/i, '').split(/[?#]/)[0].replace(/^\/?(v1\.0|beta)(?=\/|$)/i, '');
    // Everything between the colons of root:/folder/file.txt:/content is one {id} in the published path.
    const addressed = path.replace(/:\/[^:]*:/g, ':/{id}:');
    path = addressed === path ? path.replace(/:\/[^:]+$/, ':/{id}') : addressed;
    const segments = split(path).flatMap((segment) => {
        const key = /^([\w.]+)\('?([^'=()]+)'?\)$/.exec(segment);
        return key ? [key[1], '{id}'] : /^:[a-z]\w*$/i.test(segment) ? ['{id}'] : [segment];
    });
    return `/${segments.join('/')}`;
}

function matchPath(index: Index, path: string): Template | undefined {
    const segments = split(path);
    let best: Template | undefined;
    let bestScore = -1;
    for (const template of index.byLength.get(segments.length) ?? []) {
        let score = 0;
        const fits = template.segments.every(({ kind, pattern, text }, i) => {
            if (kind === 'literal') score++;
            if (/^\$(count|ref|value|batch)$/i.test(segments[i])) return kind === 'literal' && pattern.test(segments[i]);
            // A function or a type cast is not an id: /onlineMeetings/getAllRecordings(...) is no meeting.
            if (kind === 'placeholder' && /\(|^microsoft\.graph\./i.test(segments[i])) return false;
            if (!PLACEHOLDER.test(segments[i])) return pattern.test(segments[i]);
            return kind === 'placeholder' && segments[i].endsWith(':') === text.endsWith(':');
        });
        if (fits && score > bestScore) [best, bestScore] = [template, score];
    }
    return best;
}

export interface Match { path: string; template?: Template; rows?: Row[]; methods: string[] }

/** The published path for a call. `rows` is missing when the path or the method is not published. */
export function findTemplate(index: Index, method: string, raw: string): Match {
    const path = normalise(raw);
    // The permission data leaves out some ends of a path that take the same permissions as the path itself.
    const tries = [
        path,
        path.replace(/\/\$(count|ref|value)$/i, ''),
        path.replace(/\(\)$/, ''),
        path.replace(/\/microsoft\.graph\.(\w+)(\(\))?$/i, '/$1'),
        // A cast on a read takes what the path takes. On a change it can be a type with permissions of its own.
        method === 'GET' ? path.replace(/\/microsoft\.graph\.\w+$/i, '') : path,
        // The root folder is an item: /drive/root/children and /drive/root:/a/b.txt:/content.
        path.replace(/^((?:\/\w+\/[^/]+|\/me)?\/(?:drive|drives\/[^/]+))\/root(?::\/\{id\}:?)?(?=\/|$)/i, '$1/items/{id}'),
    ];
    let first: Template | undefined;
    for (const attempt of new Set(tries)) {
        const template = matchPath(index, attempt);
        const set = template && index.data.paths[template.path][method];
        if (set !== undefined) return { path, template, rows: index.data.sets[set], methods: Object.keys(index.data.paths[template!.path]) };
        first ??= template;
    }
    return { path, template: first, methods: first ? Object.keys(index.data.paths[first.path]) : [] };
}

// ---- Searching for a call

const DOES = new Map(([
    [['GET'], 'get read list show view find see export check'],
    [['POST'], 'create add new make send invite run start assign post'],
    [['PATCH', 'PUT'], 'update change edit set modify write close disable enable block'],
    [['DELETE'], 'delete remove revoke'],
] satisfies [string[], string][]).flatMap(([methods, words]) => words.split(' ').map((word): [string, string[]] => [word, methods])));
const FILLER = new Set(['a', 'an', 'the', 'of', 'for', 'to', 'in', 'on', 'from', 'by', 'all', 'my', 'and', 'with', 'into', 'their', 'its', 'graph', 'microsoft']);
/** What people say, and what the path has. */
const SAID = new Map(Object.entries({
    mail: ['message'], email: ['message', 'mail'], mfa: ['authentication'], app: ['application'], spn: ['serviceprincipal'], licence: ['license'],
    pim: ['rolemanagement', 'privilegedaccess'], intune: ['devicemanagement'], sharepoint: ['site'], onedrive: ['drive'], file: ['item'], guest: ['invitation'],
    secret: ['password'], login: ['signin'], kql: ['huntingquery'], detection: ['detectionrule'], account: ['user'],
}));
const stem = (word: string) => word.replace(/ies$/, 'y').replace(/([^s])s$/, '$1');

export interface Hit { method: string; path: string }
interface Entry { path: string; shown: string; parts: { whole: string; words: string[] }[]; methods: { method: string; forms: number }[] }
export type SearchIndex = Entry[];

export function buildSearch({ paths, sets, names }: Pick<GraphData, 'paths' | 'sets' | 'names'>): SearchIndex {
    const seen = new Set<string>();
    const spelling = new Map(names.map((name) => [name.toLowerCase(), name]));
    const forms = sets.map((rows) => rows.reduce((all, row) => all | row[1], 0));
    return Object.entries(paths).flatMap(([path, methods]) => {
        // As the box shows it: every key is {id}. Two paths can then look the same, and the box reads the first one.
        const shown = split(path).map((s) => spelling.get(s) ?? s.replace(/\{[^}]*\}/g, '{id}'));
        const text = `/${shown.join('/')}`;
        // Another spelling of a path that is here already: root:/folder, a key in brackets, a longer list of arguments.
        if (seen.has(text) || /:\/|'|\w\(\{id\}\)|,|\}\}|\/\w+=|\/\(/.test(text)) return [];
        seen.add(text);
        const parts = shown.filter((s) => !/[{$]/.test(s)).map((s) => ({
            whole: s.toLowerCase(), words: s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !/^v\d$/.test(w)).map(stem),
        }));
        return [{ path, shown: text, parts, methods: Object.entries(methods).map(([method, set]) => ({ method, forms: forms[set] })) }];
    });
}

/** The calls that do what the words say, best first: "read incidents", "reset password". */
export function searchCalls(entries: SearchIndex, query: string, access: Access): Hit[] {
    const words = query.slice(0, 200).toLowerCase().replace(/sign-?ins?\b/g, 'signin').split(/[^a-z0-9]+/).filter((w) => w && !FILLER.has(w)).slice(0, 8);
    const stems = new Set(words.map(stem));
    // "sharepoint sites" says one thing twice.
    const asked = words.filter((w) => !SAID.get(stem(w))?.some((other) => stems.has(other)));
    if (!asked.length) return [];
    const scored: (Hit & { score: number })[] = [];
    for (const { path, shown, parts, methods } of entries) {
        if (access === 'application' && /^\/me(\/|$)/.test(path)) continue;
        const used = new Set<string>();
        const hit = new Set<number>();
        let allowed = methods;
        let score = 0;
        const fits = asked.every((word) => {
            const said = stem(word);
            const does = DOES.get(word);
            let best = 0;
            let where = -1;
            for (const [at, one] of [said, ...(SAID.get(said) ?? [])].entries()) {
                for (const [i, { whole, words: own }] of parts.entries()) {
                    const exact = own.includes(one) || stem(whole) === one;
                    const value = exact ? (does ? 2 : 3) : does ? 0 : own.some((w) => one.length > 2 && w.startsWith(one)) ? 2 : one.length > 3 && whole.includes(one) ? 1.5 : 0;
                    if (!value) continue;
                    for (const w of own) if (w === one || w.startsWith(one) || one.includes(w)) used.add(`${i} ${w}`);
                    // A part no other word has matched counts for more: "group members" is groups, then members.
                    const worth = value + (does || hit.has(i) ? 0 : 0.8) - at * 0.5;
                    if (worth > best) [best, where] = [worth, i];
                }
            }
            if (!best && does) {
                allowed = allowed.filter((m) => does.includes(m.method));
                best = allowed.length ? 2 : 0;
            } else if (best && !does) hit.add(where);
            score += best;
            return best > 0;
        });
        if (!fits) continue;
        const last = parts.length - 1;
        const left = parts.reduce((n, p, i) => n + p.words.filter((w) => !used.has(`${i} ${w}`)).length, 0);
        // The end of a path says what it is about. A function's arguments, and an older version beside a _v2, come later.
        score += (hit.has(last) ? 1.5 : [...used].some((w) => w.startsWith(`${last} `)) ? 1 : 0) - left * 0.6 - split(path).length * 0.1 - (path.includes('(') ? 1 : 0) + (/_v\d$/.test(path) ? 0.2 : 0) + (/^\/(users|rolemanagement\/directory)\//.test(path) ? 0.05 : 0);
        for (const { method, forms } of allowed) scored.push({ method, path: shown, score: score + (method === 'GET' ? 0.3 : 0) - (forms & BIT[access] ? 0 : 2) });
    }
    return scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length || (a.path < b.path ? -1 : 1)).map(({ method, path }) => ({ method, path }));
}

// ---- Reading calls out of pasted text

export interface FoundCall {
    method: string;
    path: string;
    /** The text gave no method, so this is a guess. */
    assumed?: boolean;
    /** The PowerShell command it came from. */
    command?: string;
}
export interface FoundCommand { name: string; parameters: string[] }
export interface Paste {
    calls: FoundCall[];
    commands: FoundCommand[];
    /** Requests whose address is worked out somewhere the text does not show. */
    unread: number;
    /** There were more addresses or commands than it looks at. */
    cut: boolean;
}

export const MAX_PASTE = 200_000;
export const MAX_CALLS = 200;

const VERBS = 'GET|POST|PATCH|PUT|DELETE';
const HOST = String.raw`https:\/\/(?:graph\.microsoft\.(?:com|us)|dod-graph\.microsoft\.us|microsoftgraph\.chinacloudapi\.cn)`;
const CLIENTS = /\b(?:curl|az\s+rest|Invoke-(?:Mg)?GraphRequest|Invoke-RestMethod|Invoke-WebRequest|irm|iwr)\b/i;
const MAX_CALL = 2048;
/** Addresses looked at in one paste. More than the page lists, because a script repeats itself. */
const MAX_FOUND = 1_000;

/** Where the bracket opened at `open` closes, or -1. */
function closing(text: string, open: number, limit = text.length): number {
    const pairs: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
    const [from, to] = [text[open], pairs[text[open]]];
    let depth = 0;
    for (let i = open; i < Math.min(text.length, limit); i++) {
        if (text[i] === from) depth++;
        else if (text[i] === to && --depth === 0) return i;
    }
    return -1;
}

/** Reads a path from `at` up to the end of its string. Anything filled in at run time becomes {id}. */
function readPath(text: string, at: number): { path: string; end: number } {
    let path = '';
    let i = at;
    const stop = Math.min(text.length, at + MAX_CALL);
    const take = (pattern: RegExp) => { pattern.lastIndex = i; return pattern.exec(text); };
    while (i < stop) {
        const c = text[i];
        let m: RegExpExecArray | null;
        if (c === '{' || (c === '$' && '({'.includes(text[i + 1] ?? ' ')) || (c === '@' && text[i + 1] === '{')) {
            const close = closing(text, c === '{' ? i : i + 1, i + 200);
            if (close < 0) break;
            path += '{id}';
            i = close + 1;
        } else if (c === '$' && (m = take(/\$\w+(?::\w+)?(?:\.\w+|\[[\w'"]+\])*/y))) {
            path += path.endsWith('/') && /^\$(count|ref|value|batch|metadata)$/i.test(m[0]) ? m[0] : '{id}';
            i += m[0].length;
        } else if ((m = take(/[\\`](\$(?:count|ref|value|batch))\b/iy))) {
            path += m[1]; // the $ is escaped in a double-quoted string
            i += m[0].length;
        } else if ((m = take(/<[^<>\n"']{1,60}>|%[sd]\b/y))) {
            path += '{id}';
            i += m[0].length;
        } else if ((m = take(/\(([^()\n]{0,300})\)/y))) {
            const named = m[1].split(',').map((arg) => /^\s*@?(\w+)\s*=/.exec(arg)?.[1]);
            path += m[1] === '' ? '()' : named.every(Boolean) ? `(${named.map((n) => `${n}={id}`).join(',')})` : '({id})';
            i += m[0].length;
        } else if (path.endsWith('/') && (m = take(/(["'`])\s*\+\s*[\w.$[\]()]+(?:\s*\+\s*[a-z]{0,2}\1)?/iy))) {
            path += '{id}'; // "https://.../users/" + id + "/manager"
            i += m[0].length;
        } else if (/[\s"'`,;|)\]}<>\\?#]/.test(c)) {
            break;
        } else {
            path += c;
            i++;
        }
    }
    return { path: path.replace(/[.,]+$/, ''), end: i };
}

/** Where the line of `at` starts, or as far back as is worth reading. */
const lineStart = (text: string, at: number) => {
    const from = Math.max(0, at - MAX_CALL);
    return from + text.slice(from, at).lastIndexOf('\n') + 1;
};

/** The command round `at`: the line, cut at the pipes and semicolons that are not inside quotes. */
function commandAt(text: string, at: number): string {
    const start = lineStart(text, at);
    const near = text.slice(at, at + MAX_CALL);
    const end = at + (near.includes('\n') ? near.indexOf('\n') : near.length);
    let from = start;
    let quote = '';
    for (let i = start; i < end; i++) {
        const c = text[i];
        if (quote) quote = c === quote ? '' : quote;
        else if (c === '"' || c === "'") quote = c;
        else if (c === '|' || c === ';' || (c === '&' && text[i + 1] === '&')) {
            if (i >= at) return text.slice(from, i);
            from = i + 1;
        }
    }
    return text.slice(from, end);
}

/** The method a command line gives, 'GET' when its tool defaults to it, or undefined. */
function methodIn(command: string): string | undefined {
    const flag = new RegExp(String.raw`(?:^|\s)(?:-X\s*|(?:--request|--method|-m|-Method)[\s=:]+)["']?(${VERBS})\b`, 'i').exec(command);
    if (flag) return flag[1].toUpperCase();
    if (/\s(?:-X|--request|--method|-m|-Method)[\s=:]/i.test(command) || !CLIENTS.test(command)) return undefined;
    const curlBody = /\bcurl\b/i.test(command) && /\s(?:-d|--data(?:-\w+)*|--json)[\s=]/.test(command) && !/\s(?:-G|--get)\b/.test(command);
    return curlBody ? 'POST' : 'GET';
}

/** A method given beside the address, in the same object or call: { method: 'PATCH', url }. */
function methodRound(text: string, at: number): string | undefined {
    const key = new RegExp(String.raw`\bmethod["']?\s*[:=]\s*["'](${VERBS})\b`, 'i');
    let depth = 0;
    let groups = 0;
    for (let i = at - 1; i >= 0 && at - i < 4000 && groups < 2; i--) {
        if (')}]'.includes(text[i])) depth++;
        else if ('({['.includes(text[i]) && --depth < 0) {
            depth = 0;
            groups++;
            const close = closing(text, i, at + 8000);
            const inside = text.slice(i, close < 0 ? at : close);
            if ((inside.match(new RegExp(String.raw`${HOST}\/(?:v1\.0|beta)\/`, 'gi'))?.length ?? 0) > 1 || (inside.match(/["']?\burl["']?\s*[:=]/gi)?.length ?? 0) > 1) return undefined;
            const found = key.exec(inside);
            if (found) return found[1].toUpperCase();
        }
    }
    return undefined;
}

/** The method right before an address or a variable: "GET https://", .get("https://"), request("GET", url). */
function methodBefore(lead: string): string | undefined {
    const open = String.raw`(?:url\s*=\s*)?\$?[frb]{0,2}["'${'`'}]?$`;
    return (new RegExp(String.raw`\b(${VERBS})["']?\s*,?\s*${open}`, 'i').exec(lead) ?? new RegExp(String.raw`\.(${VERBS})\w*\(\s*${open}`, 'i').exec(lead))?.[1].toUpperCase();
}

/** Every method a variable that holds an address is used with. */
function methodsOf(text: string, name: string): string[] {
    const uses = new RegExp(`${name.startsWith('$') ? '' : '(?<![\\w.])'}${escape(name)}(?!\\w|\\s*:?=[^=])`, 'gi');
    const methods = new Set<string>();
    let left = 50;
    for (const { index: at } of text.matchAll(uses)) {
        if (left-- === 0) break;
        const method = methodBefore(text.slice(lineStart(text, at), at)) ?? methodIn(commandAt(text, at)) ?? methodRound(text, at);
        if (method) methods.add(method);
    }
    return [...methods];
}

/** Every method the address at `at` is called with. Empty when the text does not say. */
function methodsFor(text: string, at: number, variables: Map<string, string[]>): string[] {
    const lead = text.slice(lineStart(text, at), at);
    const found = methodBefore(lead) ?? methodIn(commandAt(text, at)) ?? methodRound(text, at);
    if (found) return [found];
    // $uri = "https://..." on one line, and the request on another
    const name = /(\$?[A-Za-z_][\w.]*)\s*:?=\s*[$frb]{0,2}["'`]?$/i.exec(lead.slice(-200))?.[1];
    if (!name) return [];
    if (!variables.has(name)) variables.set(name, methodsOf(text, name));
    return variables.get(name)!;
}

/** The requests a msgraph provider block makes over its life. */
function terraformCalls(text: string): { calls: FoundCall[]; unread: number } {
    const calls: FoundCall[] = [];
    let unread = 0;
    for (const block of text.matchAll(/\b(resource|data)\s+"msgraph_(resource|update_resource|resource_action|resource_collection)"\s+"[^"]*"\s*\{/g)) {
        if (calls.length >= MAX_FOUND || unread >= MAX_FOUND) break;
        const open = block.index + block[0].length - 1;
        const close = closing(text, open, open + 20_000);
        const body = text.slice(open, close < 0 ? open + 20_000 : close);
        const value = (key: string) => {
            const m = new RegExp(String.raw`^\s*${key}\s*=\s*"`, 'm').exec(body);
            return m ? readPath(body, m.index + m[0].length).path.replace(/^\/|\/$/g, '') : undefined;
        };
        const url = value(block[2] === 'resource_action' ? 'resource_url' : 'url');
        if (!url) { unread++; continue; }
        const add = (method: string | undefined, path: string) => calls.push({ method: (method ?? 'GET').toUpperCase(), path: `/${path}`, assumed: !method });
        const list = url.replace(/\/\$ref$/, '');
        if (block[2] === 'resource_action') add(value('method'), [url, value('action')].filter(Boolean).join('/'));
        else if (block[1] === 'data') add('GET', url);
        else if (block[2] === 'update_resource') { add('GET', url); add(value('update_method') ?? 'PATCH', url); }
        else {
            add(value('create_method') ?? 'POST', url);
            add('GET', list === url ? `${url}/{id}` : list);
            if (list === url) add(value('update_method') ?? 'PATCH', `${url}/{id}`);
            add('DELETE', list === url ? `${url}/{id}` : `${list}/{id}/$ref`);
        }
    }
    return { calls, unread };
}

/** The verbs of the SDK, so that a package called azure-mgmt is not taken for a command. */
const MG_COMMAND = new RegExp(String.raw`(?<![\w-])(?:Add|Approve|Clear|Close|Complete|Confirm|Convert|Copy|Disable|Disconnect|Enable|Export|Find|Get|Grant|Hide|Import|Initialize|Invoke|Join|Lock|Move|New|Publish|Remove|Rename|Request|Reset|Resize|Restart|Restore|Resume|Revoke|Search|Send|Set|Skip|Start|Stop|Submit|Suspend|Sync|Test|Unblock|Undo|Unpublish|Update)-Mg[a-z]\w+`, 'gi');
const NOT_CALLS = /-Mg(?:Graph|Context|Environment|Profile|RequestContext|UserAgent)/i;

export function readPaste(pasted: string): Paste {
    let text = pasted.slice(0, MAX_PASTE).replace(/\r\n?/g, '\n').replace(/(?:\\|`)\n\s*/g, ' ');
    // GRAPH = "https://graph.microsoft.com/v1.0", then f"{GRAPH}/users"
    const roots = [...text.matchAll(new RegExp(String.raw`(?<![\w.])\$?([A-Za-z_][\w.]{0,60})\s{0,20}:?=\s{0,20}["'${'`'}](${HOST}(?:\/(?:v1\.0|beta))?)\/?["'${'`'}]`, 'gi'))].slice(0, 20);
    for (const [, name, root] of roots) {
        const e = escape(name);
        text = text.replace(new RegExp(String.raw`(?:\$?\{(?:var\.|local\.|self\.)?${e}\}|\$\(\$?${e}\)|\$${e}\b)(?=\/)`, 'gi'), () => root)
            .replace(new RegExp(String.raw`\b${e}\s*\+\s*[frb]{0,2}(["'${'`'}])(?=\/)`, 'gi'), (_, quote) => `${quote}${root}`);
    }

    const calls: FoundCall[] = [];
    const taken: [number, number][] = [];
    const variables = new Map<string, string[]>();
    let left = MAX_FOUND;
    const add = (from: number, at: number, methods: string[]) => {
        if (left-- <= 0) return;
        const { path, end } = readPath(text, at);
        if (split(path.replace(/^\/?(v1\.0|beta)(?=\/|$)/i, '')).length === 0 || /^\/?(?:\.default|(?:v1\.0\/|beta\/)?\$metadata)/i.test(path)) return;
        taken.push([from, end]);
        if (methods.length) for (const method of methods) calls.push({ method, path });
        else calls.push({ method: 'GET', path, assumed: true });
    };
    for (const m of text.matchAll(new RegExp(HOST + '(?=/)', 'gi'))) add(m.index, m.index + m[0].length, left > 0 ? methodsFor(text, m.index, variables) : []);
    const free = (at: number) => !taken.some(([from, end]) => at >= from && at < end);
    for (const m of text.matchAll(new RegExp(String.raw`(?<![\w-])(${VERBS})\s+["'${'`'}]?(?=\/[a-z$])`, 'g'))) {
        const at = m.index + m[0].length;
        if (left > 0 && free(at)) add(at, at, [m[1]]);
    }
    const batch = /\$batch\b|"requests"\s*:/.test(text);
    const relative = new RegExp(String.raw`\b(?:url|uri)["']?\s*[\s:=]\s*["']?(?=\/?(?:v1\.0|beta)\/${batch ? '|\\/' : ''})`, 'gi');
    for (const m of text.matchAll(relative)) {
        const at = m.index + m[0].length;
        if (left > 0 && free(at)) add(at, at, methodsFor(text, at, variables));
    }
    const terraform = terraformCalls(text);
    calls.push(...terraform.calls);

    const commands: FoundCommand[] = [];
    for (const m of text.matchAll(MG_COMMAND)) {
        if (commands.length === MAX_FOUND) break;
        if (NOT_CALLS.test(m[0])) continue;
        const parameters = [...commandAt(text, m.index).matchAll(/\s-([A-Za-z]\w+)/g)].map((p) => p[1].toLowerCase());
        commands.push({ name: m[0], parameters });
    }

    let unread = terraform.unread;
    for (const m of text.matchAll(/\bInvoke-(?:Mg)?GraphRequest\b[^\n|;]{0,300}?-Uri\s+["']?\$(\w+)/gi)) {
        if (!new RegExp(String.raw`\$${m[1]}\s*=\s*["']?(?:${HOST}|\/?(?:v1\.0|beta)\/)`, 'i').test(text) && !new RegExp(HOST, 'i').test(m[0])) unread++;
    }

    const seen = new Set<string>();
    const unique = calls.filter((c) => !seen.has(`${c.method} ${c.path}`) && seen.add(`${c.method} ${c.path}`));
    return { calls: unique, commands, unread, cut: left <= 0 || commands.length === MAX_FOUND };
}

const lowerCase = new WeakMap<CommandData, Map<string, string>>();

/** The call a Microsoft Graph PowerShell command makes, chosen by the ids it was given. */
export function commandCall(found: FoundCommand, data: CommandData): FoundCall | undefined {
    let names = lowerCase.get(data);
    if (!names) lowerCase.set(data, names = new Map(Object.keys(data.commands).map((name) => [name.toLowerCase(), name])));
    const command = names.get(found.name.toLowerCase());
    if (!command) return undefined;
    // {user-id} in the path is the parameter -UserId.
    const choices = data.commands[command].split('|').map((call) => {
        const [method, path] = call.split(' ');
        const wanted = [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1].replace(/-/g, '').toLowerCase());
        const given = wanted.filter((p) => found.parameters.includes(p)).length;
        return { method, path, missing: wanted.length - given, given };
    });
    const [{ method, path }] = choices.sort((a, b) => a.missing - b.missing || b.given - a.given);
    return { method, path, command };
}

// ---- Choosing the permission

export interface Option { name: string; level: number; least: boolean; also: string[] }
export type Status = 'ok' | 'path' | 'method' | 'me' | 'access' | 'teams' | 'batch';
export interface CallResult {
    key: string;
    method: string;
    /** The published path in the reader's own capitals. Ids are never repeated. */
    path: string;
    command?: string;
    assumed: boolean;
    status: Status;
    methods: string[];
    /** Everything that is allowed on its own, the suggestion first. */
    options: Option[];
    /** What the call needs. Two names when one is not enough. */
    need: string[];
    /** Other permissions the data marks least privileged at the same level. */
    tied: string[];
    /** False when the data marks none of them. */
    marked: boolean;
    /** The one it marks for a read, passed over because it also writes. */
    writer?: string;
    /** The call changes something. */
    change: boolean;
    /** It does, and what the data asks for only reads. */
    readsOnly: boolean;
    /** The data marks only a permission that reads, so one that writes was added. */
    paired: boolean;
    /** The pick covers part of what the call can do, and this one covers the rest. */
    wider?: string;
    /** Those of `need` the permissions reference does not have. */
    unlisted: string[];
    /** Permissions a Teams app gets for the teams, chats or users where it is installed. */
    teams: string[];
}

const reads = (name: string) => /^Read(?!Write|Update)/.test(name.split('.')[1] ?? '');
const writes = (name: string) => /Write|Update/.test(name.split('.')[1] ?? '');
const family = (name: string) => { const [resource, , constraint = ''] = name.split('.'); return `${resource}.${constraint}`; };

/** A POST makes something when what it made can be changed at the same address. */
function changes(index: Index, method: string, template: Template): boolean {
    if (method !== 'POST') return method !== 'GET';
    const has = (path: string) => { const m = index.data.paths[path]; return m && ('PATCH' in m || 'DELETE' in m || 'PUT' in m); };
    return Boolean(has(template.path) || has(`${template.path}/{id}`));
}

/**
 * Its reference page marks Group-NestingSupport.ReadWrite.All as the least, which writes. Group.ReadBasic.All
 * is on the same page and reads: https://learn.microsoft.com/en-us/graph/api/group-get#permissions
 */
const INSTEAD = new Map([['GET /groups/{id}', 'Group.ReadBasic.All']]);

/** An unmatched path is shown so that it can be corrected, with anything that could be an id or a secret left out. */
const safePath = (path: string) => `/${split(path).map((s) => (/^(?:microsoft\.graph\.\w+|\$?[a-z][a-z_-]{0,39}(?:_?v?\d)?:?)$/i.test(s) ? s : '{id}')).join('/')}`;

function shownPath(path: string, template: Template): string {
    const own = split(path);
    return `/${template.segments.map((s, i) => (s.kind === 'literal' && own[i]?.toLowerCase() === s.text ? own[i] : s.text)).join('/')}`;
}

export function resolveCall(index: Index, call: FoundCall, access: Access, chosen?: string): CallResult {
    const { method } = call;
    const { path, template, rows, methods } = findTemplate(index, method, call.path);
    const shown = template ? shownPath(path, template) : safePath(path);
    const base: CallResult = {
        key: `${method} ${template ? template.path : shown}`, method, path: shown, command: call.command, assumed: Boolean(call.assumed),
        status: 'ok', methods, options: [], need: [], tied: [], marked: true, change: false, readsOnly: false, paired: false, unlisted: [], teams: [],
    };
    if (/^\/\$batch$/i.test(path)) return { ...base, status: 'batch' };
    if (!template) return { ...base, status: 'path' };
    if (!rows) return { ...base, status: 'method' };
    if (access === 'application' && /^\/me(\/|$)/i.test(path)) return { ...base, status: 'me' };

    const { permissions } = index.data;
    const bit = BIT[access];
    const allowed = rows.filter((r) => r[1] & bit);
    const teams = allowed.filter((r) => permissions[r[0]][4] === 1).map((r) => permissions[r[0]][0]);
    const all = allowed.filter((r) => permissions[r[0]][4] !== 1).map((r): Option => ({
        name: permissions[r[0]][0], level: (bit === APPLICATION ? permissions[r[0]][1] : permissions[r[0]][2]) || 9, least: Boolean(r[2] & bit), also: (r[3] ?? []).map((i) => permissions[i][0]),
    }));
    if (!all.length) return { ...base, status: teams.length ? 'teams' : 'access', teams };

    // A read is not given a permission that writes while one that reads is allowed, whatever is marked:
    // for GET /teams/{id}/members the data marks TeamMember.ReadWrite.All. Then the mark, then a
    // permission that fits the kind of call, the published level and the name.
    const change = changes(index, method, template);
    const needless = ({ name }: Option) => Number(method === 'GET' && writes(name));
    // Directory and Group permissions reach far more than one API, so they come after the others.
    const broad = ({ name }: Option) => Number(/^(Directory|Group)\./.test(name) && !/^\/(directory|groups)/i.test(path));
    const wrongKind = ({ name }: Option) => Number(change ? reads(name) : method === 'GET' ? !reads(name) : false);
    const instead = ({ name }: Option) => Number(name === INSTEAD.get(`${method} ${template.path}`));
    const rank = (a: Option, b: Option) =>
        instead(b) - instead(a) || needless(a) - needless(b) || Number(b.least) - Number(a.least) || wrongKind(a) - wrongKind(b) || broad(a) - broad(b) || a.level - b.level || Number(writes(a.name)) - Number(writes(b.name)) || a.name.localeCompare(b.name, 'en');
    const options = all.sort(rank);
    let pick = options[0];

    // Some changes are published with the read and the write permission as two entries, though the call
    // needs both: PATCH /identity/conditionalAccess/policies/{id}. It shows as a read permission marked
    // least with no write permission of the same name beside it.
    const writer = options.filter((o) => writes(o.name)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, 'en'))[0];
    const onlyReads = change && pick.least && !pick.also.length && reads(pick.name) && Boolean(writer);
    const paired = onlyReads && !options.some((o) => writes(o.name) && family(o.name) === family(pick.name));
    if (paired) pick = options.filter((o) => o.least).sort((a, b) => Number(b.name.split('.')[0] === writer.name.split('.')[0]) - Number(a.name.split('.')[0] === writer.name.split('.')[0]))[0];

    const tied = paired ? [] : options.slice(1).filter((o) => o.least && pick.least && o.level === pick.level && wrongKind(o) === wrongKind(pick) && reads(o.name) === reads(pick.name)).map((o) => o.name);
    const use = paired ? pick : options.find((o) => o.name === chosen) ?? pick;
    // The names after AlsoRequires are alternatives: one of them is enough.
    const partner = paired ? writer.name : use.also.length ? [...use.also].sort((a, b) => levelOf(index, a, bit) - levelOf(index, b, bit) || Number(writes(a)) - Number(writes(b)) || a.localeCompare(b, 'en'))[0] : undefined;
    // ReadBasic returns a few properties, and Group-NestingSupport.ReadWrite.All writes a few.
    const [resource, operation = ''] = use.name.split('.');
    const root = resource.split('-')[0];
    // User.Read is the signed-in user alone, so away from /me the wider one ends in .All.
    const everyone = ({ name }: Option) => Number(!name.endsWith('.All') && !/^\/me(\/|$)/i.test(path));
    const partial = /^ReadBasic/.test(operation) || (method === 'PATCH' && resource !== root && template.segments.length === 2);
    const wider = partial ? options.filter((o) => o.name.split('.')[0] === root && o.name.split('.')[1] === (reads(use.name) ? 'Read' : 'ReadWrite')).sort((a, b) => everyone(a) - everyone(b))[0]?.name : undefined;
    const need = partner ? [use.name, partner] : [use.name];
    return {
        ...base, wider, options: [pick, ...options.filter((o) => o !== pick)], tied, marked: pick.least, writer: pick.least ? undefined : options.find((o) => o.least)?.name, change, paired, teams,
        need, unlisted: need.filter((name) => permissions.some((p) => p[0] === name && p[4] === 2)),
        readsOnly: change && !paired && !partner && reads(use.name) && Boolean(writer),
    };
}

function levelOf(index: Index, name: string, bit: number): number {
    const row = index.data.permissions.find((p) => p[0] === name);
    return (row && (bit === APPLICATION ? row[1] : row[2])) || 9;
}

/** Whether a call works with these permissions and no others. */
export function covered(call: CallResult, granted: Set<string>): boolean {
    if (call.need.every((name) => granted.has(name))) return true;
    if (call.paired) return false;
    return call.options.some((o) => granted.has(o.name)
        && (!o.also.length || o.also.some((name) => granted.has(name)))
        && !(call.change && reads(o.name) && !reads(call.need[0]))); // a read permission does not stand in for one that writes
}

export interface Needed { name: string; admin: boolean; calls: CallResult[] }

/** What to request: the permission of every call, without those another permission in the list makes unnecessary. */
export function permissionList(index: Index, calls: CallResult[], access: Access): Needed[] {
    const bit = BIT[access];
    const ok = calls.filter((c) => c.status === 'ok');
    const list = new Set(ok.flatMap((c) => c.need));
    const narrowFirst = [...list].sort((a, b) => levelOf(index, a, bit) - levelOf(index, b, bit) || Number(writes(a)) - Number(writes(b)) || a.localeCompare(b, 'en'));
    for (const name of narrowFirst) {
        list.delete(name);
        if (!ok.every((c) => covered(c, list))) list.add(name);
    }
    return [...list].sort((a, b) => a.localeCompare(b, 'en')).map((name) => ({
        name,
        // Only an administrator can consent to an application permission, whatever the data says.
        admin: access === 'application' || index.data.permissions.some((p) => p[0] === name && p[3] === 1),
        calls: ok.filter((c) => c.need.includes(name)),
    }));
}

// ---- What to know about a permission

const and = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** Why a call has no permission here, and what to do. '' when it has one. */
export function problem({ status, command, methods, method, teams }: CallResult): string {
    switch (status) {
        case 'path': return command
            ? `Not found. Run Find-MgGraphCommand -Command ${command} to see the call behind it, and paste that.`
            : 'Not found. The permission data does not have this address. Check the spelling, then the reference page of the API.';
        case 'method': return `Not found. The permission data has this address for ${and(methods)}, not ${method}. Check the method, then the reference page of the API.`;
        case 'me': return 'None. /me is the signed-in user, so it needs delegated access. An app on its own calls /users/{id}.';
        case 'access': return 'None. The data has no permission for this kind of access.';
        case 'teams': return `Only ${and(teams)}, which a Teams app asks for in its manifest.`;
        case 'batch': return 'None of its own. Each call inside the batch needs its own permission.';
        default: return '';
    }
}

/** Calls whose permission depends on what is sent, which the address does not show. */
const BY_BODY: Record<string, string> = {
    // https://learn.microsoft.com/en-us/graph/api/user-update#permissions-for-specific-scenarios
    'PATCH /users/{id}': 'Some properties need more. accountEnabled takes User.EnableDisableAccount.All and User.Read.All, passwordProfile takes User-PasswordProfile.ReadWrite.All. The reference page of the call has the others.',
    // https://learn.microsoft.com/en-us/graph/api/group-post-members#permissions
    'POST /groups/{id}/members/$ref': 'A user or a group as the new member needs no more than this. A device, a contact or a service principal needs a second permission, which the reference page of the call has.',
};

/** What the reader has to know before using the suggestion. */
export function remarks({ key, assumed, need, options, tied, marked, writer: marks, paired, readsOnly, wider, unlisted }: CallResult): string[] {
    const lines: string[] = [];
    if (assumed) lines.push('The text gives no method, so it is read as GET.');
    if (!need.length) return lines;
    if (need.length > 1) lines.push(paired ? 'It needs both: one to read and one to write. The data lists them apart.' : 'It needs both.');
    if (unlisted.length) lines.push(`The permissions reference does not list ${and(unlisted)}, so the tenant may not have it.`);
    if (marks) lines.push(`The data marks ${marks} as least privileged, but that one writes as well. This one only reads.`);
    else if (!marked) lines.push('The data marks none as least privileged. Compare the list before you use this one.');
    if (tied.length) lines.push(`${and([options[0].name, ...tied])} are marked equal. Choose the one that fits what the script does.`);
    if (readsOnly) {
        const writer = options.find((o) => writes(o.name));
        lines.push(`The data marks a permission that only reads, for a call that changes something. If it is refused, choose ${writer?.name}.`);
    }
    if (BY_BODY[key]) lines.push(BY_BODY[key]);
    if (wider) lines.push(`It ${reads(need[0]) ? 'returns the basic properties' : 'writes one set of properties'} only. For the others, choose ${wider}.`);
    return lines;
}

/** Permissions that let an identity raise its own access, or take over somebody else's. */
const POWERFUL: Record<string, string> = {
    'AppRoleAssignment.ReadWrite.All': 'It can grant any application permission to any app, itself included.',
    'DelegatedPermissionGrant.ReadWrite.All': 'It can grant any delegated permission to any app, itself included, for every user.',
    'Policy.ReadWrite.PermissionGrant': 'It can change the policies that decide which permissions an app is allowed without an administrator.',
    'RoleManagement.ReadWrite.Directory': 'It can give any Microsoft Entra role to any identity, itself included.',
    'RoleAssignmentSchedule.ReadWrite.Directory': 'It manages active Microsoft Entra role assignments, so it can give itself a role.',
    'RoleEligibilitySchedule.ReadWrite.Directory': 'It manages who is eligible for a Microsoft Entra role.',
    'PrivilegedAccess.ReadWrite.AzureADGroup': 'It manages membership of groups through PIM, and some of those groups can hold a role.',
    'PrivilegedAssignmentSchedule.ReadWrite.AzureADGroup': 'It adds members to groups through PIM, and some of those groups can hold a role.',
    'PrivilegedEligibilitySchedule.ReadWrite.AzureADGroup': 'It makes identities eligible for groups through PIM, and some of those groups can hold a role.',
    'Application.ReadWrite.All': 'It can add a secret to any app registration, then sign in as that app with everything the app has been granted.',
    'Directory.ReadWrite.All': 'It writes to most of the directory, users and groups among it.',
    'Directory.AccessAsUser.All': 'It does anything in the directory that the signed-in user can do.',
    'EntitlementManagement.ReadWrite.All': 'It manages access packages, which hand out groups, apps and roles.',
    'Group.ReadWrite.All': 'It can add members to groups, so it reaches whatever those groups are given. Groups that can hold a role need RoleManagement.ReadWrite.Directory as well.',
    'GroupMember.ReadWrite.All': 'It can add members to groups, so it reaches whatever those groups are given. Groups that can hold a role need RoleManagement.ReadWrite.Directory as well.',
    'User-PasswordProfile.ReadWrite.All': 'It resets passwords, so it can take over an account that signs in with a password alone.',
    'UserAuthenticationMethod.ReadWrite.All': 'It can add a sign-in method to an account, then use it to sign in as that user.',
    'Policy.ReadWrite.ConditionalAccess': 'It can change or turn off Conditional Access policies.',
};
export const powerful = (name: string): string | undefined => POWERFUL[name];

const MAILBOX = /^(Mail|MailboxSettings|MailboxFolder|MailboxItem|MailboxConfigItem|MailTips|Mail-Advanced|Calendars|Contacts)\./;
const NARROW: Record<string, string> = {
    OwnedBy: 'only the objects this identity owns',
    AppFolder: 'only the folder made for the app',
    Selected: 'only what the app is granted, one by one',
};

/** Ways to reach less than the permission does, one line each. */
export function narrower(needed: Needed, access: Access): string[] {
    const { name, calls } = needed;
    const lines: string[] = [];
    if (access === 'application' && MAILBOX.test(name)) {
        lines.push('It reaches every mailbox. RBAC for Applications in Exchange Online grants the same access to a set of mailboxes. Use that grant alone: with this one as well, the app still reaches them all.');
    }
    if (/^(Sites|Files|Lists|ListItems)\..*\.All$/.test(name)) {
        lines.push(`${access === 'application' ? 'It reaches every site. ' : ''}Sites.Selected, Lists.SelectedOperations.Selected, ListItems.SelectedOperations.Selected and Files.SelectedOperations.Selected reach only the sites, lists or files an administrator then grants to the app.`);
    }
    const others = [...new Set(calls.flatMap((c) => c.options.map((o) => o.name)))].filter((o) => o !== name && !calls.some((c) => c.need.includes(o)));
    for (const other of others) {
        if (calls.some((c) => c.tied.includes(other))) continue; // an equal, not a narrower one
        const limit = NARROW[other.split('.').pop() ?? ''];
        if (limit && calls.every((c) => c.options.some((o) => o.name === other))) lines.push(`${other} also works, for ${limit}.`);
    }
    const teams = [...new Set(calls.flatMap((c) => c.teams))];
    if (teams.length) lines.push(`A Teams app can have ${teams.join(' or ')} from its manifest instead, for only the teams, chats or users where it is installed.`);
    return lines;
}

// ---- Text to paste

export const GRAPH_APP_ID = '00000003-0000-0000-c000-000000000000';
export type Identity = 'existing' | 'new';
const EXISTING = 'id-ldo-uks-dev-001';
const NEW = 'svp-ldo-uks-dev-001';
const quoted = (names: string[], pad: string) => names.map((n) => `${pad}"${n}",`).join('\n');

/** The module that does each job. Both take permission names, and read the ids from the tenant. */
export const MODULES = {
    existing: { name: 'role-assignment', version: '4.4' },
    new: { name: 'service-principal', version: '4.3' },
} as const;
export const moduleFor = (access: Access, identity: Identity) => MODULES[access === 'application' ? identity : 'new'];

/** Terraform for the Libre DevOps modules on the Terraform Registry. */
export function terraform(names: string[], access: Access, identity: Identity): string {
    const { name, version } = moduleFor(access, identity);
    const call = `module "${name.replace('-', '_')}" {
  source  = "libre-devops/${name}/azuread"
  version = "~> ${version}"
`;
    if (name === 'role-assignment') {
        return `# The managed identity or service principal, by name. Names are not unique: if two share this one,
# the plan stops, and object_id finds the right one.
data "azuread_service_principal" "this" {
  display_name = "${EXISTING}"
}

${call}
  graph_app_role_grants = {
    "${EXISTING}" = {
      principal_object_id = data.azuread_service_principal.this.object_id

      role_names = [
${quoted(names, '        ')}
      ]
    }
  }
}
`;
    }
    return `${call}
  service_principals = {
    "${NEW}" = {
      ${access === 'application' ? 'microsoft_graph_application_roles' : 'microsoft_graph_delegated_scopes'} = [
${quoted(names, '        ')}
      ]

      # Admin consent. With false, an administrator gives it in the portal.
      microsoft_graph_grant_admin_consent = true
    }
  }
}
`;
}

/** Microsoft Graph PowerShell: grants the app roles, or signs in with the delegated permissions. */
export function powershell(names: string[], access: Access): string {
    const list = names.map((n) => `'${n}'`).join(',\n    ');
    if (access === 'delegated') return `Connect-MgGraph -Scopes @(\n    ${list}\n)\n`;
    return `$permissions = @(
    ${list}
)

Connect-MgGraph -Scopes 'AppRoleAssignment.ReadWrite.All', 'Application.Read.All'

# Names are not unique: check that this finds one.
$identity = Get-MgServicePrincipal -Filter "displayName eq '${EXISTING}'"
$graph    = Get-MgServicePrincipal -Filter "appId eq '${GRAPH_APP_ID}'"

foreach ($permission in $permissions) {
    $role = $graph.AppRoles | Where-Object Value -eq $permission
    New-MgServicePrincipalAppRoleAssignment -ServicePrincipalId $identity.Id \`
        -PrincipalId $identity.Id -ResourceId $graph.Id -AppRoleId $role.Id
}
`;
}

/** Azure CLI, in Bash: the CLI has no command for an app role assignment, so it calls Graph. */
export function azureCli(names: string[]): string {
    return `# Names are not unique: check that this finds the right one.
identity=$(az ad sp list --filter "displayName eq '${EXISTING}'" --query "[0].id" -o tsv)
graph=$(az ad sp show --id ${GRAPH_APP_ID} --query id -o tsv)

for permission in \\
${names.map((n) => `  ${n}`).join(' \\\n')}
do
  role=$(az ad sp show --id "$graph" --query "appRoles[?value=='$permission'].id" -o tsv)
  az rest --method POST \\
    --url "https://graph.microsoft.com/v1.0/servicePrincipals/$identity/appRoleAssignments" \\
    --body "{\\"principalId\\":\\"$identity\\",\\"resourceId\\":\\"$graph\\",\\"appRoleId\\":\\"$role\\"}"
done
`;
}
