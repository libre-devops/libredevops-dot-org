// What the module catalogue works out from lib/generated/terraform-modules.json.

export interface TerraformModule {
    name: string;
    provider: string;
    repo: string;
    repoUrl: string;
    description: string;
    archived: boolean;
    pushedAt: string | null;
    version?: string;
    publishedAt?: string;
    downloads?: number;
    registryUrl?: string;
    source?: string;
}

// First match wins, so the more specific families come first.
const CATEGORY_RULES: [string, RegExp][] = [
    ['Security', /^(sentinel|defender|xdr-|security-copilot|alerts-and-incidents|key-?vault|role-assignment|custom-roles|user-assigned-managed-identity|vm-entra-login)/],
    ['Monitoring', /^(log-analytics|application-insights|monitor-|diagnostic-settings|data-collection|summary-rules|portal-dashboards)/],
    ['Containers', /(^aks$|container)/],
    ['Networking', /(network|vnet|subnet|nsg|^lb$|-lb$|nat-gateway|public-ip|route-table|private-dns|dns-private|private-endpoint|private-link|front-door|agfw|bastion)/],
    ['Compute', /(vm|scale-set|availability-set|image|compute-gallery|ssh-key|os-sku|avd|automanage|machine-configuration|powershell-dsc|^arc-)/],
    ['App platform', /(app-service|service-plan|function-app|web-app|api-management|app-configuration|logic-app)/],
    ['Integration', /(event-?hub|event-?grid|service-bus|api-connection)/],
    ['Data & AI', /(cosmosdb|mssql|redis|databricks|search-service|ai-foundry|cognitive|machine-learning|storage-account)/],
    ['Governance', /^(rg|tags|caf|cost-management|shared-vars|policy|custom-policies|automation-account)$/],
];

export const CATEGORIES = [...CATEGORY_RULES.map(([c]) => c), 'Identity', 'DevOps', 'Other'];

export function categoryOf({ name, provider }: Pick<TerraformModule, 'name' | 'provider'>): string {
    if (provider === 'azuread' || name.startsWith('entra-')) return 'Identity';
    if (provider === 'azuredevops' || name === 'managed-devops-pool' || name === 'dev-center') return 'DevOps';
    return CATEGORY_RULES.find(([, re]) => re.test(name))?.[0] ?? 'Other';
}

/** Providers present in the list, the one with the most modules first. */
export function providersOf(modules: Pick<TerraformModule, 'provider'>[]): string[] {
    const counts = new Map<string, number>();
    for (const { provider } of modules) counts.set(provider, (counts.get(provider) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([p]) => p);
}

/** Anchor of a module's card. The azurerm ones keep the anchor they had when the list was azurerm only. */
export const moduleId = ({ name, provider }: Pick<TerraformModule, 'name' | 'provider'>) =>
    provider === 'azurerm' ? `module-${name}` : `module-${provider}-${name}`;

/**
 * What the filter looks in. The name goes in without its hyphens too, so that "eventhub" and "event hub"
 * both find event-hubs, and a repository name or a source copied out of somebody's code finds its module.
 */
export const moduleText = (m: Pick<TerraformModule, 'name' | 'provider' | 'repo' | 'source' | 'description'>) =>
    [m.name, m.name.replace(/-/g, ''), m.provider, m.repo, m.source ?? '', m.description].join(' ');

/** `~> X.Y.0`, the Libre DevOps Terraform standard's constraint for workspace configs. */
export function moduleBlock(m: Pick<TerraformModule, 'name' | 'version' | 'source'>): string {
    const [major, minor] = (m.version ?? '0.0.0').split('.');
    return [
        `module "${m.name.replace(/-/g, '_')}" {`,
        `  source  = "${m.source}"`,
        `  version = "~> ${major}.${minor}.0"`,
        `}`,
    ].join('\n');
}
