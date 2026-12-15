#!/usr/bin/env node
// Refreshes lib/generated/sentinel-prices.json: Microsoft's list prices for Microsoft Sentinel and
// for ISOC in each Azure region, in US dollars, from the Azure Retail Prices API. The ISOC cost
// estimator reads that file through lib/sentinel-pricing.ts.
//
// Run it by hand (`npm run prices`, or `just prices`) when Microsoft changes a price, then check the
// diff and the "Sentinel pricing" and "ISOC" sections of the Defender XDR cheatsheet. It is not part
// of the build: a price on the site only ever changes in a reviewed commit.

import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'lib', 'generated', 'sentinel-prices.json');
const API = 'https://prices.azure.com/api/retail/prices';

/** The Retail Prices API's product id for "Microsoft Defender ISOC". */
export const ISOC_PRODUCT_ID = 'DZH318XZMWM4';

/** Commitment tier sizes, in GB per day. The 50 GB tier is the promotional one. */
export const TIER_SIZES = [50, 100, 200, 300, 400, 500, 1000, 2000, 5000, 10000, 25000, 50000];

const SENTINEL_PAYG = 'Pay-as-you-go Analysis';
const ISOC_PAYG = 'Pay As You Go Analysis';
const ISOC_RETENTION = 'Defender Extended Retention Analysis';
const tierMeter = (gb) => `${gb} GB Commitment Tier Capacity Reservation`;

// Azure's own names for its regions. The API's `location` (US East, EU West, JA East) is used for
// one that is not here yet.
const REGION_NAMES = {
    australiacentral: 'Australia Central', australiacentral2: 'Australia Central 2', australiaeast: 'Australia East',
    australiasoutheast: 'Australia Southeast', austriaeast: 'Austria East', belgiumcentral: 'Belgium Central',
    brazilsouth: 'Brazil South', brazilsoutheast: 'Brazil Southeast', canadacentral: 'Canada Central',
    canadaeast: 'Canada East', centralindia: 'Central India', centralus: 'Central US', chilecentral: 'Chile Central',
    denmarkeast: 'Denmark East', eastasia: 'East Asia', eastus: 'East US', eastus2: 'East US 2', eastus3: 'East US 3',
    francecentral: 'France Central', francesouth: 'France South', germanynorth: 'Germany North',
    germanywestcentral: 'Germany West Central', indonesiacentral: 'Indonesia Central', israelcentral: 'Israel Central',
    italynorth: 'Italy North', japaneast: 'Japan East', japanwest: 'Japan West', jioindiacentral: 'Jio India Central',
    jioindiawest: 'Jio India West', koreacentral: 'Korea Central', koreasouth: 'Korea South',
    malaysiawest: 'Malaysia West', mexicocentral: 'Mexico Central', newzealandnorth: 'New Zealand North',
    northcentralus: 'North Central US', northeurope: 'North Europe', norwayeast: 'Norway East', norwaywest: 'Norway West',
    polandcentral: 'Poland Central', qatarcentral: 'Qatar Central', southafricanorth: 'South Africa North',
    southafricawest: 'South Africa West', southcentralus: 'South Central US', southeastasia: 'Southeast Asia',
    southindia: 'South India', spaincentral: 'Spain Central', swedencentral: 'Sweden Central', swedensouth: 'Sweden South',
    switzerlandnorth: 'Switzerland North', switzerlandwest: 'Switzerland West', taiwannorth: 'Taiwan North',
    taiwannorthwest: 'Taiwan Northwest', uaecentral: 'UAE Central', uaenorth: 'UAE North', uksouth: 'UK South',
    ukwest: 'UK West', usgovarizona: 'US Gov Arizona', usgovtexas: 'US Gov Texas', usgovvirginia: 'US Gov Virginia',
    westcentralus: 'West Central US', westeurope: 'West Europe', westindia: 'West India', westus: 'West US',
    westus2: 'West US 2', westus3: 'West US 3',
};

const EUROPE = [
    'austria', 'belgium', 'denmark', 'finland', 'france', 'germany', 'greece', 'italy', 'northeurope', 'norway',
    'poland', 'spain', 'sweden', 'switzerland', 'uk', 'westeurope',
];

