import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
  type Accessor,
} from 'solid-js';
import {
  Card,
  EditorHeader,
  MultiSelect,
  PageHeader,
} from '../../components/ListUi';
import { t } from '../../i18n';
import {
  accountMap,
  addSecurityPrice,
  exchangeRates,
  openAccountDetail,
  openSecurityDetail,
  securityMap,
  selectSecurity,
  setActiveSection,
  workspace,
} from '../../stores/portfolioStore';
import styles from '../../styles/ui.module.css';
import {
  availableCurrencies,
  computeDividendEvents,
  computePositionBasis,
  computeValueSeries,
  defaultCurrency,
  holdingValueIn,
} from '../../utils/analytics';
import {
  formatAxisDay,
  formatMonthYearLong,
  formatPercent,
  formatSignedCurrency,
} from '../../utils/format';
import {
  buildAssetClassifier,
  FULL_WEIGHT,
  groupByAssetClass,
  type GroupableRow,
} from '../../utils/assetClasses';
import {
  computeAccountBalances,
  computeSecurityHoldings,
  type SecurityHolding,
} from '../../utils/holdings';
import {
  buildPerformanceModel,
  computeCostFlows,
  computeDividendIrr,
  performanceForRange,
} from '../../utils/performance';
import { createSort, sortRows } from '../../utils/sorting';
import {
  epochDayToIsoDate,
  formatCurrencyHecto,
  formatCurrencyQuote,
  isoDateToEpochDay,
  quoteStringToUnits,
  UnitConversionError,
} from '../../utils/units';
import TransactionsQuickModal from '../../components/TransactionsQuickModal';
import chartStyles from '../../styles/chart.module.css';
import ChartCard from './charts/ChartCard';
import AssetGroupList, {
  type HoldingSortKey,
  type ListGroup,
} from './AssetGroupList';
import PerformanceChart, {
  type PerformancePoint,
  type RangeContext,
} from './charts/PerformanceChart';

