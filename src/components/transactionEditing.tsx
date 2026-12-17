import { createSignal, Show } from 'solid-js';
import { t } from '../i18n';
import { deleteTransactions, workspace } from '../stores/portfolioStore';
import { PTransactionType } from '../types/portfolioModel';
import { transactionTypeLabel } from '../utils/transactionTypes';
import { timestampToIsoDate } from '../utils/units';
import ConfirmModal from './ConfirmModal';
import TransactionEditModal from './TransactionEditModal';

export interface NewTransactionDefaults {
  type?: PTransactionType;
  account?: string | null;
  portfolio?: string | null;
  security?: string | null;
  currencyCode?: string;
}

type EditingTarget =
  | { uuid: string; isNew: false }
  | { uuid: null; isNew: true; defaults: NewTransactionDefaults };

export function createTransactionEditing() {
  const [editing, setEditing] = createSignal<EditingTarget | null>(null);
  const [confirm, setConfirm] = createSignal<{
    uuids: string[];
    onDone?: () => void;
  } | null>(null);

  const edit = (uuid: string) => setEditing({ uuid, isNew: false });

  const add = (defaults: NewTransactionDefaults = {}) => {
    setEditing({ uuid: null, isNew: true, defaults });
  };

  const remove = (uuids: readonly string[], onDone?: () => void) => {
    if (uuids.length > 0) setConfirm({ uuids: [...uuids], onDone });
  };

  const label = (uuid: string) => {
    const tx = workspace.client?.transactions.find((item) => item.uuid === uuid);
    return tx ? `${transactionTypeLabel(tx.type)} ${timestampToIsoDate(tx.date)}`.trim() : uuid;
  };

  const confirmText = (uuids: string[]) =>
    uuids.length === 1
      ? t('delete.confirmOne', { name: label(uuids[0]!) })
      : t('delete.confirmMany', { count: uuids.length });

  const Dialogs = () => (
    <>
      <Show when={editing()}>
        {(state) => {
          const target = state();
          return (
            <TransactionEditModal
              uuid={target.uuid}
              isNew={target.isNew}
              defaults={target.isNew ? target.defaults : undefined}
              onClose={() => setEditing(null)}
            />
          );
        }}
      </Show>
      <Show when={confirm()}>
        {(state) => (
          <ConfirmModal
            title={confirmText(state().uuids)}
            message={confirmText(state().uuids)}
            onConfirm={() => {
              const { uuids, onDone } = state();
              deleteTransactions(uuids);
              setConfirm(null);
              onDone?.();
            }}
            onCancel={() => setConfirm(null)}
          />
        )}
      </Show>
    </>
  );

  const isOpen = () => editing() !== null || confirm() !== null;

  return { edit, add, remove, Dialogs, isOpen };
}
