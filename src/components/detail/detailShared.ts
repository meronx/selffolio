import { locale, type MessageKey } from '../../i18n';
import type { RangeKey } from './DetailChart';
import type { ChartEvent } from './chartTypes';
import styles from './detail.module.css';

export const RANGE_TEXT_KEYS: Record<RangeKey, MessageKey> = {
  '1m': 'secd.rangeText.1m',
  '3m': 'dash.rangeText.3m',
  '6m': 'dash.rangeText.6m',
  ytd: 'dash.rangeText.ytd',
  '1y': 'dash.rangeText.1y',
  '5y': 'secd.rangeText.5y',
  max: 'dash.rangeText.max',
};

export const KIND_CLASS: Record<ChartEvent['kind'], string> = {
  buy: styles.kindBuy!,
  sell: styles.kindSell!,
  dividend: styles.kindDividend!,
  delivery: styles.kindDelivery!,
};

export const MS_PER_DAY = 86_400_000;
const MAX_DATE_EPOCH_MS = 8_640_000_000_000_000;
const MAX_DATE_SECONDS = 8_640_000_000_000n;
const dayFormatCache = new Map<string, Intl.DateTimeFormat>();

const CHART_SCALE = 1_000_000n;
export const hectoToChart = (hecto: bigint): bigint => hecto * CHART_SCALE;
export const chartToHecto = (chart: bigint): bigint => {
  const magnitude = chart < 0n ? -chart : chart;
  const rounded = (magnitude + CHART_SCALE / 2n) / CHART_SCALE;
  return chart < 0n ? -rounded : rounded;
};

function getDayFormatter(loc: string): Intl.DateTimeFormat {
  let fmt = dayFormatCache.get(loc);
  if (!fmt) {
    if (dayFormatCache.size >= 32) dayFormatCache.clear();
    fmt = new Intl.DateTimeFormat(loc, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    dayFormatCache.set(loc, fmt);
  }
  return fmt;
}

export function formatDay(epochMs: number): string {
  if (!Number.isFinite(epochMs) || Math.abs(epochMs) > MAX_DATE_EPOCH_MS) {
    return '–';
  }
  return getDayFormatter(locale()).format(epochMs);
}

export function epochMsToIsoDate(epochMs: number): string {
  if (!Number.isFinite(epochMs) || Math.abs(epochMs) > MAX_DATE_EPOCH_MS) {
    return '–';
  }
  return new Date(epochMs).toISOString().slice(0, 10);
}

export function txDayMs(seconds: bigint): number {
  const clamped =
    seconds < -MAX_DATE_SECONDS
      ? -MAX_DATE_SECONDS
      : seconds > MAX_DATE_SECONDS
        ? MAX_DATE_SECONDS
        : seconds;
  return Number(clamped / 86_400n) * MS_PER_DAY;
}

export function topEvents(events: ChartEvent[], max = 40): ChartEvent[] {
  if (events.length <= max) return events;
  const abs = (e: ChartEvent) => (e.amountHecto < 0n ? -e.amountHecto : e.amountHecto);
  const keep = new Set(
    [...events]
      .sort((a, b) => (abs(a) < abs(b) ? 1 : abs(a) > abs(b) ? -1 : 0))
      .slice(0, max)
      .map((e) => e.uuid),
  );
  return events.filter((e) => keep.has(e.uuid));
}
