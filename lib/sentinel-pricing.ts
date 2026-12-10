// Microsoft Sentinel and ISOC prices used by the ISOC cost estimator. Keep in step with the
// "Sentinel pricing" and "ISOC" sections of the Defender XDR cheatsheet.

export const PRICING_CHECKED = 'December 2026';
export const PRICING_REGION = 'East US, USD, simplified pricing (analytics tier)';

/** Pay-as-you-go, per GB. Azure Retail Prices API. */
export const PAYG_PER_GB = 4.3;

export interface CommitmentTier {
    gbPerDay: number;
    perDay: number;
    promo?: boolean;
}

/** Billed per day; usage above the tier is charged at the tier's effective per-GB rate. */
export const COMMITMENT_TIERS: CommitmentTier[] = [
    { gbPerDay: 50, perDay: 161.25, promo: true },
    { gbPerDay: 100, perDay: 296 },
    { gbPerDay: 200, perDay: 548 },
    { gbPerDay: 300, perDay: 800 },
    { gbPerDay: 400, perDay: 1037 },
    { gbPerDay: 500, perDay: 1265 },
    { gbPerDay: 1000, perDay: 2480 },
    { gbPerDay: 2000, perDay: 4800 },
    { gbPerDay: 5000, perDay: 11550 },
    { gbPerDay: 10000, perDay: 22240 },
    { gbPerDay: 25000, perDay: 53450 },
    { gbPerDay: 50000, perDay: 102600 },
];

export const PROMO_NOTE = 'sign up by 31 December 2026; the price is held to 31 March 2027';

/** Microsoft 365 E5/E7 (and Defender Suite) data grant, per licensed user per day. */
export const E5_GRANT_GB_PER_USER = 0.005;

/** Defender for Servers Plan 2 data grant, per protected machine per day, pooled across machines. */
export const P2_GRANT_GB_PER_MACHINE = 0.5;

/** ISOC pay-as-you-go for data it does not include. From Microsoft's announcement, not yet in the pricing API. */
export const ISOC_PER_GB = 2.4;

export const DAYS_PER_MONTH = 365 / 12;

/** Daily cost of `gb` billable GB on a commitment tier. */
export function tierCost(tier: CommitmentTier, gb: number): number {
    if (gb <= tier.gbPerDay) return tier.perDay;
    return tier.perDay + (gb - tier.gbPerDay) * (tier.perDay / tier.gbPerDay);
}
