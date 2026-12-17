import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js';
import ListToolbar from '../../components/ListToolbar';
import { createTransactionEditing } from '../../components/transactionEditing';
import {
  BulkBar,
  DeleteButton,
  EditButton,
  MobileTableBar,
  SelectCell,
  SelectHeaderCell,
  EditorHeader,
  PAGE_SIZE,
  SearchField,
  ShowMore,
  SortableTh,
  Tabs,
} from '../../components/ListUi';
import { t } from '../../i18n';
import {
  accountMap,
  addSecurityPrice,
  exchangeRates,
  portfolioMap,
  workspace,
} from '../../stores/portfolioStore';
import editorStyles from '../../styles/ui.module.css';
import {
  PTransactionType,
  type PSecurity,
  type PTransaction,
} from '../../types/portfolioModel';
import { computePositionBasis } from '../../utils/analytics';
import { formatAxisDay, formatPercent } from '../../utils/format';
import { computeSecurityHoldings } from '../../utils/holdings';
import { createSelection } from '../../utils/selection';
import { createSort, sortRows } from '../../utils/sorting';
import { transactionTypeLabel } from '../../utils/transactionTypes';
import {
  epochDayToIsoDate,
  formatCurrencyHecto,
  formatCurrencyQuote,
  isoDateToEpochDay,
  nanoToSharesString,
  quoteStringToUnits,
  UnitConversionError,
} from '../../utils/units';
import DetailChart from '../../components/detail/DetailChart';
import styles from '../../components/detail/detail.module.css';
import type { ChartEvent, EventKind } from '../../components/detail/chartTypes';
import {
  epochMsToIsoDate,
  formatDay,
  KIND_CLASS,
  RANGE_TEXT_KEYS,
  txDayMs,
} from '../../components/detail/detailShared';
import { buildPriceSeries, collectSecurityEvents } from './securityEvents';

const LEGEND: { kind: EventKind; type: PTransactionType }[] = [
  { kind: 'buy', type: PTransactionType.PURCHASE },
  { kind: 'sell', type: PTransactionType.SALE },
  { kind: 'dividend', type: PTransactionType.DIVIDEND },
];

