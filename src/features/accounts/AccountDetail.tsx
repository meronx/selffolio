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
} from '../../components/ListUi';
import SecurityLink from '../../components/SecurityLink';
import { t } from '../../i18n';
import { accountMap, securityMap, workspace } from '../../stores/portfolioStore';
import editorStyles from '../../styles/ui.module.css';
import {
  PTransactionType,
  type PAccount,
  type PTransaction,
} from '../../types/portfolioModel';
import { formatAxisDay, formatPercent } from '../../utils/format';
import { createSelection } from '../../utils/selection';
import { createSort, sortRows } from '../../utils/sorting';
import { transactionTypeLabel } from '../../utils/transactionTypes';
import {
  formatCurrencyHecto,
  hectoToAmountString,
  nanoToSharesString,
} from '../../utils/units';
import DetailChart from '../../components/detail/DetailChart';
import styles from '../../components/detail/detail.module.css';
import type { ChartEvent, EventKind, PricePoint } from '../../components/detail/chartTypes';
import {
  KIND_CLASS,
  MS_PER_DAY,
  RANGE_TEXT_KEYS,
  chartToHecto,
  epochMsToIsoDate,
  formatDay,
  hectoToChart,
  topEvents,
  txDayMs,
} from '../../components/detail/detailShared';

const INFLOW_TYPES = new Set<PTransactionType>([
  PTransactionType.DEPOSIT,
  PTransactionType.SALE,
  PTransactionType.DIVIDEND,
  PTransactionType.INTEREST,
  PTransactionType.TAX_REFUND,
  PTransactionType.FEE_REFUND,
]);
const OUTFLOW_TYPES = new Set<PTransactionType>([
  PTransactionType.REMOVAL,
  PTransactionType.PURCHASE,
  PTransactionType.INTEREST_CHARGE,
  PTransactionType.TAX,
  PTransactionType.FEE,
]);
const INCOME_TYPES = new Set<PTransactionType>([
  PTransactionType.DIVIDEND,
  PTransactionType.INTEREST,
  PTransactionType.TAX_REFUND,
  PTransactionType.FEE_REFUND,
]);

function cashDelta(tx: PTransaction, accountUuid: string): bigint {
  if (INFLOW_TYPES.has(tx.type)) return tx.account === accountUuid ? tx.amount : 0n;
  if (OUTFLOW_TYPES.has(tx.type)) return tx.account === accountUuid ? -tx.amount : 0n;
  if (tx.type === PTransactionType.CASH_TRANSFER) {
    return (
      (tx.account === accountUuid ? -tx.amount : 0n) +
      (tx.otherAccount === accountUuid ? tx.amount : 0n)
    );
  }
  return 0n;
}

interface AccountRow {
  tx: PTransaction;
  x: number;
  delta: bigint;
  balance: bigint;
}

