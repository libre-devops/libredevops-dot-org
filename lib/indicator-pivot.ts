// Sorts pasted indicators by kind and writes one advanced hunting query that looks for all of them.
// No imports, so it runs under node --test.

export type Kind = 'ip' | 'domain' | 'url' | 'email' | 'sha256' | 'sha1' | 'md5' | 'cve';

export const KINDS: { kind: Kind; one: string; many: string }[] = [
    { kind: 'ip', one: 'IP address', many: 'IP addresses' },
    { kind: 'domain', one: 'domain', many: 'domains' },
    { kind: 'url', one: 'URL', many: 'URLs' },
    { kind: 'email', one: 'email address', many: 'email addresses' },
    { kind: 'sha256', one: 'SHA-256 hash', many: 'SHA-256 hashes' },
    { kind: 'sha1', one: 'SHA-1 hash', many: 'SHA-1 hashes' },
    { kind: 'md5', one: 'MD5 hash', many: 'MD5 hashes' },
    { kind: 'cve', one: 'CVE', many: 'CVEs' },
];

export interface Indicator { kind: Kind; value: string }
export interface Refused { text: string; reason: string }
export interface Reading {
    indicators: Indicator[];
    refused: Refused[];
    /** Pasted more than once. */
    repeats: number;
    /** Plain words and numbers, passed over. */
    words: number;
}

/** The most one query looks for: `ldo xdr pivot` has the same limit. has_any stops at 10,000 values. */
export const MAX_INDICATORS = 1000;

export const RANGES = [
    { value: '1d', label: 'Last 24 hours' },
    { value: '7d', label: 'Last 7 days' },
    { value: '30d', label: 'Last 30 days' },
    { value: '90d', label: 'Last 90 days (ISOC only)' },
];
export const DEFAULT_RANGE = '7d';

// ---------------------------------------------------------------------------------------------
// Where to look. Columns with one value are compared whole, whatever the case. Columns under
// `web` hold a URL, a host name or a domain. Every name was read on 25 December 2026 from the
// table's own page: https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-<table>-table

export interface Place { table: string; columns: Partial<Record<Exclude<Kind, 'domain' | 'url'> | 'web', string[]>> }

const FILE = { sha256: ['SHA256', 'InitiatingProcessSHA256'], sha1: ['SHA1', 'InitiatingProcessSHA1'], md5: ['MD5', 'InitiatingProcessMD5'] };
const PROCESS = { sha256: ['InitiatingProcessSHA256'], sha1: ['InitiatingProcessSHA1'], md5: ['InitiatingProcessMD5'] };

export const PLACES: Place[] = [
    { table: 'AlertEvidence', columns: { ip: ['RemoteIP', 'LocalIP'], sha256: ['SHA256'], sha1: ['SHA1'], email: ['AccountUpn'], web: ['RemoteUrl'] } },
    { table: 'CloudAppEvents', columns: { ip: ['IPAddress'] } },
    { table: 'CloudAuditEvents', columns: { ip: ['IPAddress'] } },
    { table: 'CloudDnsEvents', columns: { web: ['DnsQuery'] } },
    { table: 'DeviceEvents', columns: { ip: ['RemoteIP', 'LocalIP', 'FileOriginIP'], ...FILE, email: ['InitiatingProcessAccountUpn'], web: ['RemoteUrl', 'FileOriginUrl'] } },
    { table: 'DeviceFileEvents', columns: { ip: ['FileOriginIP', 'RequestSourceIP'], ...FILE, email: ['InitiatingProcessAccountUpn'], web: ['FileOriginUrl', 'FileOriginReferrerUrl'] } },
    { table: 'DeviceImageLoadEvents', columns: { ...FILE } },
    { table: 'DeviceInfo', columns: { ip: ['PublicIP'] } },
    { table: 'DeviceLogonEvents', columns: { ip: ['RemoteIP'], ...PROCESS } },
    { table: 'DeviceNetworkEvents', columns: { ip: ['RemoteIP', 'LocalIP'], ...PROCESS, email: ['InitiatingProcessAccountUpn'], web: ['RemoteUrl'] } },
    { table: 'DeviceProcessEvents', columns: { ...FILE, email: ['AccountUpn', 'InitiatingProcessAccountUpn'] } },
    { table: 'DeviceRegistryEvents', columns: { ...PROCESS } },
    { table: 'DeviceTvmSoftwareVulnerabilities', columns: { cve: ['CveId'] } },
    { table: 'EmailAttachmentInfo', columns: { sha256: ['SHA256'] } },
    { table: 'EmailEvents', columns: { ip: ['SenderIPv4', 'SenderIPv6'], email: ['SenderFromAddress', 'SenderMailFromAddress', 'RecipientEmailAddress'], web: ['SenderFromDomain', 'SenderMailFromDomain'] } },
    { table: 'EmailUrlInfo', columns: { web: ['Url'] } },
    { table: 'EntraIdSignInEvents', columns: { ip: ['IPAddress'], email: ['AccountUpn'] } },
    { table: 'EntraIdSpnSignInEvents', columns: { ip: ['IPAddress'] } },
    { table: 'FileMaliciousContentInfo', columns: { sha256: ['SHA256'] } },
    { table: 'GraphAPIAuditEvents', columns: { ip: ['IpAddress'] } },
    { table: 'IdentityDirectoryEvents', columns: { ip: ['IPAddress', 'DestinationIPAddress'], email: ['AccountUpn', 'TargetAccountUpn'] } },
    { table: 'IdentityLogonEvents', columns: { ip: ['IPAddress', 'DestinationIPAddress'], email: ['AccountUpn'] } },
    { table: 'IdentityQueryEvents', columns: { ip: ['IPAddress', 'DestinationIPAddress'], email: ['AccountUpn', 'TargetAccountUpn'] } },
    { table: 'MessageEvents', columns: { email: ['SenderEmailAddress'] } },
    { table: 'MessageUrlInfo', columns: { web: ['Url'] } },
    { table: 'UrlClickEvents', columns: { ip: ['IPAddress'], email: ['AccountUpn'], web: ['Url'] } },
];

