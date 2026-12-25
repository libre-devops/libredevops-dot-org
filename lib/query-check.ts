// What the query check says about a KQL query: tables, columns, renames and ActionType values.
//
// Microsoft's KQL parser (@kusto/language-service-next) resolves every name against the tables in
// lib/generated/hunting-schema.json, so a column is followed through let, union, join, project and
// summarize as Kusto itself does it. This file has no imports: the worker, the tests and
// scripts/check-kql.mjs hand it the parser and the schema.

/** Must match package.json. The names Bridge.NET generates (`$ctor7`) can change between versions. */
export const KUSTO_VERSION = '12.4.1';
/** Copied to public/ by scripts/copy-kusto.mjs, in the order they load. */
export const KUSTO_FILES = ['bridge.min.js', 'Kusto.Language.Bridge.min.js'];

/** Opens the page, with its result in lib/generated/query-check-example.json. */
export const EXAMPLE = `let started = DeviceProcessEvents
    | where TimeGenerated > ago(7d)
    | where ActionType == "ProcessCreate"
    | where FileName =~ "rundll32.exe"
    | project AccountObjectId, FileName, ProcessCommandLine;
AADSignInEventsBeta
| where Timestamp > ago(7d)
| where RiskLevelAggregated == 100
| join kind=inner started on AccountObjectId
| project Timestamp, AccountUpn, Country, FileNme, ProcessCommandLine`;

export type Target = 'defender' | 'sentinel';

export interface Schema {
    /** The day the pages were read (YYYY-MM-DD). */
    read: string;
    /** Each table's columns: "Timestamp:datetime DeviceId". A column with no type is a string. */
    defender: Record<string, string>;
    sentinel: Record<string, string>;
    /** Workspace tables with no columns here. */
    sentinelByName: string;
}

export interface Edit { start: number; length: number; text: string }

export interface Finding {
    /** 'bad' for text that cannot be parsed, 'warn' for a name not found, 'info' where the references differ. */
    kind: 'bad' | 'warn' | 'info';
    title: string;
    text: string;
    lines: number[];
    source?: { name: string; url: string };
    fix?: { text: string; edits: Edit[] };
}

export interface Result {
    findings: Finding[];
    /** The tables read that the schema has columns for. */
    tables: string[];
    /** Tables and functions whose columns are not known here, so names after them were not checked. */
    unchecked: string[];
}

const LEARN = 'https://learn.microsoft.com/en-us/';
const CHANGES = { name: 'Naming changes in the schema', url: `${LEARN}defender-xdr/advanced-hunting-schema-changes` };
const CONNECTED = { name: 'Advanced hunting with Sentinel data', url: `${LEARN}defender-xdr/advanced-hunting-microsoft-defender` };
const REFERENCE = {
    defender: { name: 'advanced hunting schema', url: `${LEARN}defender-xdr/advanced-hunting-schema-tables`, page: (t: string) => `${LEARN}defender-xdr/${t === 'ThreatIntelEntities' ? 'query-threat-intelligence' : `advanced-hunting-${t.toLowerCase()}-table`}` },
    sentinel: { name: 'Azure Monitor table reference', url: `${LEARN}azure/azure-monitor/reference/tables-category`, page: (t: string) => `${LEARN}azure/azure-monitor/reference/tables/${t.toLowerCase()}` },
};

