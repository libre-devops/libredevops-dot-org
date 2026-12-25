// Finds the private endpoint values of an Azure service by name, resource type, zone or host name, and
// writes them as Terraform for the libre-devops private-endpoint and private-dns-zone modules. No
// imports, so scripts/fetch-private-endpoints.mjs and node --test use it as it is.

export interface Zone { name: string; note?: CautionId }

/** A row of the private endpoint DNS page. Names may hold placeholders such as {regionName}. */
export interface Row {
    service: string;
    type: string;
    subs: string[];
    zones: Zone[];
    /** The public zones that on-premises DNS forwards. */
    forwarders: string[];
    /** The naming convention's example for this type. */
    example?: string;
    /** The private-endpoint module looks up the same zones on its own. */
    module?: boolean;
}

/** Name, display name, Azure Backup code and Azure Automation code. A code is empty when none is published. */
export type Region = [string, string, string, string];

/** public/data/private-endpoints.json, written by scripts/fetch-private-endpoints.mjs. */
export interface EndpointData {
    read: string;
    changed: string;
    moduleVersion: string;
    regions: Region[];
    /** Regions whose Azure Backup code the module does not have. */
    moduleGaps: string[];
    rows: Row[];
    /** Services that take a private endpoint and have no row on the DNS page. */
    noZone: { service: string; type: string }[];
}

const DOCS = 'https://learn.microsoft.com/en-us/azure';

interface Caution {
    /** always: the zone is needed. never: it must not be created. host: only the resource's host name tells. */
    use: 'always' | 'never' | 'host' | 'choice';
    title: string;
    text: string;
    source: string;
}

/** What to know about a zone before it is created. {zone} is its name, and {public} that name without privatelink. */
export const CAUTIONS = {
    acr: {
        use: 'never', title: 'Do not create {zone}', source: `${DOCS}/private-link/private-endpoint-dns#containers`,
        text: 'Azure puts those records in privatelink.azurecr.io.',
    },
    scm: {
        use: 'never', title: 'Do not create {zone}', source: `${DOCS}/private-link/private-endpoint-dns#web`,
        text: 'The scm record that Kudu needs goes in privatelink.azurewebsites.net, beside the record of the app.',
    },
    iothub: {
        use: 'always', title: '{zone} is for the built-in endpoint', source: `${DOCS}/iot-hub/virtual-network-support#built-in-event-hubs-compatible-endpoint`,
        text: 'Clients that read the Event Hubs-compatible endpoint of the IoT hub need it.',
    },
    foundry: {
        use: 'always', title: 'One zone for each endpoint of the resource', source: `${DOCS}/private-link/private-endpoint-dns#ai--machine-learning`,
        text: 'A Foundry resource can answer on cognitiveservices.azure.com, openai.azure.com and services.ai.azure.com. The module attaches all three zones, so create all three.',
    },
    partitioned: {
        use: 'host', title: 'A namespace with a partitioned host name also needs {zone}', source: `${DOCS}/event-hubs/partitioned-dns#discover-the-required-private-dns-zones`,
        text: 'Such a name looks like contoso.z1.{public}. Look up the host name of the namespace to add the zone.',
    },
    swa: {
        use: 'host', title: 'The zone follows the default host name of the app', source: `${DOCS}/static-web-apps/private-endpoint`,
        text: 'An app on contoso.2.azurestaticapps.net needs privatelink.2.azurestaticapps.net. Look up the host name of the app to get its zone.',
    },
    aks: {
        use: 'choice', title: 'A cluster with its own subzone uses {zone}', source: `${DOCS}/aks/private-clusters`,
        text: 'That zone takes the place of the one in the table.',
    },
    mi: {
        use: 'always', title: 'A managed instance needs its DNS record added by hand', source: `${DOCS}/azure-sql/managed-instance/private-endpoint-overview?view=azuresql#set-up-domain-name-resolution-for-private-endpoint`,
        text: 'Azure does not register the name, so add an A record for the instance to the zone. If the endpoint is in the same virtual network as the instance, give the zone another name: with this one, management operations on the instance fail.',
    },
} as const satisfies Record<string, Caution>;
export type CautionId = keyof typeof CAUTIONS;

