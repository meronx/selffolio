import { createSignal } from 'solid-js';
import { locale } from '../i18n';

export type SortDirection = 'asc' | 'desc';

export interface SortState<K extends string> {
  key: K;
  direction: SortDirection;
}

export type SortValue = string | number | bigint | null | undefined;

export interface SortControl<K extends string> {
  state: () => SortState<K> | null;
  toggle: (key: K) => void;
  set: (next: SortState<K> | null) => void;
}

export function createSort<K extends string>(
  initial: SortState<K> | null = null,
): SortControl<K> {
  const [state, setState] = createSignal<SortState<K> | null>(initial);

  const toggle = (key: K) => {
    setState((current) => {
      if (!current || current.key !== key) return { key, direction: 'asc' };
      if (current.direction === 'asc') return { key, direction: 'desc' };
      return null;
    });
  };

  return { state, toggle, set: setState };
}

const isEmpty = (value: SortValue): boolean =>
  value === null || value === undefined || value === '';

const collatorCache = new Map<string, Intl.Collator>();

function collatorFor(loc: string): Intl.Collator {
  let collator = collatorCache.get(loc);
  if (!collator) {
    collator = new Intl.Collator(loc, {
      numeric: true,
      sensitivity: 'base',
    });
    collatorCache.set(loc, collator);
  }
  return collator;
}

export function sortRows<T, K extends string>(
  rows: readonly T[],
  state: SortState<K> | null,
  getters: Record<K, (row: T) => SortValue>,
): T[] {
  if (!state) return [...rows];

  const getValue = getters[state.key];
  const collator = collatorFor(locale());
  const factor = state.direction === 'asc' ? 1 : -1;

  return [...rows].sort((a, b) => {
    const va = getValue(a);
    const vb = getValue(b);
    const emptyA = isEmpty(va);
    const emptyB = isEmpty(vb);
    if (emptyA && emptyB) return 0;
    if (emptyA) return 1;
    if (emptyB) return -1;

    let result: number;
    if (typeof va === 'string' && typeof vb === 'string') {
      result = collator.compare(va, vb);
    } else {
      const x = va as number | bigint;
      const y = vb as number | bigint;
      result = x < y ? -1 : x > y ? 1 : 0;
    }
    return result * factor;
  });
}