// https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-schema-changes, read 25 December 2026.
interface Rename { old: string; now: string[]; when: string; note?: string }
export const TABLE_RENAMES: Rename[] = [
    { old: 'AIAgentsInfo', now: ['AgentsInfo'], when: 'June 2026', note: 'Column names changed too. The old table was due to go on 1 July 2026.' },
    { old: 'AADSignInEventsBeta', now: ['EntraIdSignInEvents'], when: 'November 2025', note: 'The old table was due to go on 9 December 2025.' },
    { old: 'AADSpnSignInEventsBeta', now: ['EntraIdSpnSignInEvents'], when: 'November 2025', note: 'The old table was due to go on 9 December 2025.' },
    { old: 'AppFileEvents', now: ['CloudAppEvents'], when: 'May 2021', note: 'The new table covers more than files, so filter on ActionType.' },
    { old: 'DeviceTvmSoftwareInventoryVulnerabilities', now: ['DeviceTvmSoftwareInventory', 'DeviceTvmSoftwareVulnerabilities'], when: 'March 2021' },
];
const EMAIL = ['EmailEvents', 'EmailAttachmentInfo'];
export const COLUMN_RENAMES: (Rename & { tables: string[] })[] = [
    { tables: ['AADSignInEventsBeta', 'EntraIdSignInEvents'], old: 'AadDeviceId', now: ['EntraIdDeviceId'], when: 'September 2025' },
    { tables: ['IdentityInfo'], old: 'SourceProvider', now: ['IdentityEnvironment'], when: 'May 2025', note: 'SourceProviders, with an s, is a different column.' },
    { tables: EMAIL, old: 'MalwareFilterVerdict', now: ['ThreatTypes'], when: 'February 2021', note: 'The values differ, so check what the query compares it with.' },
    { tables: EMAIL, old: 'PhishFilterVerdict', now: ['ThreatTypes'], when: 'February 2021', note: 'The values differ, so check what the query compares it with.' },
    { tables: EMAIL, old: 'MalwareDetectionMethod', now: ['DetectionMethods'], when: 'February 2021' },
    { tables: EMAIL, old: 'PhishDetectionMethod', now: ['DetectionMethods'], when: 'February 2021' },
    { tables: ['DeviceInfo'], old: 'DeviceObjectId', now: ['AadDeviceId'], when: 'February 2021' },
    { tables: ['EmailEvents'], old: 'FinalEmailAction', now: ['EmailAction'], when: 'December 2020' },
    { tables: ['EmailEvents'], old: 'FinalEmailActionPolicy', now: ['EmailActionPolicy'], when: 'December 2020' },
    { tables: ['EmailEvents'], old: 'FinalEmailActionPolicyGuid', now: ['EmailActionPolicyGuid'], when: 'December 2020' },
];
export const VALUE_RENAMES: Record<string, string> = {
    UsbDriveMount: 'UsbDriveMounted', UsbDriveUnmount: 'UsbDriveUnmounted', WriteProcessMemoryApiCall: 'WriteToLsassProcessMemory',
};

