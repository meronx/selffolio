import { locale } from '../i18n';
import { formatCurrencyHecto } from './units';

const numberFormatCache = new Map<string, Intl.NumberFormat>();
const dateFormatCache = new Map<string, Intl.DateTimeFormat>();

function getPercentFormatter(loc: string, signed: boolean): Intl.NumberFormat {
  const key = `${loc}:${signed ? '1' : '0'}`;
  let fmt = numberFormatCache.get(key);
  if (!fmt) {
    if (numberFormatCache.size >= 64) numberFormatCache.clear();
    fmt = new Intl.NumberFormat(loc, {
      style: 'percent',
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
      signDisplay: signed ? 'exceptZero' : 'auto',
    });
    numberFormatCache.set(key, fmt);
  }
  return fmt;
}

function getDateFormatter(
  loc: string,
  variant: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${loc}:${variant}`;
  let fmt = dateFormatCache.get(key);
  if (!fmt) {
    if (dateFormatCache.size >= 64) dateFormatCache.clear();
    fmt = new Intl.DateTimeFormat(loc, { ...options, timeZone: 'UTC' });
    dateFormatCache.set(key, fmt);
  }
  return fmt;
}

export function formatPercent(value: number, signed = false): string {
  if (!Number.isFinite(value)) return '–';
  return getPercentFormatter(locale(), signed).format(value / 100);
}

export function formatSignedCurrency(hecto: bigint, currency: string): string {
  const formatted = formatCurrencyHecto(hecto, currency);
  return hecto > 0n ? `+${formatted}` : formatted;
}

const MAX_DATE_EPOCH_MS = 8_640_000_000_000_000;

function isValidEpochMs(epochMs: number): boolean {
  return Number.isFinite(epochMs) && Math.abs(epochMs) <= MAX_DATE_EPOCH_MS;
}

export function formatIsoDate(epochMs: number): string {
  if (!isValidEpochMs(epochMs)) return '–';
  return new Date(epochMs).toISOString().slice(0, 10);
}

export function formatMonthYearLong(epochMs: number): string {
  if (!isValidEpochMs(epochMs)) return '–';
  return getDateFormatter(locale(), 'month-year-long', {
    month: 'long',
    year: 'numeric',
  }).format(epochMs);
}

export function formatMonthShort(year: number, monthIndex: number): string {
  return getDateFormatter(locale(), 'month-short', {
    month: 'short',
  }).format(Date.UTC(year, monthIndex, 1));
}

export function hectoToNumber(hecto: bigint): number {
  return Number(hecto) / 100;
}

const DAY_MS = 86_400_000;

export function formatAxisDay(epochMs: number, spanMs: number): string {
  if (!isValidEpochMs(epochMs)) return '';
  const days = spanMs / DAY_MS;
  if (days <= 120) {
    return getDateFormatter(locale(), 'axis-day', {
      day: 'numeric',
      month: 'short',
    }).format(epochMs);
  }
  if (days <= 1100) {
    return getDateFormatter(locale(), 'axis-month', {
      month: 'short',
      year: '2-digit',
    }).format(epochMs);
  }
  return getDateFormatter(locale(), 'axis-year', {
    year: 'numeric',
  }).format(epochMs);
}