/** The words people use for a service that its row does not have. */
const ALIASES: Record<string, string> = {
    'microsoft.apimanagement/service': 'apim',
    'microsoft.cache/redisenterprise': 'amr',
    'microsoft.cognitiveservices/accounts': 'azure openai ai foundry ai services',
    'microsoft.containerregistry/registries': 'acr',
    'microsoft.containerservice/managedclusters': 'aks',
    'microsoft.datafactory/factories': 'adf',
    'microsoft.desktopvirtualization/hostpools': 'avd',
    'microsoft.desktopvirtualization/workspaces': 'avd',
    'microsoft.documentdb/databaseaccounts': 'cosmosdb',
    'microsoft.insights/privatelinkscopes': 'ampls log analytics workspace application insights',
    'microsoft.recoveryservices/vaults': 'recovery services vault',
    'microsoft.search/searchservices': 'azure ai search',
    'microsoft.sql/managedinstances': 'sql mi',
    'microsoft.web/sites': 'app service logic app standard',
};

/** Libre DevOps modules whose output maps a resource's name to its id. */
export const TARGETS: Record<string, [module: string, output: string]> = {
    'microsoft.apimanagement/service': ['api-management', 'ids'],
    'microsoft.appconfiguration/configurationstores': ['app-configuration', 'ids'],
    'microsoft.cognitiveservices/accounts': ['cognitive-account', 'ids'],
    'microsoft.containerregistry/registries': ['azure-container-registry', 'container_registry_ids'],
    'microsoft.documentdb/databaseaccounts': ['cosmosdb-account', 'ids'],
    'microsoft.eventhub/namespaces': ['event-hubs', 'namespace_ids'],
    'microsoft.keyvault/vaults': ['keyvault', 'ids'],
    'microsoft.search/searchservices': ['search-service', 'ids'],
    'microsoft.servicebus/namespaces': ['service-bus', 'namespace_ids'],
    'microsoft.storage/storageaccounts': ['storage-account', 'ids'],
};

/**
 * Types whose ids the azurerm provider's parse_resource_id function refuses, tried with 5.16.0. The
 * module reads the name and the type of a resource with it, so for these the name and zones are written out.
 */
const UNREADABLE = new Set(['microsoft.devices/iothubs', 'microsoft.fabric/privatelinkservicesforfabric', 'microsoft.fileshares/fileshares', 'microsoft.media/mediaservices',
    'microsoft.migrate/assessmentprojects', 'microsoft.migrate/migrateprojects', 'microsoft.powerbi/privatelinkservicesforpowerbi', 'microsoft.synapse/privatelinkhubs']);

/** The types whose host name starts with the name of the resource. */
const NAMED_BY_HOST = new Set([...Object.keys(TARGETS), 'microsoft.cache/redis', 'microsoft.dbformysql/flexibleservers', 'microsoft.dbforpostgresql/flexibleservers',
    'microsoft.sql/managedinstances', 'microsoft.sql/servers', 'microsoft.synapse/workspaces', 'microsoft.web/sites']);

// Zones

const withoutPrivatelink = (zone: string) => zone.replace(/(^|\.)privatelink\./, '$1');
const cautionOf = (zone: Zone): Caution | undefined => zone.note && CAUTIONS[zone.note];
/** A zone that only the resource's own host name gives. */
const fromHost = (zone: Zone) => cautionOf(zone)?.use === 'host' || zone.note === 'mi';

/** Fills in the region, and whatever else is known. A placeholder with no value stays, and shows. */
function fill(text: string, [name, , backup, automation]: Region, known: Record<string, string> = {}): string {
    // Azure Automation has region codes of its own: UK West is cw there, and ukw to Azure Backup.
    const values: Record<string, string> = { regionName: name, region: name, regionCode: text.endsWith('.azure-automation.net') ? automation : backup, ...known };
    return text.replace(/\{(\w+)\}/g, (whole, key) => values[key] || whole);
}

/** What a zone from a host name says about its placeholder: 2 in privatelink.2.azurestaticapps.net. */
const knownFrom = (own: string | undefined, name = ''): Record<string, string> =>
    ({ ...(own && { dnsPrefix: own.split('.')[1], partitionId: own.split('.')[1] }), ...(name && { cachename: name }) });

export const isOpen = (name: string) => name.includes('{');

/** The zones to create for a row. `own` is the zone its host name gave. */
export function zonesOf(row: Row, region: Region, own?: string): string[] {
    const always = row.zones.filter((z) => !z.note || CAUTIONS[z.note].use === 'always').map((z) => fill(z.name, region, knownFrom(own)));
    if (!own || always.includes(own)) return always;
    return row.zones.some((z) => z.note === 'swa') ? [own] : [...always, own];
}

/** The public zones to forward from on-premises DNS. */
export function forwardersOf(row: Row, region: Region, own?: string, name?: string): string[] {
    const unused = own ? [] : row.zones.filter((z) => cautionOf(z)?.use === 'host').map((z) => withoutPrivatelink(z.name));
    return row.forwarders.filter((f) => !unused.includes(f)).map((f) => fill(f, region, knownFrom(own, name)));
}