/** The tables and columns searched for these kinds. */
export function searched(kinds: Kind[]): { table: string; exact: string[]; web: string[] }[] {
    const web = kinds.includes('domain') || kinds.includes('url');
    return PLACES.map(({ table, columns }) => ({
        table,
        exact: kinds.flatMap((k) => (k === 'domain' || k === 'url' ? [] : columns[k] ?? [])),
        web: web ? columns.web ?? [] : [],
    })).filter((p) => p.exact.length || p.web.length);
}

// ---------------------------------------------------------------------------------------------
// Reading the paste.

/** Puts defanged text back: hxxp, [.], (dot), [:], [at]. Drops the invisible characters a web page leaves in a copy. */
export function refang(text: string): string {
    return text
        .replace(/[\u00ad\u200b\u2060]/g, '')
        .replace(/\bh(?:xx|\*\*)p(s?)(?=[[:/({])/gi, 'http$1')
        .replace(/ ?[[({](?:\.|dot)[\])}] ?/gi, '.')
        .replace(/\\\./g, '.')
        .replace(/[[({](:\/\/|:|\/)[\])}]/g, '$1')
        .replace(/ ?[[({](?:@|at)[\])}] ?/gi, '@');
}

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?!$)|$)){4}$/;
const HASHES: Record<number, Kind> = { 32: 'md5', 40: 'sha1', 64: 'sha256' };
// Endings of files that are not also top level domains (checked against IANA's list, 25 December 2026).
export const FILE_ENDINGS = new Set(('7z apk bat bin cfg chm cmd conf cpl csv dat dll dmg doc docm docx eml exe gif gz hta htm html ico img ini '
    + 'iso jar jpeg jpg js jse json lnk log msg msi msix odt ole pdb pdf php png ppt pptm pptx ps1 psm1 rar reg rtf scr sys tar tmp txt '
    + 'url vbe vbs vhd vhdx wsf xls xlsb xlsm xlsx xml yaml yml').split(' '));

const hostOf = (host: string) => {
    try { return new URL(`http://${host}/`).hostname; } catch { return ''; }
};

/** An address in the form the tables hold: IPv6 in its short form, and IPv4 written as IPv6 back as IPv4. */
function readIp(text: string): string {
    if (IPV4.test(text)) return text;
    const v6 = text.replace(/^\[(.*)\]$/, '$1').replace(/%\w+$/, '');
    if (!/^(?=.*[\da-f])[\da-f:.]+$/i.test(v6) || !v6.includes(':')) return '';
    const short = hostOf(`[${v6}]`).slice(1, -1);
    const mapped = short.match(/^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/);
    if (!mapped) return short;
    const [high, low] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)];
    return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

/** A domain in lower case, in its ASCII form. '' when the text is not one. */
function readDomain(text: string): string {
    if (!/^[\p{L}\p{N}_.-]+$/u.test(text)) return '';
    const host = hostOf(text).replace(/\.$/, '');
    return host.length <= 253 && /^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(host) ? host : '';
}

