import {
  For,
  Show,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
  type ParentProps,
} from 'solid-js';
import { t } from '../i18n';
import styles from '../styles/ui.module.css';
import type { Selection } from '../utils/selection';
import type { SortControl, SortDirection } from '../utils/sorting';
import Icon from './Icon';

export function PageHeader(
  props: ParentProps<{ title: string; count?: number }>,
) {
  return (
    <header class={styles.pageHeader}>
      <div class={styles.pageTitleGroup}>
        <h1>{props.title}</h1>
        <Show when={props.count !== undefined}>
          <span class={styles.count}>{props.count}</span>
        </Show>
      </div>
      <div class={styles.headerControls}>{props.children}</div>
    </header>
  );
}

export function EditorHeader(
  props: ParentProps<{
    parentLabel: string;
    onBack: () => void;
    title: string;
    onDiscard?: () => void;
    discardLabel?: string;
  }>,
) {
  return (
    <header class={styles.pageHeader}>
      <nav class={styles.pageTitleGroup} aria-label={t('common.breadcrumb')}>
        <button type="button" class={styles.crumbBack} onClick={props.onBack}>
          {props.parentLabel}
        </button>
        <span class={styles.crumbSep}>
          <Icon name="chevronRight" />
        </span>
        <h1 aria-current="page">{props.title}</h1>
      </nav>
      <div class={styles.headerControls}>
        <Show when={props.onDiscard}>
          <button
            type="button"
            class={styles.btnOutline}
            onClick={props.onDiscard}
          >
            {props.discardLabel ?? t('common.close')}
          </button>
        </Show>
        {props.children}
      </div>
    </header>
  );
}

export function SearchField(props: {
  value: string;
  placeholder: string;
  onInput: (value: string) => void;
}) {
  return (
    <div class={styles.searchField}>
      <span class={styles.searchIcon}>
        <Icon name="search" />
      </span>
      <input
        type="search"
        class={styles.searchInput}
        placeholder={props.placeholder}
        aria-label={t('common.search')}
        value={props.value}
        onInput={(e) => props.onInput(e.currentTarget.value)}
      />
    </div>
  );
}

export function PrimaryAction(
  props: ParentProps<{ onClick: () => void; icon?: boolean }>,
) {
  return (
    <button type="button" class={styles.btn} onClick={props.onClick}>
      <Show when={props.icon !== false}>
        <Icon name="plus" />
      </Show>
      {props.children}
    </button>
  );
}

export function EditButton(props: { name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      class={`${styles.btnOutline} ${styles.btnSm} ${styles.btnIcon}`}
      aria-label={`${t('common.edit')}: ${props.name}`}
      title={t('common.edit')}
      onClick={(e) => {
        e.stopPropagation();
        props.onClick();
      }}
    >
      <Icon name="pencil" />
    </button>
  );
}

export function DeleteButton(props: { name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      class={`${styles.btnOutline} ${styles.btnSm} ${styles.btnIcon} ${styles.btnIconDanger}`}
      aria-label={`${t('common.delete')}: ${props.name}`}
      title={t('common.delete')}
      onClick={(e) => {
        e.stopPropagation();
        props.onClick();
      }}
    >
      <Icon name="trash" />
    </button>
  );
}

export function SelectHeaderCell(props: { selection: Selection }) {
  return (
    <th class={styles.selectCol}>
      <input
        type="checkbox"
        aria-label={t('common.selectAll')}
        checked={props.selection.allSelected()}
        ref={(el) => {
          createEffect(() => {
            el.indeterminate = props.selection.someSelected();
          });
        }}
        onChange={() => props.selection.toggleAll()}
      />
    </th>
  );
}

export function SelectCell(props: {
  selection: Selection;
  id: string;
  name: string;
}) {
  return (
    <td class={styles.selectCol} onClick={(e) => e.stopPropagation()}>
      <input
        type="checkbox"
        aria-label={t('common.selectRow', { name: props.name })}
        checked={props.selection.isSelected(props.id)}
        onChange={() => props.selection.toggle(props.id)}
      />
    </td>
  );
}

export function BulkBar(props: {
  selection: Selection;
  onDelete: () => void;
}) {
  return (
    <Show when={props.selection.count() > 0}>
      <div class={styles.bulkBar} role="region" aria-live="polite">
        <span class={styles.bulkCount}>
          {t('delete.selected', { count: props.selection.count() })}
        </span>
        <div class={styles.bulkActions}>
          <button
            type="button"
            class={`${styles.btnDanger} ${styles.btnSm}`}
            onClick={props.onDelete}
          >
            <Icon name="trash" />
            {t('delete.deleteSelected')}
          </button>
          <button
            type="button"
            class={`${styles.btnOutline} ${styles.btnSm}`}
            onClick={() => props.selection.clear()}
          >
            {t('delete.clearSelection')}
          </button>
        </div>
      </div>
    </Show>
  );
}

