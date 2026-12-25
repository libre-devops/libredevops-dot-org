// Tests for scripts/fetch-sentinel-prices.mjs (what it makes of the Azure Retail Prices API's
// items) and for the price list it wrote, lib/generated/sentinel-prices.json. Nothing here calls
// the API. Run with `npm test`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { TIER_SIZES, bandOf, priceChanges, pricesFile, regionPrices } = await import(join(ROOT, 'scripts', 'fetch-sentinel-prices.mjs'));
const prices = JSON.parse(readFileSync(join(ROOT, 'lib', 'generated', 'sentinel-prices.json'), 'utf8'));

/** One item as the API returns it, with only the fields the script reads. */
const item = (productName, meterName, armRegionName, retailPrice, more = {}) => ({
    productName, meterName, armRegionName, retailPrice, location: `API name of ${armRegionName}`,
    currencyCode: 'USD', type: 'Consumption', ...more,
});

/** Every Sentinel price for a region: pay-as-you-go, then each tier at ten times its size. */
const sentinel = (region, payg) => [
    item('Sentinel', 'Pay-as-you-go Analysis', region, payg),
    ...TIER_SIZES.map((gb) => item('Sentinel', `${gb} GB Commitment Tier Capacity Reservation`, region, gb * 10)),
];

const isoc = (region, payg, retention) => [
    item('Microsoft Defender ISOC', 'Pay As You Go Analysis', region, payg),
    ...(retention === undefined ? [] : [item('Microsoft Defender ISOC', 'Defender Extended Retention Analysis', region, retention)]),
];

test('a region with every price is listed, with its name, band and prices', () => {
    const { regions, skipped } = regionPrices(sentinel('uksouth', 5.38), isoc('uksouth', 2.88, 1.44));
    assert.deepEqual(skipped, []);
    assert.deepEqual(regions, [{
        region: 'uksouth', name: 'UK South', band: 'europe', payg: 5.38,
        tiers: TIER_SIZES.map((gb) => gb * 10), isoc: 2.88, isocRetention: 1.44,
    }]);
});

test('a region missing a price is left out, and what it lacks is said', () => {
    const sentinelItems = [...sentinel('eastus', 4.3), ...sentinel('eastus3', 4.3).slice(0, 4), ...sentinel('usgovvirginia', 5.38)];
    const isocItems = [...isoc('eastus', 2.4, 1.2), ...isoc('eastus3', 2.4), ...isoc('polandcentral', 2.88, 1.44)];
    const { regions, skipped } = regionPrices(sentinelItems, isocItems);
    assert.deepEqual(regions.map((r) => r.region), ['eastus']);
    assert.deepEqual(skipped, [
        { region: 'eastus3', missing: ['9 of 12 commitment tiers'] },
        { region: 'polandcentral', missing: ['Sentinel pay-as-you-go', '12 of 12 commitment tiers'] },
        { region: 'usgovvirginia', missing: ['ISOC pay-as-you-go'] },
    ]);
});

test('a region with no extended retention price yet is listed without one', () => {
    const { regions, skipped } = regionPrices(sentinel('eastus3', 4.3), isoc('eastus3', 2.4));
    assert.deepEqual(skipped, []);
    assert.deepEqual([regions[0].isoc, 'isocRetention' in regions[0]], [2.4, false]);
});

test('--check names each region whose prices differ', () => {
    const uk = { region: 'uksouth', isoc: 2.88 };
    assert.deepEqual(priceChanges([uk], [{ ...uk }]), []);
    assert.deepEqual(priceChanges([uk], [{ ...uk, isoc: 3 }, { region: 'ukwest', isoc: 3 }]), [
        'uksouth: {"region":"uksouth","isoc":2.88} -> {"region":"uksouth","isoc":3}',
        'ukwest: not listed -> {"region":"ukwest","isoc":3}',
    ]);
});

test('only pay-as-you-go prices in dollars of the right product and meter are read', () => {
    const noise = [
        item('Sentinel', 'Pay-as-you-go Analysis', 'eastus', 99, { type: 'Reservation' }),
        item('Sentinel', 'Pay-as-you-go Analysis', 'eastus', 99, { currencyCode: 'GBP' }),
        item('Sentinel Reservation', 'Pay-as-you-go Analysis', 'eastus', 99),
        item('Sentinel', 'Basic Logs Analysis', 'eastus', 99),
        item('Sentinel', 'Pay-as-you-go Analysis', '', 99),
    ];
    const { regions } = regionPrices([...sentinel('eastus', 4.3), ...noise], isoc('eastus', 2.4, 1.2));
    assert.equal(regions.length, 1);
    assert.equal(regions[0].payg, 4.3);
});

