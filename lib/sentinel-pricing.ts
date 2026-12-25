// Microsoft Sentinel and ISOC list prices used by the ISOC cost estimator, for each Azure region,
// in US dollars. The numbers are generated: `npm run prices` (scripts/fetch-sentinel-prices.mjs)
// refreshes lib/generated/sentinel-prices.json from the Azure Retail Prices API. After a refresh,
// keep the "Sentinel pricing" and "ISOC" sections of the Defender XDR cheatsheet in step.

import generated from './generated/sentinel-prices.json';
import type { CommitmentTier } from './isoc-estimate';

/** Where a region is, as ISOC prices it. */
export type PriceBand = 'us' | 'europe' | 'row' | 'usgov';

export interface RegionPrices {
    /** The region's ARM name, such as `uksouth`. */
    region: string;
    name: string;
    band: PriceBand;
    /** Sentinel pay-as-you-go, per GB (simplified pricing, analytics tier). */
    payg: number;
    /** Sentinel commitment tiers, per day, in the order of TIER_SIZES. */
    tiers: number[];
    /** ISOC pay-as-you-go, per GB, for data it does not include. */
    isoc: number;
    /** ISOC's "Defender Extended Retention" meter, per GB: Defender data streamed to the workspace. Not in every region's price list yet. */
    isocRetention?: number;
}

/** Commitment tier sizes, in GB per day. */
export const TIER_SIZES: number[] = generated.tiers;

/** The 50 GB/day tier is promotional. Its sign-up and price dates are in lib/sentinel-promo.ts. */
export const PROMO_TIER_GB = 50;

// The JSON's `band` is read as a string; the generator only ever writes one of the four bands.
export const REGIONS = generated.regions as RegionPrices[];

export const DEFAULT_REGION = 'eastus';

/** The groups of the region list, in the order shown. A band with no region yet is not shown. */
export const BANDS: { band: PriceBand; label: string }[] = [
    { band: 'us', label: 'United States' },
    { band: 'europe', label: 'Europe' },
    { band: 'row', label: 'Rest of the world' },
    { band: 'usgov', label: 'US Government' },
];

/** The day the prices were read from the Azure Retail Prices API, such as "25 December 2026". */
export const PRICING_CHECKED = new Date(`${generated.checked}T00:00:00Z`)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A region's prices, or East US's for a name that is not listed. */
export function pricesFor(region: string): RegionPrices {
    const found = REGIONS.find((r) => r.region === region) ?? REGIONS.find((r) => r.region === DEFAULT_REGION);
    if (!found) throw new Error('lib/generated/sentinel-prices.json has no prices for East US');
    return found;
}

/** A region's commitment tiers, billed per day. */
export function commitmentTiers(prices: RegionPrices): CommitmentTier[] {
    return TIER_SIZES.map((gbPerDay, i) => ({
        gbPerDay,
        perDay: prices.tiers[i],
        ...(gbPerDay === PROMO_TIER_GB ? { promo: true } : {}),
    }));
}
