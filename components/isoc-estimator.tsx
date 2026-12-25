'use client';

import Link from 'next/link';
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';

import { securityTables } from '@/components/security-tables-data';
import { CopyButton } from '@/components/tools/copy-button';
import { ToolCheck } from '@/components/tools/tool-check';
import { ToolArea, ToolCode, ToolInput, ToolNote, ToolSelect } from '@/components/tools/tool-fields';
import { ToolTable, type ToolColumn } from '@/components/tools/tool-table';
import {
    E5_GRANT_GB_PER_USER, EXAMPLE_MACHINES, EXAMPLE_USAGE, EXAMPLE_USERS, P2_GRANT_GB_PER_MACHINE,
    estimate, parseUsage, readNumber, type PlanChoice, type RowResult,
} from '@/lib/isoc-estimate';
import { ambiguousText, count, gb, isocText, money, price, range, spoken, summaryText, todayText, verdictOf } from '@/lib/isoc-text';
import type { SecurityTable } from '@/lib/security-tables';
import { BANDS, DEFAULT_REGION, PRICING_CHECKED, REGIONS, commitmentTiers, pricesFor } from '@/lib/sentinel-pricing';
import { PROMO_DATES, promoDate, promoStage, type PromoStage } from '@/lib/sentinel-promo';

import styles from './isoc-estimator.module.css';

const USAGE_QUERY = `// Average GB per day in each analytics table, over the last 30 whole days
Usage
| where TimeGenerated > ago(32d)
| where StartTime >= startofday(ago(30d)) and StartTime < startofday(now())
| where Plan !in~ ("Basic", "Auxiliary")
| summarize GBPerDay = round(sum(Quantity) / 1000 / 30, 3) by DataType, IsBillable
| order by GBPerDay desc`;

const TABLES_PAGE = '/docs/documents/defender-xdr-sentinel-tables/';
const BY_NAME = new Map<string, SecurityTable>(securityTables.map((t) => [t.table.toLowerCase(), t]));

// ---------------------------------------------------------------- the form

/** What the form holds. Every number is the text in its field, so an empty or wrong one is seen as that. */
interface Form {
    region: string;
    users: string;
    machines: string;
    plan: PlanChoice;
    discount: string;
    isocDiscount: string;
    payg: string;
    isoc: string;
    retention: string;
    tiers: Record<number, string>;
    /** The promotional tier's tick box, or null while it is as the promotion's dates leave it. */
    promo: boolean | null;
    keepDefenderStreaming: boolean;
    assumeFreeStaysFree: boolean;
}

/** A price as its field shows it: 4.30, 1037.33, 177.375. */
const priceText = (n: number) => (String(n).split('.')[1] ?? '').length > 2 ? String(n) : n.toFixed(2);

/** A region's list prices, as the form's price fields. */
function listPrices(region: string): Pick<Form, 'payg' | 'isoc' | 'retention' | 'tiers'> {
    const prices = pricesFor(region);
    return {
        payg: priceText(prices.payg),
        isoc: priceText(prices.isoc),
        retention: prices.isocRetention === undefined ? '' : priceText(prices.isocRetention),
        tiers: Object.fromEntries(commitmentTiers(prices).map((t) => [t.gbPerDay, priceText(t.perDay)])),
    };
}

const EXAMPLE = { users: String(EXAMPLE_USERS), machines: String(EXAMPLE_MACHINES) };

// ---------------------------------------------------------------- promotional tier

const PROMO_SIGN_UP_BY = promoDate(PROMO_DATES.signUpBy);
const PROMO_PRICE_HELD_TO = promoDate(PROMO_DATES.priceHeldTo);

// Where today falls among the promotion's dates, by the visitor's clock. The page is built once, so
// the build and the hydration render cannot know the day: until the browser says, it is null and
// the tier is left out. The day only changes at midnight, so there is nothing to subscribe to.
const noopSubscribe = () => () => {};
const promoStageNow = (): PromoStage | null => promoStage(new Date());
const promoStageUnknown = (): PromoStage | null => null;

// ---------------------------------------------------------------- component

