// What changes for exported Microsoft Sentinel rules when the workspace is connected to the Defender
// portal. No imports, so it runs under node --test. Every check has the page it rests on.
//
// Property names and rule kinds: Azure/bicep-types-az, Microsoft.SecurityInsights alertRules and
// automationRules, 2025-09-01 and 2025-10-01-preview. The stable version has no NRT, ML behavior
// analytics or threat intelligence kind, so LIST_COMMANDS asks for the preview.

const SENTINEL = 'https://learn.microsoft.com/en-us/azure/sentinel';
const SOURCES = {
    analytics: { name: 'Configure analytics rules', url: `${SENTINEL}/move-to-defender#configure-analytics-rules` },
    automation: { name: 'Configure automation rules and playbooks', url: `${SENTINEL}/move-to-defender#configure-automation-rules-and-playbooks` },
    incidents: { name: 'How alerts are correlated and incidents are merged', url: `${SENTINEL}/move-to-defender#understand-how-alerts-are-correlated-and-incidents-are-merged-in-the-defender-portal` },
    microsoft: { name: 'Microsoft incident creation rules', url: `${SENTINEL}/microsoft-365-defender-sentinel-integration#microsoft-incident-creation-rules` },
    schema: { name: 'Alert schema differences', url: `${SENTINEL}/security-alert-schema-differences` },
    filtering: { name: 'Alert ingestion filtering', url: `${SENTINEL}/security-alert-schema-differences#alert-ingestion-filtering` },
    workspaces: { name: 'Primary and secondary workspaces', url: `${SENTINEL}/workspaces-defender-portal#primary-and-secondary-workspaces` },
};

/** The six kinds of analytics rule, then automation rules, with what is looked at in each. */
export const KINDS = [
    { id: 'Scheduled', label: 'Scheduled', checks: 'Incident creation, reopened incidents, and fields in the query' },
    { id: 'NRT', label: 'Near-real-time (NRT)', checks: 'The same as a scheduled rule' },
    { id: 'Fusion', label: 'Fusion', checks: 'Turned off when you connect' },
    { id: 'MicrosoftSecurityIncidentCreation', label: 'Microsoft security', checks: 'Turned off when you connect' },
    { id: 'MLBehaviorAnalytics', label: 'ML behavior analytics', checks: 'Nothing: no change is documented for this kind' },
    { id: 'ThreatIntelligence', label: 'Threat intelligence', checks: 'Nothing: no change is documented for this kind' },
    { id: 'Automation', label: 'Automation rule', checks: 'Trigger, and conditions on the incident provider, title, description, updated by and analytics rule' },
] as const;
export type Kind = (typeof KINDS)[number]['id'];

interface Condition {
    property: string;
    operator: string;
    values: string[];
    /** In the rule's own list, where every condition has to be met, and not inside an And/Or group. */
    top: boolean;
}

export interface Rule {
    kind: Kind;
    name: string;
    /** Last part of the resource id. Automation rules point at an analytics rule by it. */
    id: string;
    enabled: boolean;
    /** The query without comments and strings. */
    query: string;
    /** null when the export does not say. */
    createsIncidents: boolean | null;
    reopens: boolean;
    product: string;
    trigger: { on: string; when: string };
    conditions: Condition[];
}

export interface Reading {
    rules: Rule[];
    /** What was in the text and is not a rule: its type or kind, and how many. */
    skipped: { what: string; count: number }[];
    /** The text is one page of a longer list. */
    more: boolean;
    /** Set when the text is not JSON. */
    invalid: boolean;
}

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const object = (x: unknown): Json => (isObject(x) ? x : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown): string => (typeof x === 'string' ? x : '');
/** One line, without control characters or the marks that turn text round, and not endless. */
const line = (s: string, most = 200) => {
    const clean = s.replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069\s]+/gu, ' ').trim();
    return clean.length > most ? `${clean.slice(0, most)}...` : clean;
};

/** A KQL query with its comments and strings taken out, so that a name in one does not count.
 *  A name in brackets stays: ['Description'] and Props["InvestigationName"] both read the field.
 *  So does the name in table("SecurityIncident"). */
