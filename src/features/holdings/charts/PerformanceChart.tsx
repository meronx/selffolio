import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
  type Accessor,
  type JSX,
} from 'solid-js';
import Icon from '../../../components/Icon';
import styles from '../../../styles/chart.module.css';
import { createWidth } from './createWidth';

export interface PerformancePoint {
  x: number;
  valueHecto: bigint;
  capitalHecto: bigint;
  securitiesHecto: bigint;
  costHecto: bigint;
  cashHecto: bigint;
  dateLabel: string;
}

export interface RangeContext {
  startMs: number | null;
  endMs: number;
  end: PerformancePoint;
  rangeText: string;
  hovered: boolean;
}

type RangeKey = '3m' | '6m' | 'ytd' | '1y' | 'max';
const RANGES: readonly RangeKey[] = ['3m', '6m', 'ytd', '1y', 'max'];

const HEIGHT = 260;
const PAD = { top: 16, right: 4, bottom: 32, left: 4 };
const GRID_SPACING = 28;
const LINE_COLOR = 'var(--accent-vivid)';

function cutoffFor(range: RangeKey, lastX: number): number | null {
  const d = new Date(lastX);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  switch (range) {
    case '3m':
      return Date.UTC(year, month - 3, day);
    case '6m':
      return Date.UTC(year, month - 6, day);
    case '1y':
      return Date.UTC(year - 1, month, day);
    case 'ytd':
      return Date.UTC(year, 0, 1);
    default:
      return null;
  }
}

