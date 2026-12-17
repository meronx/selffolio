import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import ConfirmModal from '../../components/ConfirmModal';
import {
  BulkBar,
  Card,
  DeleteButton,
  EditButton,
  EditorHeader,
  MobileTableBar,
  PageHeader,
  PrimaryAction,
  SelectCell,
  SelectHeaderCell,
  SortableTh,
  StatusBadge,
  StatusTabs,
  type StatusFilter,
} from '../../components/ListUi';
import { t } from '../../i18n';
import {
  accountDetailRequest,
  accountMap,
  addAccount,
  addPortfolio,
  clearAccountDetailRequest,
  countRelatedTransactions,
  deleteAccounts,
  deletePortfolios,
  portfolioMap,
  selectAccount,
  selectPortfolio,
  updateAccount,
  updatePortfolio,
  workspace,
} from '../../stores/portfolioStore';
import styles from '../../styles/ui.module.css';
import { createSelection } from '../../utils/selection';
import { createSort, sortRows } from '../../utils/sorting';
import AccountDetail from './AccountDetail';
import PortfolioDetail from './PortfolioDetail';

export default function AccountsAndPortfoliosView(props: {
  kind: 'accounts' | 'portfolios';
}) {
  const isAccounts = () => props.kind === 'accounts';
  const [mode, setMode] = createSignal<'list' | 'detail' | 'edit'>('list');
  const [editReturnsTo, setEditReturnsTo] = createSignal<'list' | 'detail'>('list');
  const [isNewRecord, setIsNewRecord] = createSignal(false);
  const [confirmModal, setConfirmModal] = createSignal<{
    title: string;
    message: string;
    relatedCount?: number;
    onConfirm: () => void;
  } | null>(null);

  const [statusFilter, setStatusFilter] = createSignal<StatusFilter>('active');
  const [pinned, setPinned] = createSignal<ReadonlySet<string>>(new Set());
  const pin = (uuid: string | null) => {
    if (uuid) setPinned((prev) => new Set(prev).add(uuid));
  };

  const isVisible = (uuid: string, isRetired: boolean) => {
    const filter = statusFilter();
    if (filter === 'all') return true;
    return filter === 'active' ? !isRetired || pinned().has(uuid) : isRetired;
  };

  const visibleAccounts = createMemo(() =>
    (workspace.client?.accounts ?? []).filter((acc) =>
      isVisible(acc.uuid, acc.isRetired),
    ),
  );
  const visibleDepots = createMemo(() =>
    (workspace.client?.portfolios ?? []).filter((pf) =>
      isVisible(pf.uuid, pf.isRetired),
    ),
  );

  const statusCounts = createMemo(() => {
    const items: readonly { isRetired: boolean }[] = isAccounts()
      ? (workspace.client?.accounts ?? [])
      : (workspace.client?.portfolios ?? []);
    const inactive = items.filter((item) => item.isRetired).length;
    return { active: items.length - inactive, inactive, all: items.length };
  });

  type AccountSortKey = 'name' | 'currency' | 'status';
  type DepotSortKey = 'name' | 'reference' | 'status';
  const accountSort = createSort<AccountSortKey>();
  const depotSort = createSort<DepotSortKey>();

  const sortedAccounts = createMemo(() =>
    sortRows(visibleAccounts(), accountSort.state(), {
      name: (acc) => acc.name,
      currency: (acc) => acc.currencyCode,
      status: (acc) => (acc.isRetired ? 1 : 0),
    }),
  );

  const sortedDepots = createMemo(() =>
    sortRows(visibleDepots(), depotSort.state(), {
      name: (pf) => pf.name,
      reference: (pf) =>
        pf.referenceAccount
          ? (accountMap().get(pf.referenceAccount)?.name ?? pf.referenceAccount)
          : null,
      status: (pf) => (pf.isRetired ? 1 : 0),
    }),
  );

  const accountSelection = createSelection(() =>
    sortedAccounts().map((acc) => acc.uuid),
  );
  const depotSelection = createSelection(() =>
    sortedDepots().map((pf) => pf.uuid),
  );
  const selection = () => (isAccounts() ? accountSelection : depotSelection);

  const requestDelete = (uuids: string[]) => {
    if (uuids.length === 0) return;
    const kind = isAccounts() ? 'account' : 'portfolio';
    const lookup = isAccounts() ? accountMap() : portfolioMap();
    const names = uuids.map((uuid) => lookup.get(uuid)?.name ?? uuid);
    const related = countRelatedTransactions(kind, new Set(uuids));
    const message =
      names.length === 1
        ? t('delete.confirmOne', { name: names[0]! })
        : t('delete.confirmMany', { count: names.length });

    setConfirmModal({
      title: names.length === 1 ? t('delete.confirmOne', { name: names[0]! }) : t('delete.confirmMany', { count: names.length }),
      message,
      relatedCount: related,
      onConfirm: () => {
        if (isAccounts()) deleteAccounts(uuids);
        else deletePortfolios(uuids);
        selection().clear();
        setConfirmModal(null);
        setMode('list');
        setIsNewRecord(false);
      },
    });
  };

  const selectedAccount = createMemo(() => {
    const uuid = workspace.selectedAccountUuid;
    return uuid ? (accountMap().get(uuid) ?? null) : null;
  });

  const selectedPortfolio = createMemo(() => {
    const uuid = workspace.selectedPortfolioUuid;
    return uuid ? (portfolioMap().get(uuid) ?? null) : null;
  });

  const [accName, setAccName] = createSignal('');
  const [accCurrency, setAccCurrency] = createSignal('EUR');
  const [accNote, setAccNote] = createSignal('');
  const [accRetired, setAccRetired] = createSignal(false);

  const [pfName, setPfName] = createSignal('');
  const [pfRefAccount, setPfRefAccount] = createSignal('');
  const [pfNote, setPfNote] = createSignal('');
  const [pfRetired, setPfRetired] = createSignal(false);

  createEffect(() => {
    const acc = selectedAccount();
    if (isNewRecord() || !acc) return;
    setAccName(acc.name);
    setAccCurrency(acc.currencyCode);
    setAccNote(acc.note ?? '');
    setAccRetired(acc.isRetired);
  });

  createEffect(() => {
    const pf = selectedPortfolio();
    if (isNewRecord() || !pf) return;
    setPfName(pf.name);
    setPfRefAccount(pf.referenceAccount ?? '');
    setPfNote(pf.note ?? '');
    setPfRetired(pf.isRetired);
  });

  const handleAddAccount = () => {
    const baseCurrency = workspace.client?.baseCurrency || 'EUR';
    setAccName(t('acc.newAccount'));
    setAccCurrency(baseCurrency);
    setAccNote('');
    setAccRetired(false);
    setIsNewRecord(true);
    setEditReturnsTo('list');
    setMode('edit');
  };

  const handleAddPortfolio = () => {
    const defaultRef =
      workspace.client?.accounts.find((acc) => !acc.isRetired)?.uuid ?? '';
    setPfName(t('acc.newDepot'));
    setPfRefAccount(defaultRef);
    setPfNote('');
    setPfRetired(false);
    setIsNewRecord(true);
    setEditReturnsTo('list');
    setMode('edit');
  };

  const handleDiscard = () => {
    const wasNew = isNewRecord();
    setIsNewRecord(false);
    setMode(wasNew ? 'list' : editReturnsTo());
  };

  const openAccount = (uuid: string, returnTo: 'list' | 'detail' = 'list') => {
    selectAccount(uuid);
    pin(uuid);
    setIsNewRecord(false);
    setEditReturnsTo(returnTo);
    setMode('edit');
  };

  const openPortfolio = (uuid: string, returnTo: 'list' | 'detail' = 'list') => {
    selectPortfolio(uuid);
    pin(uuid);
    setIsNewRecord(false);
    setEditReturnsTo(returnTo);
    setMode('edit');
  };

  const openAccountDetail = (uuid: string) => {
    selectAccount(uuid);
    pin(uuid);
    setIsNewRecord(false);
    setMode('detail');
  };

  const openPortfolioDetail = (uuid: string) => {
    selectPortfolio(uuid);
    pin(uuid);
    setIsNewRecord(false);
    setMode('detail');
  };

  createEffect(() => {
    const uuid = accountDetailRequest();
    if (!uuid || !isAccounts()) return;
    clearAccountDetailRequest();
    if (!accountMap().has(uuid)) return;
    openAccountDetail(uuid);
  });

  const handleSaveAccount = (event: SubmitEvent) => {
    event.preventDefault();
    const wasNew = isNewRecord();
    const baseCurrency = workspace.client?.baseCurrency || 'EUR';
    const normalizedCurrency = accCurrency().trim().toUpperCase();
    const normalizedNote = accNote().trim();

    if (wasNew) {
      const uuid = addAccount({
        name: accName().trim() || t('acc.newAccount'),
        currencyCode: normalizedCurrency || baseCurrency,
        note: normalizedNote || undefined,
      });
      if (accRetired()) {
        updateAccount(uuid, { isRetired: true });
      }
      pin(uuid);
    } else {
      const acc = selectedAccount();
      if (!acc) return;
      updateAccount(acc.uuid, {
        name: accName().trim() || acc.name,
        currencyCode: normalizedCurrency || acc.currencyCode,
        note: normalizedNote || null,
        isRetired: accRetired(),
      });
    }
    setIsNewRecord(false);
    setMode(wasNew ? 'list' : editReturnsTo());
  };

  const handleSavePortfolio = (event: SubmitEvent) => {
    event.preventDefault();
    const wasNew = isNewRecord();
    const normalizedNote = pfNote().trim();

    if (wasNew) {
      const uuid = addPortfolio({
        name: pfName().trim() || t('acc.newDepot'),
        referenceAccount: pfRefAccount() || null,
        note: normalizedNote || undefined,
      });
      if (pfRetired()) {
        updatePortfolio(uuid, { isRetired: true });
      }
      pin(uuid);
    } else {
      const pf = selectedPortfolio();
      if (!pf) return;
      updatePortfolio(pf.uuid, {
        name: pfName().trim() || pf.name,
        referenceAccount: pfRefAccount() || null,
        note: normalizedNote || null,
        isRetired: pfRetired(),
      });
    }
    setIsNewRecord(false);
    setMode(wasNew ? 'list' : editReturnsTo());
  };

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
        when={mode() === 'edit'}
        fallback={
          <Show
            when={mode() === 'detail'}
            fallback={
          <>
            <PageHeader
              title={isAccounts() ? t('nav.accounts') : t('nav.depots')}
              count={
                isAccounts() ? visibleAccounts().length : visibleDepots().length
              }
            >
              <PrimaryAction
                onClick={isAccounts() ? handleAddAccount : handleAddPortfolio}
              >
                {isAccounts() ? t('acc.addAccount') : t('acc.addDepot')}
              </PrimaryAction>
            </PageHeader>

            <div class={styles.pageBody}>
              <StatusTabs
                value={statusFilter()}
                onChange={setStatusFilter}
                counts={statusCounts()}
                activeLabel={t('common.active')}
                inactiveLabel={t('common.inactive')}
                ariaLabel={t('common.status')}
              />
              <Show when={isAccounts()}>
                <BulkBar
                  selection={accountSelection}
                  onDelete={() => requestDelete([...accountSelection.selected()])}
                />
                <Card>
                  <Show
                    when={sortedAccounts().length > 0}
                    fallback={
                      <div class={styles.emptyState}>
                        <p>{t('acc.emptyAccounts')}</p>
                        <Show when={statusFilter() !== 'all' && statusCounts().all > 0}>
                          <button
                            type="button"
                            class={styles.btnOutline}
                            onClick={() => setStatusFilter('all')}
                          >
                            {t('common.resetFilters')}
                          </button>
                        </Show>
                      </div>
                    }
                  >
                    <MobileTableBar
                      selection={accountSelection}
                      sort={accountSort}
                      sortOptions={[
                        { key: 'name', label: t('common.name'), defaultDirection: 'asc' },
                        { key: 'currency', label: t('common.currency'), defaultDirection: 'asc' },
                        { key: 'status', label: t('sec.colStatus'), defaultDirection: 'asc' },
                      ]}
                    />
                    <table class={styles.dataTable}>
                      <thead>
                        <tr>
                          <SelectHeaderCell selection={accountSelection} />
                          <SortableTh label={t('common.name')} sortKey="name" sort={accountSort} />
                          <SortableTh label={t('common.currency')} sortKey="currency" sort={accountSort} />
                          <SortableTh label={t('sec.colStatus')} sortKey="status" sort={accountSort} />
                          <th class={styles.actionsCol} />
                        </tr>
                      </thead>
                      <tbody>
                        <For each={sortedAccounts()}>
                          {(acc) => (
                            <tr onClick={() => openAccountDetail(acc.uuid)}>
                              <SelectCell
                                selection={accountSelection}
                                id={acc.uuid}
                                name={acc.name}
                              />
                              <td class={`${styles.primaryCell} ${styles.mPrimary}`}>{acc.name}</td>
                              <td class={styles.mInline}>
                                <span class={styles.badge}>
                                  {acc.currencyCode}
                                </span>
                              </td>
                              <td class={styles.mHero}>
                                <StatusBadge retired={acc.isRetired} />
                              </td>
                              <td class={styles.actionsCol}>
                                <div class={styles.rowActions}>
                                  <EditButton
                                    name={acc.name}
                                    onClick={() => openAccount(acc.uuid)}
                                  />
                                  <DeleteButton
                                    name={acc.name}
                                    onClick={() => requestDelete([acc.uuid])}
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
              </Show>

              <Show when={!isAccounts()}>
                <BulkBar
                  selection={depotSelection}
                  onDelete={() => requestDelete([...depotSelection.selected()])}
                />
                <Card>
                  <Show
                    when={sortedDepots().length > 0}
                    fallback={
                      <div class={styles.emptyState}>
                        <p>{t('acc.emptyDepots')}</p>
                        <Show when={statusFilter() !== 'all' && statusCounts().all > 0}>
                          <button
                            type="button"
                            class={styles.btnOutline}
                            onClick={() => setStatusFilter('all')}
                          >
                            {t('common.resetFilters')}
                          </button>
                        </Show>
                      </div>
                    }
                  >
                    <MobileTableBar
                      selection={depotSelection}
                      sort={depotSort}
                      sortOptions={[
                        { key: 'name', label: t('common.name'), defaultDirection: 'asc' },
                        { key: 'reference', label: t('acc.colRefAccount'), defaultDirection: 'asc' },
                        { key: 'status', label: t('sec.colStatus'), defaultDirection: 'asc' },
                      ]}
                    />
                    <table class={styles.dataTable}>
                      <thead>
                        <tr>
                          <SelectHeaderCell selection={depotSelection} />
                          <SortableTh label={t('common.name')} sortKey="name" sort={depotSort} />
                          <SortableTh label={t('acc.colRefAccount')} sortKey="reference" sort={depotSort} />
                          <SortableTh label={t('sec.colStatus')} sortKey="status" sort={depotSort} />
                          <th class={styles.actionsCol} />
                        </tr>
                      </thead>
                      <tbody>
                        <For each={sortedDepots()}>
                          {(pf) => (
                            <tr onClick={() => openPortfolioDetail(pf.uuid)}>
                              <SelectCell
                                selection={depotSelection}
                                id={pf.uuid}
                                name={pf.name}
                              />
                              <td class={`${styles.primaryCell} ${styles.mPrimary}`}>{pf.name}</td>
                              <td class={pf.referenceAccount ? styles.mInline : styles.mHide}>
                                {pf.referenceAccount
                                  ? (accountMap().get(pf.referenceAccount)
                                      ?.name ?? pf.referenceAccount)
                                  : '–'}
                              </td>
                              <td class={styles.mHero}>
                                <StatusBadge retired={pf.isRetired} />
                              </td>
                              <td class={styles.actionsCol}>
                                <div class={styles.rowActions}>
                                  <EditButton
                                    name={pf.name}
                                    onClick={() => openPortfolio(pf.uuid)}
                                  />
                                  <DeleteButton
                                    name={pf.name}
                                    onClick={() => requestDelete([pf.uuid])}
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
              </Show>
            </div>
          </>
            }
          >
            <Show when={isAccounts() && selectedAccount()}>
              {(acc) => (
                <AccountDetail
                  account={acc()}
                  onBack={() => setMode('list')}
                  onEdit={() => openAccount(acc().uuid, 'detail')}
                />
              )}
            </Show>
            <Show when={!isAccounts() && selectedPortfolio()}>
              {(pf) => (
                <PortfolioDetail
                  portfolio={pf()}
                  onBack={() => setMode('list')}
                  onEdit={() => openPortfolio(pf().uuid, 'detail')}
                />
              )}
            </Show>
          </Show>
        }
      >
        <Show when={isAccounts() && (isNewRecord() || selectedAccount())}>
          <>
            <EditorHeader
              parentLabel={t('nav.accounts')}
              onBack={handleDiscard}
              onDiscard={isNewRecord() ? handleDiscard : undefined}
              discardLabel={t('common.close')}
              title={
                isNewRecord()
                  ? t('acc.addAccount')
                  : `${t('acc.editAccount')} · ${selectedAccount()!.name}`
              }
            >
              <button type="submit" form="acc-form" class={styles.btn}>
                {t('common.applyChanges')}
              </button>
            </EditorHeader>
            <form
              id="acc-form"
              class={`${styles.editorBody} ${styles.formGrid}`}
              onSubmit={handleSaveAccount}
            >
              <div class={styles.field}>
                <label for="acc-name">{t('acc.fieldAccountName')}</label>
                <input
                  id="acc-name"
                  type="text"
                  value={accName()}
                  onInput={(e) => setAccName(e.currentTarget.value)}
                />
              </div>
              <div class={styles.field}>
                <label for="acc-currency">{t('acc.fieldCurrencyIso')}</label>
                <input
                  id="acc-currency"
                  class={styles.monoInput}
                  type="text"
                  maxLength={3}
                  value={accCurrency()}
                  onInput={(e) => setAccCurrency(e.currentTarget.value)}
                />
              </div>
              <div class={styles.field}>
                <label for="acc-note">{t('common.note')}</label>
                <textarea
                  id="acc-note"
                  value={accNote()}
                  onInput={(e) => setAccNote(e.currentTarget.value)}
                />
              </div>
              <label class={styles.checkboxField}>
                <input
                  type="checkbox"
                  checked={accRetired()}
                  onChange={(e) => setAccRetired(e.currentTarget.checked)}
                />
                <span>{t('acc.accountRetired')}</span>
              </label>
              <Show when={!isNewRecord() ? selectedAccount() : undefined}>
                {(acc) => (
                  <div class={styles.field}>
                    <label for="acc-uuid">UUID</label>
                    <input
                      id="acc-uuid"
                      class={styles.monoInput}
                      type="text"
                      value={acc().uuid}
                      readOnly
                    />
                  </div>
                )}
              </Show>
            </form>
          </>
        </Show>

        <Show when={!isAccounts() && (isNewRecord() || selectedPortfolio())}>
          <>
            <EditorHeader
              parentLabel={t('nav.depots')}
              onBack={handleDiscard}
              onDiscard={isNewRecord() ? handleDiscard : undefined}
              discardLabel={t('common.close')}
              title={
                isNewRecord()
                  ? t('acc.addDepot')
                  : `${t('acc.editDepot')} · ${selectedPortfolio()!.name}`
              }
            >
              <button type="submit" form="pf-form" class={styles.btn}>
                {t('common.applyChanges')}
              </button>
            </EditorHeader>
            <form
              id="pf-form"
              class={`${styles.editorBody} ${styles.formGrid}`}
              onSubmit={handleSavePortfolio}
            >
              <div class={styles.field}>
                <label for="pf-name">{t('acc.fieldDepotName')}</label>
                <input
                  id="pf-name"
                  type="text"
                  value={pfName()}
                  onInput={(e) => setPfName(e.currentTarget.value)}
                />
              </div>
              <div class={styles.field}>
                <label for="pf-ref">{t('acc.fieldRefAccount')}</label>
                <select
                  id="pf-ref"
                  value={pfRefAccount()}
                  onChange={(e) => setPfRefAccount(e.currentTarget.value)}
                >
                  <option value="">{t('acc.noRefAccount')}</option>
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
                <label for="pf-note">{t('common.note')}</label>
                <textarea
                  id="pf-note"
                  value={pfNote()}
                  onInput={(e) => setPfNote(e.currentTarget.value)}
                />
              </div>
              <label class={styles.checkboxField}>
                <input
                  type="checkbox"
                  checked={pfRetired()}
                  onChange={(e) => setPfRetired(e.currentTarget.checked)}
                />
                <span>{t('acc.depotRetired')}</span>
              </label>
              <Show when={!isNewRecord() ? selectedPortfolio() : undefined}>
                {(pf) => (
                  <div class={styles.field}>
                    <label for="pf-uuid">UUID</label>
                    <input
                      id="pf-uuid"
                      class={styles.monoInput}
                      type="text"
                      value={pf().uuid}
                      readOnly
                    />
                  </div>
                )}
              </Show>
            </form>
          </>
        </Show>
      </Show>
    </div>
  );
}
