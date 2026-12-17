import { For, Show } from 'solid-js';
import { t } from '../i18n';
import editorStyles from '../styles/ui.module.css';
import type { PTransactionType } from '../types/portfolioModel';
import { transactionTypeLabel } from '../utils/transactionTypes';
import { PrimaryAction, SearchField } from './ListUi';
import styles from './ListToolbar.module.css';

export default function ListToolbar(props: {
  query: string;
  onQuery: (value: string) => void;
  searchPlaceholder: string;
  types: readonly PTransactionType[];
  typeFilter: string;
  onTypeFilter: (value: string) => void;
  onAdd: () => void;
  hasEntries: boolean;
}) {
  return (
    <div class={styles.toolbar}>
      <Show when={props.hasEntries}>
        <SearchField
          value={props.query}
          placeholder={props.searchPlaceholder}
          onInput={props.onQuery}
        />
        <select
          class={editorStyles.selectInput}
          value={props.typeFilter}
          onChange={(e) => props.onTypeFilter(e.currentTarget.value)}
          aria-label={t('tx.filterAria')}
        >
          <option value="ALL">{t('tx.allTypes')}</option>
          <For each={props.types}>
            {(type) => (
              <option value={String(type)}>{transactionTypeLabel(type)}</option>
            )}
          </For>
        </select>
      </Show>
      <PrimaryAction onClick={props.onAdd}>{t('tx.add')}</PrimaryAction>
    </div>
  );
}
