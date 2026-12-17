import type { PClient, PDecimalValue } from '../types/portfolioModel';
import { quoteStringToUnits } from './units';

export const RATE_SCALE = 1_000_000_000_000n;
const QUOTE_TO_RATE = RATE_SCALE / 100_000_000n;

export const REPORTING_CURRENCY_KEY = 'depotEditor.reportingCurrency';

export const MANUAL_RATE_PREFIX = 'depotEditor.fx.';

const MS_PER_SECOND = 1000;

export interface RatePoint {
  epochMs: number;
  rate: bigint;
}

export interface FxRates {
  readonly base: string;
  readonly manual: ReadonlyMap<string, bigint>;
  readonly derived: ReadonlyMap<string, readonly RatePoint[]>;
  readonly online: ReadonlyMap<string, readonly RatePoint[]>;
  rateToBase: (currency: string, epochMs: number | null) => bigint | null;
  convert: (
    amount: bigint,
    from: string,
    to: string,
    epochMs: number | null,
  ) => bigint | null;
  canConvert: (from: string, to: string) => boolean;
}

function decimalToRate(value: PDecimalValue): bigint | null {
  const bytes = value.value;
  if (
    bytes.length === 0 ||
    bytes.length > 64 ||
    !Number.isInteger(value.scale) ||
    Math.abs(value.scale) > 30
  ) {
    return null;
  }
  let unscaled = 0n;
  for (const byte of bytes) unscaled = (unscaled << 8n) | BigInt(byte);
  if ((bytes[0]! & 0x80) !== 0) unscaled -= 1n << BigInt(8 * bytes.length);
  const scaled =
    value.scale >= 0
      ? (unscaled * RATE_SCALE) / 10n ** BigInt(value.scale)
      : unscaled * RATE_SCALE * 10n ** BigInt(-value.scale);
  return scaled > 0n ? scaled : null;
}

function divRound(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const q = (n * 2n + d) / (d * 2n);
  return negative ? -q : q;
}

export function parseRateInput(input: string): bigint | null {
  const text = input.trim();
  if (text.length === 0) return null;
  try {
    const quote = quoteStringToUnits(text);
    return quote > 0n ? quote * QUOTE_TO_RATE : null;
  } catch {
    return null;
  }
}

export function rateToQuoteUnits(rate: bigint): bigint {
  return divRound(rate, QUOTE_TO_RATE);
}

export function manualRateKey(currency: string): string {
  return `${MANUAL_RATE_PREFIX}${currency}`;
}

export function foreignCurrencies(client: PClient): string[] {
  const base = client.baseCurrency || 'EUR';
  const found = new Set<string>();
  const add = (code: string | null | undefined) => {
    if (code && code !== base) found.add(code);
  };
  for (const sec of client.securities) add(sec.currencyCode);
  for (const acc of client.accounts) add(acc.currencyCode);
  for (const tx of client.transactions) {
    add(tx.currencyCode);
    for (const unit of tx.units) {
      add(unit.currencyCode);
      add(unit.fxCurrencyCode);
    }
  }
  return [...found].sort();
}

const MS_PER_DAY = 86_400_000;

export function buildFxRates(
  client: PClient | null,
  online: ReadonlyMap<string, readonly RatePoint[]> = new Map(),
): FxRates {
  const base = client?.baseCurrency || 'EUR';
  const manual = new Map<string, bigint>();
  const derived = new Map<string, RatePoint[]>();

  if (client) {
    for (const [key, value] of Object.entries(client.properties)) {
      if (!key.startsWith(MANUAL_RATE_PREFIX)) continue;
      const rate = parseRateInput(value);
      if (rate !== null) manual.set(key.slice(MANUAL_RATE_PREFIX.length), rate);
    }

    const addPoint = (currency: string, epochMs: number, rate: bigint) => {
      const list = derived.get(currency) ?? [];
      list.push({ epochMs, rate });
      derived.set(currency, list);
    };

    for (const tx of client.transactions) {
      if (!tx.date) continue;
      const epochMs = Number(tx.date.seconds) * MS_PER_SECOND;
      for (const unit of tx.units) {
        const fxCurrency = unit.fxCurrencyCode;
        if (!fxCurrency || fxCurrency === unit.currencyCode) continue;

        const ratio =
          unit.fxAmount !== null && unit.fxAmount > 0n && unit.amount > 0n
            ? (unit.amount * RATE_SCALE) / unit.fxAmount
            : null;
        const stored = unit.fxRateToBase ? decimalToRate(unit.fxRateToBase) : null;
        const rate =
          stored !== null && ratio !== null
            ? stored * 2n < ratio || stored > ratio * 2n
              ? ratio
              : stored
            : (stored ?? ratio);
        if (rate === null || rate <= 0n) continue;

        if (unit.currencyCode === base) {
          addPoint(fxCurrency, epochMs, rate);
        } else if (fxCurrency === base) {
          addPoint(unit.currencyCode, epochMs, (RATE_SCALE * RATE_SCALE) / rate);
        }
      }
    }
    for (const list of derived.values()) list.sort((a, b) => a.epochMs - b.epochMs);
  }

  const series = new Map<string, RatePoint[]>();
  for (const currency of new Set([...online.keys(), ...derived.keys()])) {
    const byDay = new Map<number, RatePoint>();
    for (const point of online.get(currency) ?? []) {
      byDay.set(Math.floor(point.epochMs / MS_PER_DAY), point);
    }
    for (const point of derived.get(currency) ?? []) {
      byDay.set(Math.floor(point.epochMs / MS_PER_DAY), point);
    }
    series.set(currency, [...byDay.values()].sort((a, b) => a.epochMs - b.epochMs));
  }

  const rateToBase = (currency: string, epochMs: number | null): bigint | null => {
    if (currency === base) return RATE_SCALE;
    const points = series.get(currency);
    const fixed = manual.get(currency) ?? null;

    if (epochMs === null) {
      return fixed ?? points?.[points.length - 1]?.rate ?? null;
    }
    if (points && points.length > 0) {
      let lo = 0;
      let hi = points.length - 1;
      let matchIdx = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        if (points[mid]!.epochMs <= epochMs) {
          matchIdx = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (matchIdx >= 0) return points[matchIdx]!.rate;
      if (fixed !== null) return fixed;
      return points[0]!.rate;
    }
    return fixed;
  };

  const convert: FxRates['convert'] = (amount, from, to, epochMs) => {
    if (from === to || amount === 0n) return amount;
    const rateFrom = rateToBase(from, epochMs);
    const rateTo = rateToBase(to, epochMs);
    if (rateFrom === null || rateTo === null) return null;
    return divRound(amount * rateFrom, rateTo);
  };

  return {
    base,
    manual,
    derived,
    online,
    rateToBase,
    convert,
    canConvert: (from, to) =>
      from === to || (rateToBase(from, null) !== null && rateToBase(to, null) !== null),
  };
}