// ActionType values, from the queries and parsers in github.com/Azure/Azure-Sentinel at 930df48 (MIT), the
// rules in github.com/libre-devops/xdr-detections at 1331a88 (MIT), the naming changes page above, and the
// attack surface reduction rules and network protection pages under learn.microsoft.com/defender-endpoint. The only full list is in the Defender portal's schema reference,
// so a value is reported when it is a near miss of one of these, and never for being absent.
const DETECTIONS = { name: 'Rules in xdr-detections', url: 'https://github.com/libre-devops/xdr-detections/tree/1331a882352520ff127cad69d33850187d96fb50/rules' };
const ASR_PAGE = { name: 'Attack surface reduction rules reference', url: `${LEARN}defender-endpoint/attack-surface-reduction-rules-reference` };
const AZURE_SENTINEL = { name: 'Defender queries in Azure-Sentinel', url: 'https://github.com/Azure/Azure-Sentinel/tree/930df48470584d6400b46e63734f06ed34ae4021/Hunting%20Queries/Microsoft%20365%20Defender' };
const ASR = 'AdobeReaderChildProcess ExecutableEmailContent ExecutableOfficeContent LsassCredentialTheft ObfuscatedScript OfficeChildProcess OfficeCommAppChildProcess OfficeMacroWin32ApiCalls OfficeProcessInjection PersistenceThroughWmi PsexecWmiChildProcess Ransomware ScriptExecutableDownload UntrustedExecutable UntrustedUsbProcess VulnerableSignedDriver AbusedSystemTool'.split(' ');
export const ACTION_TYPES: Record<string, string[]> = {
    DeviceEvents: [
        ...ASR.flatMap((rule) => [`Asr${rule}Audited`, `Asr${rule}Blocked`]), 'AsrAbusedSystemToolWarnBypassed',
        'AsrSafeModeRebootBlocked', 'AsrSafeModeRebootedAudited', 'AsrSafeModeRebootWarnBypassed', ...Object.values(VALUE_RENAMES),
        'AmsiScriptContent', 'AntivirusDetection', 'BrowserLaunchedToOpenUrl', 'DeviceBootAttestationInfo', 'DnsQueryResponse',
        'ExploitGuardNetworkProtectionAudited', 'ExploitGuardNetworkProtectionBlocked', 'FirewallInboundConnectionBlocked',
        'FirewallInboundConnectionToAppBlocked', 'FirewallOutboundConnectionBlocked', 'LdapSearch', 'NamedPipeEvent', 'OpenProcessApiCall',
        'PnpDeviceConnected', 'PowerShellCommand', 'ProcessCreatedUsingWmiQuery', 'ReadProcessMemoryApiCall', 'ScheduledTaskCreated',
        'SmartScreenAppWarning', 'SmartScreenUrlWarning', 'SmartScreenUserOverride', 'UserAccountAddedToLocalGroup', 'UserAccountCreated',
        'WmiBindEventFilterToConsumer',
    ],
    DeviceFileEvents: ['FileCreated', 'FileModified', 'FileRenamed'],
    DeviceLogonEvents: ['LogonAttempted', 'LogonFailed', 'LogonSuccess'],
    DeviceNetworkEvents: [
        'ConnectionAttempt', 'ConnectionFailed', 'ConnectionFound', 'ConnectionRequest', 'ConnectionSuccess', 'InboundConnectionAccepted',
        'ListeningConnectionCreated', 'NetworkSignatureInspected',
    ],
    DeviceProcessEvents: ['ProcessCreated'],
    DeviceRegistryEvents: ['RegistryKeyCreated', 'RegistryKeyDeleted', 'RegistryKeyRenamed', 'RegistryValueDeleted', 'RegistryValueSet'],
    EmailPostDeliveryEvents: ['Automated Remediation', 'Malware ZAP', 'Phish ZAP', 'Redelivery'],
    IdentityDirectoryEvents: [
        'Account Constrained Delegation SPNs changed', 'Account Constrained Delegation State changed', 'Account Delegation changed',
        'Account Password Not Required changed', 'Account Unlock changed', 'Account deleted', 'ADCS certificate issued',
        'ADCS Certificate issuance', 'ADFS DKM property read', 'Device Account Created', 'Directory Service replication',
        'Directory Services replication', 'GMSA password read', 'Group Membership changed', 'Group Policy settings changed',
        'Group Policy settings were changed', 'Kerberos preauthentication flag changed', 'SAM Account Name changed', 'Sensitive DACL changed',
        'Service creation', 'SID-History changed', 'Task scheduling', 'WMI execution',
    ],
    IdentityLogonEvents: ['LogonFailed', 'LogonSuccess'],
    IdentityQueryEvents: ['DNS query', 'LDAP query', 'LdapQuery', 'SAMR query'],
    MessagePostDeliveryEvents: ['Malware ZAP', 'Phish ZAP', 'Spam ZAP'],
    UrlClickEvents: ['ClickAllowed', 'ClickBlocked', 'ClickBlockedByTenantPolicy', 'UrlErrorPage', 'UrlScanInProgress'],
};

// Every workspace table has these, listed on its page or not.
// https://learn.microsoft.com/en-us/azure/azure-monitor/logs/log-standard-columns
const STANDARD = 'TenantId TimeGenerated:datetime _TimeReceived:datetime Type _ItemId _ResourceId _SubscriptionId _IsBillable _BilledSize:real'.split(' ');

// Defender's own functions, from advanced-hunting-*-function in the Defender XDR documentation. ConnectedNetworks
// is typed int there and described as a JSON array, so it is dynamic here.
const DEFENDER_FUNCTIONS = [
    ['AssignedIPAddresses', "(x:string, y:datetime=datetime(null))", '{ datatable(Timestamp:datetime, IPAddress:string, IPType:string, NetworkAdapterType:int, ConnectedNetworks:dynamic)[] }'],
    ['DeviceFromIP', "(T:(*), x:string='', y:datetime=datetime(null))", '{ datatable(IP:string, DeviceId:string)[] }'],
    ['SeenBy', '(T:(*), x:dynamic=dynamic(null))', '{ datatable(DeviceId:string)[] }'],
    ['FileProfile', "(T:(*), x:string='SHA1', y:long=100)", "{ T | extend SHA1='', SHA256='', MD5='', FileSize=int(null), GlobalPrevalence=int(null), GlobalFirstSeen=datetime(null), GlobalLastSeen=datetime(null), Signer='', Issuer='', SignerHash='', IsCertificateValid=bool(null), IsRootSignerMicrosoft=bool(null), SignatureState='', IsExecutable=bool(null), ThreatName='', Publisher='', SoftwareName='', ProfileAvailability='' }"],
];