/** Where a region is, as ISOC prices it: `us`, `europe`, `usgov`, or `row` for the rest of the world. */
export function bandOf(region) {
    if (region.startsWith('usgov') || region.startsWith('usdod')) return 'usgov';
    if (/^(?:north|south|west)?(?:central|east|west)us\d*$/.test(region)) return 'us';
    if (EUROPE.some((prefix) => region.startsWith(prefix))) return 'europe';
    return 'row';
}

/** One meter's retail price in each region: pay-as-you-go ("Consumption") prices of the product named. */
function byRegion(items, product, meter) {
    const prices = new Map();
    for (const item of items) {
        if (item.productName !== product || item.meterName !== meter || item.type !== 'Consumption') continue;
        if (!item.armRegionName || item.currencyCode !== 'USD') continue;
        prices.set(item.armRegionName, { price: item.retailPrice, location: item.location });
    }
    return prices;
}

/**
 * The prices the estimator needs for each region, from the API's Sentinel and ISOC items. A region
 * is listed only when it has every one of them; `skipped` names the others and what each lacks.
 */
export function regionPrices(sentinelItems, isocItems) {
    const payg = byRegion(sentinelItems, 'Sentinel', SENTINEL_PAYG);
    const tiers = TIER_SIZES.map((gb) => byRegion(sentinelItems, 'Sentinel', tierMeter(gb)));
    const isoc = byRegion(isocItems, 'Microsoft Defender ISOC', ISOC_PAYG);
    const retention = byRegion(isocItems, 'Microsoft Defender ISOC', ISOC_RETENTION);

    const regions = [];
    const skipped = [];
    for (const region of [...new Set([...payg.keys(), ...isoc.keys()])].sort()) {
        const missing = [];
        if (!payg.has(region)) missing.push('Sentinel pay-as-you-go');
        const tiersMissing = tiers.filter((tier) => !tier.has(region)).length;
        if (tiersMissing) missing.push(`${tiersMissing} of ${TIER_SIZES.length} commitment tiers`);
        if (!isoc.has(region)) missing.push('ISOC pay-as-you-go');
        if (!retention.has(region)) missing.push('ISOC Defender extended retention');
        if (missing.length) {
            skipped.push({ region, missing });
            continue;
        }
        regions.push({
            region,
            name: REGION_NAMES[region] ?? payg.get(region).location,
            band: bandOf(region),
            payg: payg.get(region).price,
            tiers: tiers.map((tier) => tier.get(region).price),
            isoc: isoc.get(region).price,
            isocRetention: retention.get(region).price,
        });
    }
    return { regions, skipped };
}

/** The file's text: one region to a line, so a changed price is one changed line in a diff. */
export function pricesFile(regions, checked) {
    const head = { source: API, checked, currency: 'USD', tiers: TIER_SIZES };
    const top = Object.entries(head).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
    const rows = regions.map((region) => `    ${JSON.stringify(region)}`);
    return [`{`, ...top, `  "regions": [`, rows.join(',\n'), `  ]`, `}`, ``].join('\n');
}

/** Every item the API has for a filter, following its next-page links. */
async function fetchAll(filter) {
    const items = [];
    let url = `${API}?${new URLSearchParams({ $filter: filter })}`;
    while (url) {
        if (new URL(url).hostname !== new URL(API).hostname) throw new Error(`the next page is on another host: ${url}`);
        const reply = await fetch(url, { signal: AbortSignal.timeout(60_000) });
        if (!reply.ok) throw new Error(`${reply.status} from ${url}`);
        const page = await reply.json();
        items.push(...page.Items);
        url = page.NextPageLink;
    }
    return items;
}

async function main() {
    const [sentinel, isoc] = await Promise.all([
        fetchAll("serviceName eq 'Sentinel'"),
        fetchAll(`productId eq '${ISOC_PRODUCT_ID}'`),
    ]);
    const { regions, skipped } = regionPrices(sentinel, isoc);
    if (!regions.some((r) => r.region === 'eastus')) throw new Error('no prices for East US: the API has changed, so nothing was written');
    await writeFile(OUT, pricesFile(regions, new Date().toISOString().slice(0, 10)));
    console.log(`sentinel prices: ${regions.length} regions -> lib/generated/sentinel-prices.json`);
    for (const { region, missing } of skipped) console.log(`  left out ${region}: no ${missing.join(', ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await main();
}
