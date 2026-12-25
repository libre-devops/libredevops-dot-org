// Places subnets in a virtual network and writes the Terraform for them. IPv4 only. No imports, so it
// runs under node --test. An address is a plain number from 0 to 2^32 - 1: the bitwise operators would
// turn it into a signed one.

export interface Block { start: number; prefix: number }
export interface Page { name: string; url: string }

export interface Service {
    id: string;
    label: string;
    /** The only name Azure takes for this subnet. */
    name?: string;
    /** What it is called in a name when Azure leaves the name to you. */
    purpose: string;
    /** The longest prefix the service takes. Left out when its page gives none. */
    min?: number;
    /** The shortest prefix the service takes. */
    max?: number;
    recommended?: number;
    /** Spelled as the azurerm provider spells it. */
    delegation?: string;
    nsg: string;
    routes: string;
    note: string;
    /** Addresses it takes for itself, on top of the five Azure keeps. */
    own?: number;
    /** Ranges the subnet must stay out of. */
    avoid?: string[];
    /** A virtual network takes one subnet of this kind. */
    single?: boolean;
    pages: Page[];
}

/** Azure keeps the first four addresses and the last one in every subnet. */
export const RESERVED = 5;
/** The smallest subnet Azure takes. */
export const SMALLEST = 29;
const LARGEST = 2;

const LEARN = 'https://learn.microsoft.com/en-us/azure/';
const page = (name: string, path: string): Page => ({ name, url: LEARN + path });
const NOT_STATED = 'Not stated';
const APP_INTEGRATION = 'Yes. It filters outbound traffic only';
const FUNCTIONS = page('Functions networking options', 'azure-functions/functions-networking-options#subnets');
const APP_GATEWAY = page('Application Gateway infrastructure', 'application-gateway/configuration-infrastructure#size-of-the-subnet');

