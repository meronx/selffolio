import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js';
import Icon from '../../components/Icon';
import ConfirmModal from '../../components/ConfirmModal';
import SecurityLink from '../../components/SecurityLink';
import {
  BulkBar,
  Card,
  DeleteButton,
  EditButton,
  EditorHeader,
  MobileTableBar,
  PAGE_SIZE,
  PageHeader,
  PrimaryAction,
  SearchField,
  SelectCell,
  SelectHeaderCell,
  ShowMore,
  SortableTh,
} from '../../components/ListUi';
import { t } from '../../i18n';
import {
  accountMap,
  addTransaction,
  deleteTransactions,
  portfolioMap,
  securityMap,
  selectTransaction,
  updateTransaction,
  workspace,
} from '../../stores/portfolioStore';
import styles from '../../styles/ui.module.css';
import {
  TRANSACTION_TYPE_KEYS,
  transactionTypeLabel as typeLabel,
} from '../../utils/transactionTypes';
import { createSelection } from '../../utils/selection';
import { createSort, sortRows } from '../../utils/sorting';
import { PTransactionType } from '../../types/portfolioModel';
import {
  amountStringToHecto,
  formatCurrencyHecto,
  hectoToAmountString,
  isoDateToTimestamp,
  nanoToSharesString,
  sharesStringToNano,
  timestampToIsoDate,
  UnitConversionError,
} from '../../utils/units';

const INFLOW_TYPES = new Set<PTransactionType>([
  PTransactionType.SALE,
  PTransactionType.DEPOSIT,
  PTransactionType.DIVIDEND,
  PTransactionType.INTEREST,
  PTransactionType.TAX_REFUND,
  PTransactionType.FEE_REFUND,
]);

