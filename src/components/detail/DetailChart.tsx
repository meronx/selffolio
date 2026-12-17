import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
  type JSX,
} from 'solid-js';
import { createWidth } from '../../features/holdings/charts/createWidth';
import Icon from '../Icon';
import type { ChartEvent, EventKind, PricePoint } from './chartTypes';
import styles from './detail.module.css';
import chart from '../../styles/chart.module.css';

export type RangeKey = '1m' | '3m' | '6m' | 'ytd' | '1y' | '5y' | 'max';
export const RANGES: readonly RangeKey[] = [
  '1m',
  '3m',
  '6m',
  'ytd',
  '1y',
  '5y',
  'max',
];

const HEIGHT = 280;
const PAD = { top: 20, right: 10, bottom: 32, left: 10 };
const MARKER_RADIUS = 7.5;
const GRID_SPACING = 28;
const LINE_COLOR = 'var(--accent-vivid)';

function cutoffFor(range: RangeKey, lastX: number): number | null {
  const d = new Date(lastX);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  switch (range) {
    case '1m':
      return Date.UTC(year, month - 1, day);
    case '3m':
      return Date.UTC(year, month - 3, day);
    case '6m':
      return Date.UTC(year, month - 6, day);
    case '1y':
      return Date.UTC(year - 1, month, day);
    case '5y':
      return Date.UTC(year - 5, month, day);
    case 'ytd':
      return Date.UTC(year, 0, 1);
    default:
      return null;
  }
}

function startIndexForRange(points: PricePoint[], range: RangeKey): number {
  const last = points[points.length - 1];
  if (!last || range === 'max') return 0;
  const cutoff = cutoffFor(range, last.x);
  if (cutoff === null) return 0;
  let lo = 0;
  let hi = points.length - 1;
  let first = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid]!.x >= cutoff) {
      first = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  if (first === -1) return points.length - 1;
  return first > 0 ? first - 1 : 0;
}

function sliceForRange(points: PricePoint[], range: RangeKey): PricePoint[] {
  if (points.length === 0 || range === 'max') return points;
  const start = startIndexForRange(points, range);
  return start === 0 ? points : points.slice(start);
}

interface EventGroup {
  x: number;
  events: ChartEvent[];
  kind: EventKind | 'mixed';
}

function groupEvents(events: ChartEvent[]): EventGroup[] {
  const groups = new Map<number, EventGroup>();
  for (const event of events) {
    const group = groups.get(event.x);
    if (!group) {
      groups.set(event.x, { x: event.x, events: [event], kind: event.kind });
    } else {
      group.events.push(event);
      if (group.kind !== event.kind) group.kind = 'mixed';
    }
  }
  return [...groups.values()];
}

const toNumber = (quote: bigint) => Number(quote) / 1e8;

const KIND_COLOR: Record<EventKind | 'mixed', string> = {
  buy: 'var(--trend-up)',
  sell: 'var(--trend-down)',
  dividend: 'var(--chart-5)',
  delivery: 'var(--text-secondary)',
  mixed: 'var(--text-primary)',
};

export interface DetailChartProps {
  points: PricePoint[];
  events: ChartEvent[];
  title: string;
  ariaLabel: string;
  rangeAria: string;
  legendAria: string;
  rangeText: (range: RangeKey) => string;
  formatQuote: (quote: bigint) => string;
  formatSignedQuote: (quote: bigint) => string;
  formatPercent: (value: number) => string;
  formatDate: (epochMs: number) => string;
  formatAxisDate: (epochMs: number, spanMs: number) => string;
  describeEvent: (event: ChartEvent) => string;
  renderEvents: (events: ChartEvent[]) => JSX.Element;
  legend: { kind: EventKind; label: string }[];
  referenceLabel?: string;
}

