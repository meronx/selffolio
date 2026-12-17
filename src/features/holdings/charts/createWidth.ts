import { createSignal, onCleanup } from 'solid-js';

export function createWidth(initial = 640) {
  const [width, setWidth] = createSignal(initial);

  const ref = (el: HTMLElement) => {
    setWidth(el.clientWidth || initial);
    const observer = new ResizeObserver((entries) => {
      const next = Math.floor(entries[0]?.contentRect.width ?? initial);
      if (next > 0) setWidth(next);
    });
    observer.observe(el);
    onCleanup(() => observer.disconnect());
  };

  return { width, ref };
}

export function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const fraction = value / base;
  const step = [1, 2, 2.5, 5, 10].find((s) => fraction <= s) ?? 10;
  return step * base;
}