export default function TransactionsView() {
  const [mode, setMode] = createSignal<'list' | 'edit'>('list');
  const [query, setQuery] = createSignal('');
  const [typeFilter, setTypeFilter] = createSignal<string>('ALL');
  const [isNewRecord, setIsNewRecord] = createSignal(false);
  const [confirmModal, setConfirmModal] = createSignal<{
    title: string;
    message: string;
    relatedCount?: number;
    onConfirm: () => void;
  } | null>(null);

  const filteredTransactions = createMemo(() => {
    const list = workspace.client?.transactions ?? [];
    const term = query().trim().toLowerCase();
    const filterType = typeFilter();
    const securities = term ? securityMap() : null;
    const accounts = term ? accountMap() : null;
    const portfolios = term ? portfolioMap() : null;

    return list.filter((tx) => {
      if (filterType !== 'ALL' && String(tx.type) !== filterType) {
        return false;
      }
      if (!term) return true;

      const secName = tx.security
        ? (securities!.get(tx.security)?.name ?? '')
        : '';
      const accName = tx.account
        ? (accounts!.get(tx.account)?.name ?? '')
        : '';
      const pfName = tx.portfolio
        ? (portfolios!.get(tx.portfolio)?.name ?? '')
        : '';
      const typeName = typeLabel(tx.type);

      return (
        secName.toLowerCase().includes(term) ||
        accName.toLowerCase().includes(term) ||
        pfName.toLowerCase().includes(term) ||
        typeName.toLowerCase().includes(term) ||
        (tx.note ?? '').toLowerCase().includes(term)
      );
    });
  });

  const selectedTransaction = createMemo(() => {
    const uuid = workspace.selectedTransactionUuid;
    if (!uuid || !workspace.client) return null;
    return workspace.client.transactions.find((t) => t.uuid === uuid) ?? null;
  });

  const [typeDraft, setTypeDraft] = createSignal<PTransactionType>(
    PTransactionType.PURCHASE,
  );
  const [dateDraft, setDateDraft] = createSignal('');
  const [accountDraft, setAccountDraft] = createSignal('');
  const [portfolioDraft, setPortfolioDraft] = createSignal('');
  const [securityDraft, setSecurityDraft] = createSignal('');
  const [sharesDraft, setSharesDraft] = createSignal('');
  const [amountDraft, setAmountDraft] = createSignal('0,00');
  const [currencyDraft, setCurrencyDraft] = createSignal('EUR');
  const [noteDraft, setNoteDraft] = createSignal('');
  const [validationError, setValidationError] = createSignal<string | null>(
    null,
  );

  createEffect(() => {
    const tx = selectedTransaction();
    if (isNewRecord()) return;
    setValidationError(null);
    if (!tx) return;
    setTypeDraft(tx.type);
    setDateDraft(timestampToIsoDate(tx.date));
    setAccountDraft(tx.account ?? '');
    setPortfolioDraft(tx.portfolio ?? '');
    setSecurityDraft(tx.security ?? '');
    setSharesDraft(tx.shares !== null ? nanoToSharesString(tx.shares) : '');
    setAmountDraft(hectoToAmountString(tx.amount));
    setCurrencyDraft(tx.currencyCode);
    setNoteDraft(tx.note ?? '');
  });

  const handleAddTransaction = () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    setValidationError(null);
    setTypeDraft(PTransactionType.DEPOSIT);
    setDateDraft(todayIso);
    setAccountDraft(workspace.client?.accounts[0]?.uuid ?? '');
    setPortfolioDraft('');
    setSecurityDraft('');
    setSharesDraft('');
    setAmountDraft('0,00');
    setCurrencyDraft(workspace.client?.baseCurrency || 'EUR');
    setNoteDraft('');
    setIsNewRecord(true);
    setMode('edit');
  };

  const handleDiscard = () => {
    setIsNewRecord(false);
    setValidationError(null);
    setMode('list');
  };

  const openEdit = (uuid: string) => {
    selectTransaction(uuid);
    setIsNewRecord(false);
    setMode('edit');
  };

  const handleSave = (event: SubmitEvent) => {
    event.preventDefault();
    const todayIso = new Date().toISOString().slice(0, 10);

    setValidationError(null);
    try {
      const parsedAmount = amountStringToHecto(amountDraft());
      const trimmedShares = sharesDraft().trim();
      const parsedShares =
        trimmedShares.length > 0 ? sharesStringToNano(trimmedShares) : null;
      const parsedDate =
        dateDraft().trim().length > 0 ? isoDateToTimestamp(dateDraft()) : null;
      const resolvedNote = noteDraft().trim() ? noteDraft().trim() : null;

      if (isNewRecord()) {
        addTransaction({
          type: typeDraft(),
          account: accountDraft() || null,
          portfolio: portfolioDraft() || null,
          security: securityDraft() || null,
          date: parsedDate ?? isoDateToTimestamp(todayIso),
          currencyCode:
            currencyDraft().trim().toUpperCase() ||
            workspace.client?.baseCurrency ||
            'EUR',
          amount: parsedAmount,
          shares: parsedShares,
          note: resolvedNote,
        });
      } else {
        const tx = selectedTransaction();
        if (!tx) return;
        updateTransaction(tx.uuid, {
          type: typeDraft(),
          date: parsedDate,
          account: accountDraft() || null,
          portfolio: portfolioDraft() || null,
          security: securityDraft() || null,
          shares: parsedShares,
          amount: parsedAmount,
          currencyCode:
            currencyDraft().trim().toUpperCase() || tx.currencyCode || 'EUR',
          note: resolvedNote,
        });
      }
      setIsNewRecord(false);
      setMode('list');
    } catch (err) {
      setValidationError(
        err instanceof UnitConversionError || err instanceof Error
          ? err.message
          : t('tx.errInvalid'),
      );
    }
  };

  const txLabelOf = (tx: { type: PTransactionType; date: Parameters<typeof timestampToIsoDate>[0] }) =>
    `${typeLabel(tx.type)} ${timestampToIsoDate(tx.date)}`.trim();

  const txLabel = (uuid: string) => {
    const tx = workspace.client?.transactions.find((item) => item.uuid === uuid);
    return tx ? txLabelOf(tx) : uuid;
  };

  const requestDelete = (uuids: string[]) => {
    if (uuids.length === 0) return;
    const message =
      uuids.length === 1
        ? t('delete.confirmOne', { name: txLabel(uuids[0]!) })
        : t('delete.confirmMany', { count: uuids.length });

    setConfirmModal({
      title: uuids.length === 1 ? t('delete.confirmOne', { name: txLabel(uuids[0]!) }) : t('delete.confirmMany', { count: uuids.length }),
      message,
      relatedCount: 0,
      onConfirm: () => {
        deleteTransactions(uuids);
        selection.clear();
        setConfirmModal(null);
        setMode('list');
        setIsNewRecord(false);
      },
    });
  };

  const counterpart = (tx: {
    portfolio: string | null;
    account: string | null;
  }) =>
    tx.portfolio
      ? (portfolioMap().get(tx.portfolio)?.name ?? tx.portfolio)
      : tx.account
        ? (accountMap().get(tx.account)?.name ?? tx.account)
        : '–';

  type SortKey = 'date' | 'type' | 'security' | 'counterpart' | 'shares' | 'amount';
  const sort = createSort<SortKey>({ key: 'date', direction: 'desc' });

  const sortedTransactions = createMemo(() =>
    sortRows(filteredTransactions(), sort.state(), {
      date: (tx) => tx.date?.seconds ?? null,
      type: (tx) => typeLabel(tx.type),
      security: (tx) =>
        tx.security ? (securityMap().get(tx.security)?.name ?? tx.security) : null,
      counterpart: (tx) => {
        const name = counterpart(tx);
        return name === '–' ? null : name;
      },
      shares: (tx) => tx.shares,
      amount: (tx) => tx.amount,
    }),
  );

  const selection = createSelection(() =>
    sortedTransactions().map((tx) => tx.uuid),
  );

  const [limit, setLimit] = createSignal(PAGE_SIZE);
  createEffect(
    on([query, typeFilter, () => sort.state()], () => setLimit(PAGE_SIZE), {
      defer: true,
    }),
  );
  const visibleTransactions = createMemo(() =>
    sortedTransactions().slice(0, limit()),
  );

  return (
    <div class={styles.viewFrame}>
      <Show when={confirmModal()}>
        {(cfg) => (
          <ConfirmModal
            title={cfg().title}
            message={cfg().message}
            relatedCount={cfg().relatedCount}
            onConfirm={cfg().onConfirm}
            onCancel={() => setConfirmModal(null)}
          />
        )}
      </Show>

      <Show
        when={mode() === 'edit' && (isNewRecord() || selectedTransaction())}
        fallback={
          <>
            <PageHeader title={t('tx.title')} count={filteredTransactions().length}>
              <SearchField
                value={query()}
                placeholder={t('tx.searchPlaceholder')}
                onInput={setQuery}
              />
              <select
                class={styles.selectInput}
                value={typeFilter()}
                onChange={(e) => setTypeFilter(e.currentTarget.value)}
                aria-label={t('tx.filterAria')}
              >
                <option value="ALL">{t('tx.allTypes')}</option>
                <For each={TRANSACTION_TYPE_KEYS}>
                  {(opt) => (
                    <option value={String(opt.value)}>{t(opt.key)}</option>
                  )}
                </For>
              </select>
              <PrimaryAction onClick={handleAddTransaction}>
                {t('tx.add')}
              </PrimaryAction>
            </PageHeader>

            <div class={styles.pageBody}>
              <BulkBar
                selection={selection}
                onDelete={() => requestDelete([...selection.selected()])}
              />
              <Card>
                <Show
                  when={filteredTransactions().length > 0}
                  fallback={
                    <div class={styles.emptyState}>
                      <p>{t('tx.empty')}</p>
                      <Show when={query().trim().length > 0 || typeFilter() !== 'ALL'}>
                        <button
                          type="button"
                          class={styles.btnOutline}
                          onClick={() => {
                            setQuery('');
                            setTypeFilter('ALL');
                          }}
                        >
                          {t('common.resetFilters')}
                        </button>
                      </Show>
                    </div>
                  }
                >
                  <MobileTableBar
                    selection={selection}
                    sort={sort}
                    sortOptions={[
                      { key: 'date', label: t('common.date'), defaultDirection: 'desc' },
                      { key: 'amount', label: t('tx.colAmount'), defaultDirection: 'desc' },
                      { key: 'security', label: t('tx.colSecurity'), defaultDirection: 'asc' },
                      { key: 'type', label: t('tx.colType'), defaultDirection: 'asc' },
                      { key: 'counterpart', label: t('tx.colAccountDepot'), defaultDirection: 'asc' },
                      { key: 'shares', label: t('tx.colShares'), defaultDirection: 'desc' },
                    ]}
                  />
                  <table class={styles.dataTable}>
                    <thead>
                      <tr>
                        <SelectHeaderCell selection={selection} />
                        <SortableTh label={t('common.date')} sortKey="date" sort={sort} />
                        <SortableTh label={t('tx.colType')} sortKey="type" sort={sort} />
                        <SortableTh label={t('tx.colSecurity')} sortKey="security" sort={sort} />
                        <SortableTh label={t('tx.colAccountDepot')} sortKey="counterpart" sort={sort} />
                        <SortableTh label={t('tx.colShares')} sortKey="shares" sort={sort} numeric />
                        <SortableTh label={t('tx.colAmount')} sortKey="amount" sort={sort} numeric />
                        <th class={styles.actionsCol} />
                      </tr>
                    </thead>
                    <tbody>
                      <For each={visibleTransactions()}>
                        {(tx) => (
                          <tr onClick={() => openEdit(tx.uuid)}>
                            <SelectCell
                              selection={selection}
                              id={tx.uuid}
                              name={txLabelOf(tx)}
                            />
                            <td class={`${styles.dateCell} ${styles.mInline}`}>
                              {timestampToIsoDate(tx.date) || '–'}
                            </td>
                            <td class={!tx.security ? styles.mHide : styles.mInline}>
                              <span class={styles.badge}>
                                {typeLabel(tx.type)}
                              </span>
                            </td>
                            <td class={`${styles.primaryCell} ${styles.mPrimary}`}>
                              <Show
                                when={tx.security}
                                fallback={
                                  <>
                                    <span class={styles.mDesktopOnly}>–</span>
                                    <span class={styles.mMobileOnly}>{typeLabel(tx.type)}</span>
                                  </>
                                }
                              >
                                {(uuid) => (
                                  <SecurityLink
                                    uuid={uuid()}
                                    name={securityMap().get(uuid())?.name ?? uuid()}
                                  />
                                )}
                              </Show>
                            </td>
                            <td class={counterpart(tx) === '–' ? styles.mHide : styles.mInline}>
                              {counterpart(tx)}
                            </td>
                            <td
                              class={`${styles.num} ${
                                tx.shares !== null ? styles.mInlineLabeled : styles.mHide
                              }`}
                              data-label={t('tx.colShares')}
                            >
                              {tx.shares !== null
                                ? nanoToSharesString(tx.shares)
                                : '–'}
                            </td>
                            <td
                              class={`${styles.num} ${styles.mHero} ${
                                INFLOW_TYPES.has(tx.type)
                                  ? styles.positiveNum
                                  : ''
                              }`}
                            >
                              {formatCurrencyHecto(tx.amount, tx.currencyCode)}
                            </td>
                            <td class={styles.actionsCol}>
                              <div class={styles.rowActions}>
                                <EditButton
                                  name={typeLabel(tx.type)}
                                  onClick={() => openEdit(tx.uuid)}
                                />
                                <DeleteButton
                                  name={typeLabel(tx.type)}
                                  onClick={() => requestDelete([tx.uuid])}
                                />
                              </div>
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </Show>
              </Card>
              <ShowMore
                shown={visibleTransactions().length}
                total={sortedTransactions().length}
                onMore={() => setLimit((value) => value + PAGE_SIZE)}
              />
            </div>
          </>
        }
      >
        <>
          <EditorHeader
              parentLabel={t('tx.title')}
              onBack={handleDiscard}
              onDiscard={isNewRecord() ? handleDiscard : undefined}
              discardLabel={t('common.close')}
              title={`${isNewRecord() ? t('tx.add') : t('tx.edit')} · ${typeLabel(typeDraft())}`}
            >
              <Show when={!isNewRecord() && selectedTransaction()}>
                {(tx) => (
                  <button
                    type="button"
                    class={styles.btnDanger}
                    onClick={() => requestDelete([tx().uuid])}
                  >
                    <Icon name="trash" />
                    {t('common.delete')}
                  </button>
                )}
              </Show>
              <button type="submit" form="tx-form" class={styles.btn}>
                {t('common.applyChanges')}
              </button>
            </EditorHeader>

            <form
              id="tx-form"
              class={`${styles.editorBody} ${styles.formGrid}`}
              onSubmit={handleSave}
            >
              <Show when={validationError()}>
                {(msg) => (
                  <div class={styles.inlineError} role="alert">
                    {msg()}
                  </div>
                )}
              </Show>

              <div class={styles.fieldRow}>
                <div class={styles.field}>
                  <label for="tx-type">{t('tx.fieldType')}</label>
                  <select
                    id="tx-type"
                    value={String(typeDraft())}
                    onChange={(e) =>
                      setTypeDraft(
                        Number(e.currentTarget.value) as PTransactionType,
                      )
                    }
                  >
                    <For each={TRANSACTION_TYPE_KEYS}>
                      {(opt) => (
                        <option value={String(opt.value)}>{t(opt.key)}</option>
                      )}
                    </For>
                  </select>
                </div>

                <div class={styles.field}>
                  <label for="tx-date">{t('common.date')}</label>
                  <input
                    id="tx-date"
                    type="date"
                    value={dateDraft()}
                    onInput={(e) => setDateDraft(e.currentTarget.value)}
                  />
                </div>
              </div>

              <div class={styles.field}>
                <label for="tx-security">{t('tx.fieldSecurity')}</label>
                <select
                  id="tx-security"
                  value={securityDraft()}
                  onChange={(e) => setSecurityDraft(e.currentTarget.value)}
                >
                  <option value="">{t('tx.noSecurity')}</option>
                  <For each={workspace.client?.securities ?? []}>
                    {(sec) => <option value={sec.uuid}>{sec.name}</option>}
                  </For>
                </select>
              </div>

              <div class={styles.fieldRow}>
                <div class={styles.field}>
                  <label for="tx-account">{t('tx.fieldAccount')}</label>
                  <select
                    id="tx-account"
                    value={accountDraft()}
                    onChange={(e) => setAccountDraft(e.currentTarget.value)}
                  >
                    <option value="">{t('tx.noAccount')}</option>
                    <For each={workspace.client?.accounts ?? []}>
                      {(acc) => (
                        <option value={acc.uuid}>
                          {acc.name} ({acc.currencyCode})
                        </option>
                      )}
                    </For>
                  </select>
                </div>

                <div class={styles.field}>
                  <label for="tx-portfolio">{t('tx.fieldDepot')}</label>
                  <select
                    id="tx-portfolio"
                    value={portfolioDraft()}
                    onChange={(e) => setPortfolioDraft(e.currentTarget.value)}
                  >
                    <option value="">{t('tx.noDepot')}</option>
                    <For each={workspace.client?.portfolios ?? []}>
                      {(pf) => <option value={pf.uuid}>{pf.name}</option>}
                    </For>
                  </select>
                </div>
              </div>

              <div class={styles.field}>
                <label for="tx-shares">{t('tx.fieldShares')}</label>
                <input
                  id="tx-shares"
                  class={styles.monoInput}
                  type="text"
                  placeholder={t('tx.sharesPlaceholder')}
                  value={sharesDraft()}
                  onInput={(e) => setSharesDraft(e.currentTarget.value)}
                />
              </div>

              <div class={styles.fieldRow}>
                <div class={styles.field}>
                  <label for="tx-amount">{t('tx.fieldAmount')}</label>
                  <input
                    id="tx-amount"
                    class={styles.monoInput}
                    type="text"
                    placeholder={t('tx.amountPlaceholder')}
                    value={amountDraft()}
                    onInput={(e) => setAmountDraft(e.currentTarget.value)}
                  />
                </div>

                <div class={styles.field}>
                  <label for="tx-currency">{t('common.currency')}</label>
                  <input
                    id="tx-currency"
                    class={styles.monoInput}
                    type="text"
                    maxLength={3}
                    value={currencyDraft()}
                    onInput={(e) => setCurrencyDraft(e.currentTarget.value)}
                  />
                </div>
              </div>

              <div class={styles.field}>
                <label for="tx-note">{t('common.note')}</label>
                <textarea
                  id="tx-note"
                  value={noteDraft()}
                  onInput={(e) => setNoteDraft(e.currentTarget.value)}
                />
              </div>
            </form>
        </>
      </Show>
    </div>
  );
}