export default function AccountDetail(props: {
  account: PAccount;
  onBack: () => void;
  onEdit: () => void;
}) {
  const uuid = () => props.account.uuid;
  const currency = () => props.account.currencyCode;
  const money = (hecto: bigint) => formatCurrencyHecto(hecto, currency());
  const signed = (hecto: bigint) => `${hecto > 0n ? '+' : ''}${money(hecto)}`;

  const rows = createMemo<AccountRow[]>(() => {
    const id = uuid();
    const related = (workspace.client?.transactions ?? [])
      .filter((tx) => tx.date !== null && cashDelta(tx, id) !== 0n)
      .map((tx, index) => ({ tx, index }))
      .sort(
        (a, b) =>
          (a.tx.date!.seconds < b.tx.date!.seconds
            ? -1
            : a.tx.date!.seconds > b.tx.date!.seconds
              ? 1
              : 0) || a.index - b.index,
      );
    let balance = 0n;
    return related.map(({ tx }) => {
      const delta = cashDelta(tx, id);
      balance += delta;
      return { tx, x: txDayMs(tx.date!.seconds), delta, balance };
    });
  });

  const balance = () => rows().at(-1)?.balance ?? 0n;

  const points = createMemo<PricePoint[]>(() => {
    const list = rows();
    if (list.length === 0) return [];
    const byDay = new Map<number, bigint>();
    for (const row of list) byDay.set(row.x, row.balance);
    const result: PricePoint[] = [...byDay.entries()].map(([x, value]) => ({
      x,
      close: hectoToChart(value),
    }));
    const today = Math.floor(Date.now() / MS_PER_DAY) * MS_PER_DAY;
    const last = result[result.length - 1]!;
    if (today > last.x) result.push({ x: today, close: last.close });
    return result;
  });

  const kindOf = (row: AccountRow): EventKind =>
    row.delta < 0n ? 'sell' : INCOME_TYPES.has(row.tx.type) ? 'dividend' : 'buy';

  const chartEvents = createMemo<ChartEvent[]>(() =>
    topEvents(
      rows().map((row) => ({
        uuid: row.tx.uuid,
        x: row.x,
        kind: kindOf(row),
        type: row.tx.type,
        sharesNano: null,
        amountHecto: row.delta,
        currency: currency(),
        priceQuote: null,
      })),
    ),
  );

  const describeTx = (tx: PTransaction): string => {
    if (tx.security) return securityMap().get(tx.security)?.name ?? '';
    if (tx.type === PTransactionType.CASH_TRANSFER) {
      const other = tx.account === uuid() ? tx.otherAccount : tx.account;
      return other ? (accountMap().get(other)?.name ?? '') : '';
    }
    return tx.note ?? '';
  };

  const describeEvent = (event: ChartEvent) =>
    [
      transactionTypeLabel(event.type),
      formatDay(event.x),
      signed(event.amountHecto),
    ].join(', ');

  const flows12m = createMemo(() => {
    const cutoff = Date.now() - 365 * MS_PER_DAY;
    let inflows = 0n;
    let outflows = 0n;
    for (const r of rows()) {
      if (r.x < cutoff) continue;
      if (r.delta > 0n) inflows += r.delta;
      else if (r.delta < 0n) outflows += r.delta;
    }
    return { inflows, outflows };
  });

  const referenceOf = createMemo(() =>
    (workspace.client?.portfolios ?? []).filter(
      (pf) => pf.referenceAccount === uuid(),
    ),
  );

  const [query, setQuery] = createSignal('');
  const [typeFilter, setTypeFilter] = createSignal('ALL');
  const availableTypes = createMemo(() => [
    ...new Set(rows().map((row) => row.tx.type)),
  ]);

  const filtered = createMemo(() => {
    const term = query().trim().toLowerCase();
    const type = typeFilter();
    const securities = term ? securityMap() : null;
    const accounts = term ? accountMap() : null;
    const id = uuid();
    return rows()
      .filter((row) => {
        if (type !== 'ALL' && String(row.tx.type) !== type) return false;
        if (!term) return true;
        let details = row.tx.note ?? '';
        if (row.tx.security) {
          details = securities!.get(row.tx.security)?.name ?? '';
        } else if (row.tx.type === PTransactionType.CASH_TRANSFER) {
          const other = row.tx.account === id ? row.tx.otherAccount : row.tx.account;
          details = other ? (accounts!.get(other)?.name ?? '') : '';
        }
        return [
          transactionTypeLabel(row.tx.type),
          formatDay(row.x),
          epochMsToIsoDate(row.x),
          details,
          row.tx.note ?? '',
          hectoToAmountString(row.delta),
          money(row.delta),
        ]
          .join(' ')
          .toLowerCase()
          .includes(term);
      })
      .reverse();
  });

  type SortKey = 'date' | 'type' | 'details' | 'shares' | 'amount' | 'balance';
  const sort = createSort<SortKey>();
  const sorted = createMemo(() =>
    sortRows(filtered(), sort.state(), {
      date: (row) => row.x,
      type: (row) => transactionTypeLabel(row.tx.type),
      details: (row) => describeTx(row.tx),
      shares: (row) => row.tx.shares,
      amount: (row) => row.delta,
      balance: (row) => row.balance,
    }),
  );

  const [limit, setLimit] = createSignal(PAGE_SIZE);
  createEffect(
    on([query, typeFilter, () => sort.state()], () => setLimit(PAGE_SIZE), {
      defer: true,
    }),
  );
  const visible = createMemo(() => sorted().slice(0, limit()));

  const editing = createTransactionEditing();
  const selection = createSelection(() => sorted().map((row) => row.tx.uuid));
  const handleAdd = () =>
    editing.add({
      type: PTransactionType.DEPOSIT,
      account: uuid(),
      currencyCode: currency(),
    });

  const colorOf = (value: bigint) =>
    value > 0n ? 'var(--trend-up-text)' : value < 0n ? 'var(--trend-down-text)' : undefined;

  return (
    <>
      <EditorHeader
        parentLabel={t('nav.accounts')}
        onBack={props.onBack}
        title={props.account.name}
      >
        <button type="button" class={editorStyles.btnOutline} onClick={props.onEdit}>
          {t('common.edit')}
        </button>
      </EditorHeader>

      <div class={`${editorStyles.pageBody} ${styles.detail}`}>
        <div class={styles.identity}>
          <span class={editorStyles.badge}>{currency()}</span>
          <Show when={props.account.isRetired}>
            <span class={editorStyles.badge}>{t('acc.accountRetired')}</span>
          </Show>
        </div>

        <Show
          when={points().length > 0}
          fallback={<p class={styles.empty}>{t('accd.noHistory')}</p>}
        >
          <DetailChart
            points={points()}
            events={chartEvents()}
            title={props.account.name}
            ariaLabel={t('accd.chartAria', { name: props.account.name })}
            rangeAria={t('dash.range.aria')}
            legendAria={t('secd.legendAria')}
            rangeText={(key) => t(RANGE_TEXT_KEYS[key])}
            formatQuote={(q) => money(chartToHecto(q))}
            formatSignedQuote={(q) => signed(chartToHecto(q))}
            formatPercent={(value) => formatPercent(value, true)}
            formatDate={formatDay}
            formatAxisDate={formatAxisDay}
            describeEvent={describeEvent}
            legend={[
              { kind: 'buy', label: t('accd.legendIn') },
              { kind: 'sell', label: t('accd.legendOut') },
              { kind: 'dividend', label: t('accd.legendIncome') },
            ]}
            renderEvents={(group) => (
              <For each={group}>
                {(event) => (
                  <div class={styles.tooltipRow}>
                    <div class={styles.tooltipRowHead}>
                      <span class={`${styles.tooltipType} ${KIND_CLASS[event.kind]}`}>
                        {transactionTypeLabel(event.type)}
                      </span>
                      <span class={styles.tooltipAmount}>{signed(event.amountHecto)}</span>
                    </div>
                  </div>
                )}
              </For>
            )}
          />
        </Show>

        <div class={styles.columns}>
          <section class={editorStyles.panel} aria-labelledby="accd-facts">
            <h2 id="accd-facts">{t('accd.balance')}</h2>
            <dl class={styles.facts}>
              <div>
                <dt>{t('accd.balance')}</dt>
                <dd>{money(balance())}</dd>
              </div>
              <div>
                <dt>{t('accd.inflows12m')}</dt>
                <dd style={{ color: colorOf(flows12m().inflows) }}>
                  {signed(flows12m().inflows)}
                </dd>
              </div>
              <div>
                <dt>{t('accd.outflows12m')}</dt>
                <dd style={{ color: colorOf(flows12m().outflows) }}>
                  {signed(flows12m().outflows)}
                </dd>
              </div>
              <div>
                <dt>{t('tx.title')}</dt>
                <dd>{rows().length}</dd>
              </div>
            </dl>
          </section>

          <section class={editorStyles.panel} aria-labelledby="accd-info">
            <h2 id="accd-info">{t('accd.info')}</h2>
            <dl class={styles.facts}>
              <div>
                <dt>{t('common.currency')}</dt>
                <dd>{currency()}</dd>
              </div>
              <Show when={referenceOf().length > 0}>
                <div>
                  <dt>{t('accd.usedBy')}</dt>
                  <dd>{referenceOf().map((pf) => pf.name).join(', ')}</dd>
                </div>
              </Show>
              <Show when={props.account.note}>
                <div>
                  <dt>{t('common.note')}</dt>
                  <dd class={styles.note}>{props.account.note}</dd>
                </div>
              </Show>
            </dl>
          </section>
        </div>

        <section class={editorStyles.panel} aria-labelledby="accd-tx">
          <div class={styles.panelHeader}>
            <h2 id="accd-tx">
              {t('tx.title')}
              <span class={editorStyles.count}>{filtered().length}</span>
            </h2>
            <ListToolbar
              query={query()}
              onQuery={setQuery}
              searchPlaceholder={t('secd.searchPlaceholder')}
              types={availableTypes()}
              typeFilter={typeFilter()}
              onTypeFilter={setTypeFilter}
              onAdd={handleAdd}
              hasEntries={rows().length > 0}
            />
          </div>

          <Show
            when={rows().length > 0}
            fallback={<p class={styles.muted}>{t('accd.noTransactions')}</p>}
          >
            <Show
              when={filtered().length > 0}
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
                    { key: 'balance', label: t('accd.balanceAfter'), defaultDirection: 'desc' },
                    { key: 'type', label: t('tx.colType'), defaultDirection: 'asc' },
                    { key: 'details', label: t('accd.details'), defaultDirection: 'asc' },
                    { key: 'shares', label: t('tx.colShares'), defaultDirection: 'desc' },
                  ]}
                />
                <table class={editorStyles.dataTable}>
                  <thead>
                    <tr>
                      <SelectHeaderCell selection={selection} />
                      <SortableTh label={t('common.date')} sortKey="date" sort={sort} />
                      <SortableTh label={t('tx.colType')} sortKey="type" sort={sort} />
                      <SortableTh label={t('accd.details')} sortKey="details" sort={sort} />
                      <SortableTh label={t('tx.colShares')} sortKey="shares" sort={sort} numeric />
                      <SortableTh label={t('tx.colAmount')} sortKey="amount" sort={sort} numeric />
                      <SortableTh label={t('accd.balanceAfter')} sortKey="balance" sort={sort} numeric />
                      <th class={editorStyles.actionsCol} />
                    </tr>
                  </thead>
                  <tbody>
                    <For each={visible()}>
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
                          <td class={describeTx(row.tx) ? editorStyles.mInline : editorStyles.mHide}>
                            <span class={editorStyles.badge}>
                              {transactionTypeLabel(row.tx.type)}
                            </span>
                          </td>
                          <td class={`${editorStyles.primaryCell} ${editorStyles.mPrimary}`}>
                            <Show
                              when={row.tx.security}
                              fallback={
                                describeTx(row.tx) || (
                                  <>
                                    <span class={editorStyles.mDesktopOnly}>–</span>
                                    <span class={editorStyles.mMobileOnly}>
                                      {transactionTypeLabel(row.tx.type)}
                                    </span>
                                  </>
                                )
                              }
                            >
                              <SecurityLink
                                uuid={row.tx.security!}
                                name={describeTx(row.tx)}
                              />
                            </Show>
                          </td>
                          <td
                            class={`${editorStyles.num} ${
                              row.tx.shares !== null
                                ? editorStyles.mInlineLabeled
                                : editorStyles.mHide
                            }`}
                            data-label={t('tx.colShares')}
                          >
                            {row.tx.shares !== null
                              ? nanoToSharesString(row.tx.shares, { useGrouping: true })
                              : '–'}
                          </td>
                          <td
                            class={`${editorStyles.num} ${editorStyles.mHero}`}
                            style={{ color: colorOf(row.delta) }}
                          >
                            {signed(row.delta)}
                          </td>
                          <td
                            class={`${editorStyles.num} ${editorStyles.mInlineLabeled}`}
                            data-label={t('accd.balanceAfter')}
                          >
                            {money(row.balance)}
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
                shown={visible().length}
                total={sorted().length}
                onMore={() => setLimit((value) => value + PAGE_SIZE)}
              />
            </Show>
          </Show>
        </section>
      </div>
      <editing.Dialogs />
    </>
  );
}