export default function HoldingsView() {
  const [mode, setMode] = createSignal<'list' | 'prices'>('list');
  const [portfolioChoice, setPortfolioChoice] = createSignal<ReadonlySet<string>>(
    new Set(),
  );

  const visiblePortfolios = createMemo(() => {
    return (workspace.client?.portfolios ?? []).filter((pf) => !pf.isRetired);
  });

  const portfolioFilter = createMemo<ReadonlySet<string> | null>(() => {
    const visible = visiblePortfolios();
    const chosen = visible.filter((pf) => portfolioChoice().has(pf.uuid));
    if (chosen.length === 0 || chosen.length === visible.length) return null;
    return new Set(chosen.map((pf) => pf.uuid));
  });

  const holdings = createMemo(() => {
    const client = workspace.client;
    if (!client) return [];
    const all = computeSecurityHoldings(client, portfolioFilter());
    return all.filter((h) => h.sharesNano !== 0n);
  });

  const hasAnyHoldings = () => {
    const client = workspace.client;
    if (!client) return false;
    if (portfolioFilter() === null) return holdings().length > 0;
    return computeSecurityHoldings(client, null).some((h) => h.sharesNano !== 0n);
  };

  const holdingSort = createSort<HoldingSortKey>({
    key: 'value',
    direction: 'desc',
  });

  const accountBalances = createMemo(() => {
    const client = workspace.client;
    if (!client) return [];
    const filter = portfolioFilter();
    const referenceAccounts =
      filter === null
        ? null
        : new Set(
            client.portfolios
              .filter((pf) => filter.has(pf.uuid) && pf.referenceAccount)
              .map((pf) => pf.referenceAccount as string),
          );
    return computeAccountBalances(client).filter(
      (bal) =>
        !bal.account.isRetired &&
        (referenceAccounts === null || referenceAccounts.has(bal.account.uuid)),
    );
  });

  const isEmptyPortfolio = () => {
    const client = workspace.client;
    return (
      !!client &&
      client.accounts.length === 0 &&
      client.portfolios.length === 0 &&
      client.securities.length === 0 &&
      client.transactions.length === 0
    );
  };

  const currencies = createMemo(() => {
    const client = workspace.client;
    return client ? availableCurrencies(client) : [];
  });

  const currency = createMemo(() => {
    const client = workspace.client;
    if (!client) return 'EUR';
    return defaultCurrency(client, currencies());
  });

  const analyticsOptions = createMemo(() => ({
    currency: currency(),
    fx: exchangeRates(),
    portfolioUuids: portfolioFilter(),
    nowMs: Date.now(),
  }));

  const cashBalances = createMemo(() => {
    const fx = exchangeRates();
    return accountBalances().flatMap((bal) => {
      const balanceHecto = fx.convert(
        bal.balanceHecto,
        bal.account.currencyCode,
        currency(),
        null,
      );
      return balanceHecto === null ? [] : [{ account: bal.account, balanceHecto }];
    });
  });

  const missingRates = createMemo(() => {
    const fx = exchangeRates();
    return currencies().filter((cur) => !fx.canConvert(cur, currency()));
  });

  interface HoldingRow {
    row: SecurityHolding;
    valueHecto: bigint | null;
    unconverted: boolean;
    costHecto: bigint | null;
    gainHecto: bigint | null;
    gainPercent: number | null;
  }

  const holdingData = createMemo<{ rows: HoldingRow[]; costComplete: boolean }>(() => {
    const client = workspace.client;
    if (!client) return { rows: [], costComplete: true };
    const opts = analyticsOptions();
    const basis = computePositionBasis(client, opts);
    let costComplete = true;

    const rows = holdings().map((row) => {
      const entry = basis.get(row.security.uuid);
      const value = holdingValueIn(row, opts);
      const unconverted = row.marketValueHecto !== null && value === null;
      if (unconverted || !(entry && entry.reliable && value !== null)) {
        costComplete = false;
      }
      const hasCost =
        !!entry && entry.reliable && entry.costHecto > 0n && row.sharesNano > 0n;
      const gain = hasCost && value !== null ? value - entry!.costHecto : null;
      return {
        row,
        valueHecto: value,
        unconverted,
        costHecto: hasCost ? entry!.costHecto : null,
        gainHecto: gain,
        gainPercent:
          gain !== null ? Number((gain * 10_000n) / entry!.costHecto) / 100 : null,
      };
    });

    return { rows, costComplete };
  });

  const holdingRows = () => holdingData().rows;

  interface ListSource extends GroupableRow {
    priceQuote: bigint | null;
    priceCurrency: string;
    gainPercent: number | null;
  }

  const classifier = createMemo(() => {
    const client = workspace.client;
    if (!client) return null;
    return buildAssetClassifier(client, {
      estimated: (kind) => t(`dash.assetClass.${kind}`),
      unassigned: t('dash.assetClass.unassigned'),
    });
  });

  const listGroups = createMemo<ListGroup[]>(() => {
    const cls = classifier();
    if (!cls) return [];

    const sources: ListSource[] = holdingRows().map((item) => ({
        security: item.row.security,
        sharesNano: item.row.sharesNano,
        valueHecto: item.valueHecto,
        costHecto: item.costHecto,
        gainHecto: item.gainHecto,
        priceQuote: item.row.latestPriceQuote,
        priceCurrency: item.row.latestPriceCurrency,
        gainPercent: item.gainPercent,
      }));

    const groups = groupByAssetClass(sources, cls).map<ListGroup>((group) => ({
      key: group.key,
      name: group.name,
      color: group.color,
      valueHecto: group.valueHecto,
      costHecto: group.costHecto,
      gainHecto: group.gainHecto,
      gainPercent: group.gainPercent,
      lines: group.lines.map((line) => ({
        key: `${group.key}:${line.row.security.uuid}`,
        name: line.row.security.name,
        sub: line.row.security.isin,
        splitLabel:
          line.weight < FULL_WEIGHT ? formatPercent(line.weight / 100) : null,
        securityUuid: line.row.security.uuid,
        accountUuid: null,
        sharesNano: line.sharesNano,
        priceDisplay:
          line.row.priceQuote !== null
            ? formatCurrencyQuote(line.row.priceQuote, line.row.priceCurrency)
            : null,
        priceSort: line.row.priceQuote,
        costHecto: line.costHecto,
        valueHecto: line.valueHecto,
        gainHecto: line.gainHecto,
        gainPercent: line.row.gainPercent,
      })),
    }));

    const cashLines = cashBalances()
      .map((bal) => ({
        key: `cash:${bal.account.uuid}`,
        name: bal.account.name,
        sub: null,
        splitLabel: null,
        securityUuid: null,
        accountUuid: bal.account.uuid,
        sharesNano: null,
        priceDisplay: null,
        priceSort: null,
        costHecto: null,
        valueHecto: bal.balanceHecto,
        gainHecto: null,
        gainPercent: null,
      }));
    if (cashLines.length > 0) {
      groups.push({
        key: '__cash__',
        name: t('dash.assetClass.cash'),
        color: null,
        valueHecto: cashLines.reduce((sum, line) => sum + line.valueHecto, 0n),
        costHecto: null,
        gainHecto: null,
        gainPercent: null,
        lines: cashLines,
      });
    }
    return groups;
  });

  const sortedGroups = createMemo<ListGroup[]>(() => {
    const state = holdingSort.state();
    const groups = sortRows(listGroups(), state, {
      name: (g) => g.name,
      shares: () => null,
      price: () => null,
      cost: (g) => g.costHecto,
      value: (g) => g.valueHecto,
      gain: (g) => g.gainHecto,
      weight: (g) => g.valueHecto,
    });
    return groups.map((group) => ({
      ...group,
      lines: sortRows(group.lines, state, {
        name: (l) => l.name,
        shares: (l) => l.sharesNano,
        price: (l) => l.priceSort,
        cost: (l) => l.costHecto,
        value: (l) => l.valueHecto,
        gain: (l) => l.gainHecto,
        weight: (l) => l.valueHecto,
      }),
    }));
  });

  const groupsTotal = () =>
    listGroups().reduce(
      (sum, group) =>
        group.valueHecto !== null && group.valueHecto > 0n
          ? sum + group.valueHecto
          : sum,
      0n,
    );

  const [expandedGroups, setExpandedGroups] = createSignal<ReadonlySet<string>>(
    new Set(),
  );

  const toggleGroup = (key: string) =>
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const allExpanded = () =>
    listGroups().length > 0 &&
    listGroups().every((group) => expandedGroups().has(group.key));
  const toggleAllGroups = () =>
    setExpandedGroups(
      allExpanded()
        ? new Set<string>()
        : new Set<string>(listGroups().map((group) => group.key)),
    );

  const costFlows = createMemo(() => {
    const client = workspace.client;
    return client ? computeCostFlows(client, analyticsOptions()) : [];
  });

  const dividendEvents = createMemo(() => {
    const client = workspace.client;
    return client ? computeDividendEvents(client, analyticsOptions()) : [];
  });

  const cashAccountUuids = createMemo(
    () =>
      new Set(
        cashBalances().map((bal) => bal.account.uuid),
      ),
  );

  const valueSeries = createMemo(() => {
    const client = workspace.client;
    return client
      ? computeValueSeries(client, analyticsOptions(), cashAccountUuids())
      : [];
  });

  const money = (hecto: bigint) => formatCurrencyHecto(hecto, currency());

  const performanceModel = createMemo(() => {
    const client = workspace.client;
    return client
      ? buildPerformanceModel(client, analyticsOptions(), cashAccountUuids(), valueSeries())
      : null;
  });

  let cachedPerfModel: ReturnType<typeof performanceModel> = null;
  let cachedPerfStart: number | null = null;
  let cachedPerfEnd = NaN;
  let cachedPerfResult: ReturnType<typeof performanceForRange> = null;

  const performanceIn = (startMs: number | null, endMs: number) => {
    const model = performanceModel();
    if (!model) return null;
    if (
      model === cachedPerfModel &&
      startMs === cachedPerfStart &&
      endMs === cachedPerfEnd
    ) {
      return cachedPerfResult;
    }
    const result = performanceForRange(model, startMs, endMs);
    cachedPerfModel = model;
    cachedPerfStart = startMs;
    cachedPerfEnd = endMs;
    cachedPerfResult = result;
    return result;
  };

  const performancePoints = createMemo<PerformancePoint[]>(() =>
    valueSeries().map((point) => ({
      x: point.epochMs,
      valueHecto: point.valueHecto,
      capitalHecto: point.capitalHecto,
      securitiesHecto: point.securitiesHecto,
      costHecto: point.costHecto,
      cashHecto: point.cashHecto,
      dateLabel: formatMonthYearLong(point.epochMs),
    })),
  );

  const rangeMetrics = (ctx: Accessor<RangeContext>) => {
    const sumDividends = createMemo(() => {
      const metrics = performanceIn(ctx().startMs, ctx().endMs);
      return {
        sum: metrics?.dividendsHecto ?? 0n,
        count: metrics?.dividendCount ?? 0,
      };
    });
    const yieldIrr = createMemo(() => {
      const rate = computeDividendIrr(
        costFlows(),
        dividendEvents(),
        ctx().startMs,
        ctx().endMs,
      );
      return rate === null ? null : rate * 100;
    });

    return (
      <>
        <div class={styles.metricCell}>
          <span class={styles.metricLabel}>{t('dash.capitalValue')}</span>
          <span class={styles.metricValue}>{money(ctx().end.capitalHecto)}</span>
          <span class={styles.metricSub}>
            {t('dash.costLine', { amount: money(ctx().end.costHecto) })}
            {!holdingData().costComplete ? ` ${t('dash.partialSuffix')}` : ''}
          </span>
        </div>

        <div class={styles.metricCell}>
          <span class={styles.metricLabel}>{t('dash.dividends')}</span>
          <span class={styles.metricValue}>{money(sumDividends().sum)}</span>
          <span class={styles.metricSub}>
            {t('dash.paymentCount', { count: sumDividends().count })}
          </span>
        </div>

        <div class={styles.metricCell}>
          <span class={styles.metricLabel}>{t('dash.yield')}</span>
          <span class={styles.metricValue}>
            {yieldIrr() !== null ? formatPercent(yieldIrr()!) : '–'}
          </span>
          <span class={styles.metricSub}>{t('dash.yieldIrr')}</span>
        </div>
      </>
    );
  };

  const selectedSecurity = createMemo(() => {
    const uuid = workspace.selectedSecurityUuid;
    return uuid ? (securityMap().get(uuid) ?? null) : null;
  });

  const recentPrices = createMemo(() => {
    const sec = selectedSecurity();
    if (!sec) return [];
    return [...sec.prices]
      .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0))
      .slice(0, 60);
  });

  const [priceDateDraft, setPriceDateDraft] = createSignal(
    new Date().toISOString().slice(0, 10),
  );
  const [priceValueDraft, setPriceValueDraft] = createSignal('');
  const [priceError, setPriceError] = createSignal<string | null>(null);

  createEffect(() => {
    selectedSecurity();
    setPriceError(null);
  });

  const [quickViewUuid, setQuickViewUuid] = createSignal<string | null>(null);
  const quickViewSecurity = createMemo(() => {
    const uuid = quickViewUuid();
    return uuid ? (securityMap().get(uuid) ?? null) : null;
  });

  const [quickAccountUuid, setQuickAccountUuid] = createSignal<string | null>(null);
  const quickViewAccount = createMemo(() => {
    const uuid = quickAccountUuid();
    return uuid ? (accountMap().get(uuid) ?? null) : null;
  });

  const openPrices = (uuid: string) => {
    selectSecurity(uuid);
    setMode('prices');
  };

  const handleAddPrice = (event: SubmitEvent) => {
    event.preventDefault();
    const sec = selectedSecurity();
    if (!sec) return;
    setPriceError(null);

    try {
      const epochDay = isoDateToEpochDay(priceDateDraft());
      const closeQuote = quoteStringToUnits(priceValueDraft());
      addSecurityPrice(sec.uuid, epochDay, closeQuote);
      setPriceValueDraft('');
    } catch (err) {
      setPriceError(
        err instanceof UnitConversionError || err instanceof Error
          ? err.message
          : t('holdings.errInvalidPrice'),
      );
    }
  };

  return (
    <div class={styles.viewFrame}>
      <Show when={quickViewAccount()}>
        {(acc) => (
          <TransactionsQuickModal
            account={acc()}
            onClose={() => setQuickAccountUuid(null)}
            onOpenDetail={() => {
              const uuid = acc().uuid;
              setQuickAccountUuid(null);
              openAccountDetail(uuid);
            }}
          />
        )}
      </Show>

      <Show when={quickViewSecurity()}>
        {(sec) => (
          <TransactionsQuickModal
            security={sec()}
            onClose={() => setQuickViewUuid(null)}
            onOpenDetail={() => {
              const uuid = sec().uuid;
              setQuickViewUuid(null);
              openSecurityDetail(uuid);
            }}
            onOpenPrices={() => {
              const uuid = sec().uuid;
              setQuickViewUuid(null);
              openPrices(uuid);
            }}
          />
        )}
      </Show>

      <Show
        when={mode() === 'prices' && selectedSecurity()}
        fallback={
          <>
            <PageHeader title={t('nav.holdings')}>
              <MultiSelect
                options={visiblePortfolios().map((pf) => ({
                  value: pf.uuid,
                  label: pf.name,
                }))}
                selected={portfolioChoice()}
                onChange={setPortfolioChoice}
                allLabel={t('holdings.allDepots')}
                ariaLabel={t('holdings.filterAria')}
                summary={(count) => t('dash.depotsSelected', { count })}
              />
            </PageHeader>

            <div class={styles.pageBody}>
              <Show when={isEmptyPortfolio()}>
                <section class={styles.onboarding}>
                  <h2>{t('holdings.onboardTitle')}</h2>
                  <p>{t('holdings.onboardText')}</p>
                  <button
                    type="button"
                    class={styles.btn}
                    onClick={() => setActiveSection('accounts')}
                  >
                    {t('holdings.onboardAction')}
                  </button>
                </section>
              </Show>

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
                when={performancePoints().length > 0}
                fallback={
                  <ChartCard title={t('dash.chart.total')} wide>
                    <div class={chartStyles.chartEmpty}>
                      {t('dash.chart.noData')}
                    </div>
                  </ChartCard>
                }
              >
                <PerformanceChart
                  points={performancePoints()}
                  title={t('dash.chart.total')}
                  capitalLabel={t('dash.capitalValue')}
                  ariaLabel={t('dash.aria.value')}
                  rangeAria={t('dash.range.aria')}
                  rangeText={(key) => t(`dash.rangeText.${key}`)}
                  formatMoney={money}
                  formatSigned={(hecto) => formatSignedCurrency(hecto, currency())}
                  formatPercent={(value) => formatPercent(value, true)}
                  formatAxisDate={formatAxisDay}
                  metrics={rangeMetrics}
                  performance={performanceIn}
                />
              </Show>

              <section class={styles.section}>
                <div class={styles.sectionHeader}>
                  <h2>{t('dash.groups.title')}</h2>
                  <span class={styles.count}>{sortedGroups().length}</span>
                  <Show when={sortedGroups().length > 0}>
                    <button
                      type="button"
                      class={`${styles.btnOutline} ${styles.btnSm} ${styles.sectionAction}`}
                      onClick={toggleAllGroups}
                    >
                      {allExpanded()
                        ? t('dash.groups.collapseAll')
                        : t('dash.groups.expandAll')}
                    </button>
                  </Show>
                </div>
                <Show
                  when={
                    classifier()?.source === 'estimated' && sortedGroups().length > 0
                  }
                >
                  <p class={chartStyles.scopeHint}>
                    {t('dash.groups.estimatedHint')}
                  </p>
                </Show>
                <Show
                  when={sortedGroups().length > 0}
                  fallback={
                    <div class={styles.emptyState}>
                      <Show
                        when={hasAnyHoldings()}
                        fallback={
                          <>
                            <p>{t('dash.emptyHoldings')}</p>
                            <button
                              type="button"
                              class={styles.btnOutline}
                              onClick={() => setActiveSection('transactions')}
                            >
                              {t('dash.addTransactionAction')}
                            </button>
                          </>
                        }
                      >
                        {t('holdings.empty')}
                      </Show>
                    </div>
                  }
                >
                  <AssetGroupList
                    groups={sortedGroups()}
                    totalHecto={groupsTotal()}
                    sort={holdingSort}
                    expanded={expandedGroups()}
                    onToggle={toggleGroup}
                    onOpenSecurity={openSecurityDetail}
                    onOpenTransactions={setQuickViewUuid}
                    onOpenAccount={openAccountDetail}
                    onOpenAccountTransactions={setQuickAccountUuid}
                    money={money}
                    signed={(hecto) => formatSignedCurrency(hecto, currency())}
                    percent={formatPercent}
                  />
                </Show>
              </section>

            </div>
          </>
        }
      >
        {(sec) => (
          <>
            <EditorHeader
              parentLabel={t('nav.holdings')}
              onBack={() => setMode('list')}
              title={`${t('holdings.priceHistory')} · ${sec().name}`}
            >
              <button type="submit" form="price-form" class={styles.btn}>
                {t('holdings.priceSave')}
              </button>
            </EditorHeader>

            <div class={styles.editorBody}>
              <form
                id="price-form"
                class={styles.formGrid}
                onSubmit={handleAddPrice}
              >
                <Show when={priceError()}>
                  {(msg) => (
                    <div class={styles.inlineError} role="alert">
                      {msg()}
                    </div>
                  )}
                </Show>
                <div class={styles.fieldRow}>
                  <div class={styles.field}>
                    <label for="quote-date">{t('holdings.priceDate')}</label>
                    <input
                      id="quote-date"
                      type="date"
                      value={priceDateDraft()}
                      onInput={(e) => setPriceDateDraft(e.currentTarget.value)}
                    />
                  </div>
                  <div class={styles.field}>
                    <label for="quote-close">
                      {t('holdings.priceClose', {
                        currency: sec().currencyCode || 'EUR',
                      })}
                    </label>
                    <input
                      id="quote-close"
                      class={styles.monoInput}
                      type="text"
                      placeholder={t('holdings.pricePlaceholder')}
                      value={priceValueDraft()}
                      onInput={(e) => setPriceValueDraft(e.currentTarget.value)}
                    />
                  </div>
                </div>
              </form>

              <Card>
                <Show
                  when={recentPrices().length > 0}
                  fallback={
                    <div class={styles.emptyState}>
                      {t('holdings.priceHistoryEmpty')}
                    </div>
                  }
                >
                  <table class={`${styles.dataTable} ${styles.keepMobileHead}`}>
                    <thead>
                      <tr>
                        <th>{t('common.date')}</th>
                        <th class={styles.num}>{t('holdings.colClose')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={recentPrices()}>
                        {(price) => (
                          <tr style={{ cursor: 'default' }}>
                            <td>{epochDayToIsoDate(price.date)}</td>
                            <td class={styles.num}>
                              {formatCurrencyQuote(
                                price.close,
                                sec().currencyCode ?? '',
                              )}
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </Show>
              </Card>
            </div>
          </>
        )}
      </Show>
    </div>
  );
}
