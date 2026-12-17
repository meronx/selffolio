import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js';
import {
  Card,
  MobileTableBar,
  MultiSelect,
  PAGE_SIZE,
  PageHeader,
  SearchField,
  ShowMore,
  SortableTh,
  Tabs,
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
import {
  availableCurrencies,
  computeIncomeReport,
  defaultCurrency,
  summarizeIncome,
  type IncomeKind,
} from '../../utils/analytics';
import { formatIsoDate, formatMonthShort, hectoToNumber } from '../../utils/format';
import { createSort, sortRows } from '../../utils/sorting';
import { formatCurrencyHecto } from '../../utils/units';
import BarChart, { type Bar } from '../holdings/charts/BarChart';
import ChartCard from '../holdings/charts/ChartCard';
import chartStyles from '../../styles/chart.module.css';

type IncomeTab = 'all' | 'dividends' | 'interest';
type EventSortKey = 'date' | 'kind' | 'source' | 'amount';

const KIND_LABELS: Record<IncomeKind, 'tx.type.dividend' | 'tx.type.interest' | 'tx.type.interestCharge'> = {
  dividend: 'tx.type.dividend',
  interest: 'tx.type.interest',
  interestCharge: 'tx.type.interestCharge',
};

export default function IncomeView() {
  const [tab, setTab] = createSignal<IncomeTab>('all');
  const [view, setView] = createSignal<'year' | 'month'>('year');
  const [portfolioChoice, setPortfolioChoice] = createSignal<ReadonlySet<string>>(
    new Set(),
  );

  const visiblePortfolios = createMemo(() =>
    (workspace.client?.portfolios ?? []).filter((pf) => !pf.isRetired),
  );

  const portfolioFilter = createMemo<ReadonlySet<string> | null>(() => {
    const visible = visiblePortfolios();
    const chosen = visible.filter((pf) => portfolioChoice().has(pf.uuid));
    if (chosen.length === 0 || chosen.length === visible.length) return null;
    return new Set(chosen.map((pf) => pf.uuid));
  });

  const referenceAccounts = createMemo<ReadonlySet<string> | null>(() => {
    const filter = portfolioFilter();
    if (filter === null) return null;
    return new Set(
      visiblePortfolios()
        .filter((pf) => filter.has(pf.uuid) && pf.referenceAccount)
        .map((pf) => pf.referenceAccount as string),
    );
  });

  const currencies = createMemo(() => {
    const client = workspace.client;
    return client ? availableCurrencies(client) : [];
  });

  const currency = createMemo(() => {
    const client = workspace.client;
    if (!client) return 'EUR';
    return defaultCurrency(client, currencies());
  });

  const options = createMemo(() => ({
    currency: currency(),
    fx: exchangeRates(),
    portfolioUuids: portfolioFilter(),
    nowMs: Date.now(),
  }));

  const report = createMemo(() => {
    const client = workspace.client;
    return client
      ? computeIncomeReport(
          client,
          options(),
          { dividends: true, interest: true },
          referenceAccounts(),
        )
      : { events: [], missingCurrencies: [] };
  });
  const allEvents = () => report().events;
  const missingRates = () => report().missingCurrencies;

  const events = createMemo(() => {
    const current = tab();
    if (current === 'all') return allEvents();
    return allEvents().filter((event) =>
      current === 'dividends' ? event.kind === 'dividend' : event.kind !== 'dividend',
    );
  });

  const incomeSummary = createMemo(() => {
    const list = allEvents();
    let dividendCount = 0;
    let dividendsHecto = 0n;
    let interestHecto = 0n;
    for (const event of list) {
      if (event.kind === 'dividend') {
        dividendCount += 1;
        dividendsHecto += event.amountHecto;
      } else {
        interestHecto += event.amountHecto;
      }
    }
    return {
      allCount: list.length,
      dividendCount,
      interestCount: list.length - dividendCount,
      dividendsHecto,
      interestHecto,
      allHecto: dividendsHecto + interestHecto,
    };
  });

  const tabs = createMemo(() => {
    const s = incomeSummary();
    return [
      { key: 'all' as const, label: t('income.tabAll'), count: s.allCount },
      { key: 'dividends' as const, label: t('income.tabDividends'), count: s.dividendCount },
      { key: 'interest' as const, label: t('income.tabInterest'), count: s.interestCount },
    ];
  });

  const stats = createMemo(() => summarizeIncome(events(), options().nowMs));

  const money = (hecto: bigint) => formatCurrencyHecto(hecto, currency());

  const totalHecto = () => {
    const s = incomeSummary();
    return tab() === 'all'
      ? s.allHecto
      : tab() === 'dividends'
        ? s.dividendsHecto
        : s.interestHecto;
  };

  const bars = createMemo<Bar[]>(() => {
    const buckets = view() === 'year' ? stats().yearly : stats().monthly;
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

  const sourceName = (event: { kind: IncomeKind; securityUuid: string | null; accountUuid: string | null }) => {
    if (event.kind === 'dividend') {
      return event.securityUuid
        ? (securityMap().get(event.securityUuid)?.name ?? event.securityUuid)
        : '–';
    }
    return event.accountUuid
      ? (accountMap().get(event.accountUuid)?.name ?? event.accountUuid)
      : '–';
  };

  const [query, setQuery] = createSignal('');

  const filteredEvents = createMemo(() => {
    const list = events();
    const term = query().trim().toLowerCase();
    if (!term) return list;
    return list.filter((event) =>
      [
        formatIsoDate(event.epochMs),
        t(KIND_LABELS[event.kind]),
        sourceName(event),
        money(event.amountHecto),
      ].some((value) => value.toLowerCase().includes(term)),
    );
  });

  const sort = createSort<EventSortKey>({ key: 'date', direction: 'desc' });
  const sortedEvents = createMemo(() =>
    sortRows(filteredEvents(), sort.state(), {
      date: (event) => event.epochMs,
      kind: (event) => t(KIND_LABELS[event.kind]),
      source: (event) => sourceName(event),
      amount: (event) => event.amountHecto,
    }),
  );

  const [limit, setLimit] = createSignal(PAGE_SIZE);
  createEffect(
    on([tab, portfolioChoice, query, () => sort.state()], () => setLimit(PAGE_SIZE), {
      defer: true,
    }),
  );
  const visibleEvents = createMemo(() => sortedEvents().slice(0, limit()));

  const changeTab = (next: IncomeTab) => {
    setTab(next);
  };

  const formatDate = formatIsoDate;

  const chartTitle = () =>
    tab() === 'dividends'
      ? t('income.tabDividends')
      : tab() === 'interest'
        ? t('income.tabInterest')
        : t('nav.income');

  const emptyText = () =>
    tab() === 'dividends'
      ? t('div.empty')
      : tab() === 'interest'
        ? t('income.emptyInterest')
        : t('income.emptyAll');

  const amountClass = (amount: bigint) =>
    amount < 0n ? styles.negativeNum : styles.positiveNum;

  return (
    <div class={styles.viewFrame}>
      <PageHeader title={t('nav.income')} count={allEvents().length}>
        <Show when={visiblePortfolios().length > 1}>
          <MultiSelect
            options={visiblePortfolios().map((pf) => ({ value: pf.uuid, label: pf.name }))}
            selected={portfolioChoice()}
            onChange={setPortfolioChoice}
            allLabel={t('holdings.allDepots')}
            ariaLabel={t('holdings.filterAria')}
            summary={(count) => t('dash.depotsSelected', { count })}
          />
        </Show>
      </PageHeader>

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

        <Tabs
          tabs={tabs()}
          value={tab()}
          onChange={changeTab}
          ariaLabel={t('income.tabsAria')}
        />

        <div role="tabpanel" aria-label={chartTitle()} class={styles.tabPanel}>
          <Show
            when={events().length > 0}
            fallback={<div class={styles.emptyState}>{emptyText()}</div>}
          >
            <section class={styles.metrics}>
              <div class={styles.metricCell}>
                <span class={styles.metricLabel}>{t('div.total')}</span>
                <span class={styles.metricValue}>{money(totalHecto())}</span>
                <span class={styles.metricSub}>
                  {t('dash.paymentCount', { count: events().length })}
                </span>
              </div>
              <Show when={tab() === 'all'}>
                <div class={styles.metricCell}>
                  <span class={styles.metricLabel}>{t('income.dividendsTotal')}</span>
                  <span class={styles.metricValue}>
                    {money(incomeSummary().dividendsHecto)}
                  </span>
                  <span class={styles.metricSub}>
                    {t('dash.paymentCount', { count: incomeSummary().dividendCount })}
                  </span>
                </div>
                <div class={styles.metricCell}>
                  <span class={styles.metricLabel}>{t('income.interestTotal')}</span>
                  <span class={styles.metricValue}>
                    {money(incomeSummary().interestHecto)}
                  </span>
                  <span class={styles.metricSub}>
                    {t('dash.paymentCount', { count: incomeSummary().interestCount })}
                  </span>
                </div>
              </Show>
              <div class={styles.metricCell}>
                <span class={styles.metricLabel}>{t('div.ttm')}</span>
                <span class={styles.metricValue}>{money(stats().ttmHecto)}</span>
                <span class={styles.metricSub}>
                  {t('dash.paymentCount', { count: stats().ttmCount })}
                </span>
              </div>
            </section>

            <ChartCard
              title={chartTitle()}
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
                <BarChart bars={bars()} ariaLabel={t('dash.aria.dividends')} />
              </Show>
            </ChartCard>

            <section class={styles.section}>
              <div class={styles.sectionHeader}>
                <h2>{t('div.payments')}</h2>
                <span class={styles.count}>{filteredEvents().length}</span>
                <div class={styles.sectionAction}>
                  <SearchField
                    value={query()}
                    placeholder={t('income.searchPlaceholder')}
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
                    ...(tab() !== 'dividends'
                      ? [{ key: 'kind' as const, label: t('income.colType'), defaultDirection: 'asc' as const }]
                      : []),
                  ]}
                />
                <table class={styles.dataTable}>
                  <thead>
                    <tr>
                      <SortableTh label={t('common.date')} sortKey="date" sort={sort} />
                      <Show when={tab() !== 'dividends'}>
                        <SortableTh label={t('income.colType')} sortKey="kind" sort={sort} />
                      </Show>
                      <SortableTh label={t('income.colSource')} sortKey="source" sort={sort} />
                      <SortableTh label={t('div.amount')} sortKey="amount" sort={sort} numeric />
                    </tr>
                  </thead>
                  <tbody>
                    <For each={visibleEvents()}>
                      {(event) => (
                        <tr style={{ cursor: 'default' }}>
                          <td class={`${styles.dateCell} ${styles.mInline}`}>{formatDate(event.epochMs)}</td>
                          <Show when={tab() !== 'dividends'}>
                            <td class={styles.mInline}>
                              <span class={styles.badge}>{t(KIND_LABELS[event.kind])}</span>
                            </td>
                          </Show>
                          <td class={`${styles.primaryCell} ${styles.mPrimary}`}>
                            <Show
                              when={event.kind === 'dividend' && event.securityUuid}
                              fallback={sourceName(event)}
                            >
                              <SecurityLink
                                uuid={event.securityUuid!}
                                name={sourceName(event)}
                              />
                            </Show>
                          </td>
                          <td class={`${styles.num} ${styles.mHero} ${amountClass(event.amountHecto)}`}>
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
    </div>
  );
}