export default function DetailChart(props: DetailChartProps) {
  const gradId = `sec-grad-${createUniqueId()}`;
  const { width, ref } = createWidth();
  const [range, setRange] = createSignal<RangeKey>('1y');
  const [hovered, setHovered] = createSignal<number | null>(null);
  const [activeGroup, setActiveGroup] = createSignal<number | null>(null);

  const availableRanges = createMemo(() => {
    const set = new Set<RangeKey>(['max']);
    const len = props.points.length;
    for (const key of RANGES) {
      if (key !== 'max' && len - startIndexForRange(props.points, key) >= 2) {
        set.add(key);
      }
    }
    return set;
  });

  const available = (key: RangeKey) => availableRanges().has(key);
  const activeRange = createMemo(() => (available(range()) ? range() : 'max'));
  const visible = createMemo(() => sliceForRange(props.points, activeRange()));

  const endIndex = () => {
    const h = hovered();
    return h !== null && h < visible().length ? h : visible().length - 1;
  };
  const start = () => visible()[0]!;
  const end = () => visible()[endIndex()]!;

  const hasReference = createMemo(() =>
    props.points.some((p) => p.reference !== undefined),
  );
  const net = (p: PricePoint) =>
    p.reference === undefined ? p.close : p.close - p.reference;
  const delta = () => net(end()) - net(start());
  const isUp = () => delta() >= 0n;
  const percentChange = () => {
    if (hasReference()) {
      const base = end().reference ?? 0n;
      return base > 0n ? Number((delta() * 10_000n) / base) / 100 : null;
    }
    return start().close > 0n
      ? Number((delta() * 10_000n) / start().close) / 100
      : null;
  };

  const plotWidth = () => Math.max(width() - PAD.left - PAD.right, 10);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;

  const domain = createMemo(() => {
    const pts = visible();
    let minX = pts[0]!.x;
    let maxX = minX;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      const close = toNumber(p.close);
      if (close < minY) minY = close;
      if (close > maxY) maxY = close;
      if (p.reference !== undefined) {
        const refVal = toNumber(p.reference);
        if (refVal < minY) minY = refVal;
        if (refVal > maxY) maxY = refVal;
      }
    }
    if (maxY === minY) {
      const padUnit = Math.max(1, Math.abs(minY) * 1e-6);
      maxY += padUnit;
      minY -= padUnit;
    }
    const pad = (maxY - minY) * 0.12;
    return {
      minX,
      maxX,
      minY: minY - pad,
      maxY: maxY + pad,
    };
  });

  const x = (value: number) => {
    const { minX, maxX } = domain();
    if (maxX === minX) return PAD.left + plotWidth() / 2;
    return PAD.left + ((value - minX) / (maxX - minX)) * plotWidth();
  };
  const y = (value: number) => {
    const { minY, maxY } = domain();
    return PAD.top + plotHeight - ((value - minY) / (maxY - minY)) * plotHeight;
  };

  const xTicks = createMemo(() => {
    const { minX, maxX } = domain();
    return maxX === minX ? [minX] : [minX, maxX];
  });

  const gridXs = createMemo(() => {
    const count = Math.max(2, Math.floor(plotWidth() / GRID_SPACING) + 1);
    return Array.from(
      { length: count },
      (_, i) => PAD.left + (plotWidth() * i) / (count - 1),
    );
  });

  const fullReferencePath = createMemo(() => {
    const parts: string[] = [];
    for (const p of visible()) {
      if (p.reference === undefined) continue;
      parts.push(
        `${parts.length === 0 ? 'M' : 'L'}${x(p.x).toFixed(1)},${y(toNumber(p.reference)).toFixed(1)}`,
      );
    }
    return parts.join(' ');
  });

  const linePath = (upTo?: number) => {
    const pts = visible();
    const limit = upTo === undefined ? pts.length : Math.min(upTo + 1, pts.length);
    if (limit === 0) return '';
    const parts: string[] = [];
    for (let i = 0; i < limit; i++) {
      const p = pts[i]!;
      parts.push(
        `${i === 0 ? 'M' : 'L'}${x(p.x).toFixed(1)},${y(toNumber(p.close)).toFixed(1)}`,
      );
    }
    return parts.join(' ');
  };

  const fullLinePath = createMemo(() => linePath());
  const fullAreaPath = createMemo(() => {
    const pts = visible();
    const line = fullLinePath();
    if (pts.length < 2 || line === '') return '';
    const baseline = (PAD.top + plotHeight).toFixed(1);
    const firstX = x(pts[0]!.x).toFixed(1);
    const lastX = x(pts[pts.length - 1]!.x).toFixed(1);
    return `${line} L${lastX},${baseline} L${firstX},${baseline} Z`;
  });
  const hoveredPaths = createMemo(() => {
    const h = hovered();
    if (h === null) return null;
    const pts = visible();
    const limit = Math.min(h + 1, pts.length);
    if (limit === 0) return { line: '', area: '' };
    const parts: string[] = [];
    for (let i = 0; i < limit; i++) {
      const p = pts[i]!;
      parts.push(
        `${i === 0 ? 'M' : 'L'}${x(p.x).toFixed(1)},${y(toNumber(p.close)).toFixed(1)}`,
      );
    }
    const line = parts.join(' ');
    if (limit < 2) return { line, area: '' };
    const baseline = (PAD.top + plotHeight).toFixed(1);
    const firstX = x(pts[0]!.x).toFixed(1);
    const lastX = x(pts[limit - 1]!.x).toFixed(1);
    return { line, area: `${line} L${lastX},${baseline} L${firstX},${baseline} Z` };
  });

  const priceAt = (epochMs: number): number => {
    const pts = visible();
    let lo = 0;
    let hi = pts.length - 1;
    let matchIdx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (pts[mid]!.x <= epochMs) {
        matchIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return toNumber(pts[matchIdx]!.close);
  };

  const groups = createMemo(() => {
    const { minX, maxX } = domain();
    return groupEvents(props.events).filter((g) => g.x >= minX && g.x <= maxX);
  });

  const nearestIndex = (clientX: number, rect: DOMRect) => {
    const pts = visible();
    if (pts.length <= 1) return 0;
    const px = clientX - rect.left;
    const { minX, maxX } = domain();
    if (maxX === minX) return 0;
    const targetX = minX + ((px - PAD.left) / plotWidth()) * (maxX - minX);
    let lo = 0;
    let hi = pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (pts[mid]!.x < targetX) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return 0;
    const prevDist = Math.abs(x(pts[lo - 1]!.x) - px);
    const currDist = Math.abs(x(pts[lo]!.x) - px);
    return prevDist <= currDist ? lo - 1 : lo;
  };

  const scrubLeft = () => {
    const h = hovered();
    if (h === null) return 0;
    return Math.min(Math.max(x(visible()[h]!.x), 48), width() - 48);
  };

  const tooltipGroup = () => {
    const x0 = activeGroup();
    return x0 === null ? undefined : groups().find((g) => g.x === x0);
  };

  const trendText = () =>
    isUp() ? 'var(--trend-up-text)' : 'var(--trend-down-text)';

  const pointY = () => y(toNumber(end().close));
  const tooltipBelow = () => pointY() < 72;

  return (
    <section class={chart.heroChart} aria-label={props.title}>
      <div class={styles.priceTop}>
        <div class={chart.heroHeader}>
          <span class={chart.heroValue}>{props.formatQuote(end().close)}</span>
          <span class={chart.heroChange}>
            <span class={chart.delta} style={{ color: trendText() }}>
              <Icon name={isUp() ? 'arrowUp' : 'arrowDown'} size={13} />
              {props.formatSignedQuote(delta())}
              <Show when={percentChange() !== null}>
                {' '}
                ({props.formatPercent(percentChange()!)})
              </Show>
            </span>
            <span class={chart.heroPeriod}>
              {hovered() !== null
                ? props.formatDate(end().x)
                : props.rangeText(activeRange())}
            </span>
          </span>
        </div>
        <label class={chart.periodField}>
          <span class="sr-only">{props.rangeAria}</span>
          <select
            class={chart.periodSelect}
            value={activeRange()}
            onChange={(e) => setRange(e.currentTarget.value as RangeKey)}
          >
            <For each={RANGES}>
              {(key) => (
                <option value={key} disabled={!available(key)} selected={activeRange() === key}>
                  {props.rangeText(key)}
                </option>
              )}
            </For>
          </select>
          <Icon name="chevronDown" size={14} />
        </label>
      </div>

      <div class={chart.plot} ref={ref}>
        <svg
          width={width()}
          height={HEIGHT}
          role="img"
          aria-label={props.ariaLabel}
          style={{ 'touch-action': 'pan-y' }}
        >
          <defs>
            <linearGradient
              id={gradId}
              x1="0"
              y1={PAD.top}
              x2="0"
              y2={PAD.top + plotHeight}
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stop-color={LINE_COLOR} stop-opacity="0.22" />
              <stop offset="100%" stop-color={LINE_COLOR} stop-opacity="0.02" />
            </linearGradient>
          </defs>

          <g aria-hidden="true">
            <For each={gridXs()}>
              {(gx) => (
                <line
                  class={chart.gridLine}
                  x1={gx}
                  x2={gx}
                  y1={PAD.top}
                  y2={PAD.top + plotHeight}
                />
              )}
            </For>
            <line
              class={chart.baseLine}
              x1={PAD.left}
              x2={width() - PAD.right}
              y1={PAD.top + plotHeight}
              y2={PAD.top + plotHeight}
            />
            <For each={xTicks()}>
              {(value, i) => (
                <text
                  class={chart.axisText}
                  x={x(value)}
                  y={HEIGHT - 8}
                  text-anchor={i() === 0 && xTicks().length > 1 ? 'start' : 'end'}
                >
                  {props.formatAxisDate(value, domain().maxX - domain().minX)}
                </text>
              )}
            </For>
          </g>
          <Show when={visible().length > 1 && hasReference()}>
            <path
              d={fullReferencePath()}
              fill="none"
              stroke="var(--text-muted)"
              stroke-width="1.25"
              stroke-dasharray="1 4"
              stroke-linecap="round"
              opacity="0.8"
            />
          </Show>
          <Show when={visible().length > 1 && !hasReference()}>
            <line
              x1={PAD.left}
              x2={width() - PAD.right}
              y1={y(toNumber(start().close))}
              y2={y(toNumber(start().close))}
              stroke="var(--text-muted)"
              stroke-width="1"
              stroke-dasharray="2 3"
              opacity="0.55"
            />
          </Show>
          <Show when={visible().length > 1}>
            <path
              d={fullAreaPath()}
              fill={`url(#${gradId})`}
              opacity={hovered() === null ? 1 : 0.35}
            />
            <Show when={hoveredPaths()?.area}>
              {(d) => <path d={d()} fill={`url(#${gradId})`} />}
            </Show>
            <path
              d={fullLinePath()}
              fill="none"
              stroke={LINE_COLOR}
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              opacity={hovered() === null ? 1 : 0.35}
            />
            <Show when={hoveredPaths()?.line}>
              {(d) => (
                <path
                  d={d()}
                  fill="none"
                  stroke={LINE_COLOR}
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              )}
            </Show>
          </Show>
          <Show when={visible().length === 1}>
            <circle
              cx={x(start().x)}
              cy={y(toNumber(start().close))}
              r="4"
              fill={LINE_COLOR}
            />
          </Show>

          <Show when={hovered() !== null}>
            <g>
              <line
                x1={x(end().x)}
                x2={x(end().x)}
                y1={PAD.top}
                y2={PAD.top + plotHeight}
                stroke="var(--text-muted)"
                stroke-width="1"
                stroke-dasharray="3 3"
              />
              <circle
                cx={x(end().x)}
                cy={pointY()}
                r="5"
                fill="var(--bg-surface)"
                stroke={LINE_COLOR}
                stroke-width="2.5"
              />
            </g>
          </Show>

          <rect
            x="0"
            y="0"
            width={width()}
            height={HEIGHT}
            fill="transparent"
            onPointerDown={(e) => {
              setActiveGroup(null);
              const next = nearestIndex(e.clientX, e.currentTarget.getBoundingClientRect());
              if (next !== hovered()) setHovered(next);
            }}
            onPointerMove={(e) => {
              const next = nearestIndex(e.clientX, e.currentTarget.getBoundingClientRect());
              if (next !== hovered()) setHovered(next);
            }}
            onPointerLeave={() => setHovered(null)}
          />

          <Show when={tooltipGroup()}>
            {(group) => {
              const cx = () => x(group().x);
              const cy = () => y(priceAt(group().x));
              return (
                <g aria-hidden="true" style={{ 'pointer-events': 'none' }}>
                  <line
                    x1={cx()}
                    x2={cx()}
                    y1={PAD.top - 6}
                    y2={PAD.top + plotHeight}
                    stroke={KIND_COLOR[group().kind]}
                    stroke-width="1"
                    stroke-dasharray="2 2"
                    opacity="0.7"
                  />
                  <circle
                    cx={cx()}
                    cy={cy()}
                    r={MARKER_RADIUS + 5}
                    fill={KIND_COLOR[group().kind]}
                    opacity="0.2"
                  />
                </g>
              );
            }}
          </Show>

          <For each={groups()}>
            {(group) => {
              const cx = () => x(group.x);
              const cy = () => y(priceAt(group.x));
              const isActive = () => activeGroup() === group.x;
              const label = () =>
                group.events.map((e) => props.describeEvent(e)).join('; ');
              const show = () => setActiveGroup(group.x);
              const hide = () =>
                setActiveGroup((current) =>
                  current === group.x ? null : current,
                );
              return (
                <g
                  class={`${styles.marker} ${isActive() ? styles.markerActive : ''}`}
                  transform={`translate(${cx().toFixed(1)} ${cy().toFixed(1)})`}
                  tabindex="0"
                  role="button"
                  aria-label={label()}
                  aria-expanded={isActive()}
                  onPointerEnter={show}
                  onPointerLeave={hide}
                  onFocus={show}
                  onBlur={hide}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveGroup((current) =>
                      current === group.x ? null : group.x,
                    );
                  }}
                >
                  <circle r="14" fill="transparent" />
                  <circle class={styles.markerFocusRing} r={MARKER_RADIUS + 3.5} />
                  <g class={styles.markerInner}>
                    <MarkerShape kind={group.kind} count={group.events.length} />
                  </g>
                </g>
              );
            }}
          </For>
        </svg>

        <Show when={hovered() !== null && activeGroup() === null}>
          <div
            class={`${chart.chartTooltip} ${tooltipBelow() ? chart.chartTooltipBelow : ''}`}
            style={{
              left: `${Math.min(Math.max(scrubLeft(), 80), Math.max(80, width() - 80))}px`,
              top: `${tooltipBelow() ? pointY() + 14 : pointY() - 14}px`,
            }}
          >
            <span class={chart.chartTooltipDate}>{props.formatDate(end().x)}</span>
            <span class={chart.chartTooltipRow}>
              <i class={chart.chartTooltipDot} aria-hidden="true" />
              <strong>{props.formatQuote(end().close)}</strong>
            </span>
          </div>
        </Show>

        <Show when={tooltipGroup()}>
          {(group) => {
            const markerY = () => y(priceAt(group().x));
            const placeBelow = () => markerY() < 118;
            return (
              <div
                class={`${styles.eventTooltip} ${
                  placeBelow() ? styles.eventTooltipBelow : ''
                }`}
                role="status"
                style={{
                  left: `${Math.min(Math.max(x(group().x), 108), Math.max(108, width() - 108))}px`,
                  top: `${
                    placeBelow()
                      ? markerY() + MARKER_RADIUS + 10
                      : markerY() - MARKER_RADIUS - 10
                  }px`,
                }}
              >
                <span class={styles.tooltipDate}>
                  {props.formatDate(group().x)}
                </span>
                {props.renderEvents(group().events)}
              </div>
            );
          }}
        </Show>
      </div>

      <div class={chart.rangeRow}>
        <ul class={styles.legend} aria-label={props.legendAria}>
          <Show when={props.referenceLabel && hasReference()}>
            <li>
              <i class={chart.dotted} aria-hidden="true" />
              {props.referenceLabel}
            </li>
          </Show>
          <For each={props.legend}>
            {(item) => (
              <li>
                <svg width="18" height="18" viewBox="-9 -9 18 18" aria-hidden="true">
                  <MarkerShape kind={item.kind} count={1} small />
                </svg>
                {item.label}
              </li>
            )}
          </For>
        </ul>
      </div>
    </section>
  );
}

