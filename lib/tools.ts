// Every tool on the site. The index, the home page, the page shell and the AI exports read this list.
export const TOOL_GROUPS = ['Azure', 'Terraform', 'Sentinel', 'Defender XDR'] as const;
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
        title: 'Rule schedule check',
        purpose: 'Enter how often a Sentinel analytics rule runs and how far it looks back, and see whether it misses late events or counts them twice.',
        group: 'Sentinel',
        keywords: ['query_frequency', 'query_period', 'ingestion delay', 'ingestion_time', 'lookback period', 'scheduled analytics rule'],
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
];

export const toolHref = (t: Tool) => t.href ?? `/docs/tools/${t.slug}/`;

export function toolBySlug(slug: string): Tool {
    const tool = TOOLS.find((t) => t.slug === slug);
    if (!tool) throw new Error(`No tool "${slug}" in lib/tools.ts`);
    return tool;
}