const COLUMNS: ToolColumn<RowResult>[] = [
    {
        key: 'table', header: 'Table', width: '27%',
        cell: (r) => r.today.startsWith('Unknown')
            ? <code>{r.table}</code>
            : <Link href={`${TABLES_PAGE}#table-${r.table}`} prefetch={false}><code>{r.table}</code></Link>,
    },
    { key: 'gb', header: 'GB a day', width: '11%', cell: (r) => r.gb.toLocaleString('en-GB', { maximumFractionDigits: 2 }) },
    { key: 'today', header: 'Today', width: '18%', cell: todayText },
    { key: 'todayCost', header: 'Today, $ a day', width: '12%', cell: (r) => money(r.todayCost) },
    { key: 'isoc', header: 'Under ISOC', width: '19%', cell: isocText },
    { key: 'isocCost', header: 'ISOC, $ a day', width: '13%', cell: (r) => range(r.isocLow, r.isocHigh) },
];

function Check({ id, checked, onChange, label, children }: { id: string; checked: boolean; onChange: (on: boolean) => void; label: string; children: ReactNode }) {
    return (
        <div className={styles.check}>
            <input id={id} type="checkbox" checked={checked} aria-describedby={`${id}-hint`} onChange={(e) => onChange(e.target.checked)} />
            <label htmlFor={id}>{label}</label>
            <p id={`${id}-hint`} className="tool-hint">{children}</p>
        </div>
    );
}

