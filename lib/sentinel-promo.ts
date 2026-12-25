// The 50 GB/day promotional commitment tier's dates, and where a day falls among them. The site is
// built once and served as static files, so the ISOC cost estimator works this out in the browser,
// from the visitor's clock, and not at build time. Nothing is imported here, so `npm test` loads
// the file as it is.

/**
 * Both dates of the promotion, from www.microsoft.com/en-us/security/pricing/microsoft-sentinel.
 * If it is extended again, change them here: the estimator's wording and behaviour follow.
 */
export const PROMO_DATES = {
    /** The last day to sign up for the tier. */
    signUpBy: '2026-12-31',
    /** The last day the promotional price is held for those already on the tier. */
    priceHeldTo: '2027-03-31',
} as const;

/**
 * `open` while sign-up is open, `closed` from the day after it closes, while those already on the
 * tier keep its price, and `ended` from the day after the price is held to.
 */
export type PromoStage = 'open' | 'closed' | 'ended';

/** Where `now` falls among the promotion's dates, by the calendar day of the clock it was read from. */
export function promoStage(now: Date, dates: { signUpBy: string; priceHeldTo: string } = PROMO_DATES): PromoStage {
    // The local day as YYYY-MM-DD, which sorts as text the way the dates do.
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    if (today <= dates.signUpBy) return 'open';
    return today <= dates.priceHeldTo ? 'closed' : 'ended';
}

/** One of the dates written out, such as "31 December 2026". */
export function promoDate(date: string): string {
    return new Date(`${date}T00:00:00Z`)
        .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
