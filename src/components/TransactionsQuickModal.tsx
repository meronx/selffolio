import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { t } from '../i18n';
import {
  accountMap,
  portfolioMap,
  securityMap,
  workspace,
} from '../stores/portfolioStore';
import editorStyles from '../styles/ui.module.css';
import {
  PTransactionType,
  type PAccount,
  type PSecurity,
} from '../types/portfolioModel';
import { createSelection } from '../utils/selection';
import { transactionTypeLabel } from '../utils/transactionTypes';
import {
  formatCurrencyHecto,
  nanoToSharesString,
  timestampToIsoDate,
} from '../utils/units';
import Icon from './Icon';
import {
  BulkBar,
  DeleteButton,
  EditButton,
  MobileTableBar,
  SelectCell,
  SelectHeaderCell,
} from './ListUi';
import ListToolbar from './ListToolbar';
import { createTransactionEditing } from './transactionEditing';
import styles from './Modal.module.css';
import { trapFocus } from '../utils/focusTrap';

const INFLOW_TYPES = new Set<PTransactionType>([
  PTransactionType.SALE,
  PTransactionType.DEPOSIT,
  PTransactionType.DIVIDEND,
  PTransactionType.INTEREST,
  PTransactionType.TAX_REFUND,
  PTransactionType.FEE_REFUND,
]);