export function IsocEstimator() {
    const [text, setText] = useState(EXAMPLE_USAGE);
    const [f, setF] = useState<Form>({
        region: DEFAULT_REGION, ...EXAMPLE, plan: 'auto', discount: '0', isocDiscount: '0', ...listPrices(DEFAULT_REGION),
        promo: null, keepDefenderStreaming: false, assumeFreeStaysFree: true,
    });
    const set = <K extends keyof Form>(key: K) => (value: Form[K]) => setF((p) => ({ ...p, [key]: value }));
    const setTier = (size: number) => (value: string) => setF((p) => ({ ...p, tiers: { ...p.tiers, [size]: value } }));

    // The example's users and machines leave with its rows, so they are never priced with yours.
    const example = text === EXAMPLE_USAGE;
    const enter = (next: string) => {
        if (example) {
            setF((p) => ({ ...p, users: p.users === EXAMPLE.users ? '' : p.users, machines: p.machines === EXAMPLE.machines ? '' : p.machines }));
        }
        setText(next);
    };
    const loadExample = () => {
        setText(EXAMPLE_USAGE);
        setF((p) => ({ ...p, ...EXAMPLE }));
    };

    const region = pricesFor(f.region);
    const list = listPrices(f.region);
    const edited = f.payg !== list.payg || f.isoc !== list.isoc || (f.keepDefenderStreaming && f.retention !== list.retention)
        || Object.keys(list.tiers).some((size) => f.tiers[Number(size)] !== list.tiers[Number(size)]);

    // While sign-up is open the promotional tier counts unless unticked; once it has closed, only
    // if ticked; and once the price is no longer held, it is not on offer at all.
    const stage = useSyncExternalStore(noopSubscribe, promoStageNow, promoStageUnknown);
    const promoOffered = stage === 'open' || stage === 'closed';
    const promoOn = promoOffered && (f.promo ?? stage === 'open');

    const read = {
        users: readNumber(f.users, 'Enter the number of users, or 0.'),
        machines: readNumber(f.machines, 'Enter the number of machines, or 0.'),
        discount: readNumber(f.discount, 'Enter a discount from 0 to 100.', { max: 100 }),
        isocDiscount: readNumber(f.isocDiscount, 'Enter a discount from 0 to 100.', { max: 100 }),
        payg: readNumber(f.payg, 'Enter a price above 0.', { above: 0 }),
        isoc: readNumber(f.isoc, 'Enter a price above 0.', { above: 0 }),
        retention: f.keepDefenderStreaming
            ? readNumber(f.retention, 'Enter a price above 0, or stop streaming the Defender tables below.', { above: 0 })
            : { value: 0, error: undefined },
    };
    const tiers = commitmentTiers(region).filter((t) => promoOn || !t.promo)
        .map((t) => ({ ...t, field: readNumber(f.tiers[t.gbPerDay], 'Enter a price above 0.', { above: 0 }) }));
    const toFix = [
        read.users.error && 'users', read.machines.error && 'machines', read.discount.error && 'discount on Sentinel',
        read.isocDiscount.error && 'discount on ISOC', read.payg.error && 'Sentinel pay-as-you-go price',
        read.isoc.error && 'ISOC pay-as-you-go price', read.retention.error && 'extended retention price',
        tiers.some((t) => t.field.error) && 'commitment tier prices',
    ].filter(Boolean);

    const parsed = useMemo(() => parseUsage(text, BY_NAME), [text]);
    const est = parsed.rows.length && !toFix.length ? estimate(parsed.rows, {
        users: read.users.value, machines: read.machines.value, plan: f.plan,
        tiers: tiers.map((t) => ({ gbPerDay: t.gbPerDay, perDay: t.field.value, promo: t.promo })),
        paygPrice: read.payg.value, discount: read.discount.value,
        isocPrice: read.isoc.value, isocRetentionPrice: read.retention.value, isocDiscount: read.isocDiscount.value,
        keepDefenderStreaming: f.keepDefenderStreaming, assumeFreeStaysFree: f.assumeFreeStaysFree,
    }) : null;
    const verdict = est && verdictOf(est);

    const less = (percent: number) => (percent > 0 ? `, less ${percent}%` : '');
    const isocOff = less(read.isocDiscount.value);
    const listHint = (now: string, was: string) =>
        was === '' ? 'No list price for this region yet' : now === was ? 'List price' : `Edited. List price: ${price(Number(was))}`;
    const volume = parsed.rows.reduce((a, r) => a + r.billableGb + r.freeGb, 0);
    const pasteError = text.trim() && !parsed.rows.length
        ? 'No rows read. Each line needs a table name and its GB a day, as the query returns them.' : undefined;
    const held = !text.trim() ? 'Paste your usage to see the estimate.'
        : pasteError ? 'No rows could be read from the paste, so there is no estimate.'
        : toFix.length ? `No estimate yet. Check: ${toFix.join(', ')}.` : '';

    const summary = () => est ? summaryText(est, {
        example, region: region.name, users: read.users.value, machines: read.machines.value,
        discount: read.discount.value, isocDiscount: read.isocDiscount.value, paygPrice: read.payg.value,
        isocPrice: read.isoc.value, isocRetentionPrice: read.retention.value, edited, pricesChecked: PRICING_CHECKED,
        planChosen: f.plan !== 'auto', keepDefenderStreaming: f.keepDefenderStreaming, assumeFreeStaysFree: f.assumeFreeStaysFree,
        page: `${window.location.origin}${window.location.pathname}`,
    }) : '';

    return (
        <div className="tool-shell">
            <ToolCheck />
            <div className="tool-body">
                {/* One sentence for a screen reader, in place of the whole result on every change. */}
                <p className="tool-sr-only" role="status">{est ? spoken(est, example) : held}</p>

                <section className={styles.step} aria-labelledby="isoc-usage">
                    <h2 id="isoc-usage">1. Your usage</h2>
                    <p>Run this in the Sentinel workspace (Logs, or advanced hunting in the Defender portal) and copy the results.</p>
                    <ToolCode title="Usage query" code={USAGE_QUERY} what="the Usage query" />
                    <ToolArea
                        label="Query results"
                        value={text}
                        onChange={enter}
                        onPaste={(e) => {
                            // A paste replaces the example, wherever the cursor is in it.
                            if (!example) return;
                            e.preventDefault();
                            enter(e.clipboardData.getData('text/plain'));
                        }}
                        placeholder={'DataType\tIsBillable\tGBPerDay\nSecurityEvent\ttrue\t46.5'}
                        error={pasteError}
                        hint={parsed.rows.length
                            ? `Read ${count(parsed.rows.length, 'table')}, ${gb(volume)} a day${parsed.skipped ? `. Skipped ${count(parsed.skipped, 'line')} with no table name and number` : ''}.`
                            : 'Copied from the portal, as CSV or in plain columns. Nothing you paste leaves your browser.'}
                    />
                    {example && (
                        <ToolNote kind="info" title="Example data">
                            <p>A made-up tenant with {count(EXAMPLE_USERS, 'user')} and {count(EXAMPLE_MACHINES, 'machine')}. Paste your own results over it, then enter your users and machines.</p>
                        </ToolNote>
                    )}
                    {parsed.ambiguous.length > 0 && (
                        <ToolNote kind="warn" title="Check the comma"><p>{ambiguousText(parsed.ambiguous)}</p></ToolNote>
                    )}
                    <div className="tool-actions">
                        <button type="button" className="tool-button" disabled={!text} onClick={() => enter('')}>Clear</button>
                        <button type="button" className="tool-button" disabled={example} onClick={loadExample}>Load example</button>
                    </div>
                </section>

                <section className={styles.step} aria-labelledby="isoc-inputs">
                    <h2 id="isoc-inputs">2. Region, licences and prices</h2>
                    <div className="tool-grid">
                        <div className="tool-field">
                            <label htmlFor="isoc-region">Azure region of the workspace</label>
                            {/* Choosing a region takes its list prices, replacing any that were edited. */}
                            <select id="isoc-region" value={f.region} onChange={(e) => setF((p) => ({ ...p, region: e.target.value, ...listPrices(e.target.value) }))}>
                                {BANDS.filter((b) => REGIONS.some((r) => r.band === b.band)).map((b) => (
                                    <optgroup key={b.band} label={b.label}>
                                        {REGIONS.filter((r) => r.band === b.band).map((r) => <option key={r.region} value={r.region}>{r.name}</option>)}
                                    </optgroup>
                                ))}
                            </select>
                        </div>
                        <ToolSelect label="Sentinel plan today" value={f.plan} onChange={(v) => set('plan')(v as PlanChoice)} options={[
                            { value: 'auto', label: 'Cheapest for this volume' },
                            { value: 'payg', label: 'Pay-as-you-go' },
                            ...tiers.map((t) => ({
                                value: `tier-${t.gbPerDay}`,
                                label: `${t.gbPerDay.toLocaleString('en-GB')} GB/day tier${t.promo ? ', promotional' : ''}`,
                            })),
                        ]} />
                        <ToolInput label="Users with the Sentinel data grant" inputMode="numeric" value={f.users} onChange={set('users')} error={read.users.error}
                            hint={`Microsoft 365 E5, E7, A5, F5 or G5: ${gb(read.users.value * E5_GRANT_GB_PER_USER)} a day today, none under ISOC`} />
                        <ToolInput label="Defender for Servers Plan 2 machines" inputMode="numeric" value={f.machines} onChange={set('machines')} error={read.machines.error}
                            hint={`${gb(read.machines.value * P2_GRANT_GB_PER_MACHINE)} a day granted, today and under ISOC`} />
                        <ToolInput label="Discount on Sentinel (%)" inputMode="decimal" value={f.discount} onChange={set('discount')} error={read.discount.error}
                            hint="It does not carry over to ISOC, or come off the promotional tier" />
                        <ToolInput label="Discount on ISOC (%)" inputMode="decimal" value={f.isocDiscount} onChange={set('isocDiscount')} error={read.isocDiscount.error}
                            hint="Only one agreed for ISOC" />
                    </div>
                    <div className={styles.head}>
                        <div>
                            <h3>Unit prices</h3>
                            <p className="tool-hint">List prices for {region.name} in US dollars, read on {PRICING_CHECKED}. Change them for your currency or agreement.</p>
                        </div>
                        <button type="button" className="tool-button" disabled={!edited} onClick={() => setF((p) => ({ ...p, ...listPrices(p.region) }))}>Reset prices</button>
                    </div>
                    <div className="tool-grid">
                        <ToolInput label="Sentinel pay-as-you-go ($/GB)" inputMode="decimal" value={f.payg} onChange={set('payg')} error={read.payg.error} hint={listHint(f.payg, list.payg)} />
                        <ToolInput label="ISOC pay-as-you-go ($/GB)" inputMode="decimal" value={f.isoc} onChange={set('isoc')} error={read.isoc.error} hint={listHint(f.isoc, list.isoc)} />
                        <ToolInput label="ISOC Defender extended retention ($/GB)" inputMode="decimal" value={f.retention} onChange={set('retention')} error={read.retention.error}
                            hint={listHint(f.retention, list.retention)} />
                    </div>
                    <details className={styles.tiers}>
                        <summary>Commitment tier prices ($ a day)</summary>
                        <div className="tool-grid">
                            {tiers.map((t) => (
                                <ToolInput key={t.gbPerDay} label={`${t.gbPerDay.toLocaleString('en-GB')} GB/day${t.promo ? ', promotional' : ''}`} inputMode="decimal"
                                    value={f.tiers[t.gbPerDay]} onChange={setTier(t.gbPerDay)} error={t.field.error}
                                    hint={`${listHint(f.tiers[t.gbPerDay], list.tiers[t.gbPerDay])}${t.field.error ? '' : `, ${money(t.field.value / t.gbPerDay)}/GB`}`} />
                            ))}
                        </div>
                    </details>
                    {promoOffered && (
                        <Check id="isoc-promo" checked={promoOn} onChange={set('promo')} label="Include the 50 GB/day promotional tier">
                            {stage === 'open'
                                ? `Sign up by ${PROMO_SIGN_UP_BY}. The price is held to ${PROMO_PRICE_HELD_TO}.`
                                : `Sign-up closed on ${PROMO_SIGN_UP_BY}: tick this only if you are on the tier. The price is held to ${PROMO_PRICE_HELD_TO}.`}
                        </Check>
                    )}
                    <Check id="isoc-free" checked={f.assumeFreeStaysFree} onChange={set('assumeFreeStaysFree')} label="Free tables stay free under ISOC">
                        An assumption: no public page says it for <code>SecurityAlert</code>, <code>SecurityIncident</code> and other data that is free today. Untick it to see the range.
                    </Check>
                    <Check id="isoc-stream" checked={f.keepDefenderStreaming} onChange={set('keepDefenderStreaming')} label="Keep streaming Defender tables">
                        For retention past what Defender includes, at the ISOC Defender extended retention price.
                    </Check>
                </section>

                <section className={styles.step} aria-labelledby="isoc-estimate">
                    <div className={styles.head}>
                        <h2 id="isoc-estimate">3. Estimate{example && est ? ' for the example' : ''}</h2>
                        <CopyButton text={summary} label="Copy summary" name="Copy summary" what="the estimate and its assumptions" disabled={!est} />
                    </div>
                    {!est || !verdict ? <p>{held}</p> : (
                        <>
                            <div className={styles.cards}>
                                <div className={styles.card}>
                                    <h3>Sentinel today</h3>
                                    <strong>{money(est.perMonth.today)} a month</strong>
                                    <span>{money(est.todayPerDay)} a day on {f.plan === 'auto' ? 'the cheapest plan, ' : ''}{est.plan.label}{est.plan.promo ? '' : less(read.discount.value)}</span>
                                    <span>{gb(est.totalBilledToday)} a day billed after grants</span>
                                </div>
                                <div className={styles.card}>
                                    <h3>Under ISOC</h3>
                                    <strong>{range(est.perMonth.isocLow, est.perMonth.isocHigh)} a month</strong>
                                    <span>{range(est.isocLow, est.isocHigh)} a day at {price(read.isoc.value)}/GB{est.isocStreamedGb > 0 ? `, Defender data at ${price(read.retention.value)}/GB` : ''}{isocOff}</span>
                                    <span>{range(est.isocLowGb, est.isocHighGb, gb)} a day billed{est.isocStreamedGb > 0 ? `, ${gb(est.isocStreamedGb)} of it Defender data` : ''}</span>
                                </div>
                                <div className={`${styles.card} ${styles[verdict.outcome] ?? ''}`}>
                                    <h3>Difference</h3>
                                    <strong className={styles.title}>{verdict.title}</strong>
                                    <span>{verdict.detail}</span>
                                </div>
                            </div>

                            <ul className={styles.notes}>
                                <li>User grant, Sentinel only: {gb(est.e5.pool)} a day for {gb(est.e5.eligible)} of eligible data{est.e5.eligible > est.e5.pool ? `, so ${gb(est.e5.eligible - est.e5.pool)} is billed` : ', all covered'}.</li>
                                <li>Servers P2 grant, both: {gb(est.p2.pool)} a day for {gb(est.p2.eligible)} of eligible data{est.p2.eligible > est.p2.pool ? `, so ${gb(est.p2.eligible - est.p2.pool)} is billed` : ', all covered'}.</li>
                                {f.plan !== 'auto' && est.cheapest.perDay < est.plan.perDay - 0.005 && (
                                    <li>The {est.cheapest.label} costs {money((est.plan.perDay - est.cheapest.perDay) * 365 / 12)} a month less than your plan at this volume.</li>
                                )}
                                {est.isocHigh > est.isocLow && (
                                    <li>The low end of the ISOC range keeps the tables that are free today free. The high end bills them.</li>
                                )}
                                {est.unknown > 0 && (
                                    <li>{count(est.unknown, 'table')} not in the <Link href={TABLES_PAGE} prefetch={false}>tables reference</Link>, billed on both sides.</li>
                                )}
                            </ul>

                            <h3>Cost per table</h3>
                            <ToolTable caption="Cost per table today and under ISOC" columns={COLUMNS} rows={est.results} rowId={(r) => `usage-${r.table}`} />
                            <p className="tool-hint">
                                Today&apos;s cost per table is its share of the plan&apos;s cost, by GB billed. It is not a price from an invoice. Ingestion only: <a href="#what-it-leaves-out">what it leaves out</a>.
                            </p>
                        </>
                    )}
                </section>
            </div>
        </div>
    );
}
