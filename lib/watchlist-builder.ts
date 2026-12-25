// Turns a pasted CSV into a Microsoft Sentinel watchlist: a clean CSV, the KQL that uses the list and
// the Terraform that creates it. No React, so it runs under node --test.
//
// The limits, the naming rules and the KQL were read on 25 December 2026:
//   https://learn.microsoft.com/en-us/azure/sentinel/watchlists#watchlist-limitations
//   https://learn.microsoft.com/en-us/azure/sentinel/sentinel-service-limits#watchlist-limits
//   https://learn.microsoft.com/en-us/azure/sentinel/watchlists-queries
//   https://learn.microsoft.com/en-us/kusto/query/schema-entities/entity-names
// The inputs of the module are in variables.tf of release 5.1.0:
//   https://github.com/libre-devops/terraform-azapi-sentinel-watchlist/blob/5.1.0/variables.tf

/** 3.8 MB a local file, read as the smaller megabyte. */
export const MAX_FILE = 3_800_000;
/** 10 KB a row, read as the smaller kilobyte. It covers the 10,240 characters a line as well. */
export const MAX_ROW = 10_000;
/** Creates, updates and deletes a month, across the workspace. */
export const MAX_CHANGES = 100_000;
export const MODULE = { source: 'libre-devops/sentinel-watchlist/azapi', version: '~> 5.1' };

export const EXAMPLE = `Address,Owner,Note
203.0.113.10,Security,Weekly scan
203.0.113.11,Security,Weekly scan, London
198.51.100.0/24,Platform,Cloud scanner
192.0.2.300,Platform,Old scanner
192.0.2.25,Audit,Yearly test
`;

export type Kind = 'ip' | 'email' | 'text';
export type Use = 'leave-out' | 'keep' | 'look-up';

export interface Column { name: string; values: number; blanks: number; repeats: number; kind: Kind }
/** A row that was left out. */
export interface Fault { line: number; text: string }
export interface Finding { kind: 'bad' | 'warn' | 'info'; title: string; text: string }
export interface Watchlist {
    /** What stops the whole list: nothing else is filled in when there is one. */
    stop?: Finding;
    columns: Column[];
    /** The column used as the search key. */
    key: string;
    kind: Kind;
    /** Rows read, without the empty ones. */
    read: number;
    /** The rows that go in the list. */
    rows: string[][];
    faults: Fault[];
    findings: Finding[];
    changes: string[];
    /** The search key holds ranges, or IPv6 addresses, which are compared as addresses and not as text. */
    ranges: { v4: boolean; v6: boolean; on: boolean };
}

const number = (n: number) => n.toLocaleString('en-GB');
export const count = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
const bytes = (text: string) => new TextEncoder().encode(text).length;
const SHOWN = 10;
/** "Line 4" or "Lines 4, 7 and 12 more". */
export function lineList(lines: number[]): string {
    const more = lines.length - SHOWN;
    return `${lines.length === 1 ? 'Line' : 'Lines'} ${lines.slice(0, SHOWN).map(number).join(', ')}${more > 0 ? ` and ${number(more)} more` : ''}`;
}

/** An .xlsx file is a zip archive, whatever its name says. */
export const isWorkbook = (data: Uint8Array) => data[0] === 0x50 && data[1] === 0x4b && data[2] === 3 && data[3] === 4;

/** The text of a file: UTF-8, UTF-16 with its mark, or the Windows encoding that Excel saves a plain CSV in. */
export function decode(data: Uint8Array): { text: string; encoding: string } {
    const utf16 = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : '';
    if (utf16) return { text: new TextDecoder(utf16).decode(data), encoding: 'UTF-16' };
    try {
        return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data), encoding: 'UTF-8' };
    } catch {
        return { text: new TextDecoder('windows-1252').decode(data), encoding: 'Windows-1252' };
    }
}

/** `torn`: text follows the closing quote of a cell, so the row was not written as CSV. */
interface RawRow { line: number; cells: string[]; torn?: boolean }