export function code(query: string): string {
    const parts = /\/\/[^\n]*|```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|\[\s*[hH]?(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)')\s*\]|[hH]?@"(?:[^"]|"")*(?:"|$)|[hH]?@'(?:[^']|'')*(?:'|$)|"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?/g;
    return query.replace(parts, (found, double: string | undefined, single: string | undefined, at: number) => {
        const key = double ?? single;
        const before = query.slice(Math.max(0, at - 40), at);
        if (key === undefined) {
            if (found.startsWith('//')) return '';
            return /\btable\s*\(\s*$/.test(before) ? ` ${found.replace(/[^\w]/g, ' ')} ` : '""';
        }
        if (/(?:\bdynamic\s*\(|[:[])\s*$/i.test(before)) return '""'; // dynamic(["one"]) is a list of one string
        return `${/[\w)\]]$/.test(before) ? '.' : ' '}${key.replace(/[^\w.]/g, '_')} `;
    });
}

/** Every property condition of an automation rule, with the ones inside groups. */
function conditionsOf(logic: Json): Condition[] {
    const out: Condition[] = [];
    const waiting = list(logic.conditions).map((c) => ({ condition: object(c), top: true }));
    for (let next = waiting.shift(); next; next = waiting.shift()) {
        const p = object(next.condition.conditionProperties);
        if (text(p.propertyName)) {
            out.push({ property: text(p.propertyName), operator: text(p.operator), values: list(p.propertyValues).map(text).filter(Boolean), top: next.top });
        }
        for (const inner of [...list(p.innerConditions), ...list(p.itemConditions)]) waiting.push({ condition: object(inner), top: false });
    }
    return out;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function ruleOf(item: Json, template: boolean): Rule | string {
    const type = text(item.type);
    const last = type.split('/').pop() ?? '';
    const p = isObject(item.properties) ? item.properties : item;
    const automation = type ? same(last, 'automationRules') : isObject(p.triggeringLogic);
    if (!automation && type && !same(last, 'alertRules')) return line(type, 80);
    const kind = automation ? 'Automation' : KINDS.find((k) => k.id !== 'Automation' && same(k.id, text(item.kind)))?.id;
    if (!kind) return text(item.kind) ? `rule of kind ${line(text(item.kind), 80)}` : type ? 'rule without a kind' : 'object that is not a rule';

    const logic = object(p.triggeringLogic);
    const incident = object(p.incidentConfiguration);
    const grouping = object(incident.groupingConfiguration);
    // A name in a template is an expression: [concat(parameters('workspace'),'/Microsoft.SecurityInsights/<id>')].
    const id = (text(item.name) || text(item.id)).match(/([\w-]+)[')\]\s]*$/)?.[1] ?? '';
    const name = text(p.displayName);
    return {
        kind,
        // A template writes a name that starts with a bracket as "[[".
        name: line(template ? name.replace(/^\[\[/, '[') : name) || id || 'Rule without a name',
        id,
        enabled: (automation ? logic.isEnabled : p.enabled) !== false,
        query: code(text(p.query)),
        createsIncidents: typeof incident.createIncident === 'boolean' ? incident.createIncident : null,
        reopens: grouping.reopenClosedIncident === true && grouping.enabled !== false && incident.createIncident !== false,
        product: text(p.productFilter),
        trigger: { on: text(logic.triggersOn), when: text(logic.triggersWhen) },
        conditions: conditionsOf(logic),
    };
}

/** The rules in an ARM template, a list answer, a list, one rule, or a list of any of those. */
export function readRules(source: string): Reading {
    const out: Reading = { rules: [], skipped: [], more: false, invalid: false };
    if (!source.trim()) return out;
    let json: unknown;
    try {
        json = JSON.parse(source.replace(/^\uFEFF/, ''));
    } catch {
        return { ...out, invalid: true };
    }
    const skipped = new Map<string, number>();
    const waiting: { value: unknown; template: boolean }[] = [{ value: json, template: false }];
    for (let next = waiting.pop(); next; next = waiting.pop()) {
        const { value, template } = next;
        const inside = Array.isArray(value) ? value
            : isObject(value) && Array.isArray(value.value) ? value.value
                : isObject(value) && !value.type && !value.kind && typeof value.resources === 'object' && value.resources !== null ? Object.values(value.resources)
                    : null;
        if (inside) {
            const fromTemplate = template || (isObject(value) && 'resources' in value);
            if (isObject(value) && text(value.nextLink)) out.more = true;
            for (let i = inside.length - 1; i >= 0; i--) waiting.push({ value: inside[i], template: fromTemplate });
            continue;
        }
        const rule = isObject(value) ? ruleOf(value, template) : 'value that is not a rule';
        if (typeof rule === 'string') skipped.set(rule, (skipped.get(rule) ?? 0) + 1);
        else out.rules.push(rule);
    }
    out.skipped = [...skipped].map(([what, count]) => ({ what, count }));
    return out;
}

export interface Setup {
    workspace: 'primary' | 'secondary';
    /** How alerts from the Defender products and Entra ID Protection reach the workspace today. */
    alerts: 'products' | 'xdr' | 'none';
}

export interface Finding {
    id: string;
    level: 'change' | 'know';
    title: string;
    change: string;
    /** What happens to each field that was found. */
    fields: { name: string; text: string }[];
    action: string;
    source: { name: string; url: string };
    /** The rules it applies to, and what was found in each: a condition, a field, a product. */
    rules: { rule: Rule; detail: string }[];
}

interface Field { name: string; at: RegExp; text: string }
interface Check {
    id: string;
    level: Finding['level'];
    /** "3 automation rules" plus this. The first is for one rule. */
    title: [one: string, many: string];
    noun?: string;
    change: string;
    action: string;
    source: Finding['source'];
    /** What to say in its place about a secondary workspace. */
    secondary?: { change: string; action: string };
    fields?: Field[];
    when?: (setup: Setup) => boolean;
    /** false when the rule is not affected, or what to print after its name. */
    find: (rule: Rule, turnedOff: Set<string>) => string | false;
}

/** SecurityIncident. https://learn.microsoft.com/en-us/azure/azure-monitor/reference/tables/securityincident */
const INCIDENT_FIELDS: Field[] = [
    { name: 'Description', at: /\bDescription\b/, text: 'The table no longer has it.' },
    { name: 'ProviderName', at: /\bProviderName\b/, text: 'Always Microsoft XDR.' },
    { name: 'Title', at: /\bTitle\b/, text: 'Can change when Defender XDR correlates the alerts.' },
];
const ALERT_FIELDS: Field[] = [
    { name: 'CompromisedEntity', at: /\bCompromisedEntity\b/, text: 'Defender for Endpoint: the device marked as LeadingHost, and empty in some alerts. Entra ID Protection: always the UPN of the user. Defender for Identity: always the text "CompromisedEntity".' },
    { name: 'MicrosoftDefenderAtp.Category', at: /\bMicrosoftDefenderAtp\.Category\b/, text: 'Defender for Endpoint: it is now ExtendedProperties.Category.' },
    { name: 'InvestigationName', at: /\bInvestigationName\b/, text: 'Defender for Office 365: not available.' },
    { name: 'ExtendedProperties.Status', at: /\bExtendedProperties\b[\s\S]*(?<!\$(?:left|right))\.Status\b/, text: 'Defender for Office 365: a different set of values.' },
    { name: 'ResourceAccessInfo', at: /\bResourceAccessInfo\b/, text: 'Defender for Identity: the values are in resourceAccessEvents.' },
    { name: 'DomainResourceIdentifier', at: /\bDomainResourceIdentifier\b/, text: 'Defender for Identity: it is now resourceAccessEvents[].ResourceIdentifier.' },
];
/** The tables of the Defender XDR connector. https://learn.microsoft.com/en-us/azure/sentinel/connect-microsoft-365-defender#connect-events */
const XDR_TABLES = [
    'DeviceInfo', 'DeviceNetworkInfo', 'DeviceProcessEvents', 'DeviceNetworkEvents', 'DeviceFileEvents', 'DeviceRegistryEvents', 'DeviceLogonEvents',
    'DeviceImageLoadEvents', 'DeviceEvents', 'DeviceFileCertificateInfo', 'EmailAttachmentInfo', 'EmailEvents', 'EmailPostDeliveryEvents', 'EmailUrlInfo',
    'UrlClickEvents', 'IdentityDirectoryEvents', 'IdentityLogonEvents', 'IdentityQueryEvents', 'CloudAppEvents', 'AlertInfo', 'AlertEvidence',
];
/** productFilter values of the products whose incidents Defender XDR creates. The names are older than the products' own. */
const XDR_PRODUCTS = [
    'Microsoft Defender Advanced Threat Protection', 'Azure Advanced Threat Protection', 'Office 365 Advanced Threat Protection',
    'Microsoft Cloud App Security', 'Azure Active Directory Identity Protection', 'Azure Security Center',
];

const uses = (rule: Rule, table: string) => new RegExp(`\\b${table}\\b`).test(rule.query);
const found = (rule: Rule, fields: Field[]) => fields.filter((f) => f.at.test(rule.query)).map((f) => f.name);
const on = (rule: Rule, property: string) => rule.conditions.filter((c) => c.property === property);
const values = (conditions: Condition[]) => line(conditions.map((c) => `${c.operator} ${c.values.join(', ')}`.trim()).join('; '), 160);
const RULE_IDS = ['IncidentRelatedAnalyticRuleIds', 'AlertAnalyticRuleIds'];
/** The conditions that let the rule run only for the analytics rules they name. */
const named = (rule: Rule) => rule.conditions.filter((c) => RULE_IDS.includes(c.property) && !c.operator.startsWith('Not') && c.values.length > 0);
const has = (conditions: Condition[]) => conditions.length > 0 && values(conditions);

const CHECKS: Check[] = [
    {
        id: 'provider', level: 'change', noun: 'automation rule', source: SOURCES.automation,
        title: ['has a condition on the incident provider', 'have a condition on the incident provider'],
        change: 'The condition is removed. The rule then runs on every incident its other conditions allow, whether Sentinel or Defender XDR raised it.',
        action: 'To keep it to Sentinel incidents, add a condition on the analytics rule name. To keep it to Defender XDR incidents, add one on the alert product name. Start with the rules that close or assign incidents.',
        secondary: {
            change: 'The condition is removed. The rule then runs on every incident its other conditions allow. Defender XDR incidents go to the primary workspace only.',
            action: 'To limit the rule, add a condition on the analytics rule name. If it is there for Defender XDR incidents, move it to the primary workspace. Start with the rules that close or assign incidents.',
        },
        find: (r) => !named(r).some((c) => c.top) && has(on(r, 'IncidentProviderName')),
    },
    {
        id: 'description', level: 'change', noun: 'automation rule', source: SOURCES.automation,
        title: ['has a condition on the incident description', 'have a condition on the incident description'],
        change: 'Incidents no longer have a description, so the rule stops working.',
        action: 'Replace the condition with one on the analytics rule name.',
        find: (r) => has(on(r, 'IncidentDescription')),
    },
    {
        id: 'title', level: 'change', noun: 'automation rule', source: SOURCES.automation,
        title: ['has a condition on the incident title', 'have a condition on the incident title'],
        change: 'Defender XDR names the incident after it correlates the alerts, so the title can change and the condition can stop matching.',
        action: 'Replace the condition with one on the analytics rule name, and on tags if you need more.',
        find: (r) => has(on(r, 'IncidentTitle')),
    },
    {
        id: 'updated-by', level: 'change', noun: 'automation rule', source: SOURCES.automation,
        title: ['has a condition on updates by Microsoft 365 Defender', 'have a condition on updates by Microsoft 365 Defender'],
        change: 'The value is replaced by Other, which covers every source that has no value of its own.',
        action: 'Check that Other is what you want the rule to act on, or take the condition out.',
        // The schema lists no values for this property, so the match is on the words.
        find: (r) => has(on(r, 'IncidentUpdatedBySource').filter((c) => c.values.some((v) => /365|defender/i.test(v)))),
    },
    {
        id: 'turned-off', level: 'change', noun: 'automation rule', source: SOURCES.analytics,
        title: ['runs on an analytics rule that is turned off', 'run on an analytics rule that is turned off'],
        change: 'The Fusion rule and the Microsoft security rules are turned off when you connect, so they raise no new incidents for it to act on.',
        action: 'Point the condition at the rules you still need, or delete the automation rule.',
        find: (r, off) => has(named(r).filter((c) => c.values.some((v) => off.has((v.match(/([\w-]+)[')\]\s]*$/)?.[1] ?? '').toLowerCase())))) && '',
    },
    {
        id: 'microsoft', level: 'change', noun: 'Microsoft security rule', source: SOURCES.microsoft,
        title: ['is turned off', 'are turned off'],
        change: 'Defender XDR creates the incidents for these products. The name and severity filters of the rule go with it.',
        action: 'Set up alert tuning in the Defender portal for the alerts the rule left out. To keep the way incidents are created, select Retain Sentinel incident creation behavior for XDR alerts when you connect.',
        find: (r) => r.kind === 'MicrosoftSecurityIncidentCreation' && r.enabled && XDR_PRODUCTS.some((p) => same(p, r.product)) && r.product,
    },
    {
        id: 'microsoft-other', level: 'change', noun: 'Microsoft security rule', source: SOURCES.microsoft,
        title: ['is turned off, with no replacement', 'are turned off, with no replacement'],
        change: 'The product is not on the list of those Defender XDR creates incidents for.',
        action: 'Write a scheduled rule on SecurityAlert that raises the incidents.',
        find: (r) => r.kind === 'MicrosoftSecurityIncidentCreation' && r.enabled && !XDR_PRODUCTS.some((p) => same(p, r.product)) && (line(r.product) || 'no product in the export'),
    },
    {
        id: 'no-incident', level: 'change', noun: 'analytics rule', source: SOURCES.analytics,
        title: ['raises alerts without an incident', 'raise alerts without an incident'],
        change: 'Those alerts are not visible in the Defender portal.',
        action: 'Turn on incident creation if an analyst has to see them. Leave the rule alone if another rule or an automation rule picks the alerts up.',
        find: (r) => r.createsIncidents === false && '',
    },
    {
        id: 'secondary-alerts', level: 'change', noun: 'analytics rule', source: SOURCES.workspaces, when: (s) => s.workspace === 'secondary' && s.alerts !== 'none',
        title: ['reads SecurityAlert in a secondary workspace', 'read SecurityAlert in a secondary workspace'],
        change: 'Alerts from the Defender products and Entra ID Protection go to the primary workspace only.',
        action: 'Move the rule to the primary workspace if it needs those alerts.',
        find: (r) => uses(r, 'SecurityAlert') && '',
    },
    {
        id: 'secondary-tables', level: 'change', noun: 'analytics rule', source: SOURCES.workspaces, when: (s) => s.workspace === 'secondary' && s.alerts === 'xdr',
        title: ['reads Defender XDR tables in a secondary workspace', 'read Defender XDR tables in a secondary workspace'],
        change: 'The Defender XDR connector is disconnected from this workspace, and the rule finds nothing until you set up ingestion for its tables.',
        action: 'Turn on ingestion for the tables in this workspace, or move the rule to the primary workspace.',
        find: (r) => { const tables = XDR_TABLES.filter((t) => uses(r, t)); return tables.length > 0 && tables.join(', '); },
    },
    {
        id: 'alert-fields', level: 'change', noun: 'analytics rule', source: SOURCES.schema, fields: ALERT_FIELDS, when: (s) => s.workspace === 'primary' && s.alerts === 'products',
        title: ['reads alert fields that change', 'read alert fields that change'],
        change: 'With a Defender XDR licence, alerts from Microsoft products come through the Defender XDR connector, which fills these fields in SecurityAlert differently.',
        action: 'Rewrite the lines that read them.',
        find: (r) => { const names = uses(r, 'SecurityAlert') ? found(r, ALERT_FIELDS) : []; return names.length > 0 && names.join(', '); },
    },
    {
        id: 'incident-fields', level: 'change', noun: 'analytics rule', source: SOURCES.automation, fields: INCIDENT_FIELDS,
        title: ['reads SecurityIncident columns that change', 'read SecurityIncident columns that change'],
        change: 'The incidents come from Defender XDR, which fills these columns differently.',
        action: 'Rewrite the lines that read them. SecurityAlert has columns with the same names, so check which table a line means.',
        find: (r) => { const names = uses(r, 'SecurityIncident') ? found(r, INCIDENT_FIELDS) : []; return names.length > 0 && names.join(', '); },
    },
    {
        id: 'provider-limited', level: 'know', noun: 'automation rule', source: SOURCES.automation,
        title: ['loses its incident provider condition, but names an analytics rule', 'lose their incident provider condition, but name an analytics rule'],
        change: 'The condition is removed. The one on the analytics rule stays, and the rule still runs only on incidents from it.',
        action: 'Take the provider condition out.',
        find: (r) => named(r).some((c) => c.top) && has(on(r, 'IncidentProviderName')),
    },
    {
        id: 'fusion', level: 'know', source: SOURCES.analytics,
        title: ['Fusion rule is turned off', 'Fusion rules are turned off'],
        change: 'The Defender XDR engine correlates the alerts in its place.',
        action: 'Nothing to do in the portal. If you deploy the rule from code, turn it off there too.',
        find: (r) => r.kind === 'Fusion' && r.enabled && '',
    },
    {
        id: 'reopen', level: 'know', noun: 'analytics rule', source: SOURCES.incidents,
        title: ['reopens closed incidents', 'reopen closed incidents'],
        change: 'A closed incident stays closed, and a new alert opens a new incident.',
        action: 'Check any playbook or procedure that waits for an incident to be reopened.',
        find: (r) => r.reopens && '',
    },
    {
        id: 'alert-routing', level: 'know', noun: 'analytics rule', source: SOURCES.filtering, when: (s) => s.workspace === 'primary' && s.alerts === 'products',
        title: ['reads SecurityAlert', 'read SecurityAlert'],
        change: 'With a Defender XDR licence, alerts from Microsoft products come through the Defender XDR connector. It leaves out informational alerts from Defender for Cloud and, by default, Entra ID Protection alerts below High.',
        action: 'If the rule needs Entra ID Protection alerts below High, set the ingestion to include all severities. A rule that reads only alerts from Sentinel is not affected.',
        find: (r) => uses(r, 'SecurityAlert') && '',
    },
    {
        id: 'alert-trigger', level: 'know', noun: 'automation rule', source: SOURCES.automation,
        title: ['starts when an alert is created', 'start when an alert is created'],
        change: 'Only alerts from Sentinel start it. Alerts from Defender XDR do not.',
        action: 'To act on Defender XDR alerts too, use the Enhanced Alert Trigger.',
        find: (r) => same(r.trigger.on, 'Alerts') && '',
    },
    {
        id: 'update-trigger', level: 'know', noun: 'automation rule', source: SOURCES.automation,
        title: ['starts when an incident is updated', 'start when an incident is updated'],
        change: 'Changes made to an incident within 5 to 10 minutes arrive as one update that has only the last of them.',
        action: 'Check that nothing in the rule depends on seeing every change.',
        find: (r) => same(r.trigger.on, 'Incidents') && same(r.trigger.when, 'Updated') && '',
    },
];

/** True of every rule, so no rule is named. */
export const EVERY_RULE = [
    { text: 'An automation rule can start up to 10 minutes after the alert.', source: SOURCES.automation },
    { text: 'Defender XDR decides which alerts share an incident and can merge incidents, whatever the grouping settings of the rule are.', source: SOURCES.analytics },
];

const plural = (n: number, noun: string) => `${n.toLocaleString('en-GB')} ${noun}${n === 1 ? '' : 's'}`;

export function check(rules: Rule[], setup: Setup): Finding[] {
    // BuiltInFusion is the id of the Fusion rule in every workspace, so it counts when the rule is not in the paste.
    const off = new Set(['builtinfusion']);
    for (const r of rules) if ((r.kind === 'Fusion' || r.kind === 'MicrosoftSecurityIncidentCreation') && r.id) off.add(r.id.toLowerCase());
    return CHECKS.filter((c) => c.when?.(setup) ?? true).flatMap((c) => {
        const hits = rules.flatMap((r) => {
            const detail = c.find(r, off);
            return detail === false ? [] : [{ rule: r, detail }];
        });
        if (hits.length === 0) return [];
        const n = hits.length;
        const { change, action } = (setup.workspace === 'secondary' && c.secondary) || c;
        return [{
            id: c.id, level: c.level, change, action, source: c.source,
            title: `${c.noun ? plural(n, c.noun) : n.toLocaleString('en-GB')} ${c.title[n === 1 ? 0 : 1]}`,
            fields: (c.fields ?? []).filter((f) => hits.some((h) => f.at.test(h.rule.query))).map(({ name, text: says }) => ({ name, text: says })),
            rules: hits,
        }];
    });
}

/** How many rules of each kind were read, and how many of them have a finding. */
export function tally(rules: Rule[], findings: Finding[]) {
    const affected = new Set(findings.flatMap((f) => f.rules.map((r) => r.rule)));
    return KINDS.map((k) => {
        const mine = rules.filter((r) => r.kind === k.id);
        return { ...k, count: mine.length, affected: mine.filter((r) => affected.has(r)).length };
    });
}

/** "7 rules read: 4 analytics rules and 3 automation rules. 5 have a finding." */
export function summary(rules: Rule[], findings: Finding[]): string {
    const automation = rules.filter((r) => r.kind === 'Automation').length;
    const affected = tally(rules, findings).reduce((sum, k) => sum + k.affected, 0);
    return `${plural(rules.length, 'rule')} read: ${plural(rules.length - automation, 'analytics rule')} and ${plural(automation, 'automation rule')}. `
        + `${affected === 0 ? 'None has' : affected === 1 ? '1 has' : `${affected.toLocaleString('en-GB')} have`} a finding.`;
}

/** Text from the paste as Markdown code, where a link, a mention or a tag in it stays text. */
export function quote(value: string): string {
    const longest = Math.max(0, ...[...value.matchAll(/`+/g)].map((m) => m[0].length));
    const fence = '`'.repeat(longest + 1);
    const space = longest > 0 ? ' ' : '';
    return `${fence}${space}${value}${space}${fence}`;
}