test('a region Azure has added since is named as the API names it', () => {
    const { regions } = regionPrices(sentinel('atlantiscentral', 6), isoc('atlantiscentral', 3.12, 1.56));
    assert.deepEqual([regions[0].name, regions[0].band], ['API name of atlantiscentral', 'row']);
});

test('a region is placed by where it is', () => {
    for (const region of ['eastus', 'eastus2', 'centralus', 'northcentralus', 'southcentralus', 'westcentralus', 'westus', 'westus3']) {
        assert.equal(bandOf(region), 'us', region);
    }
    for (const region of ['uksouth', 'ukwest', 'northeurope', 'westeurope', 'francecentral', 'germanywestcentral', 'norwayeast',
        'switzerlandnorth', 'swedencentral', 'italynorth', 'polandcentral', 'spaincentral']) {
        assert.equal(bandOf(region), 'europe', region);
    }
    for (const region of ['australiaeast', 'canadacentral', 'eastasia', 'southafricanorth', 'uaenorth', 'israelcentral', 'brazilsouth']) {
        assert.equal(bandOf(region), 'row', region);
    }
    assert.equal(bandOf('usgovarizona'), 'usgov');
});

test('the file is written one region to a line and reads back as it was', () => {
    const { regions } = regionPrices([...sentinel('uksouth', 5.38), ...sentinel('eastus', 4.3)], [...isoc('uksouth', 2.88, 1.44), ...isoc('eastus', 2.4, 1.2)]);
    const text = pricesFile(regions, '2026-12-15');
    assert.equal(text.split('\n').filter((line) => line.includes('"region"')).length, 2);
    assert.ok(text.endsWith('}\n'));
    const read = JSON.parse(text);
    assert.deepEqual(read.regions, regions);
    assert.deepEqual([read.checked, read.currency, read.tiers], ['2026-12-15', 'USD', TIER_SIZES]);
});

// The committed price list. These are what the estimator's page and the Defender XDR cheatsheet say
// in prose, so a refresh that breaks one of them means the prose needs changing too.

test('the price list has East US at the prices the cheatsheet quotes', () => {
    const east = prices.regions.find((r) => r.region === 'eastus');
    assert.deepEqual(prices.tiers, TIER_SIZES);
    assert.deepEqual([east.name, east.band, east.payg, east.isoc, east.isocRetention], ['East US', 'us', 4.3, 2.4, 1.2]);
    assert.deepEqual(east.tiers, [161.25, 296, 548, 800, 1037.33, 1265, 2480, 4800, 11550, 22240, 53450, 102600]);
});

test('every region in the price list has its prices, and the list has the day it was read', () => {
    assert.match(prices.checked, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(prices.regions.length >= 40, `${prices.regions.length} regions`);
    for (const region of prices.regions) {
        assert.equal(region.tiers.length, TIER_SIZES.length, region.region);
        for (const price of [region.payg, region.isoc, region.isocRetention ?? 1, ...region.tiers]) {
            assert.ok(typeof price === 'number' && price > 0, `${region.region}: ${price}`);
        }
        assert.equal(region.band, bandOf(region.region), region.region);
    }
    assert.equal(new Set(prices.regions.map((r) => r.region)).size, prices.regions.length);
});

test('ISOC has one price in each of its four areas', () => {
    const inBand = (band) => [...new Set(prices.regions.filter((r) => r.band === band).map((r) => `${r.isoc} ${r.isocRetention ?? 'none'}`))].sort();
    assert.deepEqual(inBand('us'), ['2.4 1.2', '2.4 none']);
    assert.deepEqual(inBand('europe'), ['2.88 1.44', '2.88 none']); // 20% more
    assert.deepEqual(inBand('row'), ['3.12 1.56', '3.12 none']); // 30% more
    assert.deepEqual(inBand('usgov'), ['3 none']); // 25% more
});

test('the estimator page gives the number of regions there are', () => {
    const page = readFileSync(join(ROOT, 'content', 'docs', 'documents', 'isoc-cost-estimator.mdx'), 'utf8');
    assert.ok(page.includes(`for ISOC: ${prices.regions.length} do.`), `${prices.regions.length} regions`);
});