// Custom tables, and ASIM parsers, which are functions and can be called without brackets.
const UNKNOWABLE = /_CL$|^(_?ASim|_Im|im|vim)_?[A-Z]/;

const link = (reference: { name: string; url: string }) => ({ name: reference.name[0].toUpperCase() + reference.name.slice(1), url: reference.url });
/** A lookup by a name from the query, where "constructor" must find nothing. */
const lookup = <T>(entries: [string, T][]): Record<string, T> => Object.assign(Object.create(null), Object.fromEntries(entries));
const nameOf = (column: string) => column.split(':')[0];
const unique = <T>(list: T[]) => [...new Set(list)];
const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));
const either = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0]);

/** Letters added, dropped, changed or swapped to get from one word to the other. */
export function distance(a: string, b: string): number {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
    }
    return d[a.length][b.length];
}

/** The nearest name: the same letters in another case first, then one wrong letter in four, and two at most. */
export function nearest(name: string, names: string[]): string | undefined {
    const low = name.toLowerCase();
    let best: string | undefined;
    let least = Math.min(2, Math.floor(name.length / 4)) + 1;
    for (const other of names) {
        const far = other.toLowerCase() === low ? 0 : distance(low, other.toLowerCase());
        if (far < least) { best = other; least = far; }
    }
    return best;
}

/** The known value a wrong one was meant to be. Close enough that a real value missing from the list is left alone. */
export function nearValue(value: string, values: string[]): string | undefined {
    const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
    const v = plain(value);
    if (v.length < 6) return undefined;
    return values.find((x) => plain(x) === v)
        ?? values.find((x) => (plain(x).startsWith(v) || v.startsWith(plain(x))) && Math.abs(plain(x).length - v.length) <= 3)
        // One letter added, dropped or swapped. A changed letter can be another value: Ssh and Ssl.
        ?? values.find((x) => distance(plain(x), v) === 1 && (plain(x).length !== v.length || [...plain(x)].sort().join('') === [...v].sort().join('')));
}

// The part of the parser this uses. Bridge.NET turns each C# constructor after the first into $ctorN.
/** Whether a table's name fits a pattern such as Device*, or *Events. */
export function fits(pattern: string, name: string): boolean {
    const [first, ...rest] = pattern.split('*');
    const last = rest.pop();
    if (last === undefined) return name === pattern;
    if (name.length < first.length + last.length || !name.startsWith(first) || !name.endsWith(last)) return false;
    const middle = name.slice(first.length, name.length - last.length);
    let at = 0;
    return rest.every((part) => {
        const found = middle.indexOf(part, at);
        at = found + part.length;
        return found >= 0;
    });
}

export interface Kusto { Language: any; bridge: any; list: (items: any[]) => any }
interface Node { ChildCount: number; GetChild: (i: number) => any; TextStart: number; Width: number; Parent: any; [name: string]: any }
const items = (list: any): any[] => Array.from({ length: list?.Count ?? 0 }, (_, i) => list.getItem(i));

/** The parser, from the scope its scripts were loaded into. */
export function kusto(scope: any): Kusto {
    const Language = scope.Kusto.Language;
    return {
        Language,
        bridge: scope.Bridge,
        list(all) {
            const out = new (scope.System.Collections.Generic.List$1(Language.Symbols.Symbol).ctor)();
            for (const item of all) out.add(item);
            return out;
        },
    };
}

interface World { columns: Record<string, string[]>; names: string[]; symbols: any[] }

