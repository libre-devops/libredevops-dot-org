// Tests for lib/sentinel-promo.ts: where a day falls among the 50 GB/day promotional tier's dates,
// which decides what the ISOC cost estimator offers. Run with `npm test`.
//
// The dates are built from local parts (year, month from 0, day), as the function reads them, so
// the tests give the same answer in any time zone.
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { PROMO_DATES, promoDate, promoStage } = await import(join(ROOT, 'lib', 'sentinel-promo.ts'));

test('the promotion is as Microsoft gives it', () => {
    assert.deepEqual(PROMO_DATES, { signUpBy: '2026-12-31', priceHeldTo: '2027-03-31' });
    assert.equal(promoDate(PROMO_DATES.signUpBy), '31 December 2026');
    assert.equal(promoDate(PROMO_DATES.priceHeldTo), '31 March 2027');
});

test('sign-up is open up to the end of 31 December 2026', () => {
    assert.equal(promoStage(new Date(2026, 11, 16)), 'open');
    assert.equal(promoStage(new Date(2026, 11, 31, 23, 59, 59)), 'open');
});

test('from 1 January 2027 sign-up has closed, and the price is held to the end of 31 March', () => {
    assert.equal(promoStage(new Date(2027, 0, 1)), 'closed');
    assert.equal(promoStage(new Date(2027, 1, 14, 12)), 'closed');
    assert.equal(promoStage(new Date(2027, 2, 31, 23, 59, 59)), 'closed');
});

test('from 1 April 2027 the tier is gone', () => {
    assert.equal(promoStage(new Date(2027, 3, 1)), 'ended');
    assert.equal(promoStage(new Date(2028, 0, 1)), 'ended');
});

test('other dates move the stages with them, should Microsoft extend the promotion', () => {
    const extended = { signUpBy: '2027-06-30', priceHeldTo: '2027-09-30' };
    assert.equal(promoStage(new Date(2027, 3, 1), extended), 'open');
    assert.equal(promoStage(new Date(2027, 6, 1), extended), 'closed');
    assert.equal(promoStage(new Date(2027, 9, 1), extended), 'ended');
});
