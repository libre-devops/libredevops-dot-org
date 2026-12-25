// Every tool on the site. The index, the home page, the page shell and the AI exports read this list.
export const TOOL_GROUPS = ['Azure', 'Terraform', 'Sentinel', 'Defender XDR', 'Microsoft Graph'] as const;
export type ToolGroup = (typeof TOOL_GROUPS)[number];

export interface ToolSource {
    name: string;
    url: string;
    /** The licence of anything copied from it. Leave it out for a page that was only read. */
    licence?: string;
}

export interface Tool {
    /** File name in content/docs/tools/, and the last part of the address. */
    slug: string;
    title: string;
    /** One sentence: what goes in and what comes out. */
    purpose: string;
    group: ToolGroup;
    /** The words an engineer would type to find it. Printed on the page, so site search finds them. */
    keywords: string[];
    /** 'entries' when the reader types or pastes something of their own. */
    takes: 'choices' | 'entries';
    /** Where its rules and data come from, and the day they were last checked (YYYY-MM-DD). */
    sources?: ToolSource[];
    checked?: string;
    badge?: 'New' | 'Updated';
    /** Address, when the page is not under /docs/tools/. */
    href?: string;
}

export const TOOLS: Tool[] = [
    {
        slug: 'azure-names',
        title: 'Azure name generator',
        purpose: 'Build a resource name from the naming convention, and check its length and characters.',
        group: 'Azure',
        keywords: ['name generator', 'resource abbreviations'],
        takes: 'choices',
        href: '/docs/documents/azure-naming-convention/#name-generator',
    },
    {
        slug: 'terraform-modules',
        title: 'Terraform modules',
        purpose: 'Find a Libre DevOps module and copy a module block pinned to its latest version.',
        group: 'Terraform',
        keywords: ['module catalogue', 'registry'],
        takes: 'choices',
        href: '/docs/terraform-modules/',
    },
    {
        slug: 'plan-review',
        title: 'Plan review',
        purpose: 'Drop a Terraform plan as JSON and see what the apply destroys or replaces and why, with a summary for the pull request.',
        group: 'Terraform',
        keywords: ['terraform show -json', 'tfplan', 'plan.json', 'forces replacement', 'must be replaced', 'plan summary'],
        takes: 'entries',
        badge: 'New',
        checked: '2026-12-25',
        sources: [
            { name: 'JSON output format', url: 'https://developer.hashicorp.com/terraform/internals/json-format' },
            { name: 'terraform show', url: 'https://developer.hashicorp.com/terraform/cli/commands/show' },
            { name: 'The plan format in Terraform 1.17.3', url: 'https://github.com/hashicorp/terraform/blob/v1.17.3/internal/command/jsonplan/plan.go' },
        ],
    },
    {
        slug: 'isoc-cost-estimator',
        title: 'ISOC cost estimator',
        purpose: 'Paste a month of Usage data and compare the Sentinel bill today with the same data under ISOC.',
        group: 'Sentinel',
        keywords: ['Sentinel pricing', 'commitment tier'],
        takes: 'entries',
        href: '/docs/documents/isoc-cost-estimator/',
    },
    {
        slug: 'security-tables',
        title: 'Defender XDR and Sentinel tables',
        purpose: 'Look up a security table: what it holds, what fills it, the licence behind it and what Sentinel charges for it.',
        group: 'Defender XDR',
        keywords: ['advanced hunting schema', 'custom tables'],
        takes: 'choices',
        href: '/docs/documents/defender-xdr-sentinel-tables/',
    },
    {
        slug: 'rule-schedule-check',
        title: 'Sentinel rule schedule check',
        purpose: 'Find out if a Microsoft Sentinel analytics rule misses events that arrive late, and get the settings that fix it.',
        group: 'Sentinel',
        keywords: ['query_frequency', 'query_period', 'ingestion delay', 'ingestion_time', 'lookback period', 'scheduled analytics rule', 'near-real-time (NRT) rule'],
        takes: 'entries',
        badge: 'New',
        checked: '2026-12-25',
        sources: [
            { name: 'Scheduled analytics rules: scheduling and suppression', url: 'https://learn.microsoft.com/en-us/azure/sentinel/scheduled-rules-overview#query-scheduling' },
            { name: 'Handle ingestion delay', url: 'https://learn.microsoft.com/en-us/azure/sentinel/ingestion-delay' },
            { name: 'Near-real-time analytics rules', url: 'https://learn.microsoft.com/en-us/azure/sentinel/near-real-time-rules' },
            { name: 'Sentinel service limits', url: 'https://learn.microsoft.com/en-us/azure/sentinel/sentinel-service-limits#analytics-rule-limits' },
            { name: 'Log ingestion time in Azure Monitor', url: 'https://learn.microsoft.com/en-us/azure/azure-monitor/logs/data-ingestion-time#check-ingestion-time' },
            { name: 'Azure-Sentinel rule validator: long lookbacks', url: 'https://github.com/Azure/Azure-Sentinel/blob/master/.script/tests/detectionTemplateSchemaValidation/Models/ModelValidationAttributes/FrequencyLimitationForLongPeriodQuery.cs' },
        ],
    },
    {
        slug: 'federated-credential-builder',
        title: 'Federated credential builder',
        purpose: 'Paste a failed OIDC login or describe the pipeline, and copy the federated credential that matches it.',
        group: 'Azure',
        keywords: ['workload identity federation', 'federated identity credential', 'GitHub Actions OIDC', 'immutable subject', 'AADSTS70021', 'AADSTS700211', 'AADSTS700212', 'AADSTS700213', 'AADSTS7002138', 'no matching federated identity record found'],
        takes: 'entries',
        checked: '2026-12-25',
        badge: 'New',
        sources: [
            { name: 'GitHub: OpenID Connect reference', url: 'https://docs.github.com/en/actions/reference/security/oidc' },
            { name: 'GitHub: REST API for the OIDC subject', url: 'https://docs.github.com/en/rest/actions/oidc' },
            { name: 'GitLab: Connect to cloud services', url: 'https://docs.gitlab.com/ci/cloud_services/' },
            { name: 'GitLab: OpenID Connect in Azure', url: 'https://docs.gitlab.com/ci/cloud_services/azure/' },
            { name: 'Azure DevOps: workload identity service connections', url: 'https://learn.microsoft.com/en-us/azure/devops/pipelines/release/configure-workload-identity' },
            { name: 'Azure DevOps: troubleshoot a workload identity service connection', url: 'https://learn.microsoft.com/en-us/azure/devops/pipelines/release/troubleshoot-workload-identity' },
            { name: 'Microsoft Entra: federated credential considerations', url: 'https://learn.microsoft.com/en-us/entra/workload-id/workload-identity-federation-considerations' },
            { name: 'Microsoft Entra: move GitHub credentials to immutable subjects', url: 'https://learn.microsoft.com/en-us/entra/workload-id/workload-identities-github-immutable-subjects' },
            { name: 'azure/login: OIDC errors', url: 'https://github.com/Azure/login#oidc-login-fails-with-aadsts700213--aadsts7002138-no-matching-federated-identity-record' },
            { name: 'libre-devops/user-assigned-managed-identity/azurerm', url: 'https://registry.terraform.io/modules/libre-devops/user-assigned-managed-identity/azurerm/latest' },
            { name: 'libre-devops/service-principal/azuread', url: 'https://registry.terraform.io/modules/libre-devops/service-principal/azuread/latest' },
        ],
    },
    {
        slug: 'indicator-pivot',
        title: 'Indicator pivot',
        purpose: 'Paste indicators from an email or a report, defanged or not, and get one advanced hunting query that says where each was seen.',
        group: 'Defender XDR',
        keywords: ['IOC', 'indicators of compromise', 'defang', 'refang', 'IOC to KQL', 'threat hunting'],
        takes: 'entries',
        badge: 'New',
        sources: [
            { name: 'Advanced hunting schema tables', url: 'https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-schema-tables' },
            { name: 'Advanced hunting quotas', url: 'https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-overview#quotas-and-usage-parameters' },
            { name: 'KQL string operators', url: 'https://learn.microsoft.com/en-us/kusto/query/datatypes-string-operators' },
            { name: 'KQL union operator', url: 'https://learn.microsoft.com/en-us/kusto/query/union-operator' },
        ],
        checked: '2026-12-25',
    },
    {
        slug: 'module-call-check',
        title: 'Module call check',
        purpose: 'Paste Terraform that calls Libre DevOps modules and see each argument Terraform will ignore or refuse.',
        group: 'Terraform',
        keywords: ['module inputs', 'unsupported argument', 'missing required argument', 'misspelt attribute', 'terraform validate'],
        takes: 'entries',
        sources: [
            { name: 'Libre DevOps module repositories', url: 'https://github.com/libre-devops', licence: 'MIT' },
            { name: 'Libre DevOps modules on the Terraform Registry', url: 'https://registry.terraform.io/namespaces/libre-devops' },
            { name: 'Terraform type constraints', url: 'https://developer.hashicorp.com/terraform/language/expressions/type-constraints' },
            { name: 'Terraform version constraints', url: 'https://developer.hashicorp.com/terraform/language/expressions/version-constraints' },
            { name: 'Terraform module block', url: 'https://developer.hashicorp.com/terraform/language/block/module' },
        ],
        checked: '2026-12-25',
        badge: 'New',
    },
    {
        slug: 'role-finder',
        title: 'Role finder',
        purpose: 'Paste an AuthorizationFailed error or a list of Azure operations, and get the built-in roles that grant them and the role assignment as Terraform or Azure CLI.',
        group: 'Azure',
        keywords: ['AuthorizationFailed', 'does not have authorization to perform action', 'ForbiddenByRbac', 'LinkedAuthorizationFailed', 'Azure RBAC', 'built-in roles', 'custom role'],
        takes: 'entries',
        badge: 'New',
        checked: '2026-12-25',
        sources: [
            { name: 'IAM Dataset: every built-in role and operation, as Azure returns them', url: 'https://github.com/iann0036/iam-dataset', licence: 'MIT, Copyright (c) 2021 Ian Mckay' },
            { name: 'Azure built-in roles, for the categories', url: 'https://learn.microsoft.com/en-us/azure/role-based-access-control/built-in-roles', licence: 'CC BY 4.0' },
            { name: 'Azure role definitions', url: 'https://learn.microsoft.com/en-us/azure/role-based-access-control/role-definitions' },
            { name: 'Azure custom roles', url: 'https://learn.microsoft.com/en-us/azure/role-based-access-control/custom-roles' },
            { name: 'Troubleshoot Azure RBAC', url: 'https://learn.microsoft.com/en-us/azure/role-based-access-control/troubleshooting' },
            { name: 'terraform-azurerm-role-assignment', url: 'https://registry.terraform.io/modules/libre-devops/role-assignment/azurerm/latest' },
        ],
    },
    {
        slug: 'workload-namer',
        title: 'Workload namer',
        purpose: 'Name every Azure resource in a workload at once, and copy the names as Terraform locals.',
        group: 'Azure',
        keywords: ['Azure naming convention', 'resource names in bulk', 'Terraform locals', 'private endpoint name', 'subnet name', 'storage account name length'],
        takes: 'entries',
        sources: [
            { name: 'Libre DevOps Azure naming convention', url: 'https://libredevops.org/docs/documents/azure-naming-convention/' },
            { name: 'Naming rules for Azure resources', url: 'https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/resource-name-rules', licence: 'CC BY 4.0' },
            { name: 'Terraform local values', url: 'https://developer.hashicorp.com/terraform/language/values/locals' },
            { name: 'Terraform workspaces', url: 'https://developer.hashicorp.com/terraform/language/state/workspaces' },
        ],
        checked: '2026-12-25',
        badge: 'New',
    },
    {
        slug: 'graph-permission-finder',
        title: 'Graph permission finder',
        purpose: 'Say what you want to do with Microsoft Graph, or paste a script, and get the least privileged permissions and the Terraform that grants them.',
        group: 'Microsoft Graph',
        keywords: ['Graph API permissions', 'managed identity app role', 'azuread_app_role_assignment', 'Authorization_RequestDenied', 'Insufficient privileges to complete the operation', 'admin consent'],
        takes: 'entries',
        badge: 'New',
        checked: '2026-12-25',
        sources: [
            { name: 'Microsoft Graph permission data', url: 'https://github.com/microsoftgraph/microsoft-graph-devx-content/blob/master/permissions/new/permissions.json', licence: 'MIT' },
            { name: 'Microsoft Graph PowerShell command metadata', url: 'https://github.com/microsoftgraph/msgraph-sdk-powershell/blob/main/src/Authentication/Authentication/custom/common/MgCommandMetadata.json', licence: 'MIT' },
            { name: 'Graph permissions overview', url: 'https://learn.microsoft.com/en-us/graph/permissions-overview' },
            { name: 'Graph permissions reference', url: 'https://learn.microsoft.com/en-us/graph/permissions-reference', licence: 'CC BY 4.0' },
            { name: 'Selected permissions in SharePoint and OneDrive', url: 'https://learn.microsoft.com/en-us/graph/permissions-selected-overview' },
            { name: 'RBAC for Applications in Exchange Online', url: 'https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac' },
            { name: 'Resource-specific consent for Teams apps', url: 'https://learn.microsoft.com/en-us/microsoftteams/platform/graph-api/rsc/resource-specific-consent' },
            { name: 'libre-devops/role-assignment/azuread', url: 'https://registry.terraform.io/modules/libre-devops/role-assignment/azuread/latest' },
            { name: 'libre-devops/service-principal/azuread', url: 'https://registry.terraform.io/modules/libre-devops/service-principal/azuread/latest' },
        ],
    },
    {
        slug: 'watchlist-builder',
        title: 'Watchlist builder',
        purpose: 'Paste a CSV and get a clean Microsoft Sentinel watchlist, the KQL that uses it and the Terraform that creates it.',
        group: 'Sentinel',
        keywords: ['_GetWatchlist', 'SearchKey', 'watchlist alias', 'CSV to watchlist', 'ipv4_lookup', 'azurerm_sentinel_watchlist', 'allowlist', 'VIP users'],
        takes: 'entries',
        badge: 'New',
        checked: '2026-12-25',
        sources: [
            { name: 'Watchlists: limits and naming', url: 'https://learn.microsoft.com/en-us/azure/sentinel/watchlists#watchlist-limitations' },
            { name: 'Sentinel service limits: watchlists', url: 'https://learn.microsoft.com/en-us/azure/sentinel/sentinel-service-limits#watchlist-limits' },
            { name: 'Create watchlists', url: 'https://learn.microsoft.com/en-us/azure/sentinel/watchlists-create' },
            { name: 'Queries and rules with watchlists', url: 'https://learn.microsoft.com/en-us/azure/sentinel/watchlists-queries' },
            { name: 'Manage watchlists: bulk update', url: 'https://learn.microsoft.com/en-us/azure/sentinel/watchlists-manage#bulk-update-a-watchlist' },
            { name: 'KQL entity names', url: 'https://learn.microsoft.com/en-us/kusto/query/schema-entities/entity-names' },
            { name: 'KQL ipv4_is_in_any_range()', url: 'https://learn.microsoft.com/en-us/kusto/query/ipv4-is-in-any-range-function' },
            { name: 'KQL ipv4_lookup plugin', url: 'https://learn.microsoft.com/en-us/kusto/query/ipv4-lookup-plugin' },
            { name: 'Libre DevOps Sentinel watchlist module', url: 'https://registry.terraform.io/modules/libre-devops/sentinel-watchlist/azapi/5.1.0' },
        ],
    },
    {
        slug: 'subnet-planner',
        title: 'Subnet planner',
        purpose: 'List what goes in a virtual network and get a subnet for each, with the size, name and delegation Azure needs, as Terraform.',
        group: 'Azure',
        keywords: ['subnet calculator', 'CIDR calculator', 'VNet', 'AzureBastionSubnet size', 'GatewaySubnet size', 'subnet delegation', 'azurerm_subnet', 'usable IP addresses'],
        takes: 'entries',
        badge: 'New',
        checked: '2026-12-25',
        sources: [
            { name: 'Virtual network FAQ: address ranges and subnet sizes', url: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq#configuration' },
            { name: 'Virtual network subnets: settings you can change', url: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-network-manage-subnet#change-subnet-settings' },
            { name: 'azurerm_subnet', url: 'https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/subnet' },
            { name: 'Libre DevOps network module', url: 'https://registry.terraform.io/modules/libre-devops/network/azurerm/latest' },
        ],
    },
    {
        slug: 'query-check',
        title: 'Query check',
        purpose: 'Paste a KQL query to find the tables, columns and ActionType values that Defender XDR or Sentinel does not list, and what they were renamed to.',
        group: 'Defender XDR',
        keywords: ['KQL validator', 'advanced hunting schema check', 'failed to resolve column', 'KQL linter'],
        takes: 'entries',
        badge: 'New',
        checked: '2026-12-25',
        sources: [
            { name: 'Advanced hunting schema', url: 'https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-schema-tables' },
            { name: 'Naming changes in the advanced hunting schema', url: 'https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-schema-changes' },
            { name: 'Azure Monitor table reference', url: 'https://learn.microsoft.com/en-us/azure/azure-monitor/reference/tables-category' },
            { name: 'Attack surface reduction rules reference', url: 'https://learn.microsoft.com/en-us/defender-endpoint/attack-surface-reduction-rules-reference' },
            { name: 'Azure-Sentinel', url: 'https://github.com/Azure/Azure-Sentinel', licence: 'MIT' },
            { name: 'xdr-detections', url: 'https://github.com/libre-devops/xdr-detections', licence: 'MIT' },
            { name: '@kusto/language-service-next', url: 'https://www.npmjs.com/package/@kusto/language-service-next', licence: 'MIT' },
        ],
    },
    {
        slug: 'portal-move-check',
        title: 'Defender portal move check',
        purpose: 'Paste your exported Microsoft Sentinel rules and see which ones behave differently in the Defender portal, with a list for the change request.',
        group: 'Sentinel',
        keywords: ['Sentinel in the Defender portal', 'Azure portal retirement', '31 March 2027', 'onboard Sentinel to Defender', 'incident provider condition', 'Fusion rule disabled', 'automation rule export'],
        takes: 'entries',
        badge: 'New',
        checked: '2026-12-25',
        sources: [
            { name: 'Transition to the Defender portal', url: 'https://learn.microsoft.com/en-us/azure/sentinel/move-to-defender' },
            { name: 'Microsoft Sentinel in the Defender portal', url: 'https://learn.microsoft.com/en-us/azure/sentinel/microsoft-sentinel-defender-portal' },
            { name: 'Alert schema differences between connectors', url: 'https://learn.microsoft.com/en-us/azure/sentinel/security-alert-schema-differences' },
            { name: 'Multiple workspaces in the Defender portal', url: 'https://learn.microsoft.com/en-us/azure/sentinel/workspaces-defender-portal' },
            { name: 'Defender XDR integration with Microsoft Sentinel', url: 'https://learn.microsoft.com/en-us/azure/sentinel/microsoft-365-defender-sentinel-integration' },
            { name: 'Automation rules: triggers and conditions', url: 'https://learn.microsoft.com/en-us/azure/sentinel/automate-incident-handling-with-automation-rules' },
            { name: 'Alert rule and automation rule types, 2025-10-01-preview', url: 'https://github.com/Azure/bicep-types-az/tree/main/generated/securityinsights/microsoft.securityinsights/2025-10-01-preview' },
        ],
    },
    {
        slug: 'private-endpoint-lookup',
        title: 'Private endpoint lookup',
        purpose: 'Look up an Azure service or a host name, and get the sub-resource, the private DNS zone, the DNS forwarder and the Terraform for its private endpoint.',
        group: 'Azure',
        keywords: ['Private Link', 'privatelink zone', 'group id', 'subresource_names', 'private_dns_zone_group', 'conditional forwarder', 'hub DNS zones'],
        takes: 'entries',
        badge: 'New',
        checked: '2026-12-25',
        sources: [
            { name: 'Private endpoint DNS zone values', url: 'https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-dns', licence: 'CC BY 4.0' },
            { name: 'Private-link resources and sub-resources', url: 'https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-overview#private-link-resource', licence: 'CC BY 4.0' },
            { name: 'Private endpoint DNS integration', url: 'https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-dns-integration' },
            { name: 'Azure Backup region codes', url: 'https://learn.microsoft.com/en-us/azure/backup/scripts/geo-code-list', licence: 'CC BY 4.0' },
            { name: 'Azure Automation region codes', url: 'https://learn.microsoft.com/en-us/azure/automation/how-to/automation-region-dns-records', licence: 'CC BY 4.0' },
            { name: 'Azure region names', url: 'https://github.com/Azure/terraform-azurerm-avm-utl-regions', licence: 'MIT, Copyright (c) Microsoft Corporation' },
            { name: 'libre-devops/private-endpoint/azurerm', url: 'https://registry.terraform.io/modules/libre-devops/private-endpoint/azurerm/latest' },
            { name: 'libre-devops/private-dns-zone/azurerm', url: 'https://registry.terraform.io/modules/libre-devops/private-dns-zone/azurerm/latest' },
        ],
    },
    {
        slug: 'azurerm-upgrade-check',
        title: 'azurerm 5 upgrade check',
        purpose: 'Paste Terraform written for azurerm 4 and see each line that stops on azurerm 5.0, what replaces it, and the defaults that change.',
        group: 'Terraform',
        keywords: ['azurerm 5.0', 'azurerm v5', 'provider upgrade', 'breaking changes', 'removed arguments', 'unsupported argument', 'missing required argument'],
        takes: 'entries',
        badge: 'New',
        checked: '2026-12-25',
        sources: [
            { name: 'azurerm 5.0 upgrade guide, at 5.16.0', url: 'https://github.com/hashicorp/terraform-provider-azurerm/blob/v5.16.0/website/docs/guides/5.0-upgrade-guide.html.markdown', licence: 'MPL-2.0' },
            { name: 'azurerm 4.81.0 and 5.0.0 schemas', url: 'https://registry.terraform.io/providers/hashicorp/azurerm/5.0.0', licence: 'MPL-2.0' },
            { name: 'terraform providers schema', url: 'https://developer.hashicorp.com/terraform/cli/commands/providers/schema' },
            { name: 'Libre DevOps modules on the Terraform Registry', url: 'https://registry.terraform.io/namespaces/libre-devops' },
        ],
    },
];

export const toolHref = (t: Tool) => t.href ?? `/docs/tools/${t.slug}/`;

export function toolBySlug(slug: string): Tool {
    const tool = TOOLS.find((t) => t.slug === slug);
    if (!tool) throw new Error(`No tool "${slug}" in lib/tools.ts`);
    return tool;
}