export function Card(props: { children: JSX.Element }) {
  return (
    <div class={styles.card}>
      <div class={styles.tableWrap}>{props.children}</div>
    </div>
  );
}

export interface SortOption<K extends string> {
  key: K;
  label: string;
  defaultDirection?: SortDirection;
}

export function MobileTableBar<K extends string>(props: {
  selection?: Selection;
  sort?: SortControl<K>;
  sortOptions?: readonly SortOption<K>[];
}) {
  const current = () => props.sort?.state() ?? null;

  const handleKeyChange = (value: string) => {
    if (!props.sort) return;
    if (!value) {
      props.sort.set(null);
      return;
    }
    const key = value as K;
    const opt = props.sortOptions?.find((o) => o.key === key);
    const cur = props.sort.state();
    props.sort.set({
      key,
      direction: cur?.direction ?? opt?.defaultDirection ?? 'asc',
    });
  };

  const toggleDirection = () => {
    if (!props.sort) return;
    const cur = props.sort.state();
    if (!cur) return;
    props.sort.set({
      key: cur.key,
      direction: cur.direction === 'asc' ? 'desc' : 'asc',
    });
  };

  return (
    <div class={styles.mobileTableBar}>
      <Show when={props.selection}>
        {(sel) => (
          <label class={styles.mobileSelectAll}>
            <input
              type="checkbox"
              checked={sel().allSelected()}
              ref={(el) => {
                createEffect(() => {
                  el.indeterminate = sel().someSelected();
                });
              }}
              onChange={() => sel().toggleAll()}
            />
            <span>{t('common.selectAll')}</span>
          </label>
        )}
      </Show>
      <Show when={props.sort && props.sortOptions && props.sortOptions.length > 0}>
        <div class={styles.mobileSortGroup}>
          <select
            class={`${styles.selectInput} ${styles.mobileSortSelect}`}
            aria-label={t('common.sortOrder')}
            value={current()?.key ?? ''}
            onChange={(e) => handleKeyChange(e.currentTarget.value)}
          >
            <option value="">{t('common.sortDefault')}</option>
            <For each={props.sortOptions}>
              {(opt) => <option value={opt.key}>{opt.label}</option>}
            </For>
          </select>
          <Show when={current()}>
            {(state) => (
              <button
                type="button"
                class={`${styles.btnOutline} ${styles.btnSm} ${styles.btnIcon} ${styles.mobileSortDir}`}
                aria-label={t('common.sortBy', {
                  column:
                    props.sortOptions?.find((o) => o.key === state().key)?.label ??
                    state().key,
                })}
                onClick={toggleDirection}
              >
                <Icon name={state().direction === 'asc' ? 'arrowUp' : 'arrowDown'} size={16} />
              </button>
            )}
          </Show>
        </div>
      </Show>
    </div>
  );
}

export function StatusBadge(props: { retired: boolean }) {
  return (
    <span
      class={`${styles.badge} ${
        props.retired ? styles.badgeMuted : styles.badgeActive
      }`}
    >
      {props.retired ? t('common.inactive') : t('common.active')}
    </span>
  );
}

export function SortableTh<K extends string>(props: {
  label: string;
  sortKey: K;
  sort: SortControl<K>;
  numeric?: boolean;
}) {
  const direction = () => {
    const current = props.sort.state();
    return current?.key === props.sortKey ? current.direction : null;
  };

  return (
    <th
      class={props.numeric ? styles.num : undefined}
      aria-sort={
        direction() === 'asc'
          ? 'ascending'
          : direction() === 'desc'
            ? 'descending'
            : 'none'
      }
    >
      <button
        type="button"
        class={`${styles.sortBtn} ${props.numeric ? styles.sortBtnNum : ''} ${
          direction() ? styles.sortBtnActive : ''
        }`}
        title={t('common.sortBy', { column: props.label })}
        onClick={() => props.sort.toggle(props.sortKey)}
      >
        <span>{props.label}</span>
        <Icon
          name={
            direction() === 'asc'
              ? 'arrowUp'
              : direction() === 'desc'
                ? 'arrowDown'
                : 'sort'
          }
          size={14}
        />
      </button>
    </th>
  );
}

export type StatusFilter = 'active' | 'inactive' | 'all';