/** Cells as they stand, with the line each row starts on. `open` is the line of a quote that is never closed. */
export function readCsv(text: string, delimiter: string): { rows: RawRow[]; open?: number } {
    const rows: RawRow[] = [];
    let cells: string[] = [];
    let cell = '';
    let quoted = false;
    let closed = false;
    let torn = false;
    let opened = 0;
    let line = 1;
    let start = 1;
    const endCell = () => { cells.push(cell); cell = ''; closed = false; };
    const endRow = () => { endCell(); rows.push(torn ? { line: start, cells, torn } : { line: start, cells }); cells = []; torn = false; };
    for (let i = 0; i < text.length; i++) {
        let c = text[i];
        if (c === '\r') {
            if (text[i + 1] === '\n') continue;
            c = '\n';
        }
        if (c === '\n') line++;
        if (quoted) {
            if (c !== '"') cell += c;
            else if (text[i + 1] === '"') { cell += c; i++; }
            else { quoted = false; closed = true; }
        } else if (c === '"' && !closed && cell.trim() === '') { quoted = true; opened = line; }
        else if (c === delimiter) endCell();
        else if (c === '\n') { endRow(); start = line; }
        else {
            if (closed && c.trim()) torn = true;
            cell += c;
        }
    }
    if (quoted) return { rows, open: opened };
    if (cell || cells.length) endRow();
    return { rows };
}

const DELIMITERS = { ',': 'commas', ';': 'semicolons', '\t': 'tabs' };

/** Tabs when the header line has one, since a spreadsheet pastes tabs and does not quote a comma. Otherwise the separator that gives the most cells. */
export function delimiterOf(text: string): keyof typeof DELIMITERS {
    const header = text.slice(0, 100_000).split(/[\r\n]+/).find((l) => l.trim()) ?? '';
    const bare = header.replace(/"[^"]*"/g, '');
    if (bare.includes('\t')) return '\t';
    const cells = (d: string) => bare.split(d).length;
    return (Object.keys(DELIMITERS) as (keyof typeof DELIMITERS)[]).reduce((best, d) => (cells(d) > cells(best) ? d : best));
}

const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const V4 = new RegExp(`^${OCTET}(?:\\.${OCTET}){3}$`);

/** The family of an address or a CIDR range, or undefined when it is neither. */
export function address(value: string): { v6: boolean; range: boolean } | undefined {
    const [ip, bits, ...rest] = value.split('/');
    if (rest.length || (bits !== undefined && !/^\d{1,3}$/.test(bits))) return undefined;
    const v4 = V4.test(ip);
    if (!v4) {
        if (!ip.includes(':') || !/^[0-9a-f:.]+$/i.test(ip)) return undefined;
        try { new URL(`http://[${ip}]/`); } catch { return undefined; }
    }
    return Number(bits ?? 0) <= (v4 ? 32 : 128) ? { v6: !v4, range: bits !== undefined } : undefined;
}

function describe(name: string, values: string[]): Column {
    const filled = values.filter(Boolean);
    const most = (test: (v: string) => unknown) => filled.length > 0 && filled.filter(test).length >= filled.length * 0.75;
    return {
        name,
        values: filled.length,
        blanks: values.length - filled.length,
        repeats: filled.length - new Set(filled.map((v) => v.toLowerCase())).size,
        kind: most(address) ? 'ip' : most((v) => /^[^\s@]+@[^\s@]+$/.test(v)) ? 'email' : 'text',
    };
}

/** The column to look events up by: addresses first, unless more than half are blank or repeated, then the fewest of those. */
function suggest(columns: Column[], rows: number): Column {
    const share = (c: Column) => (c.blanks + c.repeats) / rows;
    const rank = (c: Column) => [share(c) > 0.5 ? 1 : 0, c.kind === 'text' ? 1 : 0, share(c)];
    return columns.reduce((best, c) => {
        const [a, b] = [rank(c), rank(best)];
        const at = a.findIndex((v, i) => v !== b[i]);
        return at >= 0 && a[at] < b[at] ? c : best;
    });
}

