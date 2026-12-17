import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js';
import {
  Card,
  MobileTableBar,
  PAGE_SIZE,
  PageHeader,
  SearchField,
  ShowMore,
  SortableTh,
} from '../../components/ListUi';
import SecurityLink from '../../components/SecurityLink';
import { t } from '../../i18n';
import {
  accountMap,
  exchangeRates,
  securityMap,
  setActiveSection,
  workspace,
} from '../../stores/portfolioStore';
import styles from '../../styles/ui.module.css';
import { PTransactionType } from '../../types/portfolioModel';
import {
  availableCurrencies,
  computeTaxReport,
  defaultCurrency,
  summarizeIncome,
  type TaxEvent,
} from '../../utils/analytics';
import { formatIsoDate, formatMonthShort, hectoToNumber } from '../../utils/format';
import { createSort, sortRows } from '../../utils/sorting';
import { transactionTypeLabel } from '../../utils/transactionTypes';
import { formatCurrencyHecto } from '../../utils/units';
import BarChart, { type Bar } from '../holdings/charts/BarChart';
import ChartCard from '../holdings/charts/ChartCard';
import chartStyles from '../../styles/chart.module.css';

type EventSortKey = 'date' | 'kind' | 'source' | 'amount';

export default function TaxesView() {
  const [view, setView] = createSignal<'year' | 'month'>('year');

  const currencies = createMemo(() => {
    const client = workspace.client;
    return client ? availableCurrencies(client) : [];
  });

  const currency = createMemo(() => {
    const client = workspace.client;
    if (!client) return 'EUR';
    return defaultCurrency(client, currencies());
  });

  const report = createMemo(() => {
    const client = workspace.client;
    return client
      ? computeTaxReport(client, { currency: currency(), fx: exchangeRates() })
      : { events: [], missingCurrencies: [] };
  });
  const events = () => report().events;
  const missingRates = () => report().missingCurrencies;

  const money = (hecto: bigint) => formatCurrencyHecto(hecto, currency());

  const taxSummary = createMemo(() => {
    let paidHecto = 0n;
    let refundedHecto = 0n;
    const burdenEvents: { epochMs: number; amountHecto: bigint }[] = [];
    for (const event of events()) {
      if (event.amountHecto < 0n) paidHecto -= event.amountHecto;
      else if (event.amountHecto > 0n) refundedHecto += event.amountHecto;
      burdenEvents.push({
        epochMs: event.epochMs,
        amountHecto: -event.amountHecto,
      });
    }
    return {
      paidHecto,
      refundedHecto,
      burdenStats: summarizeIncome(burdenEvents, Date.now()),
    };
  });

  const burdenStats = () => taxSummary().burdenStats;
  const paidHecto = () => taxSummary().paidHecto;
  const refundedHecto = () => taxSummary().refundedHecto;

  const bars = createMemo<Bar[]>(() => {
    const buckets = view() === 'year' ? burdenStats().yearly : burdenStats().monthly;
    return buckets.map((bucket) => ({
      key: bucket.key,
      label:
        bucket.month === null
          ? String(bucket.year)
          : formatMonthShort(bucket.year, bucket.month),
      value: Math.max(hectoToNumber(bucket.amountHecto), 0),
      display: money(bucket.amountHecto),
    }));
  });

  const hasChartData = () => bars().some((bar) => bar.value > 0);

  const kindLabel = (event: TaxEvent) =>
    event.source === 'booking'
      ? transactionTypeLabel(event.txType)
      : t('tax.withheldOn', { type: transactionTypeLabel(event.txType) });

  const sourceName = (event: TaxEvent) => {
    if (event.securityUuid) {
      return securityMap().get(event.securityUuid)?.name ?? event.securityUuid;
    }
    if (event.accountUuid) {
      return accountMap().get(event.accountUuid)?.name ?? event.accountUuid;
    }
    return '–';
  };

  const formatDate = formatIsoDate;

  const [query, setQuery] = createSignal('');

  const filteredEvents = createMemo(() => {
    const list = events();
    const term = query().trim().toLowerCase();
    if (!term) return list;
    return list.filter((event) =>
      [
        formatDate(event.epochMs),
        kindLabel(event),
        sourceName(event),
        money(event.amountHecto),
      ].some((value) => value.toLowerCase().includes(term)),
    );
  });

  const sort = createSort<EventSortKey>({ key: 'date', direction: 'desc' });
  const sortedEvents = createMemo(() =>
    sortRows(filteredEvents(), sort.state(), {
      date: (event) => event.epochMs,
      kind: (event) => kindLabel(event),
      source: (event) => sourceName(event),
      amount: (event) => event.amountHecto,
    }),
  );

  const [limit, setLimit] = createSignal(PAGE_SIZE);
  createEffect(on([query, () => sort.state()], () => setLimit(PAGE_SIZE), { defer: true }));
  const visibleEvents = createMemo(() => sortedEvents().slice(0, limit()));

  const isRefund = (event: TaxEvent) =>
    event.source === 'booking' && event.txType === PTransactionType.TAX_REFUND;

  return (
    <div class={styles.viewFrame}>
      <PageHeader title={t('nav.taxes')} count={events().length} />

      <div class={styles.pageBody}>
        <Show when={missingRates().length > 0}>
          <div class={styles.noticeBar} role="status">
            <span>{t('fx.missing', { currencies: missingRates().join(', ') })}</span>
            <button
              type="button"
              class={`${styles.btnOutline} ${styles.btnSm}`}
              onClick={() => setActiveSection('settings')}
            >
              {t('nav.settings')}
            </button>
          </div>
        </Show>

        <Show
          when={events().length > 0}
          fallback={<div class={styles.emptyState}>{t('tax.empty')}</div>}
        >
          <section class={styles.metrics}>
            <div class={styles.metricCell}>
              <span class={styles.metricLabel}>{t('tax.paid')}</span>
              <span class={styles.metricValue}>{money(paidHecto())}</span>
            </div>
            <div class={styles.metricCell}>
              <span class={styles.metricLabel}>{t('tax.refunded')}</span>
              <span class={styles.metricValue}>{money(refundedHecto())}</span>
            </div>
            <div class={styles.metricCell}>
              <span class={styles.metricLabel}>{t('tax.net')}</span>
              <span class={styles.metricValue}>{money(paidHecto() - refundedHecto())}</span>
            </div>
            <div class={styles.metricCell}>
              <span class={styles.metricLabel}>{t('tax.ttm')}</span>
              <span class={styles.metricValue}>{money(burdenStats().ttmHecto)}</span>
              <span class={styles.metricSub}>
                {t('dash.paymentCount', { count: burdenStats().ttmCount })}
              </span>
            </div>
          </section>

          <ChartCard
            title={t('tax.chartTitle')}
            wide
            controls={
              <div
                class={styles.segmentedTabs}
                role="group"
                aria-label={t('dash.div.viewAria')}
              >
                <button
                  type="button"
                  class={`${styles.segmentedBtn} ${
                    view() === 'year' ? styles.segmentedBtnActive : ''
                  }`}
                  aria-pressed={view() === 'year'}
                  onClick={() => setView('year')}
                >
                  {t('dash.div.byYear')}
                </button>
                <button
                  type="button"
                  class={`${styles.segmentedBtn} ${
                    view() === 'month' ? styles.segmentedBtnActive : ''
                  }`}
                  aria-pressed={view() === 'month'}
                  onClick={() => setView('month')}
                >
                  {t('dash.div.byMonth')}
                </button>
              </div>
            }
          >
            <Show
              when={hasChartData()}
              fallback={<div class={chartStyles.chartEmpty}>{t('dash.chart.noData')}</div>}
            >
              <BarChart
                bars={bars()}
                ariaLabel={t('tax.chartTitle')}
                color="var(--trend-down)"
              />
            </Show>
          </ChartCard>

          <section class={styles.section}>
            <div class={styles.sectionHeader}>
              <h2>{t('tax.listTitle')}</h2>
              <span class={styles.count}>{filteredEvents().length}</span>
              <div class={styles.sectionAction}>
                <SearchField
                  value={query()}
                  placeholder={t('tax.searchPlaceholder')}
                  onInput={setQuery}
                />
              </div>
            </div>
            <Card>
              <Show
                when={filteredEvents().length > 0}
                fallback={
                  <div class={styles.emptyState}>
                    <p>{t('list.noMatches')}</p>
                    <button
                      type="button"
                      class={styles.btnOutline}
                      onClick={() => setQuery('')}
                    >
                      {t('common.resetFilters')}
                    </button>
                  </div>
                }
              >
              <MobileTableBar
                sort={sort}
                sortOptions={[
                  { key: 'date', label: t('common.date'), defaultDirection: 'desc' },
                  { key: 'amount', label: t('div.amount'), defaultDirection: 'desc' },
                  { key: 'source', label: t('income.colSource'), defaultDirection: 'asc' },
                  { key: 'kind', label: t('income.colType'), defaultDirection: 'asc' },
                ]}
              />
              <table class={styles.dataTable}>
                <thead>
                  <tr>
                    <SortableTh label={t('common.date')} sortKey="date" sort={sort} />
                    <SortableTh label={t('income.colType')} sortKey="kind" sort={sort} />
                    <SortableTh label={t('income.colSource')} sortKey="source" sort={sort} />
                    <SortableTh label={t('div.amount')} sortKey="amount" sort={sort} numeric />
                  </tr>
                </thead>
                <tbody>
                  <For each={visibleEvents()}>
                    {(event) => (
                      <tr style={{ cursor: 'default' }}>
                        <td class={`${styles.dateCell} ${styles.mInline}`}>{formatDate(event.epochMs)}</td>
                        <td class={styles.mInline}>
                          <span class={styles.badge}>{kindLabel(event)}</span>
                        </td>
                        <td class={`${styles.primaryCell} ${styles.mPrimary}`}>
                          <Show when={event.securityUuid} fallback={sourceName(event)}>
                            <SecurityLink
                              uuid={event.securityUuid!}
                              name={sourceName(event)}
                            />
                          </Show>
                        </td>
                        <td
                          class={`${styles.num} ${styles.mHero} ${
                            isRefund(event) || event.amountHecto > 0n
                              ? styles.positiveNum
                              : styles.negativeNum
                          }`}
                        >
                          {money(event.amountHecto)}
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
              </Show>
            </Card>
            <ShowMore
              shown={visibleEvents().length}
              total={sortedEvents().length}
              onMore={() => setLimit((value) => value + PAGE_SIZE)}
            />
          </section>
        </Show>
      </div>
    </div>
  );
}