export interface Note { title: string; text: string; source: string }

/** The cautions for a row, with the region filled in. */
export function notesOf(row: Row, region: Region, own?: string): Note[] {
    if (row.subs.includes('AzureBackup_secondary')) return [{
        title: 'This endpoint goes in the secondary region', source: `${DOCS}/backup/backup-azure-private-endpoints-configure-manage`,
        text: 'It is for a cross-region restore. Choose the secondary region of the vault to get the right zone.',
    }];
    return row.zones.flatMap((z) => {
        const caution = cautionOf(z);
        if (!caution || (own && caution.use === 'host')) return [];
        const zone = fill(z.name, region);
        const say = (text: string) => text.replace('{zone}', zone).replace('{public}', withoutPrivatelink(zone));
        return [{ title: say(caution.title), text: say(caution.text), source: caution.source }];
    });
}

// Lookup

export interface Hit {
    row: Row;
    /** The zone that only this host name gives, such as privatelink.2.azurestaticapps.net. */
    own?: string;
    /** The name of the resource, when the host name starts with it. */
    name?: string;
}
export interface Found {
    hits: Hit[];
    /** The host name that was read, when the text is one. */
    host?: string;
    /** The region in the host name. */
    region?: string;
    noZone: EndpointData['noZone'];
}

/** The name of the resource, from the labels before the zone: mystore in mystore-secondary.blob.core.windows.net. */
function nameIn(before: string, type: string): string {
    const name = before.replace(/\.z\d+$/, '');
    if (type === 'Microsoft.Storage/storageAccounts') return name.replace(/-secondary$/, '');
    return type === 'Microsoft.Synapse/workspaces' ? name.replace(/-ondemand$/, '') : name;
}