export function StatusTabs(props: {
  value: StatusFilter;
  onChange: (value: StatusFilter) => void;
  counts: { active: number; inactive: number; all: number };
  activeLabel: string;
  inactiveLabel: string;
  ariaLabel: string;
}) {
  const tabs = () =>
    [
      { key: 'active', label: props.activeLabel, count: props.counts.active },
      { key: 'inactive', label: props.inactiveLabel, count: props.counts.inactive },
      { key: 'all', label: t('common.all'), count: props.counts.all },
    ] as const;

  return (
    <Show when={props.counts.inactive > 0 || props.value !== 'active'}>
      <div class={styles.statusTabs} role="group" aria-label={props.ariaLabel}>
        <For each={tabs()}>
          {(tab) => (
            <button
              type="button"
              class={`${styles.statusTab} ${
                props.value === tab.key ? styles.statusTabActive : ''
              }`}
              aria-pressed={props.value === tab.key}
              onClick={() => props.onChange(tab.key)}
            >
              {tab.label}
              <span class={styles.statusCount}>{tab.count}</span>
            </button>
          )}
        </For>
      </div>
    </Show>
  );
}

export interface MultiSelectOption {
  value: string;
  label: string;
}

export function MultiSelect(props: {
  options: MultiSelectOption[];
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  allLabel: string;
  ariaLabel: string;
  summary: (count: number) => string;
}) {
  const [open, setOpen] = createSignal(false);
  let wrapRef: HTMLDivElement | undefined;
  let triggerRef: HTMLButtonElement | undefined;

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && open()) {
        setOpen(false);
        triggerRef?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (open() && !wrapRef?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    onCleanup(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    });
  });

  const effective = () =>
    props.options.filter((opt) => props.selected.has(opt.value));

  const label = () => {
    const chosen = effective();
    if (chosen.length === 0) return props.allLabel;
    if (chosen.length === 1) return chosen[0]!.label;
    return props.summary(chosen.length);
  };

  const toggle = (value: string) => {
    const next = new Set(effective().map((opt) => opt.value));
    if (next.has(value)) next.delete(value);
    else next.add(value);
    props.onChange(next.size === props.options.length ? new Set() : next);
  };

  return (
    <div class={styles.multiWrap} ref={(el) => (wrapRef = el)}>
      <button
        type="button"
        class={`${styles.multiTrigger} ${
          effective().length > 0 ? styles.multiTriggerActive : ''
        }`}
        ref={(el) => (triggerRef = el)}
        aria-label={props.ariaLabel}
        aria-haspopup="true"
        aria-expanded={open()}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span class={styles.multiLabel}>{label()}</span>
        <Icon name="chevronDown" size={14} />
      </button>
      <Show when={open()}>
        <div class={styles.multiPanel} role="group" aria-label={props.ariaLabel}>
          <p class={styles.multiTitle} aria-hidden="true">
            {props.ariaLabel}
          </p>
          <label class={styles.multiOption}>
            <input
              type="checkbox"
              checked={effective().length === 0}
              onChange={() => props.onChange(new Set())}
            />
            <span>{props.allLabel}</span>
          </label>
          <div class={styles.multiDivider} />
          <For each={props.options}>
            {(opt) => (
              <label class={styles.multiOption}>
                <input
                  type="checkbox"
                  checked={props.selected.has(opt.value)}
                  onChange={() => toggle(opt.value)}
                />
                <span>{opt.label}</span>
              </label>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

export const PAGE_SIZE = 200;

export function ShowMore(props: {
  shown: number;
  total: number;
  onMore: () => void;
}) {
  return (
    <Show when={props.total > props.shown}>
      <div class={styles.showMore}>
        <button
          type="button"
          class={`${styles.btnOutline} ${styles.btnSm}`}
          onClick={props.onMore}
        >
          {t('common.showMore', { shown: props.shown, total: props.total })}
        </button>
      </div>
    </Show>
  );
}

export function Tabs<K extends string>(props: {
  tabs: readonly { key: K; label: string; count?: number }[];
  value: K;
  onChange: (key: K) => void;
  ariaLabel: string;
}) {
  const move = (event: KeyboardEvent, index: number) => {
    const keys = props.tabs.map((tab) => tab.key);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % keys.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + keys.length) % keys.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = keys.length - 1;
    else return;
    event.preventDefault();
    props.onChange(keys[next]!);
    (event.currentTarget as HTMLElement).parentElement
      ?.querySelectorAll<HTMLElement>('[role="tab"]')
      [next]?.focus();
  };

  return (
    <div class={styles.statusTabs} role="tablist" aria-label={props.ariaLabel}>
      <For each={props.tabs}>
        {(tab, index) => (
          <button
            type="button"
            role="tab"
            aria-selected={props.value === tab.key}
            tabindex={props.value === tab.key ? 0 : -1}
            class={`${styles.statusTab} ${
              props.value === tab.key ? styles.statusTabActive : ''
            }`}
            onClick={() => props.onChange(tab.key)}
            onKeyDown={(event) => move(event, index())}
          >
            {tab.label}
            <Show when={tab.count !== undefined}>
              <span class={styles.statusCount}>{tab.count}</span>
            </Show>
          </button>
        )}
      </For>
    </div>
  );
}