export function createChecker(k: Kusto, schema: Schema): (query: string, target: Target) => Result {
    const { Symbols, KustoCode, GlobalState } = k.Language;
    const split = (tables: Record<string, string>) => lookup(Object.entries(tables).map(([name, columns]) => [name, columns.split(' ')]));
    const hunting = split(schema.defender);
    const workspace = split(schema.sentinel);
    for (const [name, columns] of Object.entries(workspace)) {
        const has = new Set(columns.map(nameOf));
        columns.push(...STANDARD.filter((c) => !has.has(nameOf(c))));
        // A Defender table streamed to a workspace keeps Timestamp, which its Azure Monitor page leaves out (see CONNECTED).
        if (!has.has('Timestamp') && hunting[name]?.some((c) => nameOf(c) === 'Timestamp')) columns.push('Timestamp:datetime');
    }
    const byName = schema.sentinelByName.split(' ');
    const read = day(schema.read);

    const table = (name: string, columns: string[]) => new Symbols.TableSymbol.$ctor7(name, `(${columns.map((c) => (c.includes(':') ? c : `${c}:string`)).join(', ')})`, null);
    const open = (name: string) => table(name, ['TimeGenerated:datetime']).WithIsOpen(true);
    const openFunction = (name: string) => new Symbols.FunctionSymbol.$ctor5(name, open(name), []);
    const targets = new Map<Target, World>();
    function prepare(target: Target): World {
        const [own, other] = target === 'defender' ? [hunting, workspace] : [workspace, hunting];
        const all = { ...other, ...own };
        const functions = target === 'defender' ? DEFENDER_FUNCTIONS.map(([name, parameters, body]) => new Symbols.FunctionSymbol.$ctor16(name, parameters, body, null)) : [];
        return {
            columns: lookup(Object.entries(all).map(([name, columns]) => [name, columns.map(nameOf)])),
            names: target === 'defender' ? Object.keys(own) : [...Object.keys(own), ...byName],
            symbols: [...Object.entries(all).map(([name, columns]) => table(name, columns)), ...functions],
        };
    }

    const is = (node: any, kind: string) => k.bridge.is(node, k.Language.Syntax[kind]);
    function above(node: Node, kind: string): boolean {
        for (let up = node.Parent; up; up = up.Parent) if (is(up, kind)) return true;
        return false;
    }
    function nodesOf(code: any): Node[] {
        const all: Node[] = [];
        (function walk(node: Node) {
            all.push(node);
            for (let i = 0; i < node.ChildCount; i++) {
                const child = node.GetChild(i);
                if (child?.ChildCount) walk(child);
            }
        })(code.Syntax);
        return all;
    }
    const nameAt = (code: any, at: number) => nodesOf(code).find((n) => n.TextStart === at && is(n, 'NameReference'));
    /** A name that is a whole statement, as in "SigninLogs" or "let t = SigninLogs;": a table, not a column. */
    const isStatement = (node?: Node) => ['ExpressionStatement', 'LetStatement', 'FunctionBody'].some((kind) => is(node?.Parent, kind));

    function parse(text: string): any[] {
        return items(KustoCode.Parse(text).GetDiagnostics()).filter((d) => d.Severity === 'Error');
    }

    /** One query a block. A blank line ends a query in the portal, unless what follows carries it on. */
    function blocks(query: string): { start: number; text: string }[] {
        if (!parse(query).length) return [{ start: 0, text: query }];
        const parts = [...query.matchAll(/(?:(?!\n[ \t\r]*\n)[\s\S])+/g)].map((m) => ({ start: m.index, text: m[0] })).filter((p) => p.text.trim());
        const out: { start: number; text: string }[] = [];
        for (const part of parts) {
            const last = out.at(-1);
            const joined = last && query.slice(last.start, part.start + part.text.length);
            if (last && joined && (parse(last.text).length || !parse(joined).length)) last.text = joined;
            else out.push(part);
        }
        return out;
    }

    return function check(query, target) {
        const world = targets.get(target) ?? prepare(target);
        targets.set(target, world);
        const own = target === 'defender' ? hunting : workspace;
        const other = target === 'defender' ? workspace : hunting;
        const [here, there] = target === 'defender' ? [REFERENCE.defender, REFERENCE.sentinel] : [REFERENCE.sentinel, REFERENCE.defender];
        const lineOf = (at: number) => query.slice(0, at).split('\n').length;
        const found = new Map<string, Finding & { at: number }>();
        const tables: string[] = [];
        const unchecked: string[] = [];

        /** One finding for a name and the change to it, however often it is written. */
        function add(name: string, start: number, length: number, about: Omit<Finding, 'lines' | 'fix'>, replacement?: string) {
            const key = `${name} ${replacement}`;
            const seen = found.get(key) ?? { ...about, lines: [], at: start, ...(replacement && { fix: { text: replacement.replace(/^"|"$/g, ''), edits: [] } }) };
            const line = lineOf(start);
            if (!seen.lines.includes(line)) seen.lines.push(line);
            if (replacement) seen.fix?.edits.push({ start, length, text: replacement });
            found.set(key, seen);
        }

        for (const block of blocks(query)) {
            const broken = parse(block.text)[0];
            if (broken) {
                const at = block.start + broken.Start;
                const curly = /[\u2018\u2019\u201c\u201d]/.test(block.text) ? ' It has curly quotes: replace them with straight ones.' : '';
                add(`syntax ${at}`, at, 0, { kind: 'bad', title: 'The parser stops here', text: `${broken.Message.replace(/\w$/, '$&.')}${curly} The names in this query were not checked.` });
                continue;
            }

            // workspace("x").SigninLogs is read as SigninLogs. What follows the others is a table from somewhere else.
            const outside = new Set<string>();
            const text = block.text.replace(/@"[^"\n]*"|@'[^'\n]*'|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\/\/[^\n]*|\b(workspace|resource|app|adx|arg|(?:cluster\s*\([^()\n]*\)\s*\.\s*)?database)\s*\([^()\n]*\)\s*\.\s*(?=(\w+))/g, (all, source?: string, name?: string) => {
                if (!source || !name) return all; // A string or a comment.
                if (source !== 'workspace' && source !== 'resource') outside.add(name);
                return all.replace(/[^\n]/g, ' ');
            });

            // Tables and functions the schema does not have are declared open, so that names after them pass.
            const opened = new Map<string, any>([...outside].map((name) => [name, open(name)]));
            const missing = new Map<string, { start: number; length: number }[]>();
            let code: any;
            for (let pass = 0; pass < 4; pass++) {
                const symbols = [...world.symbols.filter((s) => !opened.has(s.Name)), ...opened.values()];
                code = KustoCode.ParseAndAnalyze(text, GlobalState.Default.WithDatabase(new Symbols.DatabaseSymbol.$ctor1('checked', k.list(symbols), false)));
                let again = false;
                for (const d of items(code.GetDiagnostics())) {
                    const name = String(d.Message).match(/ame '([^']+)' does not refer/)?.[1];
                    const wanted = ['KS204', 'KS205', 'KS211'].includes(d.Code) || (d.Code === 'KS142' && isStatement(nameAt(code, d.Start)));
                    if (!name || !wanted || opened.has(name)) continue;
                    if (d.Code !== 'KS211') missing.set(name, []);
                    opened.set(name, d.Code === 'KS211' ? openFunction(name) : open(name));
                    again = true;
                }
                if (!again) break;
            }
            unchecked.push(...[...opened.keys()].filter((name) => !missing.has(name) || UNKNOWABLE.test(name) || byName.includes(name)));

            const globals = code.Globals;
            const originsOf = (column: any): string[] => {
                const owner = globals.GetTable(column);
                return owner ? [owner.Name] : items(column?.OriginalColumns).flatMap(originsOf);
            };
            const nodes = nodesOf(code);
            const names = new Map(nodes.filter((n) => is(n, 'NameReference')).map((n) => [n.TextStart, n]));
            // A plugin that joins to a table with unknown columns gives rows the parser takes to be complete.
            let unknownFrom = (opened.size ? nodes.find((n) => is(n, 'EvaluateOperator'))?.TextStart : undefined) ?? Infinity;
            // "union App*" and "search" also read tables whose columns are not held.
            for (const node of nodes) {
                const search = is(node, 'SearchOperator') && !node.InClause && node.Parent?.Operator !== node;
                const pattern: string = search ? '*' : node.SimpleName;
                const members = search ? [] : items(node.ReferencedSymbol?.Members).filter((m) => k.bridge.is(m, Symbols.TableSymbol));
                if (!search && !(is(node, 'NameReference') && members.length)) continue;
                if (pattern === '*' || (target === 'sentinel' && byName.some((name) => fits(pattern, name)))) {
                    unchecked.push(search ? 'search' : pattern);
                    unknownFrom = 0;
                } else if (members.some((m) => own[m.Name])) tables.push(pattern);
            }

            // Tables, and columns that were renamed and are still listed.
            for (const node of names.values()) {
                const symbol = node.ReferencedSymbol;
                const start = block.start + node.TextStart;
                if (k.bridge.is(symbol, Symbols.TableSymbol) && globals.IsDatabaseTable(symbol) && !outside.has(symbol.Name)) {
                    checkTable(symbol.Name, start, node.Width);
                } else if (k.bridge.is(symbol, Symbols.ColumnSymbol)) {
                    renamedColumn(symbol.Name, unique(originsOf(symbol)), start, node.Width);
                }
            }

            // Columns the parser could not find.
            const used = unique([...names.values()].map((n) => n.ReferencedSymbol?.Name).filter((name) => world.columns[name]));
            for (const d of items(code.GetDiagnostics())) {
                if (d.Code !== 'KS142') continue;
                const node = names.get(d.Start);
                const name: string = node?.SimpleName ?? text.slice(d.Start, d.Start + d.Length);
                if (name.includes('*') || d.Start > unknownFrom) continue;
                // A column handed to FileProfile() and its like, which the parser looks for before the rows are known.
                if (node && above(node, 'FunctionCallExpression') && above(node, 'InvokeOperator')) continue;
                // In "$right.DeviceId" the columns are those of the right side.
                const side = node && node.Parent?.Selector === node ? node.Parent.Expression?.ResultType : undefined;
                if (side && !side.Columns) continue; // AdditionalFields.Name: a key inside a value, not a column.
                const inScope = items((side ?? code.GetColumnsInScope(d.Start))?.Columns);
                checkColumn(name, block.start + d.Start, d.Length, inScope.map((c) => c.Name), unique(inScope.flatMap(originsOf)), used);
            }

            for (const node of nodes) checkValue(node, originsOf, block.start);
        }

        function checkTable(name: string, start: number, length: number) {
            if (own[name]) tables.push(name);
            const renamed = TABLE_RENAMES.find((r) => r.old === name && r.now.every((now) => world.names.includes(now)));
            if (renamed) {
                const one = renamed.now.length === 1;
                add(`table ${name}`, start, length, {
                    kind: 'warn', title: `Table ${name} was replaced`, source: CHANGES,
                    text: `${one ? 'Use' : 'It was split into'} ${renamed.now.join(' and ')}. Changed in ${renamed.when}.${renamed.note ? ` ${renamed.note}` : ''}`,
                }, one ? renamed.now[0] : undefined);
            } else if (own[name] || UNKNOWABLE.test(name) || (target === 'sentinel' && byName.includes(name))) {
                return; // A table with no columns here is listed under "not checked".
            } else if (target === 'defender' && (other[name] || byName.includes(name))) {
                if (other[name]) tables.push(name);
                add(`table ${name}`, start, length, {
                    kind: 'info', title: `${name} is a workspace table`, source: CONNECTED,
                    text: 'Advanced hunting reads it when the Sentinel workspace is connected to the Defender portal.',
                });
            } else if (other[name]) {
                add(`table ${name}`, start, length, {
                    kind: 'warn', title: `Table ${name} not found for a workspace`, source: link(here),
                    text: `It is an advanced hunting table, and is not in the ${here.name} read on ${read}.`,
                });
            } else {
                const near = nearest(name, target === 'defender' ? [...world.names, ...Object.keys(other)] : world.names);
                add(`table ${name}`, start, length, {
                    kind: 'warn', title: `Table ${name} not found`, source: link(here),
                    text: `It is not in the ${here.name} read on ${read}.${near ? ` The nearest is ${near}.` : ''} If it is a saved function, leave it.`,
                }, near);
            }
        }

        function renamedColumn(name: string, from: string[], start: number, length: number): boolean {
            const renamed = COLUMN_RENAMES.find((r) => r.old === name && from.some((t) => r.tables.includes(t) && world.columns[t]?.includes(r.now[0])));
            if (!renamed) return false;
            add(`column ${name}`, start, length, {
                kind: 'warn', title: `Column ${name} was replaced`, source: CHANGES,
                text: `Use ${renamed.now[0]}. Changed in ${renamed.when}.${renamed.note ? ` ${renamed.note}` : ''}`,
            }, renamed.now[0]);
            return true;
        }

        function checkColumn(name: string, start: number, length: number, scope: string[], from: string[], used: string[]) {
            if (renamedColumn(name, from, start, length)) return;
            const key = `column ${name} ${from.join()}`;
            const only = from.length === 1 ? from[0] : undefined;
            const page = (reference: typeof here, table_ = only) => (table_ ? { name: `${table_} in the ${reference.name}`, url: reference.page(table_) } : link(reference));
            // Two references describe a table that both places have. Only one of them has this column.
            const lists = (tables_: typeof own, t: string) => tables_[t]?.some((c) => nameOf(c) === name);
            const elsewhere = from.find((t) => own[t] && !lists(own, t) && lists(other, t));
            const time = { TimeGenerated: 'Timestamp', Timestamp: 'TimeGenerated' }[name];
            const near = nearest(name, scope) ?? (time && scope.includes(time) ? time : undefined);
            if (elsewhere) {
                // It is a real name, so one that is only spelled like it is another column: ThreadType and ThreatTypes.
                const same = near?.toLowerCase() === name.toLowerCase() ? near : time === near ? time : undefined;
                add(key, start, length, {
                    kind: 'info', title: `${name} is ${target === 'defender' ? 'a workspace' : 'an advanced hunting'} column`, source: page(here, elsewhere),
                    text: `The ${there.name} lists it for ${elsewhere}. The ${here.name}, read on ${read}, does not.${same ? ` It has ${same}.` : ''}`,
                }, same);
                return;
            }
            const dropped = used.find((t) => world.columns[t].includes(name) && (!from.length || from.includes(t)));
            if (dropped) {
                add(key, start, length, {
                    kind: 'warn', title: `Column ${name} is not available here`,
                    text: `${dropped} has it, but the rows at this point do not. Look for a project, summarize or rename before it.`,
                });
                return;
            }
            add(key, start, length, {
                kind: 'warn', title: `Column ${name} not found`,
                ...(from.length && { source: page(own[only ?? ''] || !only ? here : there) }),
                text: `${from.length && from.length < 4 ? `Not a column of ${either(from)}` : 'Not a column'} in the reference read on ${read}, and not set in the query.${near ? ` The nearest is ${near}.` : ''}`,
            }, near);
        }

        function checkValue(node: Node, originsOf: (column: any) => string[], offset: number) {
            const operator = node.Operator?.Text as string | undefined;
            const anyCase = operator?.endsWith('~');
            if (!operator || !/^(==|!=|=~|!~|!?in~?)$/.test(operator)) return;
            let column = node.Left;
            while (column?.Expression && column.OpenParen) column = column.Expression;
            const symbol = column?.ReferencedSymbol;
            if (!k.bridge.is(symbol, Symbols.ColumnSymbol) || !/^ActionType\d*$/.test(symbol.Name)) return;
            const from = unique(originsOf(symbol));
            if (!from.length || !from.every((t) => Object.hasOwn(ACTION_TYPES, t))) return;
            const known = from.flatMap((t) => ACTION_TYPES[t]);
            const literals: Node[] = [];
            (function walk(n: Node) {
                if (typeof n?.LiteralValue === 'string') literals.push(n);
                else for (let i = 0; i < (n?.ChildCount ?? 0); i++) walk(n.GetChild(i));
            })(node.Right);
            for (const literal of literals) {
                const value: string = literal.LiteralValue;
                if (known.includes(value) || (anyCase && known.some((x) => x.toLowerCase() === value.toLowerCase()))) continue;
                const renamed = from.includes('DeviceEvents') && Object.hasOwn(VALUE_RENAMES, value) ? VALUE_RENAMES[value] : undefined;
                const meant = renamed ?? nearValue(value, known);
                if (!meant) continue;
                const sameLetters = meant.toLowerCase() === value.toLowerCase();
                add(`value ${value}`, offset + literal.TextStart, literal.Width, {
                    kind: 'warn', title: renamed ? `ActionType ${value} was replaced` : `ActionType "${value}" looks wrong`,
                    source: Object.values(VALUE_RENAMES).includes(meant) ? CHANGES : meant.startsWith('Asr') ? ASR_PAGE : from.includes('IdentityDirectoryEvents') ? DETECTIONS : AZURE_SENTINEL,
                    text: renamed ? `Use ${renamed}. Changed in February 2021.`
                        : `${either(from)} ${from.length > 1 ? 'have' : 'has'} "${meant}".${sameLetters ? ` ${operator} is case-sensitive.` : ''}`,
                }, `"${meant}"`);
            }
        }

        const findings = [...found.values()].sort((a, b) => a.at - b.at).map(({ at: _at, ...finding }) => finding);
        return { findings, tables: unique(tables), unchecked: unique(unchecked) };
    };
}

/** The query with a finding's change put in. */
export function applyFix(query: string, edits: Edit[]): string {
    return [...edits].sort((a, b) => b.start - a.start).reduce((text, e) => text.slice(0, e.start) + e.text + text.slice(e.start + e.length), query);
}