const TORN = 'Put the whole cell in double quotes, and write each quote inside it twice.';
const EMPTY: Watchlist = { columns: [], key: '', kind: 'text', read: 0, rows: [], faults: [], findings: [], changes: [], ranges: { v4: false, v6: false, on: false } };
const stop = (title: string, text: string): Watchlist => ({ ...EMPTY, stop: { kind: 'bad', title, text } });

/** Reads the CSV, leaves out the rows that cannot go in, and lists everything it changed. */
export function build(source: string, wantedKey = ''): Watchlist {
    const changes: string[] = [];
    const text = source.replace(/^\uFEFF/, '');
    if (text !== source) changes.push('Byte order mark removed.');
    const nothing = stop('The list is empty', 'Paste a CSV with a header line, or open a file.');
    if (!text.trim()) return nothing;

    const delimiter = delimiterOf(text);
    const { rows: all, open } = readCsv(text, delimiter);
    if (open) return stop(`Line ${number(open)}: a quote is opened and never closed`, 'Add the closing quote. Write a quote inside a quoted cell twice.');
    if (delimiter !== ',') changes.push(`Separator changed from ${DELIMITERS[delimiter]} to commas.`);
    if (text.includes('\r')) changes.push('Windows line endings changed to line feeds.');

    // Spaces round names and values go, as the module does on its side.
    const trimmed: number[] = [];
    const lines = all.map(({ line, cells, torn }) => {
        const clean = cells.map((c) => c.trim());
        if (clean.some((c) => c) && clean.some((c, i) => c !== cells[i])) trimmed.push(line);
        return { line, cells: clean, torn };
    });
    const [header, ...body] = lines.filter((r) => r.cells.some(Boolean));
    if (!header) return nothing;
    const empty = lines.length - body.length - 1;
    if (empty) changes.push(`${count(empty, 'empty row')} dropped.`);

    // A spreadsheet often saves empty columns after the last one.
    let width = header.cells.length;
    while (!header.cells[width - 1] && body.every((r) => !r.cells[width - 1])) width--;
    if (width < header.cells.length) changes.push(`${count(header.cells.length - width, 'empty column')} at the end dropped.`);
    const names = header.cells.slice(0, width);

    if (names.some((n) => address(n) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(n))) {
        return stop(`Line ${number(header.line)} looks like data`, 'Add a header line above it that names each column, such as Address,Owner.');
    }
    if (header.torn) return stop(`Line ${number(header.line)}: text follows a closing quote`, TORN);
    const unnamed = names.findIndex((n) => !n);
    if (unnamed >= 0) return stop(`Column ${unnamed + 1} has no name`, `Add a name for it on line ${number(header.line)}.`);
    const twice = names.find((n, i) => names.indexOf(n) !== i);
    if (twice) return stop(`Two columns are called ${twice}`, `Rename one of them on line ${number(header.line)}.`);
    if (!body.length) return { ...stop('There are no rows under the header', 'Add at least one row.'), changes };

    const faults: Fault[] = [];
    let rows: RawRow[] = [];
    const cut: number[] = [];
    let misfit = 0;
    for (const row of body) {
        const cells = row.cells.slice(0, width);
        if (row.torn) {
            faults.push({ line: row.line, text: `Text follows a closing quote. ${TORN}` });
            continue;
        }
        if (row.cells.slice(width).some(Boolean) || cells.length < width) {
            const filled = row.cells.length;
            misfit++;
            faults.push({
                line: row.line,
                text: `${count(filled, 'cell')}, and the header has ${number(width)}. ${filled > width ? `Put double quotes round the cell that holds a ${delimiter === ',' ? 'comma' : delimiter === ';' ? 'semicolon' : 'tab'}.` : 'Add the missing cells.'}`,
            });
            continue;
        }
        if (row.cells.length > width && width === header.cells.length) cut.push(row.line);
        if (bytes(JSON.stringify(Object.fromEntries(names.map((n, i) => [n, cells[i]])))) > MAX_ROW) {
            faults.push({ line: row.line, text: 'Over 10 KB, the most one row can hold. Shorten it.' });
            continue;
        }
        rows.push({ line: row.line, cells });
    }

    const seen = new Set<string>();
    const same: number[] = [];
    rows = rows.filter((r) => {
        const id = JSON.stringify(r.cells);
        if (seen.has(id)) { same.push(r.line); return false; }
        seen.add(id);
        return true;
    });
    if (same.length) changes.push(`${count(same.length, 'repeated row')} dropped. ${lineList(same)}.`);

    const columns = names.map((name, i) => describe(name, rows.map((r) => r.cells[i])));
    const key = columns.find((c) => c.name === wantedKey) ?? suggest(columns, rows.length || 1);
    const at = columns.indexOf(key);
    rows = rows.filter(({ line, cells }) => {
        const value = cells[at];
        if (!value) faults.push({ line, text: `No ${key.name}. Fill it in, or choose another search key.` });
        else if (key.kind === 'ip' && !address(value)) faults.push({ line, text: `${value} is not an IP address or a CIDR range. Write it as 192.0.2.7 or 192.0.2.0/24.` });
        else return true;
        return false;
    });
    faults.sort((a, b) => a.line - b.line);

    const out = new Set(faults.map((f) => f.line));
    for (const [what, on] of [['Spaces round a value removed', trimmed], ['Empty cells after the last column dropped', cut]] as const) {
        const kept = on.filter((l) => !out.has(l));
        if (kept.length) changes.push(`${what}. ${lineList(kept)}.`);
    }

    const findings: Finding[] = [];
    if (misfit > body.length / 2) findings.push({ kind: 'warn', title: 'Most rows do not fit the header', text: `Line ${number(header.line)} was read as the header. If it is a title, delete it.` });
    const byKey = new Map<string, number[]>();
    for (const { line, cells } of rows) {
        const value = cells[at].toLowerCase();
        const on = byKey.get(value);
        if (on) on.push(line);
        else byKey.set(value, [line]);
    }
    const shared = [...byKey.values()].filter((l) => l.length > 1);
    if (shared.length) {
        findings.push({ kind: 'warn', title: `${count(shared.length, `value of ${key.name} is`, `values of ${key.name} are`)} on more than one row`, text: `${lineList(shared.flat().sort((a, b) => a - b))}. A look-up returns the event once for each of those rows. Merge them, or choose another search key.` });
    }
    const odd = names.filter((n) => !/^[\p{L}\p{N}_ .-]+$/u.test(n) || /^__|__$/.test(n));
    if (odd.length) findings.push({ kind: 'warn', title: `${count(odd.length, 'column name')} KQL does not allow`, text: `${odd.join(', ')}. Use letters, digits, spaces, dots, hyphens and underscores, without two underscores at the start or the end.` });
    if (names.includes('SearchKey')) findings.push({ kind: 'warn', title: 'A column is called SearchKey', text: 'Sentinel adds a column with that name to every watchlist. Rename yours.' });
    const ranges = key.kind === 'ip' ? [] : rows.filter((r) => address(r.cells[at])?.range).map((r) => r.line);
    if (ranges.length) findings.push({ kind: 'warn', title: `${count(ranges.length, 'range')} in a key that is matched as text`, text: `${lineList(ranges)}. Most values of ${key.name} are not addresses, so the query compares text and a range matches nothing. Put the addresses and ranges in a list of their own.` });
    const broken = rows.filter((r) => r.cells.some((c) => c.includes('\n'))).map((r) => r.line);
    if (broken.length) findings.push({ kind: 'info', title: `${count(broken.length, 'row holds', 'rows hold')} a line break inside a cell`, text: `${lineList(broken)}. It is kept, and the cell stays in quotes.` });
    const formula = rows.filter((r) => r.cells.some((c) => /^[=+\-@]/.test(c))).map((r) => r.line);
    if (formula.length) findings.push({ kind: 'info', title: `${count(formula.length, 'row has', 'rows have')} a cell that Excel can read as a formula`, text: `${lineList(formula)}. The cell starts with =, +, - or @ and is unchanged. In Excel, import the file with every column set to text.` });

    const clean = rows.map((r) => r.cells);
    const size = bytes(toCsv(names, clean));
    if (size > MAX_FILE) findings.push({ kind: 'warn', title: `The clean CSV is ${(size / 1e6).toFixed(1)} MB`, text: 'The portal takes a local file of up to 3.8 MB. Upload this one through Azure Storage, or split it.' });
    if (clean.length > MAX_CHANGES) findings.push({ kind: 'warn', title: `${number(clean.length)} rows is over a month of changes`, text: 'A workspace takes 100,000 watchlist changes a month, and each row added, changed or deleted is one. Use a custom log table.' });

    const kinds = key.kind === 'ip' ? rows.map((r) => address(r.cells[at])) : [];
    const v6 = kinds.some((k) => k?.v6);
    return {
        columns, key: key.name, kind: key.kind, read: body.length, rows: clean, faults, findings, changes,
        ranges: { v4: kinds.some((k) => k && !k.v6), v6, on: v6 || kinds.some((k) => k?.range) },
    };
}