/** Every value is read from the pages beside it. A rule that its page does not state is left out. */
export const SERVICES: Service[] = [
    {
        id: 'agw', label: 'Application Gateway v2', purpose: 'agw', recommended: 24,
        nsg: 'Yes. Allow GatewayManager in on ports 65200-65535',
        routes: 'Best without. A 0.0.0.0/0 route may only go to the internet',
        note: 'Holds v2 application gateways and nothing else. Each instance takes an address, up to 125 of them.',
        pages: [APP_GATEWAY],
    },
    {
        id: 'agw-private', label: 'Application Gateway v2, private deployment', purpose: 'agw', recommended: 24,
        delegation: 'Microsoft.Network/applicationGateways',
        nsg: 'Yes. Allow AzureLoadBalancer in', routes: 'Yes',
        note: 'Holds v2 application gateways and nothing else. The delegation has been required since 5 May 2025.',
        pages: [APP_GATEWAY, page('Private Application Gateway deployment', 'application-gateway/application-gateway-private-deployment#application-gateway-subnet')],
    },
    {
        id: 'bastion', label: 'Azure Bastion', name: 'AzureBastionSubnet', purpose: 'bastion', min: 26, recommended: 26,
        nsg: 'Yes, with every rule Bastion needs', routes: 'No',
        note: 'The Developer SKU needs no subnet.',
        pages: [
            page('Bastion subnet', 'bastion/configuration-settings#subnet'),
            page('Bastion and NSGs', 'bastion/bastion-nsg'),
            page('Bastion FAQ: routes', 'bastion/bastion-faq#udr'),
        ],
    },
    {
        id: 'gateway', label: 'VPN or ExpressRoute gateway', name: 'GatewaySubnet', purpose: 'gateway', min: 27, recommended: 27,
        nsg: 'No', routes: 'Yes, but none for 0.0.0.0/0. Leave BGP route propagation on',
        note: 'Use /26 for 16 ExpressRoute circuits, and allow more room when VPN and ExpressRoute share it. Only the Basic VPN SKU takes less than /27.',
        pages: [
            page('VPN gateway subnet', 'vpn-gateway/vpn-gateway-about-vpn-gateway-settings#gwsub'),
            page('ExpressRoute gateway subnet', 'expressroute/expressroute-about-virtual-network-gateways#gateway-subnet-size'),
        ],
    },
    {
        id: 'firewall', label: 'Azure Firewall', name: 'AzureFirewallSubnet', purpose: 'firewall', min: 26, recommended: 26,
        nsg: 'No', routes: 'Yes. Without a management NIC, 0.0.0.0/0 must go to the internet',
        note: 'A /26 is enough however far the firewall scales.',
        pages: [page('Azure Firewall FAQ', 'firewall/firewall-faq')],
    },
    {
        id: 'firewall-management', label: 'Azure Firewall management', name: 'AzureFirewallManagementSubnet', purpose: 'firewall-management', min: 26,
        nsg: NOT_STATED, routes: 'Best without. Azure adds its own, and only a default route to the internet is allowed',
        note: 'For a firewall with a management NIC, which the Basic SKU always has.',
        pages: [page('Azure Firewall management NIC', 'firewall/management-nic')],
    },
    {
        id: 'app-service', label: 'App Service integration', purpose: 'app', min: 28, recommended: 26,
        delegation: 'Microsoft.Web/serverFarms',
        nsg: APP_INTEGRATION, routes: 'Yes',
        note: 'Allow twice the instances you plan to run, because scaling and upgrades need the room. Several plans on one subnet need /26. The portal creates nothing smaller than /27.',
        pages: [page('App Service virtual network integration', 'app-service/overview-vnet-integration#subnet-requirements')],
    },
    {
        id: 'functions-flex', label: 'Functions, Flex Consumption', purpose: 'func', min: 27, recommended: 27,
        delegation: 'Microsoft.App/environments',
        nsg: APP_INTEGRATION, routes: 'Yes',
        note: 'Use /26 for several apps. It cannot be shared with a Container Apps environment.',
        pages: [FUNCTIONS],
    },
    {
        id: 'functions-premium-linux', label: 'Functions, Elastic Premium on Linux', purpose: 'func', min: 28, recommended: 26,
        delegation: 'Microsoft.Web/serverFarms',
        nsg: APP_INTEGRATION, routes: 'Yes',
        note: 'Allow twice the instances you plan to run, because scaling needs the room.',
        pages: [FUNCTIONS],
    },
    {
        id: 'functions-premium-windows', label: 'Functions, Elastic Premium on Windows', purpose: 'func', min: 28, recommended: 24,
        delegation: 'Microsoft.Web/serverFarms',
        nsg: APP_INTEGRATION, routes: 'Yes',
        note: 'Allow twice the instances you plan to run, because scaling needs the room.',
        pages: [FUNCTIONS],
    },
    {
        id: 'ase', label: 'App Service Environment v3', purpose: 'ase', min: 27, recommended: 24,
        delegation: 'Microsoft.Web/hostingEnvironments',
        nsg: 'Yes. Allow AzureLoadBalancer in on port 80', routes: 'Yes', own: 27,
        note: 'Takes 7 to 27 addresses for itself. Use /23 to scale near 200 instances.',
        pages: [page('App Service Environment networking', 'app-service/environment/networking#subnet-requirements')],
    },
    {
        id: 'container-apps', label: 'Container Apps, workload profiles', purpose: 'aca', min: 27,
        delegation: 'Microsoft.App/environments',
        nsg: 'Yes, with the rules Container Apps needs', routes: 'Yes', own: 12,
        avoid: ['172.30.0.0/16', '172.31.0.0/16', '192.0.2.0/24', '100.100.0.0/17', '100.100.128.0/19', '100.100.160.0/19', '100.100.192.0/19'],
        note: 'Takes up to 12 of the usable addresses for itself. Allow one for each dedicated node or 10 Consumption replicas, then double it, because a new revision runs beside the old one.',
        pages: [
            page('Container Apps virtual networks', 'container-apps/custom-virtual-networks#subnet'),
            page('Container Apps and NSGs', 'container-apps/firewall-integration'),
        ],
    },
    {
        id: 'aks', label: 'AKS nodes, Azure CNI Overlay', purpose: 'aks',
        nsg: NOT_STATED, routes: NOT_STATED,
        note: 'Count the nodes at full scale, the surge nodes of an upgrade and any internal load balancer addresses. Pods take none here. In a flat network they do, and need far more room.',
        pages: [page('AKS IP address planning', 'aks/concepts-network-ip-address-planning')],
    },
    {
        id: 'apim', label: 'API Management, Developer or Premium', purpose: 'apim', min: 29,
        nsg: 'Required', routes: NOT_STATED,
        note: 'Must not be delegated. A Premium unit takes two addresses and the Developer SKU takes one. Internal mode takes one more. For close to 31 units, use /26 or /25.',
        pages: [page('API Management injection', 'api-management/virtual-network-injection-resources')],
    },
    {
        id: 'apim-premium-v2', label: 'API Management, Premium v2 injection', purpose: 'apim', min: 27, recommended: 24,
        delegation: 'Microsoft.ApiManagement/service',
        nsg: 'Required', routes: NOT_STATED,
        note: 'Holds one API Management instance and nothing else.',
        pages: [page('API Management Premium v2 injection', 'api-management/inject-vnet-v2')],
    },
    {
        id: 'apim-standard-v2', label: 'API Management, Standard v2 integration', purpose: 'apim', min: 27, recommended: 24,
        delegation: 'Microsoft.Web/serverFarms',
        nsg: 'Required', routes: NOT_STATED,
        note: 'For outbound traffic. Holds one API Management instance and nothing else.',
        pages: [page('API Management v2 integration', 'api-management/integrate-vnet-outbound')],
    },
    {
        id: 'private-endpoints', label: 'Private endpoints', purpose: 'pe',
        nsg: 'Yes, with network policies on, as they are in the output', routes: 'Yes, with network policies on, as they are in the output',
        note: 'Cannot be delegated. Each endpoint takes at least one address.',
        pages: [
            page('Private endpoint properties', 'private-link/private-endpoint-overview#private-endpoint-properties'),
            page('Private endpoint network policies', 'private-link/disable-private-endpoint-network-policy'),
            page('Subnet delegation', 'virtual-network/subnet-delegation-overview'),
        ],
    },
    {
        id: 'postgresql', label: 'PostgreSQL flexible server', purpose: 'psql', min: 28,
        delegation: 'Microsoft.DBforPostgreSQL/flexibleServers',
        nsg: 'Yes. Allow port 5432 inside the subnet, and Storage out', routes: 'Yes, but do not send 0.0.0.0/0 to an appliance',
        note: 'A server with high availability takes four addresses.',
        pages: [page('PostgreSQL private access', 'postgresql/network/concepts-networking-private')],
    },
    {
        id: 'mysql', label: 'MySQL flexible server', purpose: 'mysql', min: 29,
        delegation: 'Microsoft.DBforMySQL/flexibleServers',
        nsg: 'Yes. Do not block AzurePlatformDNS', routes: NOT_STATED,
        note: 'Allow two addresses for each server, so that high availability can be turned on later.',
        pages: [page('MySQL private access', 'mysql/flexible-server/concepts-networking-vnet')],
    },
    {
        id: 'sql-mi', label: 'SQL Managed Instance', purpose: 'sqlmi', min: 27,
        delegation: 'Microsoft.Sql/managedInstances',
        nsg: 'Required', routes: 'Required',
        note: 'Allow 4 addresses for each General Purpose instance, 10 for each Business Critical one (12 when zone redundant) and 8 for each VM group.',
        pages: [
            page('SQL Managed Instance subnet size', 'azure-sql/managed-instance/vnet-subnet-determine-size?view=azuresql'),
            page('SQL Managed Instance network requirements', 'azure-sql/managed-instance/connectivity-architecture-overview?view=azuresql#network-requirements'),
        ],
    },
    {
        id: 'dns-resolver', label: 'DNS private resolver endpoint', purpose: 'dns', min: 28, max: 24, recommended: 28,
        delegation: 'Microsoft.Network/dnsResolvers',
        nsg: NOT_STATED, routes: NOT_STATED,
        note: 'Each inbound or outbound endpoint needs a subnet of its own.',
        pages: [page('DNS private resolver subnet restrictions', 'dns/dns-private-resolver-overview#subnet-restrictions')],
    },
    {
        id: 'netapp', label: 'Azure NetApp Files', purpose: 'anf', recommended: 26, single: true,
        delegation: 'Microsoft.Netapp/volumes',
        nsg: 'Yes, with Standard network features', routes: 'Yes, with Standard network features',
        note: 'Use /25 or larger for SAP.',
        pages: [
            page('NetApp Files network planning', 'azure-netapp-files/azure-netapp-files-network-topologies'),
            page('NetApp Files delegated subnet', 'azure-netapp-files/azure-netapp-files-delegate-subnet'),
        ],
    },
    {
        id: 'vm', label: 'Virtual machines', purpose: 'vm',
        nsg: 'Yes', routes: 'Yes',
        note: 'Each network interface takes an address. The output turns default outbound access off, so add a NAT gateway or another way out if they need the internet.',
        pages: [
            page('Virtual network subnets', 'virtual-network/virtual-network-manage-subnet'),
            page('Default outbound access', 'virtual-network/ip-services/default-outbound-access'),
        ],
    },
];

