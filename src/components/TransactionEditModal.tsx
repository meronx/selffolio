import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { t } from '../i18n';
import {
  addTransaction,
  deleteTransactions,
  updateTransaction,
  workspace,
} from '../stores/portfolioStore';
import editorStyles from '../styles/ui.module.css';
import { PTransactionType } from '../types/portfolioModel';
import { TRANSACTION_TYPE_KEYS, transactionTypeLabel } from '../utils/transactionTypes';
import {
  amountStringToHecto,
  hectoToAmountString,
  isoDateToTimestamp,
  nanoToSharesString,
  sharesStringToNano,
  timestampToIsoDate,
  UnitConversionError,
} from '../utils/units';
import ConfirmModal from './ConfirmModal';
import Icon from './Icon';
import type { NewTransactionDefaults } from './transactionEditing';
import styles from './Modal.module.css';
import { trapFocus } from '../utils/focusTrap';

export default function TransactionEditModal(props: {
  uuid: string | null;
  isNew: boolean;
  defaults?: NewTransactionDefaults;
  onClose: () => void;
}) {
  const tx = () =>
    props.uuid
      ? workspace.client?.transactions.find((item) => item.uuid === props.uuid)
      : undefined;

  const initial = tx();
  const initialDefaults = props.defaults;
  const todayIso = new Date().toISOString().slice(0, 10);

  const [typeDraft, setTypeDraft] = createSignal<PTransactionType>(
    initial?.type ?? initialDefaults?.type ?? PTransactionType.DEPOSIT,
  );
  const [dateDraft, setDateDraft] = createSignal(
    initial ? timestampToIsoDate(initial.date) : todayIso,
  );
  const [accountDraft, setAccountDraft] = createSignal(
    initial ? (initial.account ?? '') : (initialDefaults?.account ?? ''),
  );
  const [portfolioDraft, setPortfolioDraft] = createSignal(
    initial ? (initial.portfolio ?? '') : (initialDefaults?.portfolio ?? ''),
  );
  const [securityDraft, setSecurityDraft] = createSignal(
    initial ? (initial.security ?? '') : (initialDefaults?.security ?? ''),
  );
  const [sharesDraft, setSharesDraft] = createSignal(
    initial?.shares != null ? nanoToSharesString(initial.shares) : '',
  );
  const [amountDraft, setAmountDraft] = createSignal(
    initial ? hectoToAmountString(initial.amount) : '0,00',
  );
  const [currencyDraft, setCurrencyDraft] = createSignal(
    initial?.currencyCode ??
      initialDefaults?.currencyCode ??
      workspace.client?.baseCurrency ??
      'EUR',
  );
  const [noteDraft, setNoteDraft] = createSignal(initial?.note ?? '');
  const [error, setError] = createSignal<string | null>(null);
  const [confirmDelete, setConfirmDelete] = createSignal(false);

  const cancel = () => {
    props.onClose();
  };

  const handleSave = (event: SubmitEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const trimmedShares = sharesDraft().trim();
      const parsedShares =
        trimmedShares.length > 0 ? sharesStringToNano(trimmedShares) : null;
      const parsedAmount = amountStringToHecto(amountDraft());
      const trimmedDate = dateDraft().trim();
      const parsedDate =
        trimmedDate.length > 0 ? isoDateToTimestamp(trimmedDate) : null;
      const resolvedCurrency =
        currencyDraft().trim().toUpperCase() ||
        tx()?.currencyCode ||
        workspace.client?.baseCurrency ||
        'EUR';
      const resolvedNote = noteDraft().trim() ? noteDraft().trim() : null;

      if (props.isNew || !props.uuid) {
        addTransaction({
          type: typeDraft(),
          account: accountDraft() || null,
          portfolio: portfolioDraft() || null,
          security: securityDraft() || null,
          date: parsedDate ?? isoDateToTimestamp(todayIso),
          currencyCode: resolvedCurrency,
          amount: parsedAmount,
          shares: parsedShares,
          note: resolvedNote,
        });
      } else {
        const current = tx();
        if (!current) return;
        updateTransaction(current.uuid, {
          type: typeDraft(),
          date: parsedDate,
          account: accountDraft() || null,
          portfolio: portfolioDraft() || null,
          security: securityDraft() || null,
          shares: parsedShares,
          amount: parsedAmount,
          currencyCode: resolvedCurrency,
          note: resolvedNote,
        });
      }
      props.onClose();
    } catch (err) {
      setError(
        err instanceof UnitConversionError || err instanceof Error
          ? err.message
          : t('tx.errInvalid'),
      );
    }
  };

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !confirmDelete()) cancel();
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  return (
    <div
      ref={trapFocus}
      class={`${styles.backdrop} ${styles.backdropRaised}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-edit-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <form class={`${styles.dialog} ${styles.sizeMd}`} onSubmit={handleSave}>
        <div class={styles.header}>
          <h2 id="tx-edit-title" class={styles.title}>
            {`${t('tx.edit')} · ${transactionTypeLabel(typeDraft())}`}
          </h2>
          <button
            type="button"
            class={`${editorStyles.btnOutline} ${editorStyles.btnSm} ${editorStyles.btnIcon}`}
            aria-label={t('common.close')}
            title={t('common.close')}
            onClick={cancel}
          >
            <Icon name="close" />
          </button>
        </div>

        <div class={styles.body}>
          <Show when={error()}>
            {(msg) => (
              <div class={editorStyles.inlineError} role="alert">
                {msg()}
              </div>
            )}
          </Show>

          <div class={editorStyles.fieldRow}>
            <div class={editorStyles.field}>
              <label for="txe-type">{t('tx.fieldType')}</label>
              <select
                id="txe-type"
                value={String(typeDraft())}
                onChange={(e) =>
                  setTypeDraft(Number(e.currentTarget.value) as PTransactionType)
                }
              >
                <For each={TRANSACTION_TYPE_KEYS}>
                  {(opt) => <option value={String(opt.value)}>{t(opt.key)}</option>}
                </For>
              </select>
            </div>
            <div class={editorStyles.field}>
              <label for="txe-date">{t('common.date')}</label>
              <input
                id="txe-date"
                type="date"
                value={dateDraft()}
                onInput={(e) => setDateDraft(e.currentTarget.value)}
              />
            </div>
          </div>

          <div class={editorStyles.field}>
            <label for="txe-security">{t('tx.fieldSecurity')}</label>
            <select
              id="txe-security"
              value={securityDraft()}
              onChange={(e) => setSecurityDraft(e.currentTarget.value)}
            >
              <option value="">{t('tx.noSecurity')}</option>
              <For each={workspace.client?.securities ?? []}>
                {(sec) => <option value={sec.uuid}>{sec.name}</option>}
              </For>
            </select>
          </div>

          <div class={editorStyles.fieldRow}>
            <div class={editorStyles.field}>
              <label for="txe-account">{t('tx.fieldAccount')}</label>
              <select
                id="txe-account"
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
            <div class={editorStyles.field}>
              <label for="txe-portfolio">{t('tx.fieldDepot')}</label>
              <select
                id="txe-portfolio"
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

          <div class={editorStyles.fieldRow}>
            <div class={editorStyles.field}>
              <label for="txe-shares">{t('tx.fieldShares')}</label>
              <input
                id="txe-shares"
                class={editorStyles.monoInput}
                type="text"
                placeholder={t('tx.sharesPlaceholder')}
                value={sharesDraft()}
                onInput={(e) => setSharesDraft(e.currentTarget.value)}
              />
            </div>
            <div class={editorStyles.field}>
              <label for="txe-amount">{t('tx.fieldAmount')}</label>
              <input
                id="txe-amount"
                class={editorStyles.monoInput}
                type="text"
                placeholder={t('tx.amountPlaceholder')}
                value={amountDraft()}
                onInput={(e) => setAmountDraft(e.currentTarget.value)}
              />
            </div>
          </div>

          <div class={editorStyles.fieldRow}>
            <div class={editorStyles.field}>
              <label for="txe-currency">{t('common.currency')}</label>
              <input
                id="txe-currency"
                class={editorStyles.monoInput}
                type="text"
                maxLength={3}
                value={currencyDraft()}
                onInput={(e) => setCurrencyDraft(e.currentTarget.value)}
              />
            </div>
            <div class={editorStyles.field}>
              <label for="txe-note">{t('common.note')}</label>
              <input
                id="txe-note"
                type="text"
                value={noteDraft()}
                onInput={(e) => setNoteDraft(e.currentTarget.value)}
              />
            </div>
          </div>
        </div>

        <div class={styles.footer}>
          <Show when={!props.isNew && props.uuid}>
            <button
              type="button"
              class={editorStyles.btnDanger}
              onClick={() => setConfirmDelete(true)}
            >
              <Icon name="trash" />
              {t('common.delete')}
            </button>
          </Show>
          <button type="button" class={editorStyles.btnOutline} onClick={cancel}>
            {t('delete.cancel')}
          </button>
          <button type="submit" class={editorStyles.btn}>
            {t('common.applyChanges')}
          </button>
        </div>
      </form>

      <Show when={confirmDelete()}>
        <ConfirmModal
          title={t('delete.confirmOne', {
            name: `${transactionTypeLabel(typeDraft())} ${dateDraft()}`.trim(),
          })}
          message={t('delete.confirmOne', {
            name: `${transactionTypeLabel(typeDraft())} ${dateDraft()}`.trim(),
          })}
          onConfirm={() => {
            if (props.uuid) deleteTransactions([props.uuid]);
            props.onClose();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      </Show>
    </div>
  );
}