export default function SecurityDetail(props: {
  security: PSecurity;
  onBack: () => void;
  onEdit: () => void;
}) {
  const client = () => workspace.client;
  const currency = () =>
    props.security.currencyCode || client()?.baseCurrency || 'EUR';

  const points = createMemo(() => buildPriceSeries(props.security));
  const events = createMemo(() =>
    collectSecurityEvents(client()?.transactions ?? [], props.security.uuid),
  );

  interface TxRow {
    tx: PTransaction;
    x: number;
    priceQuote: bigint | null;
  }
  const txRows = createMemo<TxRow[]>(() => {
    const priceByTx = new Map(events().map((event) => [event.uuid, event.priceQuote]));
    return (client()?.transactions ?? [])
      .filter((tx) => tx.security === props.security.uuid && tx.date !== null)
      .map((tx) => ({
        tx,
        x: txDayMs(tx.date!.seconds),
        priceQuote: priceByTx.get(tx.uuid) ?? null,
      }))
      .sort((a, b) => b.x - a.x);
  });

  const [query, setQuery] = createSignal('');
  const [typeFilter, setTypeFilter] = createSignal('ALL');

  const availableTypes = createMemo(() => [
    ...new Set(txRows().map((row) => row.tx.type)),
  ]);

  const holding = createMemo(() => {
    const c = client();
    if (!c) return null;
    return computeSecurityHoldings(c, null, props.security.uuid)[0] ?? null;
  });

  const basis = createMemo(() => {
    const c = client();
    if (!c) return null;
    return (
      computePositionBasis(
        c,
        {
          currency: currency(),
          fx: exchangeRates(),
          portfolioUuids: null,
          nowMs: Date.now(),
        },
        props.security.uuid,
      ).get(props.security.uuid) ?? null
    );
  });

  const hasPosition = () => (holding()?.sharesNano ?? 0n) > 0n;

  const gain = createMemo(() => {
    const h = holding();
    const b = basis();
    if (!h || !b || !b.reliable || h.marketValueHecto === null) return null;
    if (h.sharesNano <= 0n || b.costHecto <= 0n) return null;
    const amount = h.marketValueHecto - b.costHecto;
    return {
      amount,
      percent: Number((amount * 10_000n) / b.costHecto) / 100,
    };
  });

  const averageCost = createMemo(() => {
    const h = holding();
    const b = basis();
    if (!h || !b || h.sharesNano <= 0n) return null;
    return (b.costHecto * 10n ** 14n) / h.sharesNano;
  });

  const signedQuote = (quote: bigint) =>
    `${quote > 0n ? '+' : ''}${formatCurrencyQuote(quote, currency())}`;

  const eventAmount = (event: ChartEvent) =>
    formatCurrencyHecto(event.amountHecto, event.currency);

  const eventShares = (event: ChartEvent) =>
    event.sharesNano !== null
      ? t('secd.sharesCount', { count: nanoToSharesString(event.sharesNano, { useGrouping: true }) })
      : '';

  const eventPrice = (event: ChartEvent) =>
    event.priceQuote !== null && event.currency === currency()
      ? formatCurrencyQuote(event.priceQuote, event.currency)
      : '–';

  const describeEvent = (event: ChartEvent) =>
    [
      transactionTypeLabel(event.type),
      formatDay(event.x),
      eventShares(event),
      eventAmount(event),
    ]
      .filter(Boolean)
      .join(', ');

  const rowAmount = (row: TxRow) => formatCurrencyHecto(row.tx.amount, row.tx.currencyCode);
  const rowShares = (row: TxRow) =>
    row.tx.shares !== null ? nanoToSharesString(row.tx.shares, { useGrouping: true }) : '–';
  const rowPrice = (row: TxRow) =>
    row.priceQuote !== null && row.tx.currencyCode === currency()
      ? formatCurrencyQuote(row.priceQuote, row.tx.currencyCode)
      : '–';
  const counterpart = (tx: PTransaction) =>
    tx.portfolio
      ? (portfolioMap().get(tx.portfolio)?.name ?? tx.portfolio)
      : tx.account
        ? (accountMap().get(tx.account)?.name ?? tx.account)
        : '–';

  const filteredRows = createMemo(() => {
    const term = query().trim().toLowerCase();
    const type = typeFilter();
    const portfolios = term ? portfolioMap() : null;
    const accounts = term ? accountMap() : null;
    return txRows().filter((row) => {
      if (type !== 'ALL' && String(row.tx.type) !== type) return false;
      if (!term) return true;
      const counter = row.tx.portfolio
        ? (portfolios!.get(row.tx.portfolio)?.name ?? row.tx.portfolio)
        : row.tx.account
          ? (accounts!.get(row.tx.account)?.name ?? row.tx.account)
          : '–';
      return [
        transactionTypeLabel(row.tx.type),
        formatDay(row.x),
        epochMsToIsoDate(row.x),
        counter,
        rowShares(row),
        rowPrice(row),
        rowAmount(row),
        row.tx.note ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  });

  type SortKey = 'date' | 'type' | 'counterpart' | 'shares' | 'price' | 'amount';
  const sort = createSort<SortKey>();

  const sortedRows = createMemo(() =>
    sortRows(filteredRows(), sort.state(), {
      date: (row) => row.x,
      type: (row) => transactionTypeLabel(row.tx.type),
      counterpart: (row) => counterpart(row.tx),
      shares: (row) => row.tx.shares,
      price: (row) => row.priceQuote,
      amount: (row) => row.tx.amount,
    }),
  );

  const [txLimit, setTxLimit] = createSignal(PAGE_SIZE);
  createEffect(
    on([query, typeFilter, () => sort.state()], () => setTxLimit(PAGE_SIZE), {
      defer: true,
    }),
  );
  const visibleRows = createMemo(() => sortedRows().slice(0, txLimit()));

  const editing = createTransactionEditing();
  const selection = createSelection(() => sortedRows().map((row) => row.tx.uuid));
  const handleAdd = () => {
    const portfolio = client()?.portfolios.find((pf) => !pf.isRetired) ?? null;
    editing.add({
      type: PTransactionType.PURCHASE,
      account: portfolio?.referenceAccount ?? client()?.accounts[0]?.uuid ?? null,
      portfolio: portfolio?.uuid ?? null,
      security: props.security.uuid,
      currencyCode: currency(),
    });
  };

  type PriceSortKey = 'date' | 'close' | 'change' | 'percent';
  const priceSort = createSort<PriceSortKey>();
  const [tab, setTab] = createSignal<'transactions' | 'prices'>('transactions');
  const [priceQuery, setPriceQuery] = createSignal('');
  const [priceLimit, setPriceLimit] = createSignal(PAGE_SIZE);
  const [priceDateDraft, setPriceDateDraft] = createSignal(
    new Date().toISOString().slice(0, 10),
  );
  const [priceValueDraft, setPriceValueDraft] = createSignal('');
  const [priceError, setPriceError] = createSignal<string | null>(null);

  createEffect(
    on(
      () => props.security.uuid,
      () => {
        setPriceError(null);
        setPriceValueDraft('');
      },
      { defer: true },
    ),
  );

  const handleAddPrice = (event: SubmitEvent) => {
    event.preventDefault();
    setPriceError(null);
    try {
      const epochDay = isoDateToEpochDay(priceDateDraft());
      const closeQuote = quoteStringToUnits(priceValueDraft());
      addSecurityPrice(props.security.uuid, epochDay, closeQuote);
      setPriceValueDraft('');
    } catch (err) {
      setPriceError(
        err instanceof UnitConversionError || err instanceof Error
          ? err.message
          : t('holdings.errInvalidPrice'),
      );
    }
  };

  const priceRows = createMemo(() => {
    const pts = points();
    return pts
      .map((point, i) => {
        const prev = i > 0 ? pts[i - 1]!.close : null;
        const change = prev !== null ? point.close - prev : null;
        const percent =
          prev !== null && prev > 0n && change !== null
            ? Number((change * 10_000n) / prev) / 100
            : null;
        return {
          x: point.x,
          isoDate: epochMsToIsoDate(point.x),
          close: point.close,
          change,
          percent,
        };
      })
      .reverse();
  });

  const filteredPriceRows = createMemo(() => {
    const term = priceQuery().trim().toLowerCase();
    if (!term) return priceRows();
    return priceRows().filter((row) =>
      `${formatDay(row.x)} ${row.isoDate}`.toLowerCase().includes(term),
    );
  });

  const sortedPriceRows = createMemo(() =>
    sortRows(filteredPriceRows(), priceSort.state(), {
      date: (row) => row.x,
      close: (row) => row.close,
      change: (row) => row.change,
      percent: (row) => row.percent,
    }),
  );

  createEffect(
    on([priceQuery, () => priceSort.state()], () => setPriceLimit(PAGE_SIZE), {
      defer: true,
    }),
  );
  const visiblePriceRows = createMemo(() =>
    sortedPriceRows().slice(0, priceLimit()),
  );

  const trendColor = (value: bigint | number | null) =>
    value === null || value === 0 || value === 0n
      ? undefined
      : value > 0
        ? 'var(--trend-up-text)'
        : 'var(--trend-down-text)';

  const signedPercent = (value: number) => formatPercent(value, true);

  return (
    <>
      <EditorHeader
        parentLabel={t('sec.title')}
        onBack={props.onBack}
        title={props.security.name}
      >
        <button type="button" class={editorStyles.btnOutline} onClick={props.onEdit}>
          {t('common.edit')}
        </button>
      </EditorHeader>

      <div class={`${editorStyles.pageBody} ${styles.detail}`}>
        <div class={styles.identity}>
          <Show when={props.security.isin}>
            <span class={editorStyles.badge}>{props.security.isin}</span>
          </Show>
          <Show when={props.security.tickerSymbol}>
            <span class={editorStyles.badge}>{props.security.tickerSymbol}</span>
          </Show>
          <Show when={props.security.isRetired}>
            <span class={editorStyles.badge}>{t('sec.retired')}</span>
          </Show>
        </div>

        <Show
          when={points().length > 0}
          fallback={
            <div class={styles.emptyBanner}>
              <p class={styles.empty}>{t('secd.noPrices')}</p>
              <button
                type="button"
                class={`${editorStyles.btnOutline} ${editorStyles.btnSm}`}
                onClick={() => setTab('prices')}
              >
                {t('holdings.priceSave')}
              </button>
            </div>
          }
        >
          <DetailChart
            points={points()}
            events={events()}
            title={props.security.name}
            ariaLabel={t('secd.chartAria', { name: props.security.name })}
            rangeAria={t('dash.range.aria')}
            legendAria={t('secd.legendAria')}
            rangeText={(key) => t(RANGE_TEXT_KEYS[key])}
            formatQuote={(quote) => formatCurrencyQuote(quote, currency())}
            formatSignedQuote={signedQuote}
            formatPercent={signedPercent}
            formatDate={formatDay}
            formatAxisDate={formatAxisDay}
            describeEvent={describeEvent}
            legend={LEGEND.map((item) => ({
              kind: item.kind,
              label: transactionTypeLabel(item.type),
            }))}
            renderEvents={(group) => (
              <For each={group}>
                {(event) => (
                  <div class={styles.tooltipRow}>
                    <div class={styles.tooltipRowHead}>
                      <span class={`${styles.tooltipType} ${KIND_CLASS[event.kind]}`}>
                        {transactionTypeLabel(event.type)}
                      </span>
                      <span class={styles.tooltipAmount}>{eventAmount(event)}</span>
                    </div>
                    <Show when={event.sharesNano !== null}>
                      <span class={styles.tooltipMuted}>
                        {eventShares(event)}
                        <Show when={event.priceQuote !== null}>
                          {' · '}
                          {eventPrice(event)}
                        </Show>
                      </span>
                    </Show>
                  </div>
                )}
              </For>
            )}
          />
        </Show>

        <div class={styles.columns}>
          <section class={editorStyles.panel} aria-labelledby="secd-position">
            <h2 id="secd-position">{t('secd.position')}</h2>
            <Show
              when={hasPosition()}
              fallback={<p class={styles.muted}>{t('secd.noPosition')}</p>}
            >
              <dl class={styles.facts}>
                <div>
                  <dt>{t('tx.colShares')}</dt>
                  <dd>{nanoToSharesString(holding()!.sharesNano, { useGrouping: true })}</dd>
                </div>
                <Show when={holding()!.marketValueHecto !== null}>
                  <div>
                    <dt>{t('secd.marketValue')}</dt>
                    <dd>{formatCurrencyHecto(holding()!.marketValueHecto!, currency())}</dd>
                  </div>
                </Show>
                <Show when={basis()}>
                  {(b) => (
                    <div>
                      <dt>{t('secd.costBasis')}</dt>
                      <dd>{formatCurrencyHecto(b().costHecto, currency())}</dd>
                    </div>
                  )}
                </Show>
                <Show when={averageCost() !== null}>
                  <div>
                    <dt>{t('secd.avgCost')}</dt>
                    <dd>{formatCurrencyQuote(averageCost()!, currency())}</dd>
                  </div>
                </Show>
                <Show when={gain()}>
                  {(g) => (
                    <div>
                      <dt>{t('secd.gain')}</dt>
                      <dd
                        style={{
                          color:
                            g().amount >= 0n
                              ? 'var(--trend-up-text)'
                              : 'var(--trend-down-text)',
                        }}
                      >
                        {g().amount > 0n ? '+' : ''}
                        {formatCurrencyHecto(g().amount, currency())} (
                        {signedPercent(g().percent)})
                      </dd>
                    </div>
                  )}
                </Show>
              </dl>
              <Show when={basis() && !basis()!.reliable}>
                <p class={styles.muted}>{t('secd.costUnreliable')}</p>
              </Show>
            </Show>
          </section>

          <section class={editorStyles.panel} aria-labelledby="secd-info">
            <h2 id="secd-info">{t('secd.info')}</h2>
            <dl class={styles.facts}>
              <div>
                <dt>{t('sec.fieldIsin')}</dt>
                <dd>{props.security.isin ?? '–'}</dd>
              </div>
              <div>
                <dt>{t('sec.fieldWkn')}</dt>
                <dd>{props.security.wkn ?? '–'}</dd>
              </div>
              <div>
                <dt>{t('sec.fieldTicker')}</dt>
                <dd>{props.security.tickerSymbol ?? '–'}</dd>
              </div>
              <div>
                <dt>{t('common.currency')}</dt>
                <dd>{props.security.currencyCode ?? '–'}</dd>
              </div>
              <Show when={props.security.latest}>
                {(latest) => (
                  <div>
                    <dt>
                      {t('sec.latestPrice', {
                        date: epochDayToIsoDate(latest().date),
                      })}
                    </dt>
                    <dd>{formatCurrencyQuote(latest().close, currency())}</dd>
                  </div>
                )}
              </Show>
              <Show when={props.security.note}>
                <div>
                  <dt>{t('common.note')}</dt>
                  <dd class={styles.note}>{props.security.note}</dd>
                </div>
              </Show>
            </dl>
          </section>
        </div>

        <section class={editorStyles.panel} aria-label={t('tx.title')}>
          <div class={styles.panelHeader}>
            <Tabs
              ariaLabel={t('secd.tabsAria')}
              value={tab()}
              onChange={setTab}
              tabs={[
                { key: 'transactions', label: t('tx.title'), count: txRows().length },
                { key: 'prices', label: t('secd.priceHistory'), count: priceRows().length },
              ]}
            />
            <Show when={tab() === 'transactions'}>
              <ListToolbar
                query={query()}
                onQuery={setQuery}
                searchPlaceholder={t('secd.searchPlaceholder')}
                types={availableTypes()}
                typeFilter={typeFilter()}
                onTypeFilter={setTypeFilter}
                onAdd={handleAdd}
                hasEntries={txRows().length > 0}
              />
            </Show>
            <Show when={tab() === 'prices' && priceRows().length > 0}>
              <div class={styles.panelControls}>
                <SearchField
                  value={priceQuery()}
                  placeholder={t('secd.priceSearchPlaceholder')}
                  onInput={setPriceQuery}
                />
              </div>
            </Show>
          </div>

          <Show when={tab() === 'transactions'}>
            <Show
              when={txRows().length > 0}
              fallback={<p class={styles.muted}>{t('secd.noEvents')}</p>}
            >
              <Show
                when={filteredRows().length > 0}
                fallback={
                  <div class={styles.filteredEmpty}>
                    <p class={styles.muted}>{t('secd.noMatchingEvents')}</p>
                    <button
                      type="button"
                      class={`${editorStyles.btnOutline} ${editorStyles.btnSm}`}
                      onClick={() => {
                        setQuery('');
                        setTypeFilter('ALL');
                      }}
                    >
                      {t('common.resetFilters')}
                    </button>
                  </div>
                }
              >
                <BulkBar
                  selection={selection}
                  onDelete={() => editing.remove([...selection.selected()], selection.clear)}
                />
                <div class={editorStyles.tableWrap}>
                  <MobileTableBar
                    selection={selection}
                    sort={sort}
                    sortOptions={[
                      { key: 'date', label: t('common.date'), defaultDirection: 'desc' },
                      { key: 'amount', label: t('tx.colAmount'), defaultDirection: 'desc' },
                      { key: 'type', label: t('tx.colType'), defaultDirection: 'asc' },
                      { key: 'counterpart', label: t('tx.colAccountDepot'), defaultDirection: 'asc' },
                      { key: 'shares', label: t('tx.colShares'), defaultDirection: 'desc' },
                      { key: 'price', label: t('secd.price'), defaultDirection: 'desc' },
                    ]}
                  />
                  <table class={editorStyles.dataTable}>
                    <thead>
                      <tr>
                        <SelectHeaderCell selection={selection} />
                        <SortableTh label={t('common.date')} sortKey="date" sort={sort} />
                        <SortableTh label={t('tx.colType')} sortKey="type" sort={sort} />
                        <SortableTh label={t('tx.colAccountDepot')} sortKey="counterpart" sort={sort} />
                        <SortableTh label={t('tx.colShares')} sortKey="shares" sort={sort} numeric />
                        <SortableTh label={t('secd.price')} sortKey="price" sort={sort} numeric />
                        <SortableTh label={t('tx.colAmount')} sortKey="amount" sort={sort} numeric />
                        <th class={editorStyles.actionsCol} />
                      </tr>
                    </thead>
                    <tbody>
                      <For each={visibleRows()}>
                        {(row) => (
                          <tr onClick={() => editing.edit(row.tx.uuid)}>
                            <SelectCell
                              selection={selection}
                              id={row.tx.uuid}
                              name={`${transactionTypeLabel(row.tx.type)} ${formatDay(row.x)}`}
                            />
                            <td class={`${editorStyles.dateCell} ${editorStyles.mInline}`}>
                              {formatDay(row.x)}
                            </td>
                            <td class={editorStyles.mPrimary}>
                              <span class={editorStyles.badge}>
                                {transactionTypeLabel(row.tx.type)}
                              </span>
                            </td>
                            <td
                              class={
                                counterpart(row.tx) !== '–'
                                  ? editorStyles.mInline
                                  : editorStyles.mHide
                              }
                            >
                              {counterpart(row.tx)}
                            </td>
                            <td
                              class={`${editorStyles.num} ${
                                row.tx.shares !== null
                                  ? editorStyles.mInlineLabeled
                                  : editorStyles.mHide
                              }`}
                              data-label={t('tx.colShares')}
                            >
                              {rowShares(row)}
                            </td>
                            <td
                              class={`${editorStyles.num} ${
                                rowPrice(row) !== '–'
                                  ? editorStyles.mInlineLabeled
                                  : editorStyles.mHide
                              }`}
                              data-label={t('secd.price')}
                            >
                              {rowPrice(row)}
                            </td>
                            <td class={`${editorStyles.num} ${editorStyles.mHero}`}>
                              {rowAmount(row)}
                            </td>
                            <td class={editorStyles.actionsCol}>
                              <div class={editorStyles.rowActions}>
                                <EditButton
                                  name={transactionTypeLabel(row.tx.type)}
                                  onClick={() => editing.edit(row.tx.uuid)}
                                />
                                <DeleteButton
                                  name={transactionTypeLabel(row.tx.type)}
                                  onClick={() => editing.remove([row.tx.uuid])}
                                />
                              </div>
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
                <ShowMore
                  shown={visibleRows().length}
                  total={sortedRows().length}
                  onMore={() => setTxLimit((value) => value + PAGE_SIZE)}
                />
              </Show>
            </Show>
          </Show>

          <Show when={tab() === 'prices'}>
            <form class={styles.priceForm} onSubmit={handleAddPrice}>
              <Show when={priceError()}>
                {(msg) => (
                  <div class={editorStyles.inlineError} role="alert">
                    {msg()}
                  </div>
                )}
              </Show>
              <div class={styles.priceFormRow}>
                <div class={`${editorStyles.field} ${styles.priceFormField}`}>
                  <label for="secd-quote-date">{t('holdings.priceDate')}</label>
                  <input
                    id="secd-quote-date"
                    type="date"
                    value={priceDateDraft()}
                    onInput={(e) => setPriceDateDraft(e.currentTarget.value)}
                  />
                </div>
                <div class={`${editorStyles.field} ${styles.priceFormField}`}>
                  <label for="secd-quote-close">
                    {t('holdings.priceClose', { currency: currency() })}
                  </label>
                  <input
                    id="secd-quote-close"
                    class={editorStyles.monoInput}
                    type="text"
                    placeholder={t('holdings.pricePlaceholder')}
                    value={priceValueDraft()}
                    onInput={(e) => setPriceValueDraft(e.currentTarget.value)}
                  />
                </div>
                <button type="submit" class={editorStyles.btn}>
                  {t('holdings.priceSave')}
                </button>
              </div>
            </form>

            <Show
              when={priceRows().length > 0}
              fallback={<p class={styles.muted}>{t('secd.noPrices')}</p>}
            >
              <Show
                when={filteredPriceRows().length > 0}
                fallback={
                  <div class={styles.filteredEmpty}>
                    <p class={styles.muted}>{t('secd.noMatchingPrices')}</p>
                    <button
                      type="button"
                      class={`${editorStyles.btnOutline} ${editorStyles.btnSm}`}
                      onClick={() => setPriceQuery('')}
                    >
                      {t('common.resetFilters')}
                    </button>
                  </div>
                }
              >
                <div class={editorStyles.tableWrap}>
                  <MobileTableBar
                    sort={priceSort}
                    sortOptions={[
                      { key: 'date', label: t('common.date'), defaultDirection: 'desc' },
                      { key: 'close', label: t('secd.close'), defaultDirection: 'desc' },
                      { key: 'change', label: t('secd.change'), defaultDirection: 'desc' },
                      { key: 'percent', label: t('secd.changePercent'), defaultDirection: 'desc' },
                    ]}
                  />
                  <table class={editorStyles.dataTable}>
                    <thead>
                      <tr>
                        <SortableTh label={t('common.date')} sortKey="date" sort={priceSort} />
                        <SortableTh label={t('secd.close')} sortKey="close" sort={priceSort} numeric />
                        <SortableTh label={t('secd.change')} sortKey="change" sort={priceSort} numeric />
                        <SortableTh label={t('secd.changePercent')} sortKey="percent" sort={priceSort} numeric />
                      </tr>
                    </thead>
                    <tbody>
                      <For each={visiblePriceRows()}>
                        {(row) => (
                          <tr style={{ cursor: 'default' }}>
                            <td class={editorStyles.mPrimary}>{formatDay(row.x)}</td>
                            <td class={`${editorStyles.num} ${editorStyles.mHero}`}>
                              {formatCurrencyQuote(row.close, currency())}
                            </td>
                            <td
                              class={`${editorStyles.num} ${
                                row.change !== null
                                  ? editorStyles.mInlineLabeled
                                  : editorStyles.mHide
                              }`}
                              data-label={t('secd.change')}
                              style={{ color: trendColor(row.change) }}
                            >
                              {row.change !== null ? signedQuote(row.change) : '–'}
                            </td>
                            <td
                              class={`${editorStyles.num} ${
                                row.percent !== null
                                  ? editorStyles.mInlineLabeled
                                  : editorStyles.mHide
                              }`}
                              data-label={t('secd.changePercent')}
                              style={{ color: trendColor(row.percent) }}
                            >
                              {row.percent !== null ? signedPercent(row.percent) : '–'}
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
                <ShowMore
                  shown={visiblePriceRows().length}
                  total={sortedPriceRows().length}
                  onMore={() => setPriceLimit((value) => value + PAGE_SIZE)}
                />
              </Show>
            </Show>
          </Show>
        </section>
      </div>
      <editing.Dialogs />
    </>
  );
}