export const LEVELS = [
    { id: 'change', title: 'Change before you connect' },
    { id: 'know', title: 'Know before you connect' },
] as const;

/** The findings as a task list for a change request. */
export function markdown(rules: Rule[], findings: Finding[]): string {
    const out = ['## Microsoft Sentinel rules: move to the Defender portal', '', summary(rules, findings)];
    for (const { id, title } of LEVELS) {
        const mine = findings.filter((f) => f.level === id);
        if (mine.length === 0) continue;
        out.push('', `### ${title}`, '');
        for (const f of mine) {
            out.push(`- [ ] **${f.title}.** ${f.change} ${f.action} [${f.source.name}](${f.source.url})`);
            for (const field of f.fields) out.push(`  - ${quote(field.name)}: ${field.text}`);
            for (const { rule, detail } of f.rules) out.push(`  - ${quote(rule.name)}${detail ? `: ${quote(detail)}` : ''}${rule.enabled ? '' : ' (disabled)'}`);
        }
    }
    out.push('', '### Every rule', '', ...EVERY_RULE.map((e) => `- ${e.text} [${e.source.name}](${e.source.url})`));
    return `${out.join('\n')}\n`;
}

export const LIST_COMMANDS = `WORKSPACE_ID=$(az monitor log-analytics workspace show \\
  --resource-group rg-ldo-uks-dev-001 \\
  --workspace-name log-ldo-uks-dev-001 \\
  --query id --output tsv)

for list in alertRules automationRules; do
  az rest --method get --output json \\
    --url "\${WORKSPACE_ID}/providers/Microsoft.SecurityInsights/\${list}?api-version=2025-10-01-preview" \\
    > "\${list}.json"
done`;

