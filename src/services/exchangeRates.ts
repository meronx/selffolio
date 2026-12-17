import type { PClient } from '../types/portfolioModel';
import { foreignCurrencies, RATE_SCALE, type RatePoint } from '../utils/fx';

const MS_PER_DAY = 86_400_000;
const SESSION_MAX_AGE_MS = 60 * 60 * 1000;
const CURRENCY_CODE = /^[A-Z]{3}$/;

type Series = [number, number][];

interface LoadedSeries {
  points: Series;
  updated: string;
  loadedAt: number;
}

const sessionCache = new Map<string, LoadedSeries | null>();

const ratesUrl = (code: string) => `${import.meta.env.BASE_URL}rates/${code}.json`;

const MAX_SERIES_POINTS = 25_000;

function toScaledRate(scaled: number): bigint | null {
  if (!Number.isFinite(scaled) || scaled <= 0 || scaled > Number.MAX_SAFE_INTEGER) {
    return null;
  }
  const rounded = BigInt(Math.round(scaled));
  return rounded > 0n ? rounded : null;
}

async function fetchSeries(code: string): Promise<LoadedSeries | null> {
  const response = await fetch(ratesUrl(code), {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object') return null;
  const { points, updated } = body as { points?: unknown; updated?: unknown };
  if (!Array.isArray(points) || typeof updated !== 'string') return null;

  const clean: Series = [];
  for (const entry of points as unknown[]) {
    if (clean.length >= MAX_SERIES_POINTS) break;
    if (!Array.isArray(entry)) continue;
    const [day, rate] = entry as unknown[];
    if (
      typeof day === 'number' &&
      typeof rate === 'number' &&
      Number.isInteger(day) &&
      day >= -50_000 &&
      day <= 100_000 &&
      Number.isFinite(rate) &&
      rate > 0
    ) {
      clean.push([day, rate]);
    }
  }
  return clean.length > 0 ? { points: clean, updated, loadedAt: Date.now() } : null;
}

async function loadSeries(code: string): Promise<LoadedSeries | null> {
  const cached = sessionCache.get(code);
  if (cached !== undefined && (cached === null || Date.now() - cached.loadedAt < SESSION_MAX_AGE_MS)) {
    return cached;
  }
  const loaded = await fetchSeries(code);
  sessionCache.set(code, loaded);
  return loaded;
}

function toRatePoints(series: Series, baseSeries: Map<number, number> | null): RatePoint[] {
  const points: RatePoint[] = [];
  const scale = Number(RATE_SCALE);
  for (const [day, perEur] of series) {
    const basePerEur = baseSeries === null ? 1 : baseSeries.get(day);
    if (basePerEur === undefined) continue;
    const rate = toScaledRate((scale * basePerEur) / perEur);
    if (rate !== null) points.push({ epochMs: day * MS_PER_DAY, rate });
  }
  return points;
}

function eurPoints(baseSeries: Map<number, number>): RatePoint[] {
  const scale = Number(RATE_SCALE);
  const points: RatePoint[] = [];
  const entries = [...baseSeries.entries()].sort((a, b) => a[0] - b[0]);
  for (const [day, basePerEur] of entries) {
    const rate = toScaledRate(scale * basePerEur);
    if (rate !== null) points.push({ epochMs: day * MS_PER_DAY, rate });
  }
  return points;
}

export interface OnlineRateResult {
  rates: Map<string, RatePoint[]>;
  unsupported: string[];
  updated: string | null;
}

export async function loadEcbRates(client: PClient): Promise<OnlineRateResult> {
  const base = client.baseCurrency || 'EUR';
  const result: OnlineRateResult = { rates: new Map(), unsupported: [], updated: null };
  const currencies = foreignCurrencies(client).filter((code) => CURRENCY_CODE.test(code));
  if (currencies.length === 0) return result;

  const codes = new Set(currencies.filter((code) => code !== 'EUR'));
  if (base !== 'EUR') codes.add(base);
  const loaded = new Map(
    await Promise.all(
      [...codes].map(async (code) => [code, await loadSeries(code)] as const),
    ),
  );

  const baseSeries =
    base === 'EUR' ? null : new Map<number, number>(loaded.get(base)?.points ?? []);
  if (base !== 'EUR' && baseSeries!.size === 0) {
    result.unsupported.push(...currencies);
    return result;
  }

  for (const currency of currencies) {
    const points =
      currency === 'EUR'
        ? baseSeries
          ? eurPoints(baseSeries)
          : []
        : toRatePoints(loaded.get(currency)?.points ?? [], baseSeries);
    if (points.length === 0) result.unsupported.push(currency);
    else result.rates.set(currency, points);
  }
  for (const entry of loaded.values()) {
    if (entry && (result.updated === null || entry.updated > result.updated)) {
      result.updated = entry.updated;
    }
  }
  return result;
}