function startIndexForRange(points: PerformancePoint[], range: RangeKey): number {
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

function sliceForRange(points: PerformancePoint[], range: RangeKey) {
  if (points.length === 0 || range === 'max') return points;
  const start = startIndexForRange(points, range);
  return start === 0 ? points : points.slice(start);
}

const toNumber = (hecto: bigint) => Number(hecto) / 100;

export default function PerformanceChart(props: {
  points: PerformancePoint[];
  title: string;
  capitalLabel: string;
  ariaLabel: string;
  rangeAria: string;
  rangeText: (range: RangeKey) => string;
  formatMoney: (hecto: bigint) => string;
  formatSigned: (hecto: bigint) => string;
  formatPercent: (value: number) => string;
  formatAxisDate: (epochMs: number, spanMs: number) => string;
  metrics?: (context: Accessor<RangeContext>) => JSX.Element;
  performance?: (
    startMs: number | null,
    endMs: number,
  ) => { absoluteHecto: bigint; ttwror: number | null } | null;
}) {
  const gradId = `perf-grad-${createUniqueId()}`;
  const { width, ref } = createWidth();
  const [range, setRange] = createSignal<RangeKey>('max');
  const [hovered, setHovered] = createSignal<number | null>(null);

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

  const performance = createMemo(
    () => props.performance?.(activeRange() === 'max' ? null : start().x, end().x) ?? null,
  );

  const delta = () =>
    performance()?.absoluteHecto ??
    end().valueHecto -
      end().capitalHecto -
      (start().valueHecto - start().capitalHecto);
  const isUp = () => delta() >= 0n;
  const percentChange = () => {
    const perf = performance();
    if (perf) return perf.ttwror !== null ? perf.ttwror * 100 : null;
    return end().capitalHecto > 0n
      ? Number((delta() * 10_000n) / end().capitalHecto) / 100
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
      const v = toNumber(p.valueHecto);
      const c = toNumber(p.capitalHecto);
      if (v < minY) minY = v;
      if (v > maxY) maxY = v;
      if (c < minY) minY = c;
      if (c > maxY) maxY = c;
    }
    if (maxY === minY) {
      const padUnit = Math.max(1, Math.abs(minY) * 1e-6);
      maxY += padUnit;
      minY -= padUnit;
    }
    const pad = (maxY - minY) * 0.12;
    return { minX, maxX, minY: minY - pad, maxY: maxY + pad };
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

  const linePath = (pick: (p: PerformancePoint) => bigint, upTo?: number) => {
    const pts = visible();
    const limit = upTo === undefined ? pts.length : Math.min(upTo + 1, pts.length);
    if (limit === 0) return '';
    const parts: string[] = [];
    for (let i = 0; i < limit; i++) {
      const p = pts[i]!;
      parts.push(
        `${i === 0 ? 'M' : 'L'}${x(p.x).toFixed(1)},${y(toNumber(pick(p))).toFixed(1)}`,
      );
    }
    return parts.join(' ');
  };

  const fullValueLinePath = createMemo(() => linePath((p) => p.valueHecto));
  const fullValueAreaPath = createMemo(() => {
    const pts = visible();
    const line = fullValueLinePath();
    if (pts.length < 2 || line === '') return '';
    const baseline = (PAD.top + plotHeight).toFixed(1);
    const firstX = x(pts[0]!.x).toFixed(1);
    const lastX = x(pts[pts.length - 1]!.x).toFixed(1);
    return `${line} L${lastX},${baseline} L${firstX},${baseline} Z`;
  });
  const capitalLinePath = createMemo(() => linePath((p) => p.capitalHecto));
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
        `${i === 0 ? 'M' : 'L'}${x(p.x).toFixed(1)},${y(toNumber(p.valueHecto)).toFixed(1)}`,
      );
    }
    const line = parts.join(' ');
    if (limit < 2) return { line, area: '' };
    const baseline = (PAD.top + plotHeight).toFixed(1);
    const firstX = x(pts[0]!.x).toFixed(1);
    const lastX = x(pts[limit - 1]!.x).toFixed(1);
    return { line, area: `${line} L${lastX},${baseline} L${firstX},${baseline} Z` };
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

  const context = (): RangeContext => ({
    startMs: activeRange() === 'max' ? null : start().x,
    endMs: end().x,
    end: end(),
    rangeText: props.rangeText(activeRange()),
    hovered: hovered() !== null,
  });

  const trendText = () => (isUp() ? 'var(--trend-up-text)' : 'var(--trend-down-text)');

  const pointY = () => y(toNumber(end().valueHecto));
  const tooltipBelow = () => pointY() < 72;


  return (
    <section class={styles.heroChart} aria-label={props.title}>
      <div class={styles.heroBar}>
        <span class={styles.heroTitle}>{props.title}</span>
        <label class={styles.periodField}>
          <span class="sr-only">{props.rangeAria}</span>
          <select
            class={styles.periodSelect}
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

      <div class={styles.heroTop}>
        <div class={styles.heroHeader}>
          <span class={styles.heroValue}>{props.formatMoney(end().valueHecto)}</span>
          <span class={styles.heroChange}>
            <span class={styles.delta} style={{ color: trendText() }}>
              <Icon name={isUp() ? 'arrowUp' : 'arrowDown'} size={13} />
              {props.formatSigned(delta())}
              <Show when={percentChange() !== null}>
                {' '}
                ({props.formatPercent(percentChange()!)})
              </Show>
            </span>
            <span class={styles.heroPeriod}>
              {hovered() !== null ? end().dateLabel : props.rangeText(activeRange())}
            </span>
          </span>
        </div>
        <Show when={props.metrics}>{props.metrics!(context)}</Show>
      </div>

      <div class={styles.plot} ref={ref}>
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
                  class={styles.gridLine}
                  x1={gx}
                  x2={gx}
                  y1={PAD.top}
                  y2={PAD.top + plotHeight}
                />
              )}
            </For>
            <line
              class={styles.baseLine}
              x1={PAD.left}
              x2={width() - PAD.right}
              y1={PAD.top + plotHeight}
              y2={PAD.top + plotHeight}
            />
            <For each={xTicks()}>
              {(value, i) => (
                <text
                  class={styles.axisText}
                  x={x(value)}
                  y={HEIGHT - 8}
                  text-anchor={i() === 0 && xTicks().length > 1 ? 'start' : 'end'}
                >
                  {props.formatAxisDate(value, domain().maxX - domain().minX)}
                </text>
              )}
            </For>
          </g>
          <Show when={visible().length > 1}>
            <path
              d={fullValueAreaPath()}
              fill={`url(#${gradId})`}
              opacity={hovered() === null ? 1 : 0.35}
            />
            <Show when={hoveredPaths()?.area}>
              {(d) => <path d={d()} fill={`url(#${gradId})`} />}
            </Show>
            <path
              d={capitalLinePath()}
              fill="none"
              stroke="var(--text-muted)"
              stroke-width="1.25"
              stroke-dasharray="1 4"
              stroke-linecap="round"
              opacity="0.8"
            />
            <path
              d={fullValueLinePath()}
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
              cy={y(toNumber(start().valueHecto))}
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
              const next = nearestIndex(e.clientX, e.currentTarget.getBoundingClientRect());
              if (next !== hovered()) setHovered(next);
            }}
            onPointerMove={(e) => {
              const next = nearestIndex(e.clientX, e.currentTarget.getBoundingClientRect());
              if (next !== hovered()) setHovered(next);
            }}
            onPointerLeave={() => setHovered(null)}
          />
        </svg>
        <Show when={hovered() !== null}>
          <div
            class={`${styles.chartTooltip} ${tooltipBelow() ? styles.chartTooltipBelow : ''}`}
            style={{
              left: `${Math.min(Math.max(scrubLeft(), 80), Math.max(80, width() - 80))}px`,
              top: `${tooltipBelow() ? pointY() + 14 : pointY() - 14}px`,
            }}
          >
            <span class={styles.chartTooltipDate}>{end().dateLabel}</span>
            <span class={styles.chartTooltipRow}>
              <i class={styles.chartTooltipDot} aria-hidden="true" />
              <strong>{props.formatMoney(end().valueHecto)}</strong>
              <span class={styles.chartTooltipLabel}>{props.title}</span>
            </span>
          </div>
        </Show>
      </div>

      <div class={styles.rangeRow}>
        <span class={styles.investedKey}>
          <i class={styles.dotted} aria-hidden="true" />
          {props.capitalLabel}
        </span>
      </div>
    </section>
  );
}