/** Comma separated, line feeds, and quotes only where a cell needs them. */
export function toCsv(names: string[], rows: string[][]): string {
    const cell = (c: string) => (/[",\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c);
    return [names, ...rows].map((r) => `${r.map(cell).join(',')}\n`).join('');
}

/** What is wrong with an alias, or undefined. Sentinel allows spaces between the first and last character, the module does not. */
export function aliasError(alias: string): string | undefined {
    if (alias.length < 3 || alias.length > 64) return 'Use 3 to 64 characters.';
    if (/[^A-Za-z0-9_-]/.test(alias)) return 'Use letters, digits, hyphens and underscores. The Terraform module takes no spaces.';
    if (!/^[A-Za-z0-9].*[A-Za-z0-9]$/.test(alias)) return 'Start and end with a letter or a digit.';
    return undefined;
}

export const nameError = (name: string) => (/^[A-Za-z_]\w*$/.test(name) ? undefined : 'Enter one name: letters, digits and underscores.');

/** A KQL string. Control characters are written as escapes, so the text stays on its line. */
export const kqlString = (text: string) =>
    `'${text.replace(/[\\']/g, '\\$&').replace(/[\p{Cc}\u2028\u2029]/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}'`;
/** A name. One that starts with a capital letter, or with one underscore, is never a keyword, so it needs no brackets. */
export const kqlName = (name: string) => (/^_?[A-Z]\w*$/.test(name) ? name : `[${kqlString(name)}]`);
/** A Terraform string, in which ${ and %{ start a template unless they are doubled. */
export const hclString = (text: string) =>
    `"${text.replace(/[\\"]/g, '\\$&').replace(/[$%](?=\{)/g, '$&$&').replace(/[\p{Cc}\u2028\u2029]/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`;

export const EVENTS: Record<Kind, { table: string; column: string }> = {
    ip: { table: 'CommonSecurityLog', column: 'SourceIP' },
    email: { table: 'SigninLogs', column: 'UserPrincipalName' },
    text: { table: 'SecurityEvent', column: 'Computer' },
};

/** The query for a rule. Every name and value from the paste goes through kqlName or kqlString. */
export function toKql(list: Watchlist, use: Use, alias: string, table: string, column: string): string {
    const watchlist = `_GetWatchlist(${kqlString(alias)})`;
    const events = `${kqlName(table)}\n| where TimeGenerated > ago(1h)\n`;
    const field = kqlName(column);
    const { v4, v6, on: ranges } = list.ranges;

    if (use === 'look-up') {
        // SearchKey holds the key column. A column with nothing in it adds nothing.
        const extra = list.columns.filter((c) => c.name !== list.key && c.name !== 'SearchKey' && c.values).map((c) => kqlName(c.name));
        const project = (first: string) => `| project ${[first, ...extra].join(', ')}`;
        if (!ranges && list.kind === 'ip') {
            return `let List = ${watchlist}\n    ${project('SearchKey')};\n${events}| lookup kind=inner List on $left.${field} == $right.SearchKey\n`;
        }
        if (!ranges) {
            // KQL compares case in a lookup, so both sides are lowered.
            let own = 'ListKey';
            while (list.columns.some((c) => c.name === own)) own += '_';
            return `let List = ${watchlist}\n    ${project(`${own} = tolower(SearchKey)`)};\n${events}| extend ${own} = tolower(${field})\n| lookup kind=inner List on ${own}\n`;
        }
        if (!v4 || !v6) {
            return `let List = ${watchlist}\n    ${project('SearchKey')};\n${events}| evaluate ${v4 ? 'ipv4' : 'ipv6'}_lookup(List, ${field}, SearchKey)\n`;
        }
        return `let List = ${watchlist}\n    ${project('SearchKey')};\nlet List4 = List | where SearchKey !contains ":";\nlet List6 = List | where SearchKey contains ":";\n`
            + `let Events = ${events.replaceAll('\n|', '\n    |').trimEnd()};\nunion\n    (Events | evaluate ipv4_lookup(List4, ${field}, SearchKey)),\n    (Events | evaluate ipv6_lookup(List6, ${field}, SearchKey))\n`;
    }

    const leave = use === 'leave-out';
    if (ranges) {
        const both = v4 && v6;
        const scalar = (name: string, filter: string) => `let ${name} = toscalar(${watchlist}${filter} | summarize make_list(SearchKey));\n`;
        const sets = [
            ...(v4 ? [{ name: both ? 'Ranges4' : 'Ranges', filter: both ? ' | where SearchKey !contains ":"' : '', test: 'ipv4_is_in_any_range' }] : []),
            ...(v6 ? [{ name: both ? 'Ranges6' : 'Ranges', filter: both ? ' | where SearchKey contains ":"' : '', test: 'ipv6_is_in_any_range' }] : []),
        ];
        // The test is null for a value it cannot read, such as an IPv6 address in the IPv4 one. coalesce keeps that event.
        const tests = sets.map((s) => (leave ? `| where not(coalesce(${s.test}(${field}, ${s.name}), false))\n` : `${s.test}(${field}, ${s.name})`));
        return sets.map((s) => scalar(s.name, s.filter)).join('') + events + (leave ? tests.join('') : `| where ${tests.join(' or ')}\n`);
    }
    const at = list.columns.findIndex((c) => c.name === list.key);
    // in~ ignores case for ASCII only.
    if (list.kind !== 'ip' && list.rows.some((r) => /[^\x00-\x7f]/.test(r[at]))) {
        return `let Keys = ${watchlist} | project ListKey = tolower(SearchKey);\n${events}| where tolower(${field}) ${leave ? '!in' : 'in'} (Keys)\n`;
    }
    return `let Keys = ${watchlist} | project SearchKey;\n${events}| where ${field} ${leave ? '!in' : 'in'}${list.kind === 'ip' ? '' : '~'} (Keys)\n`;
}

/** The module call, with the clean CSV saved beside it. */
export function toTerraform(alias: string, key: string): string {
    return `variable "workspace_id" {
  description = "Resource ID of the Log Analytics workspace that Sentinel is on."
  type        = string
}

module "sentinel_watchlist" {
  source  = "${MODULE.source}"
  version = "${MODULE.version}"

  workspace_id = var.workspace_id

  watchlists = {
    ${hclString(alias)} = {
      item_search_key = ${hclString(key)}
      csv_content     = file("\${path.module}/data/${alias}.csv")
    }
  }
}
`;
}