/** The host name in what was typed, or undefined when it is something else. */
function hostIn(query: string): string | undefined {
    const text = query.trim().toLowerCase();
    if (/^microsoft\.\w+\//.test(text)) return undefined;
    // A SQL connection string in the portal has tcp:sql-1.database.windows.net,1433.
    const host = text.replace(/^(tcp:|[a-z][a-z0-9+.-]*:\/\/)/, '').split(/[/?#:,;]/)[0].replace(/^\*\./, '').replace(/\.$/, '');
    // 253 characters is the longest name DNS has.
    return host.length <= 253 && /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/.test(host) ? host : undefined;
}

interface Match { length: number; first: boolean; zone?: Zone; groups: Record<string, string | undefined>; before: string }

function patternOf(text: string, data: EndpointData): RegExp {
    // management.azure.com is the only name in this zone. Many other services end in azure.com.
    if (text === 'azure.com') return /^(?<before>)(?<match>(?:management\.)?azure\.com)$/;
    const parts: Record<string, string> = {
        '{regionName}': `(?<region>${data.regions.map((r) => r[0]).join('|')})`,
        '{region}': `(?<region>${data.regions.map((r) => r[0]).join('|')})`,
        // agentsvc.azure-automation.net is a zone of Azure Monitor, and not a region of Azure Automation.
        '{regionCode}': '(?<code>(?!agentsvc\\.)[a-z0-9]+)',
        '{partitionId}': '(?<own>\\d+)',
        // contoso.secondary.database.windows.net is the read-only listener of a SQL Database failover group.
        '{dnsPrefix}': '(?<own>(?!secondary\\.)[a-z0-9]+)',
        '{cachename}': '[a-z0-9-]+',
    };
    const body = text.split(/(\{\w+\})/).map((part) => parts[part] ?? part.replaceAll('.', '\\.')).join('');
    return new RegExp(`^(?<before>(?:.+\\.)?)(?<match>${body})$`);
}

/** The longest zone or forwarder of a row that the host name ends in. */
function matchHost(row: Row, host: string, data: EndpointData): Match | undefined {
    const plain = withoutPrivatelink(host);
    const candidates = [
        ...row.zones.map((zone, i) => ({ text: withoutPrivatelink(zone.name), zone, first: i === 0 })).filter((c) => c.zone.note !== 'aks'),
        ...row.forwarders.map((text, i) => ({ text, zone: undefined, first: i === 0 })),
    ];
    let best: Match | undefined;
    for (const { text, zone, first } of candidates) {
        const groups = patternOf(text, data).exec(plain)?.groups;
        if (!groups) continue;
        // contoso.database.windows.net is a SQL server. Its first label is not the DNS prefix of an instance.
        if (groups.own && !groups.before && !host.startsWith('privatelink.')) continue;
        if (!best || groups.match.length > best.length) best = { length: groups.match.length, first, zone, groups, before: groups.before.replace(/\.$/, '') };
    }
    return best;
}

const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);

/** The rows for a service, a resource type, a zone or a host name. Every row when nothing is typed. */
export function find(data: EndpointData, query: string): Found {
    const host = hostIn(query);
    if (host) {
        const matched = data.rows.map((row) => ({ row, match: matchHost(row, host, data) })).filter((m): m is { row: Row; match: Match } => Boolean(m.match));
        const longest = Math.max(0, ...matched.map((m) => m.match.length));
        const best = matched.filter((m) => m.match.length === longest);
        // Azure Monitor and others also use the blob zone. A storage account is what it is for.
        const own = best.filter((m) => m.match.first);
        const rows = own.length ? own : best;
        // Elastic SAN keeps its records in the blob zone, but its public names end in blob.storage.azure.net.
        const answers = host.includes('privatelink') ? [] : rows.filter((m) => m.row.forwarders.some((f) => patternOf(f, data).test(host)));
        const hits = (answers.length ? answers : rows).map(({ row, match: { zone, groups, before, first } }) => ({
            row,
            ...(zone && fromHost(zone) && { own: zone.name.replace(/\{\w+\}/, groups.own ?? '') }),
            ...((first || (zone && fromHost(zone))) && NAMED_BY_HOST.has(row.type.toLowerCase()) && /^[a-z0-9-]+(\.z\d+)?$/.test(before) && {
                name: nameIn(before, row.type),
            }),
        }));
        const { region, code } = best[0]?.match.groups ?? {};
        const byCode = code && data.regions.find((r) => (host.endsWith('.azure-automation.net') ? r[3] : r[2]) === code)?.[0];
        if (hits.length) return { hits, host, region: region ?? (byCode || undefined), noZone: [] };
    }
    const wanted = words(query);
    const has = (text: string) => wanted.every((w) => text.toLowerCase().includes(w));
    const named = (row: Row) => has(`${row.service} ${ALIASES[row.type.toLowerCase()] ?? ''}`);
    const rows = data.rows.filter((row) => has([row.service, row.type, ALIASES[row.type.toLowerCase()], ...row.subs, ...row.zones.map((z) => z.name), ...row.forwarders].join(' ')));
    return {
        hits: [...rows.filter(named), ...rows.filter((row) => !named(row))].map((row) => ({ row })),
        host,
        noZone: wanted.length ? data.noZone.filter((s) => has(`${s.service} ${s.type}`)) : [],
    };
}

// Selection

export interface Endpoint { row: Row; sub: string; name: string; own?: string }

/** An endpoint as one string, for the link with the reader's entries. */
export const packEndpoint = ({ row, sub, name, own }: Endpoint) => [row.service, row.type, sub, name.replaceAll('|', ''), own ?? ''].join('|');

/** The endpoints in a link or in the state. One that is not on the list is left out. */
export function readEndpoints(data: EndpointData, packed: string[]): Endpoint[] {
    return packed.flatMap((text) => {
        const [service, type, sub, name = '', own = ''] = text.split('|');
        const row = data.rows.find((r) => r.service === service && r.type === type && r.subs.includes(sub));
        if (!row) return [];
        const mine = row.zones.some((z) => fromHost(z) && new RegExp(`^${z.name.replaceAll('.', '\\.').replace(/\{\w+\}/, '[a-z0-9]+')}$`).test(own));
        return [{ row, sub, name, ...(mine && { own }) }];
    });
}

/** The name for a row that is being added: from the host name, the same resource, or the naming convention. */
export function nameFor(hit: Hit, sub: string, chosen: Endpoint[]): string {
    const same = chosen.filter((c) => c.row.type === hit.row.type);
    const free = (name?: string) => (name && !same.some((c) => c.sub === sub && c.name === name) ? name : undefined);
    return free(hit.name) ?? free(same.at(-1)?.name) ?? free(hit.row.example) ?? '';
}

/** pep-<subresource>-<resource name>, as the naming convention has it and the module names it. */
export const endpointName = (sub: string, name: string) =>
    `pep-${sub.replaceAll('_', '-')}-${name}`.slice(0, 64).replace(/[^A-Za-z0-9_]+$/, '');

/** What is wrong with each name, in the order of the endpoints. */
export function nameErrors(endpoints: Endpoint[]): (string | undefined)[] {
    const all = endpoints.map((e) => endpointName(e.sub, e.name).toLowerCase());
    return endpoints.map(({ name }, i) => {
        if (!name) return 'Enter the resource name.';
        if (!/^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9_])?$/.test(name)) return 'Use letters, digits, hyphens, full stops and underscores.';
        if (all.indexOf(all[i]) !== all.lastIndexOf(all[i])) return `Two endpoints get the name ${endpointName(endpoints[i].sub, name)}. Change one.`;
        return undefined;
    });
}