function MarkerShape(props: {
  kind: EventKind | 'mixed';
  count: number;
  small?: boolean;
}) {
  const r = () => (props.small ? 5.75 : MARKER_RADIUS);
  const glyph = () => r() * 0.48;
  const color = () => KIND_COLOR[props.kind];
  const strokeWidth = () => (props.small ? 1.5 : 2);
  return (
    <>
      <Show when={props.kind === 'dividend'}>
        <rect
          x={-r() * 0.78}
          y={-r() * 0.78}
          width={r() * 1.56}
          height={r() * 1.56}
          rx={props.small ? 1.8 : 2.5}
          transform="rotate(45)"
          fill={color()}
          stroke="var(--bg-surface)"
          stroke-width={strokeWidth()}
        />
        <circle r={props.small ? 1.4 : 1.8} fill="var(--bg-surface)" />
      </Show>
      <Show when={props.kind === 'delivery'}>
        <circle
          r={r() - 0.5}
          fill="var(--bg-surface)"
          stroke={color()}
          stroke-width={props.small ? 2 : 2.25}
        />
        <circle r={props.small ? 1.6 : 2} fill={color()} />
      </Show>
      <Show when={props.kind === 'buy' || props.kind === 'sell' || props.kind === 'mixed'}>
        <circle
          r={r()}
          fill={color()}
          stroke="var(--bg-surface)"
          stroke-width={strokeWidth()}
        />
        <Show when={props.kind === 'buy'}>
          <path
            d={`M${-glyph()},0H${glyph()}M0,${-glyph()}V${glyph()}`}
            stroke="var(--bg-surface)"
            stroke-width={props.small ? 1.6 : 1.9}
            stroke-linecap="round"
          />
        </Show>
        <Show when={props.kind === 'sell'}>
          <path
            d={`M${-glyph()},0H${glyph()}`}
            stroke="var(--bg-surface)"
            stroke-width={props.small ? 1.6 : 1.9}
            stroke-linecap="round"
          />
        </Show>
        <Show when={props.kind === 'mixed'}>
          <text
            y="3.2"
            text-anchor="middle"
            font-size="9.5"
            font-weight="700"
            fill="var(--bg-surface)"
          >
            {props.count}
          </text>
        </Show>
      </Show>
      <Show when={!props.small && props.kind !== 'mixed' && props.count > 1}>
        <g transform={`translate(${(r() * 0.78).toFixed(1)} ${(-r() * 0.78).toFixed(1)})`}>
          <circle
            r="4.75"
            fill="var(--text-primary)"
            stroke="var(--bg-surface)"
            stroke-width="1.4"
          />
          <text
            y="2.4"
            text-anchor="middle"
            font-size="7"
            font-weight="700"
            fill="var(--bg-surface)"
          >
            {props.count}
          </text>
        </g>
      </Show>
    </>
  );
}