export default function TransactionsQuickModal(props: {
  security?: PSecurity;
  account?: PAccount;
  onClose: () => void;
  onOpenDetail: () => void;
  onOpenPrices?: () => void;
}) {
  const editing = createTransactionEditing();
  const title = () => props.security?.name ?? props.account?.name ?? '';

  const transactions = createMemo(() =>
    (workspace.client?.transactions ?? [])
      .filter((tx) =>
        props.security
          ? tx.security === props.security.uuid
          : tx.account === props.account?.uuid ||
            tx.otherAccount === props.account?.uuid,
      )
      .sort((a, b) => {
        const sa = a.date?.seconds ?? 0n;
        const sb = b.date?.seconds ?? 0n;
        return sa < sb ? 1 : sa > sb ? -1 : 0;
      }),
  );

  const counterpart = (tx: { portfolio: string | null; account: string | null }) =>
    tx.portfolio
      ? (portfolioMap().get(tx.portfolio)?.name ?? tx.portfolio)
      : tx.account
        ? (accountMap().get(tx.account)?.name ?? tx.account)
        : '–';

  const targetOf = (tx: {
    portfolio: string | null;
    account: string | null;
    security: string | null;
  }) => {
    if (props.security) {
      const cp = counterpart(tx);
      return cp === '–' ? null : cp;
    }
    return tx.security ? (securityMap().get(tx.security)?.name ?? tx.security) : null;
  };

  const [query, setQuery] = createSignal('');
  const [typeFilter, setTypeFilter] = createSignal('ALL');
  const availableTypes = createMemo(() => [
    ...new Set(transactions().map((tx) => tx.type)),
  ]);
  const filtered = createMemo(() => {
    const term = query().trim().toLowerCase();
    const type = typeFilter();
    return transactions().filter((tx) => {
      if (type !== 'ALL' && String(tx.type) !== type) return false;
      if (!term) return true;
      const other = props.security
        ? counterpart(tx)
        : tx.security
          ? (securityMap().get(tx.security)?.name ?? '')
          : '';
      return [
        transactionTypeLabel(tx.type),
        timestampToIsoDate(tx.date),
        other,
        tx.note ?? '',
        formatCurrencyHecto(tx.amount, tx.currencyCode),
      ]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  });

  const selection = createSelection(() => filtered().map((tx) => tx.uuid));

  const handleAdd = () => {
    const client = workspace.client;
    const sec = props.security;
    if (sec) {
      const portfolio = client?.portfolios.find((pf) => !pf.isRetired) ?? null;
      editing.add({
        type: PTransactionType.PURCHASE,
        account: portfolio?.referenceAccount ?? client?.accounts[0]?.uuid ?? null,
        portfolio: portfolio?.uuid ?? null,
        security: sec.uuid,
        currencyCode: sec.currencyCode ?? undefined,
      });
    } else {
      editing.add({
        type: PTransactionType.DEPOSIT,
        account: props.account!.uuid,
        currencyCode: props.account!.currencyCode,
      });
    }
  };

  const txLabelOf = (tx: {
    type: PTransactionType;
    date: Parameters<typeof timestampToIsoDate>[0];
  }) => `${transactionTypeLabel(tx.type)} ${timestampToIsoDate(tx.date)}`.trim();

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !editing.isOpen()) props.onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  return (
    <div
      ref={trapFocus}
      class={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sec-tx-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div class={`${styles.dialog} ${styles.sizeLg}`}>
        <div class={styles.header}>
          <h2 id="sec-tx-modal-title" class={styles.title}>
            {t('holdings.txQuickTitle', { name: title() })}
          </h2>
          <button
            type="button"
            class={`${editorStyles.btnOutline} ${editorStyles.btnSm} ${editorStyles.btnIcon}`}
            aria-label={t('common.close')}
            title={t('common.close')}
            onClick={props.onClose}
          >
            <Icon name="close" />
          </button>
        </div>

        <div class={styles.body}>
          <ListToolbar
            query={query()}
            onQuery={setQuery}
            searchPlaceholder={t('secd.searchPlaceholder')}
            types={availableTypes()}
            typeFilter={typeFilter()}
            onTypeFilter={setTypeFilter}
            onAdd={handleAdd}
            hasEntries={transactions().length > 0}
          />
          <BulkBar
            selection={selection}
            onDelete={() => editing.remove([...selection.selected()], selection.clear)}
          />
          <Show
            when={filtered().length > 0}
            fallback={
              <p class={styles.empty}>
                {transactions().length > 0 ? t('secd.noMatchingEvents') : t('secd.noEvents')}
              </p>
            }
          >
            <div class={editorStyles.tableWrap}>
              <MobileTableBar selection={selection} />
              <table class={editorStyles.dataTable}>
                <thead>
                  <tr>
                    <SelectHeaderCell selection={selection} />
                    <th>{t('common.date')}</th>
                    <th>{t('tx.colType')}</th>
                    <th>
                      {props.security ? t('tx.colAccountDepot') : t('tx.colSecurity')}
                    </th>
                    <th class={editorStyles.num}>{t('tx.colShares')}</th>
                    <th class={editorStyles.num}>{t('tx.colAmount')}</th>
                    <th class={editorStyles.actionsCol} />
                  </tr>
                </thead>
                <tbody>
                  <For each={filtered()}>
                    {(tx) => (
                      <tr onClick={() => editing.edit(tx.uuid)}>
                        <SelectCell
                          selection={selection}
                          id={tx.uuid}
                          name={txLabelOf(tx)}
                        />
                        <td class={`${editorStyles.dateCell} ${editorStyles.mInline}`}>
                          {timestampToIsoDate(tx.date) || '–'}
                        </td>
                        <td class={targetOf(tx) ? editorStyles.mInline : editorStyles.mHide}>
                          <span class={editorStyles.badge}>
                            {transactionTypeLabel(tx.type)}
                          </span>
                        </td>
                        <td class={`${editorStyles.primaryCell} ${editorStyles.mPrimary}`}>
                          <Show
                            when={targetOf(tx)}
                            fallback={
                              <>
                                <span class={editorStyles.mDesktopOnly}>–</span>
                                <span class={editorStyles.mMobileOnly}>
                                  {transactionTypeLabel(tx.type)}
                                </span>
                              </>
                            }
                          >
                            {(label) => label()}
                          </Show>
                        </td>
                        <td
                          class={`${editorStyles.num} ${
                            tx.shares !== null
                              ? editorStyles.mInlineLabeled
                              : editorStyles.mHide
                          }`}
                          data-label={t('tx.colShares')}
                        >
                          {tx.shares !== null ? nanoToSharesString(tx.shares) : '–'}
                        </td>
                        <td
                          class={`${editorStyles.num} ${editorStyles.mHero} ${
                            INFLOW_TYPES.has(tx.type) ? editorStyles.positiveNum : ''
                          }`}
                        >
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
          </Show>
        </div>

        <div class={styles.footer}>
          <Show when={props.onOpenPrices}>
            <button
              type="button"
              class={editorStyles.btnOutline}
              onClick={props.onOpenPrices}
            >
              {t('holdings.priceHistory')}
            </button>
          </Show>
          <button type="button" class={editorStyles.btn} onClick={props.onOpenDetail}>
            {t('holdings.txQuickOpenDetail')}
          </button>
        </div>
      </div>

      <editing.Dialogs />
    </div>
  );
}