export const serviceById = (id: string) => SERVICES.find((s) => s.id === id) ?? SERVICES[SERVICES.length - 1];

// Addresses

export const sizeOf = (prefix: number) => 2 ** (32 - prefix);
export const endOf = (b: Block) => b.start + sizeOf(b.prefix) - 1;
export const toIp = (n: number) => [24, 16, 8, 0].map((bits) => Math.floor(n / 2 ** bits) % 256).join('.');
export const toCidr = (b: Block) => `${toIp(b.start)}/${b.prefix}`;
const overlap = (a: Block, b: Block) => a.start <= endOf(b) && b.start <= endOf(a);
const inside = (a: Block, b: Block) => a.start >= b.start && endOf(a) <= endOf(b);

/** One CIDR range, or what is wrong with it and what to do. */
export function parseCidr(text: string): Block | string {
    if (text.includes(':')) return `${text} is IPv6. Enter IPv4 ranges only.`;
    const [, address, length] = /^(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,2}))?$/.exec(text) ?? [];
    const octets = address?.split('.') ?? [];
    if (!address || octets.some((o) => Number(o) > 255 || (o.length > 1 && o.startsWith('0')))) {
        return `${text.length > 40 ? `${text.slice(0, 40)}...` : text} is not an IPv4 range. Enter one such as 10.20.0.0/22.`;
    }
    if (length === undefined) return `${text} has no size. Add one, such as ${text}/22.`;
    const prefix = Number(length);
    if (prefix > 32) return `${text} is not a range. The number after the slash goes up to 32.`;
    const start = octets.reduce((sum, o) => sum * 256 + Number(o), 0);
    const network = { start: start - (start % sizeOf(prefix)), prefix };
    if (network.start !== start) return `${text} does not start on a /${prefix} boundary. Use ${toCidr(network)}.`;
    return network;
}

