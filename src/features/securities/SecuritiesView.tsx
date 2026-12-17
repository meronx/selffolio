import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import {
  BulkBar,
  Card,
  DeleteButton,
  EditButton,
  EditorHeader,
  MobileTableBar,
  PageHeader,
  PrimaryAction,
  SearchField,
  SelectCell,
  SelectHeaderCell,
  SortableTh,
  StatusBadge,
  StatusTabs,
  type StatusFilter,
} from '../../components/ListUi';
import ConfirmModal from '../../components/ConfirmModal';
import SecurityDetail from './SecurityDetail';
import { t } from '../../i18n';
import {
  addSecurity,
  clearSecurityDetailRequest,
  countRelatedTransactions,
  deleteSecurities,
  securityDetailRequest,
  securityMap,
  selectSecurity,
  updateSecurity,
  workspace,
} from '../../stores/portfolioStore';
import styles from '../../styles/ui.module.css';
import { computeSecurityHoldings } from '../../utils/holdings';
import { createSelection } from '../../utils/selection';
import { createSort, sortRows } from '../../utils/sorting';
import { epochDayToIsoDate, formatCurrencyQuote } from '../../utils/units';

export default function SecuritiesView() {
  const [mode, setMode] = createSignal<'list' | 'detail' | 'edit'>('list');
  const [editReturnsTo, setEditReturnsTo] = createSignal<'list' | 'detail'>('list');
  const [query, setQuery] = createSignal('');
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

  const heldUuids = createMemo(() => {
    const client = workspace.client;
    const held = new Set<string>();
    if (!client) return held;
    for (const row of computeSecurityHoldings(client, null)) {
      if (row.sharesNano !== 0n) held.add(row.security.uuid);
    }
    return held;
  });

  const isVisible = (uuid: string) => {
    const filter = statusFilter();
    if (filter === 'all') return true;
    const held = heldUuids().has(uuid);
    return filter === 'active' ? held || pinned().has(uuid) : !held;
  };

  const visibleSecurities = createMemo(() =>
    (workspace.client?.securities ?? []).filter((sec) => isVisible(sec.uuid)),
  );

  const statusCounts = createMemo(() => {
    const all = workspace.client?.securities.length ?? 0;
    const active = (workspace.client?.securities ?? []).filter((sec) =>
      heldUuids().has(sec.uuid),
    ).length;
    return { active, inactive: all - active, all };
  });

  const filteredSecurities = createMemo(() => {
    const list = visibleSecurities();
    const term = query().trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (sec) =>
        sec.name.toLowerCase().includes(term) ||
        (sec.isin ?? '').toLowerCase().includes(term) ||
        (sec.wkn ?? '').toLowerCase().includes(term) ||
        (sec.tickerSymbol ?? '').toLowerCase().includes(term),
    );
  });

  type SortKey = 'name' | 'isin' | 'ticker' | 'currency' | 'price' | 'status';
  const sort = createSort<SortKey>();

  const sortedSecurities = createMemo(() =>
    sortRows(filteredSecurities(), sort.state(), {
      name: (sec) => sec.name,
      isin: (sec) => sec.isin,
      ticker: (sec) => sec.tickerSymbol,
      currency: (sec) => sec.currencyCode,
      price: (sec) => sec.latest?.close ?? null,
      status: (sec) => (sec.isRetired ? 1 : 0),
    }),
  );

  const selection = createSelection(() =>
    sortedSecurities().map((sec) => sec.uuid),
  );

  const requestDelete = (uuids: string[]) => {
    if (uuids.length === 0) return;
    const secMap = securityMap();
    const names = uuids.map((uuid) => secMap.get(uuid)?.name ?? uuid);
    const related = countRelatedTransactions('security', new Set(uuids));
    const message =
      names.length === 1
        ? t('delete.confirmOne', { name: names[0]! })
        : t('delete.confirmMany', { count: names.length });

    setConfirmModal({
      title: names.length === 1 ? t('delete.confirmOne', { name: names[0]! }) : t('delete.confirmMany', { count: names.length }),
      message,
      relatedCount: related,
      onConfirm: () => {
        deleteSecurities(uuids);
        selection.clear();
        setConfirmModal(null);
        setMode('list');
        setIsNewRecord(false);
      },
    });
  };

  const selectedSecurity = createMemo(() => {
    const uuid = workspace.selectedSecurityUuid;
    return uuid ? (securityMap().get(uuid) ?? null) : null;
  });

  const [nameDraft, setNameDraft] = createSignal('');
  const [isinDraft, setIsinDraft] = createSignal('');
  const [wknDraft, setWknDraft] = createSignal('');
  const [tickerDraft, setTickerDraft] = createSignal('');
  const [currencyDraft, setCurrencyDraft] = createSignal('');
  const [noteDraft, setNoteDraft] = createSignal('');
  const [retiredDraft, setRetiredDraft] = createSignal(false);

  createEffect(() => {
    const sec = selectedSecurity();
    if (isNewRecord() || !sec) return;
    setNameDraft(sec.name);
    setIsinDraft(sec.isin ?? '');
    setWknDraft(sec.wkn ?? '');
    setTickerDraft(sec.tickerSymbol ?? '');
    setCurrencyDraft(sec.currencyCode ?? '');
    setNoteDraft(sec.note ?? '');
    setRetiredDraft(sec.isRetired);
  });

  createEffect(() => {
    const uuid = securityDetailRequest();
    if (!uuid) return;
    clearSecurityDetailRequest();
    if (!securityMap().has(uuid)) return;
    selectSecurity(uuid);
    pin(uuid);
    setIsNewRecord(false);
    setMode('detail');
  });

  const handleAddSecurity = () => {
    setNameDraft(t('sec.new'));
    setIsinDraft('');
    setWknDraft('');
    setTickerDraft('');
    setCurrencyDraft(workspace.client?.baseCurrency || 'EUR');
    setNoteDraft('');
    setRetiredDraft(false);
    setIsNewRecord(true);
    setEditReturnsTo('list');
    setMode('edit');
  };

  const handleDiscard = () => {
    const wasNew = isNewRecord();
    setIsNewRecord(false);
    setMode(wasNew ? 'list' : editReturnsTo());
  };

  const openDetail = (uuid: string) => {
    selectSecurity(uuid);
    pin(uuid);
    setIsNewRecord(false);
    setMode('detail');
  };

  const openEdit = (uuid: string, returnTo: 'list' | 'detail' = 'list') => {
    selectSecurity(uuid);
    pin(uuid);
    setIsNewRecord(false);
    setEditReturnsTo(returnTo);
    setMode('edit');
  };

  const handleSave = (event: SubmitEvent) => {
    event.preventDefault();
    const wasNew = isNewRecord();
    const normalizedName = nameDraft().trim() || (wasNew ? t('sec.new') : selectedSecurity()?.name || t('sec.new'));
    const normalizedIsin = isinDraft().trim() ? isinDraft().trim().toUpperCase() : null;
    const normalizedWkn = wknDraft().trim() ? wknDraft().trim().toUpperCase() : null;
    const normalizedTicker = tickerDraft().trim()
      ? tickerDraft().trim().toUpperCase()
      : null;
    const normalizedCurrency = currencyDraft().trim()
      ? currencyDraft().trim().toUpperCase()
      : null;
    const normalizedNote = noteDraft().trim() ? noteDraft().trim() : null;

    if (wasNew) {
      const uuid = addSecurity({
        name: normalizedName,
        currencyCode: normalizedCurrency || workspace.client?.baseCurrency || 'EUR',
        isin: normalizedIsin ?? undefined,
        wkn: normalizedWkn ?? undefined,
        tickerSymbol: normalizedTicker ?? undefined,
      });
      if (normalizedNote !== null || retiredDraft() || normalizedCurrency === null) {
        updateSecurity(uuid, {
          currencyCode: normalizedCurrency,
          note: normalizedNote,
          isRetired: retiredDraft(),
        });
      }
      pin(uuid);
    } else {
      const sec = selectedSecurity();
      if (!sec) return;
      updateSecurity(sec.uuid, {
        name: normalizedName,
        isin: normalizedIsin,
        wkn: normalizedWkn,
        tickerSymbol: normalizedTicker,
        currencyCode: normalizedCurrency,
        note: normalizedNote,
        isRetired: retiredDraft(),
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
        when={mode() === 'edit' && (isNewRecord() || selectedSecurity())}
        fallback={
          <Show
            when={mode() === 'detail' && selectedSecurity()}
            fallback={
          <>
            <PageHeader title={t('sec.title')} count={filteredSecurities().length}>
              <SearchField
                value={query()}
                placeholder={t('sec.searchPlaceholder')}
                onInput={setQuery}
              />
              <PrimaryAction onClick={handleAddSecurity}>
                {t('sec.add')}
              </PrimaryAction>
            </PageHeader>

            <div class={styles.pageBody}>
              <StatusTabs
                value={statusFilter()}
                onChange={setStatusFilter}
                counts={statusCounts()}
                activeLabel={t('sec.filterHeld')}
                inactiveLabel={t('sec.filterEmpty')}
                ariaLabel={t('common.status')}
              />
              <BulkBar
                selection={selection}
                onDelete={() => requestDelete([...selection.selected()])}
              />
              <Card>
                <Show
                  when={filteredSecurities().length > 0}
                  fallback={
                    <div class={styles.emptyState}>
                      <p>{t('sec.empty')}</p>
                      <Show
                        when={
                          query().trim().length > 0 ||
                          (statusFilter() !== 'all' && statusCounts().all > 0)
                        }
                      >
                        <button
                          type="button"
                          class={styles.btnOutline}
                          onClick={() => {
                            if (query().trim().length > 0) setQuery('');
                            else setStatusFilter('all');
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
                      { key: 'name', label: t('common.name'), defaultDirection: 'asc' },
                      { key: 'price', label: t('sec.colLatestPrice'), defaultDirection: 'desc' },
                      { key: 'currency', label: t('common.currency'), defaultDirection: 'asc' },
                      { key: 'isin', label: t('sec.fieldIsin'), defaultDirection: 'asc' },
                      { key: 'ticker', label: t('sec.colTicker'), defaultDirection: 'asc' },
                      { key: 'status', label: t('sec.colStatus'), defaultDirection: 'asc' },
                    ]}
                  />
                  <table class={styles.dataTable}>
                    <thead>
                      <tr>
                        <SelectHeaderCell selection={selection} />
                        <SortableTh label={t('common.name')} sortKey="name" sort={sort} />
                        <SortableTh label={t('sec.fieldIsin')} sortKey="isin" sort={sort} />
                        <SortableTh label={t('sec.colTicker')} sortKey="ticker" sort={sort} />
                        <SortableTh label={t('common.currency')} sortKey="currency" sort={sort} />
                        <SortableTh label={t('sec.colLatestPrice')} sortKey="price" sort={sort} numeric />
                        <SortableTh label={t('sec.colStatus')} sortKey="status" sort={sort} />
                        <th class={styles.actionsCol} />
                      </tr>
                    </thead>
                    <tbody>
                      <For each={sortedSecurities()}>
                        {(sec) => (
                          <tr onClick={() => openDetail(sec.uuid)}>
                            <SelectCell
                              selection={selection}
                              id={sec.uuid}
                              name={sec.name}
                            />
                            <td class={`${styles.primaryCell} ${styles.mPrimary}`}>{sec.name}</td>
                            <td class={sec.isin ? styles.mInline : styles.mHide}>{sec.isin ?? '–'}</td>
                            <td class={sec.tickerSymbol ? styles.mInline : styles.mHide}>
                              {sec.tickerSymbol ?? '–'}
                            </td>
                            <td class={sec.currencyCode ? styles.mInline : styles.mHide}>
                              <Show when={sec.currencyCode} fallback="–">
                                <span class={styles.badge}>
                                  {sec.currencyCode}
                                </span>
                              </Show>
                            </td>
                            <td class={`${styles.num} ${sec.latest ? styles.mHero : styles.mHide}`}>
                              <Show when={sec.latest} fallback="–">
                                {(latest) =>
                                  formatCurrencyQuote(
                                    latest().close,
                                    sec.currencyCode ?? '',
                                  )
                                }
                              </Show>
                            </td>
                            <td class={styles.mInline}>
                              <StatusBadge retired={sec.isRetired} />
                            </td>
                            <td class={styles.actionsCol}>
                              <div class={styles.rowActions}>
                                <EditButton
                                  name={sec.name}
                                  onClick={() => openEdit(sec.uuid)}
                                />
                                <DeleteButton
                                  name={sec.name}
                                  onClick={() => requestDelete([sec.uuid])}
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
            </div>
          </>
            }
          >
            {(sec) => (
              <SecurityDetail
                security={sec()}
                onBack={() => setMode('list')}
                onEdit={() => openEdit(sec().uuid, 'detail')}
              />
            )}
          </Show>
        }
      >
        <>
          <EditorHeader
            parentLabel={t('sec.title')}
            onBack={handleDiscard}
            onDiscard={isNewRecord() ? handleDiscard : undefined}
            discardLabel={t('common.close')}
            title={
              isNewRecord()
                ? t('sec.add')
                : `${t('sec.edit')} · ${selectedSecurity()?.name ?? ''}`
            }
          >
              <button type="submit" form="sec-form" class={styles.btn}>
                {t('common.applyChanges')}
              </button>
            </EditorHeader>

            <form
              id="sec-form"
              class={`${styles.editorBody} ${styles.formGrid}`}
              onSubmit={handleSave}
            >
              <div class={styles.field}>
                <label for="sec-name">{t('common.name')}</label>
                <input
                  id="sec-name"
                  type="text"
                  value={nameDraft()}
                  onInput={(e) => setNameDraft(e.currentTarget.value)}
                />
              </div>

              <div class={styles.fieldRow}>
                <div class={styles.field}>
                  <label for="sec-isin">{t('sec.fieldIsin')}</label>
                  <input
                    id="sec-isin"
                    class={styles.monoInput}
                    type="text"
                    value={isinDraft()}
                    onInput={(e) => setIsinDraft(e.currentTarget.value)}
                  />
                </div>
                <div class={styles.field}>
                  <label for="sec-wkn">{t('sec.fieldWkn')}</label>
                  <input
                    id="sec-wkn"
                    class={styles.monoInput}
                    type="text"
                    value={wknDraft()}
                    onInput={(e) => setWknDraft(e.currentTarget.value)}
                  />
                </div>
              </div>

              <div class={styles.fieldRow}>
                <div class={styles.field}>
                  <label for="sec-ticker">{t('sec.fieldTicker')}</label>
                  <input
                    id="sec-ticker"
                    class={styles.monoInput}
                    type="text"
                    value={tickerDraft()}
                    onInput={(e) => setTickerDraft(e.currentTarget.value)}
                  />
                </div>
                <div class={styles.field}>
                  <label for="sec-currency">{t('common.currency')}</label>
                  <input
                    id="sec-currency"
                    class={styles.monoInput}
                    type="text"
                    maxLength={3}
                    value={currencyDraft()}
                    onInput={(e) => setCurrencyDraft(e.currentTarget.value)}
                  />
                </div>
              </div>

              <div class={styles.field}>
                <label for="sec-note">{t('common.note')}</label>
                <textarea
                  id="sec-note"
                  value={noteDraft()}
                  onInput={(e) => setNoteDraft(e.currentTarget.value)}
                />
              </div>

              <label class={styles.checkboxField}>
                <input
                  type="checkbox"
                  checked={retiredDraft()}
                  onChange={(e) => setRetiredDraft(e.currentTarget.checked)}
                />
                <span>{t('sec.retired')}</span>
              </label>

              <Show when={!isNewRecord() ? selectedSecurity()?.latest : undefined}>
                {(latest) => (
                  <div class={styles.field}>
                    <label for="sec-latest">
                      {t('sec.latestPrice', {
                        date: epochDayToIsoDate(latest().date),
                      })}
                    </label>
                    <input
                      id="sec-latest"
                      class={styles.monoInput}
                      type="text"
                      value={formatCurrencyQuote(
                        latest().close,
                        selectedSecurity()?.currencyCode ?? '',
                      )}
                      readOnly
                    />
                  </div>
                )}
              </Show>
            </form>
        </>
      </Show>
    </div>
  );
}