/** What one piece of the paste is, or why it is not searched. */
export function readOne(piece: string): Indicator | { reason: string } {
    const text = piece.replace(/^(?:mailto:|(?:md5|sha-?1|sha-?256)[:=])/i, '');
    if (/^CVE-\d{4}-\d{4,19}$/i.test(text)) return { kind: 'cve', value: text.toUpperCase() };
    if (/^[\da-f]{32,}$/i.test(text)) {
        const kind = HASHES[text.length];
        return kind ? { kind, value: text.toLowerCase() } : { reason: 'The tables hold MD5, SHA-1 and SHA-256 hashes: 32, 40 or 64 characters.' };
    }
    const ip = readIp(text);
    if (ip) return { kind: 'ip', value: ip };
    const range = text.match(/^(.+)\/(\d{1,3})$/);
    const first = range ? readIp(range[1]) : '';
    if (range && first) {
        // /32 and /128 are how a block list writes one address.
        return range[2] === (range[1].includes(':') ? '128' : '32')
            ? { kind: 'ip', value: first } : { reason: 'A range is not searched. Paste single addresses.' };
    }

    const scheme = /^\w+:\/\//.test(text);
    const url = text.match(/^(?:(?:https?|ftp):\/\/)?([^/?#]+)([/?#].*)?$/i);
    const mail = !scheme && text.match(/^([\w.!#$%&'*+=?^`{}~-]{1,64})@([^@]+)$/);
    if (mail) {
        const domain = readDomain(mail[2]);
        return domain ? { kind: 'email', value: `${mail[1]}@${domain}`.toLowerCase() } : { reason: 'Not an indicator this tool knows.' };
    }
    // Without a scheme, "From:a@evil.example" is a label and an address, so the host alone would be wrong.
    if (url && (scheme || !url[1].includes('@'))) {
        const host = url[1].replace(/^.*@/, '').replace(/:\d{1,5}$/, '');
        const address = readIp(host);
        const domain = address ? '' : readDomain(host);
        if (address || domain) {
            const rest = url[2] ?? '';
            if (rest !== '' && rest !== '/') return { kind: 'url', value: url[1] + (rest[0] === '/' ? '' : '/') + rest };
            if (address) return { kind: 'ip', value: address };
            const ending = domain.slice(domain.lastIndexOf('.') + 1);
            // "http://" in front says host, whatever it ends with.
            if (!scheme && FILE_ENDINGS.has(ending)) return { reason: 'Looks like a file name. File names are not searched.' };
            return { kind: 'domain', value: domain };
        }
    }
    return { reason: 'Not an indicator this tool knows.' };
}

const isWord = (t: string) => /^(?:[\p{L}'/&+]+|\p{N}+|[^\p{L}\p{N}]+)$/u.test(t) || /^(?:md5|sha-?1|sha-?256|ipv?[46])$/i.test(t);

/** "src=203.0.113.7", "From:a@evil.example": what follows the label. A hash needs its own name: IMPHASH is not an MD5. */
function afterLabel(text: string): Indicator | null {
    const rest = text.match(/^[a-z][\w-]*[:=](?!\/\/)(.+)$/i);
    const read = rest && readOne(rest[1]);
    return read && 'kind' in read && !/^(?:md5|sha)/.test(read.kind) ? read : null;
}

export function readPaste(paste: string): Reading {
    const out: Reading = { indicators: [], refused: [], repeats: 0, words: 0 };
    const seen = new Set<string>();
    // "](" is the middle of a Markdown link: [text](address).
    for (const raw of refang(paste).split(/[\s,;|<>"`\u201c\u201d]+|\]\(/)) {
        if (!raw) continue;
        // A bracket or a full stop next to an indicator belongs to the sentence. Try without them first.
        let text = raw.replace(/^['([{*.\u2018]+|[')\]}*.:!?\u2019]+$/g, '');
        if (text.includes('(') && raw.endsWith(')')) text += ')';
        let read = readOne(text);
        if (!('kind' in read)) {
            const whole = readOne(raw);
            read = 'kind' in whole ? whole : afterLabel(text) ?? read;
        }
        if ('kind' in read) {
            const key = `${read.kind} ${read.value.toLowerCase()}`;
            if (seen.has(key)) out.repeats++;
            else { seen.add(key); out.indicators.push(read); }
        } else if (!text || isWord(text)) out.words++;
        else if (seen.has(`refused ${text}`)) out.repeats++;
        else { seen.add(`refused ${text}`); out.refused.push({ text, reason: read.reason }); }
    }
    return out;
}

// ---------------------------------------------------------------------------------------------
// The query.

/** A KQL string literal. Anything that is not a plain character is written as an escape. */
export const kqlString = (value: string) =>
    `"${value.replace(/["\\]/g, '\\$&').replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`;

const list = (name: string, values: string[]) => `let ${name} = dynamic([${values.map((v) => `\n    ${kqlString(v)}`).join(',')}\n]);`;
// column_ifexists: a name the tenant's table lacks fails the whole query, and this reads it as empty.
const column = (name: string) => `column_ifexists("${name}", "")`;
const part = (lines: string[]) => `    (${lines.join('\n    | ')})`;

/** The host in a URL, a "host:port" or a plain host name. */
export const HOST = '^(?:[A-Za-z][A-Za-z0-9+.-]*://)?(?:[^/?#@]*@)?([^/:?#]+)';

const COUNT = 'summarize Records = count(), FirstSeen = min(Timestamp), LastSeen = max(Timestamp)';

function exactPart(table: string, columns: string[], range: string): string {
    const lines = [table, `where Timestamp > ago(${range})`, `where ${columns.map((c) => `${column(c)} in~ (exact)`).join('\n        or ')}`];
    if (columns.length === 1) {
        return part([...lines, `${COUNT} by Indicator = tolower(${column(columns[0])}), Table = "${table}", Column = "${columns[0]}"`]);
    }
    return part([
        ...lines,
        `mv-expand Hit = pack_array(\n        ${columns.map((c) => `pack_array("${c}", ${column(c)})`).join(',\n        ')})`,
        'extend Column = tostring(Hit[0]), Indicator = tolower(tostring(Hit[1]))',
        'where Indicator in (exact)',
        `${COUNT} by Indicator, Table = "${table}", Column`,
    ]);
}

// has_any reads the index and finds a little too much ("my-evil.example" for "evil.example"), so each
// row is checked again: a domain against the host and its parents, a URL as whole words.
const webPart = (table: string, name: string, range: string) => part([
    table,
    `where Timestamp > ago(${range})`,
    `where ${column(name)} has_any (web)`,
    `extend Text = ${column(name)}`,
    `extend Host = trim_end(@"\\.", tolower(extract(@"${HOST}", 1, Text)))`,
    'mv-apply Indicator = web to typeof(string) on (\n        where Host == Indicator or Host endswith strcat(".", Indicator)\n            or (Indicator contains "/" and Text has Indicator))',
    `${COUNT} by Indicator, Table = "${table}", Column = "${name}"`,
]);

// This table is the state of each device now. It has no Timestamp, so no window and no dates.
const cvePart = (table: string, name: string) => part([
    table,
    `where ${column(name)} in~ (exact)`,
    `summarize Records = count() by Indicator = toupper(${column(name)}), Table = "${table}", Column = "${name}"`,
    'extend FirstSeen = datetime(null), LastSeen = datetime(null)',
]);

/** The whole query, or '' when there is nothing to look for or too much. */
export function pivotQuery(indicators: Indicator[], range: string): string {
    if (indicators.length === 0 || indicators.length > MAX_INDICATORS) return '';
    // The range can arrive in a link, so only one from our own list goes into the query.
    const window = RANGES.some((r) => r.value === range) ? range : DEFAULT_RANGE;
    const kinds = KINDS.map((k) => k.kind).filter((k) => indicators.some((i) => i.kind === k));
    const web = indicators.filter((i) => i.kind === 'domain' || i.kind === 'url').map((i) => i.value);
    // Device tables hold some IPv4 addresses as IPv6 writes them.
    const exact = indicators.filter((i) => i.kind !== 'domain' && i.kind !== 'url')
        .flatMap((i) => (i.kind === 'ip' && !i.value.includes(':') ? [i.value, `::ffff:${i.value}`] : [i.value.toLowerCase()]));

    const parts = searched(kinds).flatMap((p) => [
        ...(p.exact.length === 0 ? [] : [p.exact[0] === 'CveId' ? cvePart(p.table, p.exact[0]) : exactPart(p.table, p.exact, window)]),
        ...p.web.map((name) => webPart(p.table, name, window)),
    ]);
    return [
        ...(exact.length ? [list('exact', exact)] : []),
        ...(web.length ? [list('web', web)] : []),
        `union isfuzzy=true\n${parts.join(',\n')}`,
        ...(kinds.includes('ip') ? [
            '| extend Indicator = trim_start("::ffff:", Indicator)',
            '| summarize Records = sum(Records), FirstSeen = min(FirstSeen), LastSeen = max(LastSeen) by Indicator, Table, Column',
        ] : []),
        '| project Indicator, Table, Column, Records, FirstSeen, LastSeen',
        '| sort by Indicator asc, LastSeen desc',
    ].join('\n');
}

/** "2 IP addresses, 1 domain" */
export function countKinds(indicators: Indicator[]): string {
    return KINDS.map(({ kind, one, many }) => {
        const n = indicators.filter((i) => i.kind === kind).length;
        return n ? `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}` : '';
    }).filter(Boolean).join(', ');
}
