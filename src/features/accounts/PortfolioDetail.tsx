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
  ShowMore,
  SortableTh,
  Tabs,
} from '../../components/ListUi';
import SecurityLink from '../../components/SecurityLink';
import { t } from '../../i18n';
import { accountMap, exchangeRates, securityMap, workspace } from '../../stores/portfolioStore';
import editorStyles from '../../styles/ui.module.css';
import {
  PTransactionType,
  type PPortfolio,
  type PTransaction,
} from '../../types/portfolioModel';
import {
  computeDividendStats,
  computePositionBasis,
  computeValueSeries,
  holdingValueIn,
  type AnalyticsOptions,
} from '../../utils/analytics';
import { formatAxisDay, formatPercent } from '../../utils/format';
import { computeSecurityHoldings } from '../../utils/holdings';
import { createSelection } from '../../utils/selection';
import { createSort, sortRows } from '../../utils/sorting';
import { transactionTypeLabel } from '../../utils/transactionTypes';
import {
  formatCurrencyHecto,
  formatCurrencyQuote,
  nanoToSharesString,
} from '../../utils/units';
import DetailChart from '../../components/detail/DetailChart';
import styles from '../../components/detail/detail.module.css';
import type { ChartEvent, EventKind, PricePoint } from '../../components/detail/chartTypes';
import {
  KIND_CLASS,
  RANGE_TEXT_KEYS,
  chartToHecto,
  epochMsToIsoDate,
  formatDay,
  hectoToChart,
  topEvents,
  txDayMs,
} from '../../components/detail/detailShared';

const KIND_BY_TYPE = new Map<PTransactionType, EventKind>([
  [PTransactionType.PURCHASE, 'buy'],
  [PTransactionType.SALE, 'sell'],
  [PTransactionType.DIVIDEND, 'dividend'],
  [PTransactionType.INBOUND_DELIVERY, 'delivery'],
  [PTransactionType.OUTBOUND_DELIVERY, 'delivery'],
  [PTransactionType.SECURITY_TRANSFER, 'delivery'],
]);