const unique = (list: string[]) => [...new Set(list)];

/** Every zone the endpoints need, once each. */
export const allZones = (endpoints: Endpoint[], region: Region) => unique(endpoints.flatMap((e) => zonesOf(e.row, region, e.own)));
export const allForwarders = (endpoints: Endpoint[], region: Region) => unique(endpoints.flatMap((e) => forwardersOf(e.row, region, e.own, e.name)));

// Terraform

const hcl = (text: string) => `"${text.replace(/[\\"]/g, '\\$&').replace(/([$%])\{/g, '$1$1{').replace(/[\r\n\t]/g, ' ')}"`;

function endpointBlock({ row, sub, name, own }: Endpoint, region: Region, data: EndpointData): string[] {
    const [module, output] = TARGETS[row.type.toLowerCase()] ?? [];
    const target = module ? `module.${module.replaceAll('-', '_')}.${output}` : 'local.resource_ids';
    // The module takes the zones from its own table, except where that table or the provider lets it down.
    const gap = data.moduleGaps.includes(region[0]) && row.zones.some((z) => z.name.includes('{regionCode}'));
    const unreadable = UNREADABLE.has(row.type.toLowerCase());
    const byHand = row.zones.some((z) => z.note === 'mi');
    const byModule = row.module && !own && !gap && !unreadable;
    const fullName = endpointName(sub, name);
    const fields = [
        ...(unreadable ? [['name', hcl(fullName)], ['custom_network_interface_name', hcl(`nic-${fullName}`)]] : []),
        ['subnet_id', 'module.network.subnet_ids[local.pe_subnet_name]'],
        ...(byHand ? [['dns_zone_group_mode', '"none"']] : byModule ? [['auto_dns_zone_group', 'true']] : []),
    ];
    const width = Math.max(...fields.map(([key]) => key.length));
    return [
        `    ${hcl(fullName)} = {`,
        ...fields.map(([key, value]) => `      ${key.padEnd(width)} = ${value}`),
        ...(byHand || byModule ? [] : [
            '      private_dns_zone_group = {',
            '        private_dns_zone_ids = [',
            ...zonesOf(row, region, own).map((z) => `          "\${module.rg.ids[local.dns_rg_name]}/providers/Microsoft.Network/privateDnsZones/${z}",`),
            '        ]',
            '      }',
        ]),
        '      private_service_connection = {',
        `        private_connection_resource_id = ${target}[${hcl(name)}]`,
        `        subresource_names              = [${hcl(sub)}]`,
        '      }',
        '    }',
    ];
}

export function endpointsTerraform(endpoints: Endpoint[], region: Region, data: EndpointData): string {
    const blocks = endpoints.flatMap((e) => endpointBlock(e, region, data));
    return [
        'module "private_endpoint" {',
        '  source  = "libre-devops/private-endpoint/azurerm"',
        `  version = "~> ${data.moduleVersion.split('.').slice(0, 2).join('.')}"`,
        '',
        '  resource_group_id = module.rg.ids[local.rg_name]',
        `  location          = ${hcl(region[0])}`,
        '  tags              = module.tags.tags',
        '',
        ...(blocks.some((line) => line.includes('auto_dns_zone_group')) ? [
            '  # The resource group that holds the private DNS zones, often the one in the hub.',
            '  private_dns_zone_resource_group_id = module.rg.ids[local.dns_rg_name]',
            '',
        ] : []),
        '  private_endpoints = {',
        ...blocks,
        '  }',
        '}',
        '',
    ].join('\n');
}

export function zonesTerraform(zones: string[]): string {
    const names = zones.filter((z) => !isOpen(z)).map(hcl);
    const width = Math.max(0, ...names.map((n) => n.length));
    return [
        'module "private_dns_zone" {',
        '  source  = "libre-devops/private-dns-zone/azurerm"',
        '  version = "~> 5.0"',
        '',
        '  resource_group_id = module.rg.ids[local.dns_rg_name]',
        '  tags              = module.tags.tags',
        '',
        '  default_vnet_links = {',
        '    "pdnsvnl-${var.short}-${var.loc}-${terraform.workspace}-001" = {',
        '      virtual_network_id = module.network.vnet_id',
        '    }',
        '  }',
        '',
        '  private_dns_zones = {',
        ...names.map((n) => `    ${n.padEnd(width)} = {}`),
        '  }',
        '}',
        '',
    ].join('\n');
}