// The example is made up. It has the shape of the two files the Azure portal exports.
const template = (type: string, rules: Json[]) => JSON.stringify({
    $schema: 'https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#',
    contentVersion: '1.0.0.0',
    parameters: { workspace: { type: 'String' } },
    resources: rules.map(({ id, kind, ...properties }) => ({
        name: `[concat(parameters('workspace'),'/Microsoft.SecurityInsights/${id}')]`,
        type: `Microsoft.OperationalInsights/workspaces/providers/${type}`,
        ...(kind ? { kind } : {}),
        apiVersion: '2025-10-01-preview',
        properties,
    })),
}, null, 2);
const incidents = (reopenClosedIncident: boolean) => ({
    createIncident: true,
    groupingConfiguration: { enabled: reopenClosedIncident, reopenClosedIncident, lookbackDuration: 'PT5H', matchingMethod: 'AllEntities' },
});
const property = (propertyName: string, operator: string, ...propertyValues: string[]) =>
    ({ conditionType: 'Property', conditionProperties: { propertyName, operator, propertyValues } });
const created = (...conditions: Json[]) => ({ isEnabled: true, triggersOn: 'Incidents', triggersWhen: 'Created', conditions });

export const EXAMPLE = {
    automation: template('AutomationRules', [
        {
            id: '00000000-0000-0000-0000-000000000005', displayName: 'Close incidents the managed SOC handles in Defender', order: 1,
            triggeringLogic: created(property('IncidentProviderName', 'Equals', 'Microsoft 365 Defender')),
            actions: [{ order: 1, actionType: 'ModifyProperties', actionConfiguration: { status: 'Closed', classification: 'Undetermined' } }],
        },
        {
            id: '00000000-0000-0000-0000-000000000006', displayName: 'Assign phishing incidents', order: 2,
            triggeringLogic: created(property('IncidentTitle', 'Contains', 'phish')),
            actions: [{ order: 1, actionType: 'ModifyProperties', actionConfiguration: { owner: { userPrincipalName: 'soc@contoso.com' } } }],
        },
        {
            id: '00000000-0000-0000-0000-000000000007', displayName: 'Tag high severity incidents', order: 3,
            triggeringLogic: created(property('IncidentSeverity', 'Equals', 'High')),
            actions: [{ order: 1, actionType: 'ModifyProperties', actionConfiguration: { labels: [{ labelName: 'high' }] } }],
        },
    ]),
    analytics: template('alertRules', [
        {
            id: '00000000-0000-0000-0000-000000000001', kind: 'Scheduled', displayName: 'Defender alert on a domain controller', enabled: true, severity: 'High',
            query: 'SecurityAlert\n| where CompromisedEntity startswith "dc-"', queryFrequency: 'PT1H', queryPeriod: 'PT1H', triggerOperator: 'GreaterThan', triggerThreshold: 0,
            incidentConfiguration: incidents(false),
        },
        {
            id: '00000000-0000-0000-0000-000000000002', kind: 'NRT', displayName: 'Break glass account signed in', enabled: true, severity: 'High',
            query: 'SigninLogs\n| where UserPrincipalName startswith "breakglass"',
            incidentConfiguration: incidents(true),
        },
        {
            id: '00000000-0000-0000-0000-000000000003', kind: 'Scheduled', displayName: 'Key vault deleted', enabled: true, severity: 'Medium',
            query: 'AzureActivity\n| where OperationNameValue =~ "MICROSOFT.KEYVAULT/VAULTS/DELETE"', queryFrequency: 'PT1H', queryPeriod: 'PT1H', triggerOperator: 'GreaterThan', triggerThreshold: 0,
            incidentConfiguration: incidents(false),
        },
        { id: 'BuiltInFusion', kind: 'Fusion', displayName: 'Advanced Multistage Attack Detection', enabled: true, alertRuleTemplateName: 'f71aba3d-28fb-450b-b192-4e76a83015c8' },
    ]),
};
