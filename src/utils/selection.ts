import { createEffect, createMemo, createSignal } from 'solid-js';

export interface Selection {
  selected: () => ReadonlySet<string>;
  count: () => number;
  isSelected: (id: string) => boolean;
  toggle: (id: string) => void;
  allSelected: () => boolean;
  someSelected: () => boolean;
  toggleAll: () => void;
  clear: () => void;
}

export function createSelection(visibleIds: () => string[]): Selection {
  const [raw, setRaw] = createSignal<ReadonlySet<string>>(new Set());
  const visibleList = createMemo(() => visibleIds());
  const visibleSet = createMemo(() => new Set(visibleList()));

  const selected = createMemo<ReadonlySet<string>>(() => {
    const visible = visibleSet();
    const next = new Set<string>();
    for (const id of raw()) {
      if (visible.has(id)) next.add(id);
    }
    return next;
  });

  createEffect(() => {
    const visibleSelection = selected();
    if (visibleSelection.size !== raw().size) setRaw(visibleSelection);
  });

  const allSelected = () =>
    visibleList().length > 0 && selected().size === visibleList().length;

  return {
    selected,
    count: () => selected().size,
    isSelected: (id) => selected().has(id),
    toggle: (id) =>
      setRaw((prev) => {
        const next = new Set(selected());
        if (prev.has(id) && next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    allSelected,
    someSelected: () => selected().size > 0 && !allSelected(),
    toggleAll: () => setRaw(allSelected() ? new Set() : new Set(visibleList())),
    clear: () => setRaw(new Set()),
  };
}