export default function PortfolioDetail(props: {
  portfolio: PPortfolio;
  onBack: () => void;
  onEdit: () => void;
}) {
  const uuid = () => props.portfolio.uuid;
  const referenceAccount = () =>
    props.portfolio.referenceAccount
      ? (accountMap().get(props.portfolio.referenceAccount) ?? null)
      : null;
  const currency = () =>
    referenceAccount()?.currencyCode || workspace.client?.baseCurrency || 'EUR';
  const money = (hecto: bigint) => formatCurrencyHecto(hecto, currency());
  const signed = (hecto: bigint) => `${hecto > 0n ? '+' : ''}${money(hecto)}`;
  const signedPercent = (value: number) => formatPercent(value, true);

  const options = createMemo<AnalyticsOptions>(() => ({
    currency: currency(),
    fx: exchangeRates(),
    portfolioUuids: new Set([uuid()]),
    nowMs: Date.now(),
  }));

  const dividendsTtmHecto = createMemo(() => {
    const client = workspace.client;
    return client ? computeDividendStats(client, options()).ttmHecto : null;
  });

  const series = createMemo(() => {
    const client = workspace.client;
    return client ? computeValueSeries(client, options(), new Set()) : [];
  });

  const points = createMemo<PricePoint[]>(() =>
    series().map((p) => ({
      x: p.epochMs,
      close: hectoToChart(p.securitiesHecto),
      reference: hectoToChart(p.costHecto),
    })),
  );

  const summary = createMemo(() => {
    const last = series().at(-1);
    if (!last) return null;
    const gain = last.securitiesHecto - last.costHecto;
    return {
      value: last.securitiesHecto,
      cost: last.costHecto,
      gain,
      percent:
        last.costHecto > 0n ? Number((gain * 10_000n) / last.costHecto) / 100 : null,
    };
  });

  const related = createMemo<PTransaction[]>(() =>
    (workspace.client?.transactions ?? []).filter(
      (tx) =>
        tx.date !== null &&
        tx.security !== null &&
        (tx.portfolio === uuid() || tx.otherPortfolio === uuid()),
    ),
  );

  const chartEvents = createMemo<ChartEvent[]>(() =>
    topEvents(
      related()
        .filter((tx) => KIND_BY_TYPE.has(tx.type))
        .map((tx) => ({
          uuid: tx.uuid,
          x: txDayMs(tx.date!.seconds),
          kind: KIND_BY_TYPE.get(tx.type)!,
          type: tx.type,
          sharesNano: tx.shares,
          amountHecto: tx.amount,
          currency: tx.currencyCode,
          priceQuote: null,
        }))
        .sort((a, b) => a.x - b.x),
    ),
  );

  const describeEvent = (event: ChartEvent) =>
    [
      transactionTypeLabel(event.type),
      formatDay(event.x),
      formatCurrencyHecto(event.amountHecto, event.currency),
    ].join(', ');

  interface HoldingRow {
    uuid: string;
    name: string;
    sharesNano: bigint;
    priceQuote: bigint | null;
    priceCurrency: string;
    valueHecto: bigint | null;
    unconverted: boolean;
    costHecto: bigint | null;
    gainHecto: bigint | null;
    gainPercent: number | null;
  }

  const holdingRows = createMemo<HoldingRow[]>(() => {
    const client = workspace.client;
    if (!client) return [];
    const opts = options();
    const basis = computePositionBasis(client, opts);
    return computeSecurityHoldings(client, opts.portfolioUuids)
      .filter((row) => row.sharesNano !== 0n)
      .map((row) => {
        const entry = basis.get(row.security.uuid);
        const value = holdingValueIn(row, opts);
        const hasCost = !!entry && entry.reliable && entry.costHecto > 0n;
        const gain = hasCost && value !== null ? value - entry!.costHecto : null;
        return {
          uuid: row.security.uuid,
          name: row.security.name,
          sharesNano: row.sharesNano,
          priceQuote: row.latestPriceQuote,
          priceCurrency: row.latestPriceCurrency,
          valueHecto: value,
          unconverted: row.marketValueHecto !== null && value === null,
          costHecto: hasCost ? entry!.costHecto : null,
          gainHecto: gain,
          gainPercent:
            gain !== null ? Number((gain * 10_000n) / entry!.costHecto) / 100 : null,
        };
      });
  });

  const positionCount = createMemo(
    () => holdingRows().filter((row) => !row.unconverted).length,
  );

  type HoldingSortKey = 'name' | 'shares' | 'price' | 'value' | 'cost' | 'gain';
  const holdingSort = createSort<HoldingSortKey>({ key: 'value', direction: 'desc' });
  const sortedHoldings = createMemo(() =>
    sortRows(holdingRows(), holdingSort.state(), {
      name: (row) => row.name,
      shares: (row) => row.sharesNano,
      price: (row) => row.priceQuote,
      value: (row) => row.valueHecto,
      cost: (row) => row.costHecto,
      gain: (row) => row.gainHecto,
    }),
  );

  const [tab, setTab] = createSignal<'holdings' | 'transactions'>('holdings');
  const [query, setQuery] = createSignal('');
  const [typeFilter, setTypeFilter] = createSignal('ALL');

  const securityName = (tx: PTransaction) =>
    tx.security ? (securityMap().get(tx.security)?.name ?? '') : '';

  const accountName = (tx: PTransaction) =>
    tx.account ? (accountMap().get(tx.account)?.name ?? tx.account) : '–';
  const availableTypes = createMemo(() => [
    ...new Set(related().map((tx) => tx.type)),
  ]);

  const filteredTx = createMemo(() => {
    const term = query().trim().toLowerCase();
    const type = typeFilter();
    const securities = term ? securityMap() : null;
    const accounts = term ? accountMap() : null;
    return related()
      .filter((tx) => {
        if (type !== 'ALL' && String(tx.type) !== type) return false;
        if (!term) return true;
        const x = txDayMs(tx.date!.seconds);
        const secName = tx.security ? (securities!.get(tx.security)?.name ?? '') : '';
        const accName = tx.account ? (accounts!.get(tx.account)?.name ?? tx.account) : '–';
        return [
          transactionTypeLabel(tx.type),
          formatDay(x),
          epochMsToIsoDate(x),
          secName,
          accName,
          tx.note ?? '',
          formatCurrencyHecto(tx.amount, tx.currencyCode),
        ]
          .join(' ')
          .toLowerCase()
          .includes(term);
      })
      .sort((a, b) =>
        a.date!.seconds < b.date!.seconds ? 1 : a.date!.seconds > b.date!.seconds ? -1 : 0,
      );
  });

  type TxSortKey = 'date' | 'type' | 'security' | 'account' | 'shares' | 'amount';
  const txSort = createSort<TxSortKey>();
  const sortedTx = createMemo(() =>
    sortRows(filteredTx(), txSort.state(), {
      date: (tx) => tx.date!.seconds,
      type: (tx) => transactionTypeLabel(tx.type),
      security: (tx) => securityName(tx),
      account: (tx) => accountName(tx),
      shares: (tx) => tx.shares,
      amount: (tx) => tx.amount,
    }),
  );

  const [limit, setLimit] = createSignal(PAGE_SIZE);
  createEffect(
    on([query, typeFilter, () => txSort.state()], () => setLimit(PAGE_SIZE), {
      defer: true,
    }),
  );
  const visibleTx = createMemo(() => sortedTx().slice(0, limit()));

  const editing = createTransactionEditing();
  const selection = createSelection(() => sortedTx().map((tx) => tx.uuid));
  const handleAdd = () =>
    editing.add({
      type: PTransactionType.PURCHASE,
      account: props.portfolio.referenceAccount,
      portfolio: uuid(),
      currencyCode: currency(),
    });

  const colorOf = (value: bigint | number | null) =>
    value === null || value === 0 || value === 0n
      ? undefined
      : value > 0
        ? 'var(--trend-up-text)'
        : 'var(--trend-down-text)';

  return (
    <>
      <EditorHeader
        parentLabel={t('nav.depots')}
        onBack={props.onBack}
        title={props.portfolio.name}
      >
        <button type="button" class={editorStyles.btnOutline} onClick={props.onEdit}>
          {t('common.edit')}
        </button>
      </EditorHeader>

      <div class={`${editorStyles.pageBody} ${styles.detail}`}>
        <div class={styles.identity}>
          <span class={editorStyles.badge}>{currency()}</span>
          <Show when={props.portfolio.isRetired}>
            <span class={editorStyles.badge}>{t('acc.depotRetired')}</span>
          </Show>
        </div>

        <Show
          when={points().length > 0}
          fallback={<p class={styles.empty}>{t('accd.noHistory')}</p>}
        >
          <DetailChart
            points={points()}
            events={chartEvents()}
            title={props.portfolio.name}
            ariaLabel={t('pfd.chartAria', { name: props.portfolio.name })}
            rangeAria={t('dash.range.aria')}
            legendAria={t('secd.legendAria')}
            referenceLabel={t('pfd.invested')}
            rangeText={(key) => t(RANGE_TEXT_KEYS[key])}
            formatQuote={(q) => money(chartToHecto(q))}
            formatSignedQuote={(q) => signed(chartToHecto(q))}
            formatPercent={signedPercent}
            formatDate={formatDay}
            formatAxisDate={formatAxisDay}
            describeEvent={describeEvent}
            legend={[
              { kind: 'buy', label: transactionTypeLabel(PTransactionType.PURCHASE) },
              { kind: 'sell', label: transactionTypeLabel(PTransactionType.SALE) },
              { kind: 'dividend', label: transactionTypeLabel(PTransactionType.DIVIDEND) },
            ]}
            renderEvents={(group) => (
              <For each={group}>
                {(event) => (
                  <div class={styles.tooltipRow}>
                    <div class={styles.tooltipRowHead}>
                      <span class={`${styles.tooltipType} ${KIND_CLASS[event.kind]}`}>
                        {transactionTypeLabel(event.type)}
                      </span>
                      <span class={styles.tooltipAmount}>
                        {formatCurrencyHecto(event.amountHecto, event.currency)}
                      </span>
                    </div>
                  </div>
                )}
              </For>
            )}
          />
        </Show>

        <div class={styles.columns}>
          <section class={editorStyles.panel} aria-labelledby="pfd-facts">
            <h2 id="pfd-facts">{t('secd.position')}</h2>
            <dl class={styles.facts}>
              <Show when={summary()}>
                {(sum) => (
                  <>
                    <div>
                      <dt>{t('secd.marketValue')}</dt>
                      <dd>{money(sum().value)}</dd>
                    </div>
                    <div>
                      <dt>{t('pfd.invested')}</dt>
                      <dd>{money(sum().cost)}</dd>
                    </div>
                    <Show when={sum().cost > 0n}>
                      <div>
                        <dt>{t('secd.gain')}</dt>
                        <dd style={{ color: colorOf(sum().gain) }}>
                          {signed(sum().gain)}
                          <Show when={sum().percent !== null}>
                            {' '}
                            ({signedPercent(sum().percent!)})
                          </Show>
                        </dd>
                      </div>
                    </Show>
                  </>
                )}
              </Show>
              <Show when={dividendsTtmHecto() !== null}>
                <div>
                  <dt>{t('pfd.positionCount')}</dt>
                  <dd>{positionCount()}</dd>
                </div>
                <div>
                  <dt>{t('pfd.dividends12m')}</dt>
                  <dd>{money(dividendsTtmHecto()!)}</dd>
                </div>
              </Show>
            </dl>
          </section>

          <section class={editorStyles.panel} aria-labelledby="pfd-info">
            <h2 id="pfd-info">{t('pfd.info')}</h2>
            <dl class={styles.facts}>
              <div>
                <dt>{t('acc.colRefAccount')}</dt>
                <dd>{referenceAccount()?.name ?? '–'}</dd>
              </div>
              <div>
                <dt>{t('common.currency')}</dt>
                <dd>{currency()}</dd>
              </div>
              <Show when={props.portfolio.note}>
                <div>
                  <dt>{t('common.note')}</dt>
                  <dd class={styles.note}>{props.portfolio.note}</dd>
                </div>
              </Show>
            </dl>
          </section>
        </div>

        <section class={editorStyles.panel} aria-label={t('pfd.positions')}>
          <div class={styles.panelHeader}>
            <Tabs
              ariaLabel={t('pfd.tabsAria')}
              value={tab()}
              onChange={setTab}
              tabs={[
                { key: 'holdings', label: t('pfd.positions'), count: holdingRows().length },
                { key: 'transactions', label: t('tx.title'), count: related().length },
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
                hasEntries={related().length > 0}
              />
            </Show>
          </div>

          <Show when={tab() === 'holdings'}>
            <Show
              when={holdingRows().length > 0}
              fallback={<p class={styles.muted}>{t('pfd.noHoldings')}</p>}
            >
              <div class={editorStyles.tableWrap}>
                <MobileTableBar
                  sort={holdingSort}
                  sortOptions={[
                    { key: 'value', label: t('pfd.colValue'), defaultDirection: 'desc' },
                    { key: 'gain', label: t('secd.gain'), defaultDirection: 'desc' },
                    { key: 'name', label: t('tx.colSecurity'), defaultDirection: 'asc' },
                    { key: 'shares', label: t('tx.colShares'), defaultDirection: 'desc' },
                    { key: 'price', label: t('secd.price'), defaultDirection: 'desc' },
                    { key: 'cost', label: t('secd.costBasis'), defaultDirection: 'desc' },
                  ]}
                />
                <table class={editorStyles.dataTable}>
                  <thead>
                    <tr>
                      <SortableTh label={t('tx.colSecurity')} sortKey="name" sort={holdingSort} />
                      <SortableTh label={t('tx.colShares')} sortKey="shares" sort={holdingSort} numeric />
                      <SortableTh label={t('secd.price')} sortKey="price" sort={holdingSort} numeric />
                      <SortableTh label={t('pfd.colValue')} sortKey="value" sort={holdingSort} numeric />
                      <SortableTh label={t('secd.costBasis')} sortKey="cost" sort={holdingSort} numeric />
                      <SortableTh label={t('secd.gain')} sortKey="gain" sort={holdingSort} numeric />
                    </tr>
                  </thead>
                  <tbody>
                    <For each={sortedHoldings()}>
                      {(row) => (
                        <tr>
                          <td class={`${editorStyles.primaryCell} ${editorStyles.mPrimary}`}>
                            <SecurityLink uuid={row.uuid} name={row.name} />
                          </td>
                          <td
                            class={`${editorStyles.num} ${editorStyles.mMetric}`}
                            data-label={t('tx.colShares')}
                          >
                            {nanoToSharesString(row.sharesNano, { useGrouping: true })}
                          </td>
                          <td
                            class={`${editorStyles.num} ${
                              row.priceQuote !== null ? editorStyles.mMetric : editorStyles.mHide
                            }`}
                            data-label={t('secd.price')}
                          >
                            {row.priceQuote !== null
                              ? formatCurrencyQuote(row.priceQuote, row.priceCurrency)
                              : '–'}
                          </td>
                          <td class={`${editorStyles.num} ${editorStyles.mHero}`}>
                            {row.valueHecto !== null ? money(row.valueHecto) : '–'}
                          </td>
                          <td
                            class={`${editorStyles.num} ${
                              row.costHecto !== null ? editorStyles.mMetric : editorStyles.mHide
                            }`}
                            data-label={t('secd.costBasis')}
                          >
                            {row.costHecto !== null ? money(row.costHecto) : '–'}
                          </td>
                          <td
                            class={`${editorStyles.num} ${
                              row.gainHecto !== null ? editorStyles.mMetric : editorStyles.mHide
                            }`}
                            data-label={t('secd.gain')}
                            style={{ color: colorOf(row.gainHecto) }}
                          >
                            <Show when={row.gainHecto !== null} fallback="–">
                              <div class={editorStyles.nameCell}>
                                <span>{signed(row.gainHecto!)}</span>
                                <Show when={row.gainPercent !== null}>
                                  <span
                                    class={`${editorStyles.deltaBadge} ${
                                      row.gainHecto! > 0n
                                        ? editorStyles.deltaBadgeUp
                                        : row.gainHecto! < 0n
                                          ? editorStyles.deltaBadgeDown
                                          : ''
                                    }`}
                                  >
                                    {signedPercent(row.gainPercent!)}
                                  </span>
                                </Show>
                              </div>
                            </Show>
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </Show>
          </Show>

          <Show when={tab() === 'transactions'}>
            <Show
              when={related().length > 0}
              fallback={<p class={styles.muted}>{t('pfd.noTransactions')}</p>}
            >
              <Show
                when={filteredTx().length > 0}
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
                    sort={txSort}
                    sortOptions={[
                      { key: 'date', label: t('common.date'), defaultDirection: 'desc' },
                      { key: 'amount', label: t('tx.colAmount'), defaultDirection: 'desc' },
                      { key: 'type', label: t('tx.colType'), defaultDirection: 'asc' },
                      { key: 'security', label: t('tx.colSecurity'), defaultDirection: 'asc' },
                      { key: 'account', label: t('tx.fieldAccount'), defaultDirection: 'asc' },
                      { key: 'shares', label: t('tx.colShares'), defaultDirection: 'desc' },
                    ]}
                  />
                  <table class={editorStyles.dataTable}>
                    <thead>
                      <tr>
                        <SelectHeaderCell selection={selection} />
                        <SortableTh label={t('common.date')} sortKey="date" sort={txSort} />
                        <SortableTh label={t('tx.colType')} sortKey="type" sort={txSort} />
                        <SortableTh label={t('tx.colSecurity')} sortKey="security" sort={txSort} />
                        <SortableTh label={t('tx.fieldAccount')} sortKey="account" sort={txSort} />
                        <SortableTh label={t('tx.colShares')} sortKey="shares" sort={txSort} numeric />
                        <SortableTh label={t('tx.colAmount')} sortKey="amount" sort={txSort} numeric />
                        <th class={editorStyles.actionsCol} />
                      </tr>
                    </thead>
                    <tbody>
                      <For each={visibleTx()}>
                        {(tx) => (
                          <tr onClick={() => editing.edit(tx.uuid)}>
                            <SelectCell
                              selection={selection}
                              id={tx.uuid}
                              name={`${transactionTypeLabel(tx.type)} ${formatDay(txDayMs(tx.date!.seconds))}`}
                            />
                            <td class={`${editorStyles.dateCell} ${editorStyles.mInline}`}>
                              {formatDay(txDayMs(tx.date!.seconds))}
                            </td>
                            <td class={editorStyles.mInline}>
                              <span class={editorStyles.badge}>
                                {transactionTypeLabel(tx.type)}
                              </span>
                            </td>
                            <td class={`${editorStyles.primaryCell} ${editorStyles.mPrimary}`}>
                              <SecurityLink uuid={tx.security!} name={securityName(tx)} />
                            </td>
                            <td class={tx.account ? editorStyles.mInline : editorStyles.mHide}>
                              {accountName(tx)}
                            </td>
                            <td
                              class={`${editorStyles.num} ${
                                tx.shares !== null
                                  ? editorStyles.mInlineLabeled
                                  : editorStyles.mHide
                              }`}
                              data-label={t('tx.colShares')}
                            >
                              {tx.shares !== null
                                ? nanoToSharesString(tx.shares, { useGrouping: true })
                                : '–'}
                            </td>
                            <td class={`${editorStyles.num} ${editorStyles.mHero}`}>
                              {formatCurrencyHecto(tx.amount, tx.currencyCode)}
                            </td>
                            <td class={editorStyles.actionsCol}>
                              <div class={editorStyles.rowActions}>
                                <EditButton
                                  name={transactionTypeLabel(tx.type)}
                                  onClick={() => editing.edit(tx.uuid)}
                                />
                                <DeleteButton
                                  name={transactionTypeLabel(tx.type)}
                                  onClick={() => editing.remove([tx.uuid])}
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
                  shown={visibleTx().length}
                  total={sortedTx().length}
                  onMore={() => setLimit((value) => value + PAGE_SIZE)}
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