const range = (text: string) => parseCidr(text) as Block;
/** The ranges a virtual network cannot have. */
const REFUSED = [
    ['224.0.0.0/4', 'multicast'], ['255.255.255.255/32', 'broadcast'], ['127.0.0.0/8', 'loopback'],
    ['169.254.0.0/16', 'link local'], ['168.63.129.16/32', 'Azure DNS'],
].map(([cidr, what]) => ({ block: range(cidr), what: `${cidr} (${what})` }));
/** RFC 1918, and the shared address space of RFC 6598. */
const PRIVATE = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10'].map(range);

/** The address space as typed: ranges with spaces, commas or lines between them, or a list copied from JSON or Terraform. */
export function readSpaces(text: string): { spaces: Block[]; errors: string[]; outside: Block[] } {
    const spaces: Block[] = [];
    const errors: string[] = [];
    for (const part of text.split(/[\s,;"'[\]]+/).filter(Boolean)) {
        const block = parseCidr(part);
        if (typeof block === 'string') { errors.push(block); continue; }
        const refused = REFUSED.find((r) => overlap(r.block, block));
        const other = spaces.find((s) => overlap(s, block));
        if (refused) errors.push(`${part} holds ${refused.what}, which Azure does not allow. Use another range.`);
        else if (block.prefix > SMALLEST) errors.push(`${part} is too small for a subnet. The smallest is /${SMALLEST}.`);
        else if (other) errors.push(`${part} overlaps ${toCidr(other)}. Remove one of them.`);
        else spaces.push(block);
    }
    if (!spaces.length && !errors.length) errors.push('Enter a range such as 10.20.0.0/22.');
    return { spaces, errors, outside: spaces.filter((s) => !PRIVATE.some((p) => inside(s, p))) };
}

// Rows

export interface Row { service: string; size: string; purpose: string }
export const writeRow = (r: Row) => [r.service, r.size.replaceAll('|', ''), r.purpose].join('|');
export function readRow(text: string): Row {
    const [service = '', size = '', ...purpose] = text.split('|');
    return { service: serviceById(service).id, size, purpose: purpose.join('|') };
}

/** What a new row starts with: the recommended size, or the smallest, or nothing when the page gives neither. */
export function newRow(service: Service, taken: string[]): Row {
    const prefix = service.recommended ?? service.min;
    let purpose = service.purpose;
    for (let n = 2; taken.includes(purpose); n++) purpose = `${service.purpose}-${n}`;
    return { service: service.id, size: prefix ? `/${prefix}` : '', purpose };
}

/** A size such as /26, or a number of addresses such as 40, as a prefix. A string says what is wrong. */
export function sizeFor(text: string, service: Service): number | string {
    const typed = text.trim();
    const limit = service.min ?? SMALLEST;
    let prefix: number;
    if (/^\/\d{1,2}$/.test(typed)) {
        prefix = Number(typed.slice(1));
        if (prefix > limit) return `/${prefix} is too small. The smallest is /${limit}.`;
    } else if (/^\d[\d,]*$/.test(typed)) {
        const wanted = Number(typed.replaceAll(',', ''));
        if (!wanted) return 'Enter at least one address.';
        prefix = limit;
        while (prefix >= 0 && sizeOf(prefix) < wanted + RESERVED + (service.own ?? 0)) prefix--;
    } else {
        return 'Enter a size such as /26, or a number of addresses such as 40.';
    }
    const largest = service.max ?? LARGEST;
    return prefix < largest ? `Too large. The largest is /${largest}.` : prefix;
}

// From components/azure-naming-data.ts, which is too large to send with this page. A test compares them.
export const VNET_CONSTRUCT = 'vnet-${infix}-${outfix}-${suffix}-${numbering}';
export const GROUP_CONSTRUCT = 'rg-${infix}-${outfix}-${suffix}-${numbering}';
export const INFIX = { pattern: '[a-z]{2,4}' };
export const ENVIRONMENTS = ['poc', 'mvp', 'dev', 'tst', 'stg', 'uat', 'ppd', 'prd'];
export const REGIONS = [
    { code: 'uks', name: 'UK South', location: 'uksouth' },
    { code: 'ukw', name: 'UK West', location: 'ukwest' },
    { code: 'euw', name: 'West Europe', location: 'westeurope' },
    { code: 'eun', name: 'North Europe', location: 'northeurope' },
    { code: 'eus', name: 'East US', location: 'eastus' },
    { code: 'eus2', name: 'East US 2', location: 'eastus2' },
    { code: 'wus', name: 'West US', location: 'westus' },
    { code: 'wus2', name: 'West US 2', location: 'westus2' },
    { code: 'seau', name: 'Southeast Asia', location: 'southeastasia' },
    { code: 'aus', name: 'Australia East', location: 'australiaeast' },
];
/** The subnet name of the naming convention: snet-${subnet_purpose}-${vnet_name}. */
export const subnetName = (service: Service, purpose: string, vnet: string) => service.name ?? `snet-${purpose}-${vnet}`;

// A small workload network, made up.
export const EXAMPLE_SPACE = '10.20.0.0/22';
export const EXAMPLE_ROWS = ['agw|/24|agw', 'bastion|/26|bastion', 'functions-flex|/27|func', 'private-endpoints|10|pe'];

// The plan

/** Takes the smallest free block that fits, so the large ones stay whole. Splits it and returns the first part. */
function take(free: Block[], prefix: number): Block | undefined {
    const fits = free.filter((b) => b.prefix <= prefix).sort((a, b) => b.prefix - a.prefix || a.start - b.start)[0];
    if (!fits) return undefined;
    free.splice(free.indexOf(fits), 1);
    for (let p = fits.prefix + 1; p <= prefix; p++) free.push({ start: fits.start + sizeOf(p), prefix: p });
    return { start: fits.start, prefix };
}

/** Puts blocks of these sizes in the spaces, largest first. Undefined where one has no room. */
export function place(spaces: Block[], prefixes: number[]): { placed: (Block | undefined)[]; free: Block[] } {
    const free = [...spaces];
    const placed: (Block | undefined)[] = prefixes.map(() => undefined);
    const order = prefixes.map((_, i) => i).sort((a, b) => prefixes[a] - prefixes[b] || a - b);
    for (const i of order) placed[i] = take(free, prefixes[i]);
    return { placed, free: free.sort((a, b) => a.start - b.start) };
}

export interface FreeRange { start: number; end: number; largest: Block }

/** Free blocks that touch, as one range each. A range does not run from one address space into the next. */
function join(free: Block[], spaces: Block[]): FreeRange[] {
    const ranges: FreeRange[] = [];
    for (const block of free) {
        const last = ranges.at(-1);
        if (last && last.end + 1 === block.start && !spaces.some((s) => s.start === block.start)) {
            last.end = endOf(block);
            if (block.prefix < last.largest.prefix) last.largest = block;
        } else ranges.push({ start: block.start, end: endOf(block), largest: block });
    }
    return ranges;
}

export interface Subnet { service: Service; purpose: string; name: string; prefix: number; block?: Block; usable: number }
export interface RowError { size?: string; purpose?: string }
export interface Finding { kind: 'bad' | 'warn' | 'info'; title: string; text: string }
export interface Plan {
    /** By address. One with no room has no block. */
    subnets: Subnet[];
    free: FreeRange[];
    total: number;
    used: number;
    findings: Finding[];
    /** By row. An empty object is a row with nothing wrong. */
    errors: RowError[];
    /** Nothing is wrong, so the Terraform can be copied. */
    ready: boolean;
}

const PURPOSE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const count = (n: number) => n.toLocaleString('en-GB');
const names = (subnets: Subnet[]) => subnets.map((s) => `${s.name} (/${s.prefix})`).join(', ');

export function plan(spaces: Block[], rows: Row[], vnet: string): Plan {
    const errors: RowError[] = [];
    const wanted: Subnet[] = [];
    const seen = new Set<string>();
    rows.forEach((row) => {
        const service = serviceById(row.service);
        const name = subnetName(service, row.purpose, vnet);
        const error: RowError = {};
        const prefix = sizeFor(row.size, service);
        if (typeof prefix === 'string') error.size = prefix;
        if (!service.name && !PURPOSE.test(row.purpose)) error.purpose = 'Use lower-case letters, digits and hyphens, such as app or app-api.';
        else if (name.length > 80) error.purpose = `The subnet name has ${name.length} characters and the limit is 80. Shorten this.`;
        else if (seen.has(name)) error.purpose = service.name ? `A virtual network has one ${name}. Remove this row.` : 'Another subnet has this name. Change one of them.';
        seen.add(name);
        errors.push(error);
        if (typeof prefix === 'number') wanted.push({ service, purpose: row.purpose, name, prefix, usable: sizeOf(prefix) - RESERVED });
    });

    const { placed, free } = place(spaces, wanted.map((s) => s.prefix));
    const subnets = wanted.map((s, i) => ({ ...s, block: placed[i] }));
    const findings: Finding[] = [];

    const homeless = subnets.filter((s) => !s.block);
    if (homeless.length) {
        const missing = homeless.reduce((sum, s) => sum + sizeOf(s.prefix), 0);
        let prefix = 32;
        while (sizeOf(prefix) < missing) prefix--;
        findings.push({
            kind: 'bad',
            title: `The address space is ${count(missing)} addresses short`,
            text: `No room for ${names(homeless)}. Add a range of /${prefix} or larger to the address space, or make a subnet smaller.`,
        });
    }
    for (const s of subnets) {
        const clash = s.block && s.service.avoid?.find((cidr) => overlap(range(cidr), s.block as Block));
        if (clash) findings.push({ kind: 'bad', title: `${s.name} is in a range its service cannot use`, text: `${toCidr(s.block as Block)} is in ${clash}, which is reserved for Container Apps itself. Use another address space.` });
    }
    for (const service of SERVICES.filter((x) => x.single)) {
        if (subnets.filter((s) => s.service === service).length > 1) findings.push({ kind: 'bad', title: `A virtual network takes one subnet for ${service.label}`, text: 'Remove the others, or put them in another virtual network.' });
    }
    const small = subnets.filter((s) => s.service.recommended !== undefined && s.prefix > s.service.recommended);
    if (small.length) {
        findings.push({
            kind: 'warn',
            title: small.length === 1 ? `${small[0].name} is smaller than recommended` : `${small.length} subnets are smaller than recommended`,
            text: `${small.map((s) => `${s.service.label}: /${s.prefix} here, /${s.service.recommended} recommended.`).join(' ')} It cannot be made larger while something runs in it.`,
        });
    }
    for (const routes of [false, true]) {
        const required = subnets.filter((s) => s.service.nsg === 'Required' && (s.service.routes === 'Required') === routes);
        if (!required.length) continue;
        findings.push({
            kind: 'info',
            title: `${required.map((s) => s.name).join(', ')} must have a network security group${routes ? ' and a route table' : ''}`,
            text: `The Terraform does not create ${routes ? 'them. Pass their ids' : 'it. Pass its id'} to the module in nsg_associations${routes ? ' and route_table_associations' : ''}.`,
        });
    }

    const order = (s: Subnet) => s.block?.start ?? Infinity;
    return {
        subnets: subnets.sort((a, b) => (order(a) === order(b) ? 0 : order(a) - order(b))),
        free: join(free, spaces),
        total: spaces.reduce((sum, s) => sum + sizeOf(s.prefix), 0),
        used: subnets.reduce((sum, s) => sum + (s.block ? sizeOf(s.prefix) : 0), 0),
        findings,
        errors,
        ready: spaces.length > 0 && subnets.length > 0 && !findings.some((f) => f.kind === 'bad') && errors.every((e) => !e.size && !e.purpose),
    };
}

// Output

export interface Network { vnet: string; resourceGroup: string; location: string; spaces: Block[] }

const list = (items: string[]) => `[${items.map((i) => `"${i}"`).join(', ')}]`;
const cidrs = (blocks: Block[]) => list(blocks.map(toCidr));
/** The subnet's name, taking the virtual network's part of it from Terraform. */
const nameIn = (s: Subnet) => s.service.name ?? `snet-${s.purpose}-${'${local.vnet_name}'}`;

export function terraform(net: Network, subnets: Subnet[]): string {
    const entries = subnets.map((s) => [
        `    "${nameIn(s)}" = {`,
        `      address_prefixes = ${cidrs([s.block as Block])}`,
        ...(s.service.delegation ? [`      delegations      = ${list([s.service.delegation])}`] : []),
        '    }',
    ].join('\n'));
    return `locals {
  location  = "${net.location}"
  rg_name   = "${net.resourceGroup}"
  vnet_name = "${net.vnet}"
}

module "network" {
  source  = "libre-devops/network/azurerm"
  version = "~> 5.0"

  resource_group_id = module.rg.ids[local.rg_name]
  location          = local.location
  tags              = module.tags.tags

  vnet_name     = local.vnet_name
  address_space = ${cidrs(net.spaces)}

  subnets = {
${entries.join('\n')}
  }
}
`;
}

export const freeText = (f: FreeRange) => (f.end - f.start + 1 === sizeOf(f.largest.prefix)
    ? toCidr(f.largest) : `${toIp(f.start)} to ${toIp(f.end)}, largest block ${toCidr(f.largest)}`);

/** Subnets and free ranges together, in address order. */
export function inOrder(p: Plan): ({ subnet: Subnet; free?: undefined } | { free: FreeRange; subnet?: undefined })[] {
    const at = (r: { subnet?: Subnet; free?: FreeRange }) => r.free?.start ?? r.subnet?.block?.start ?? Infinity;
    return [...p.subnets.map((subnet) => ({ subnet })), ...p.free.map((free) => ({ free }))].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
}

export function markdown(net: Network, p: Plan): string {
    const rows = inOrder(p).map(({ subnet: s, free }) => (free
        ? ['Free', `${count(free.end - free.start + 1)} addresses`, freeText(free), '', '']
        : [`\`${s.name}\``, s.service.label, `\`${toCidr(s.block as Block)}\``, count(s.usable), s.service.delegation ? `\`${s.service.delegation}\`` : 'None']));
    return `**\`${net.vnet}\`**: ${net.spaces.map((s) => `\`${toCidr(s)}\``).join(', ')}. ${count(p.used)} of ${count(p.total)} addresses are planned.

| Subnet | For | Range | Usable addresses | Delegation |
|:--|:--|:--|--:|:--|
${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}
`;
}
