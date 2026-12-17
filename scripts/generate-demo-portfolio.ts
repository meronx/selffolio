import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { BinaryWriter, WireType } from '@bufbuild/protobuf/wire';
import { zipSync } from 'fflate';
import { decodePClient, encodePClient } from '../src/proto/clientCodec';
import { generatePlanTransactions } from '../src/utils/investmentPlans';
import type { FxRates } from '../src/utils/fx';
import {
  PInvestmentPlanType,
  PTransactionType as T,
  PTransactionUnitType as U,
  type PAccount,
  type PClient,
  type PInvestmentPlan,
  type PPortfolio,
  type PSecurity,
  type PTimestamp,
  type PTransaction,
  type PTransactionUnit,
} from '../src/types/portfolioModel';

const OUTPUT = resolve(process.cwd(), 'public/demo/demo.portfolio');
const CACHE_DIR = process.env.YAHOO_CACHE_DIR ?? null;

const MS_PER_DAY = 86_400_000;
const isoToDay = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY);
};
const dayToIso = (day: number): string =>
  new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
const dayParts = (day: number) => {
  const d = new Date(day * MS_PER_DAY);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
};
const dayOf = (y: number, m: number, d: number): number =>
  Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY);
const isWeekend = (day: number): boolean => {
  const dow = new Date(day * MS_PER_DAY).getUTCDay();
  return dow === 0 || dow === 6;
};
const nextWeekday = (day: number): number => {
  let d = day;
  while (isWeekend(d)) d += 1;
  return d;
};
const lastDayOfMonth = (y: number, m: number): number => dayOf(y, m + 1, 0);

const SHARE = 100_000_000n;
const hecto = (value: number): bigint => BigInt(Math.round(value * 100));
const nano = (value: number): bigint => BigInt(Math.round(value * 1e8));
const quote = (value: number): bigint => BigInt(Math.round(value * 1e8));
const valueHecto = (sharesNano: bigint, quoteUnits: bigint): bigint => {
  const divisor = (SHARE * SHARE) / 100n;
  return (sharesNano * quoteUnits + divisor / 2n) / divisor;
};
const ceilTo = (value: bigint, step: bigint): bigint =>
  ((value + step - 1n) / step) * step;

const timestamp = (day: number): PTimestamp => ({
  seconds: BigInt(day) * 86_400n,
  nanos: 0,
  unknownFields: [],
});

function uuidFor(label: string): string {
  const h = createHash('sha1').update(`depot-editor-demo:${label}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const PERIOD_START = Math.floor(Date.UTC(2016, 11, 1) / 1000);

interface YahooSeries {
  currency: string;
  days: number[];
  close: number[];
  high: number[];
  low: number[];
  volume: number[];
  dividends: { day: number; amount: number }[];
}

async function fetchYahoo(symbol: string): Promise<YahooSeries> {
  const cacheFile = CACHE_DIR ? resolve(CACHE_DIR, `${symbol}.json`) : null;
  let text: string;
  if (cacheFile && existsSync(cacheFile)) {
    text = readFileSync(cacheFile, 'utf8');
  } else {
    const end = Math.floor(Date.now() / 1000) + 86_400;
    const url =
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
      `?period1=${PERIOD_START}&period2=${end}&interval=1d&events=div%7Csplit`;
    const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!response.ok) throw new Error(`Yahoo ${symbol}: HTTP ${response.status}`);
    text = await response.text();
    if (cacheFile) {
      mkdirSync(dirname(cacheFile), { recursive: true });
      writeFileSync(cacheFile, text);
    }
  }

  const json = JSON.parse(text);
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error(`Yahoo ${symbol}: keine Daten`);
  const offset: number = result.meta.gmtoffset ?? 0;
  const quoteData = result.indicators.quote[0];
  const timestamps: number[] = result.timestamp;

  const byDay = new Map<number, [number, number, number, number]>();
  timestamps.forEach((ts, i) => {
    const close = quoteData.close[i];
    if (close === null || close === undefined) return;
    byDay.set(Math.floor((ts + offset) / 86_400), [
      close,
      quoteData.high[i] ?? close,
      quoteData.low[i] ?? close,
      quoteData.volume[i] ?? 0,
    ]);
  });
  const days = [...byDay.keys()].sort((a, b) => a - b);

  const dividends = Object.values<{ amount: number; date: number }>(
    result.events?.dividends ?? {},
  )
    .map((d) => ({ day: Math.floor((d.date + offset) / 86_400), amount: d.amount }))
    .sort((a, b) => a.day - b.day);

  return {
    currency: result.meta.currency,
    days,
    close: days.map((d) => byDay.get(d)![0]),
    high: days.map((d) => byDay.get(d)![1]),
    low: days.map((d) => byDay.get(d)![2]),
    volume: days.map((d) => byDay.get(d)![3]),
    dividends,
  };
}

type SecKey =
  | 'ASML'
  | 'EUNL'
  | 'SXR8'
  | 'GOLD'
  | 'BTC'
  | 'AAPL'
  | 'MSFT'
  | 'GOOGL'
  | 'AMZN'
  | 'META'
  | 'NVDA'
  | 'TSLA'
  | 'NFLX';

interface SecSpec {
  key: SecKey;
  yahoo: string;
  name: string;
  isin: string | null;
  wkn: string | null;
  note: string;
  dividendTaxRate: number;
}

const SPECS: SecSpec[] = [
  { key: 'ASML', yahoo: 'ASML.AS', name: 'ASML Holding N.V.', isin: 'NL0010273215', wkn: 'A1J5RX', note: 'Stock, Euronext Amsterdam', dividendTaxRate: 0.15 },
  { key: 'EUNL', yahoo: 'EUNL.DE', name: 'iShares Core MSCI World UCITS ETF USD (Acc)', isin: 'IE00B4L5Y983', wkn: 'A0RPWH', note: 'Accumulating ETF, Xetra', dividendTaxRate: 0 },
  { key: 'SXR8', yahoo: 'SXR8.DE', name: 'iShares Core S&P 500 UCITS ETF USD (Acc)', isin: 'IE00B5BMR087', wkn: 'A0YEDG', note: 'Accumulating ETF, Xetra', dividendTaxRate: 0 },
  { key: 'GOLD', yahoo: 'SGLD.MI', name: 'Invesco Physical Gold A', isin: 'IE00B579F325', wkn: null, note: 'Physically backed gold ETC, Borsa Italiana', dividendTaxRate: 0 },
  { key: 'BTC', yahoo: 'BTC-EUR', name: 'Bitcoin', isin: null, wkn: null, note: 'Cryptocurrency, price in EUR', dividendTaxRate: 0 },
  { key: 'AAPL', yahoo: 'AAPL', name: 'Apple Inc.', isin: 'US0378331005', wkn: '865985', note: 'Big Tech, NASDAQ. Prices are split-adjusted.', dividendTaxRate: 0.15 },
  { key: 'MSFT', yahoo: 'MSFT', name: 'Microsoft Corp.', isin: 'US5949181045', wkn: '870747', note: 'Big Tech, NASDAQ', dividendTaxRate: 0.15 },
  { key: 'GOOGL', yahoo: 'GOOGL', name: 'Alphabet Inc. Class A', isin: 'US02079K3059', wkn: 'A14Y6F', note: 'Big Tech, NASDAQ. Prices are split-adjusted.', dividendTaxRate: 0.15 },
  { key: 'AMZN', yahoo: 'AMZN', name: 'Amazon.com Inc.', isin: 'US0231351067', wkn: '906866', note: 'Big Tech, NASDAQ. Prices are split-adjusted.', dividendTaxRate: 0.15 },
  { key: 'META', yahoo: 'META', name: 'Meta Platforms Inc.', isin: 'US30303M1027', wkn: 'A1JWVX', note: 'Big Tech, NASDAQ', dividendTaxRate: 0.15 },
  { key: 'NVDA', yahoo: 'NVDA', name: 'NVIDIA Corp.', isin: 'US67066G1040', wkn: '918422', note: 'Big Tech, NASDAQ. Prices are split-adjusted.', dividendTaxRate: 0.15 },
  { key: 'TSLA', yahoo: 'TSLA', name: 'Tesla Inc.', isin: 'US88160R1014', wkn: 'A1CX3T', note: 'Big Tech, NASDAQ. Prices are split-adjusted.', dividendTaxRate: 0.15 },
  { key: 'NFLX', yahoo: 'NFLX', name: 'Netflix Inc.', isin: 'US64110L1061', wkn: '552484', note: 'Watchlist only. Prices are split-adjusted.', dividendTaxRate: 0.15 },
];

interface Sec {
  spec: SecSpec;
  uuid: string;
  series: YahooSeries;
}

function priceOnOrAfter(sec: Sec, day: number): { day: number; close: number } {
  const { days, close } = sec.series;
  let lo = 0;
  let hi = days.length - 1;
  if (day > days[hi]!) throw new Error(`${sec.spec.key}: kein Kurs ab ${dayToIso(day)}`);
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (days[mid]! >= day) hi = mid;
    else lo = mid + 1;
  }
  return { day: days[lo]!, close: close[lo]! };
}

const GIRO = uuidFor('account:giro');
const ACC_MAIN = uuidFor('account:verrechnung-hauptdepot');
const ACC_PLAN = uuidFor('account:verrechnung-sparplan');
const ACC_USD = uuidFor('account:verrechnung-usd');
const PF_MAIN = uuidFor('portfolio:hauptdepot');
const PF_PLAN = uuidFor('portfolio:sparplan');
const PF_USD = uuidFor('portfolio:us-depot');

const ACCOUNTS: { uuid: string; name: string; currency: string; note: string }[] = [
  { uuid: GIRO, name: 'Checking account', currency: 'EUR', note: 'Salary, living expenses and transfers to the accounts' },
  { uuid: ACC_MAIN, name: 'Account - Main portfolio', currency: 'EUR', note: '' },
  { uuid: ACC_PLAN, name: 'Account - Savings plan', currency: 'EUR', note: '' },
  { uuid: ACC_USD, name: 'Account - US portfolio', currency: 'USD', note: '' },
];

const PORTFOLIOS: { uuid: string; name: string; ref: string; note: string }[] = [
  { uuid: PF_MAIN, name: 'Main portfolio', ref: ACC_MAIN, note: 'Individual stocks, gold and Bitcoin' },
  { uuid: PF_PLAN, name: 'Savings plan', ref: ACC_PLAN, note: 'Monthly ETF savings plan' },
  { uuid: PF_USD, name: 'US portfolio', ref: ACC_USD, note: 'US stocks in US dollars' },
];

const ACCOUNT_CURRENCY = new Map(ACCOUNTS.map((a) => [a.uuid, a.currency]));
const PORTFOLIO_REF = new Map(PORTFOLIOS.map((p) => [p.uuid, p.ref]));

type Order =
  | { kind: 'buy'; sec: SecKey; pf: string; day: number; shares?: number; amount?: bigint; fee: bigint; note: string }
  | { kind: 'sell'; sec: SecKey; pf: string; day: number; shares: number | 'all'; fee: bigint; note: string }
  | { kind: 'inbound'; sec: SecKey; pf: string; day: number; shares: number; note: string }
  | { kind: 'outbound'; sec: SecKey; pf: string; day: number; shares: number; note: string }
  | { kind: 'transfer'; sec: SecKey; from: string; to: string; day: number; shares: number; note: string };

const orders: Order[] = [];
const iso = isoToDay;

const fee1 = hecto(1);
const noFee = 0n;

orders.push(
  { kind: 'buy', sec: 'ASML', pf: PF_MAIN, day: iso('2016-12-15'), shares: 10, fee: fee1, note: 'Initial purchase' },
  { kind: 'buy', sec: 'BTC', pf: PF_MAIN, day: iso('2017-06-12'), shares: 0.4, fee: hecto(4.9), note: 'Crypto allocation' },
  { kind: 'buy', sec: 'GOLD', pf: PF_MAIN, day: iso('2018-02-12'), shares: 15, fee: fee1, note: 'Gold as a hedge' },
  { kind: 'buy', sec: 'ASML', pf: PF_MAIN, day: iso('2018-10-01'), shares: 4, fee: fee1, note: 'Add to position' },
  { kind: 'inbound', sec: 'ASML', pf: PF_MAIN, day: iso('2019-03-18'), shares: 10, note: 'Transfer in from previous broker' },
  { kind: 'sell', sec: 'ASML', pf: PF_MAIN, day: iso('2019-05-06'), shares: 5, fee: fee1, note: 'Partial sale' },
  { kind: 'buy', sec: 'ASML', pf: PF_MAIN, day: iso('2020-03-16'), shares: 5, fee: fee1, note: 'Bought the dip (March 2020)' },
  { kind: 'buy', sec: 'BTC', pf: PF_MAIN, day: iso('2020-03-16'), shares: 0.2, fee: hecto(4.9), note: 'Add to position' },
  { kind: 'sell', sec: 'GOLD', pf: PF_MAIN, day: iso('2020-12-14'), shares: 5, fee: fee1, note: 'Taking profits' },
  { kind: 'sell', sec: 'BTC', pf: PF_MAIN, day: iso('2021-04-12'), shares: 0.3, fee: hecto(4.9), note: 'Taking profits' },
  { kind: 'buy', sec: 'GOLD', pf: PF_MAIN, day: iso('2022-03-07'), shares: 8, fee: fee1, note: 'Top-up' },
  { kind: 'buy', sec: 'ASML', pf: PF_MAIN, day: iso('2022-06-13'), shares: 3, fee: fee1, note: 'Add to position' },
  { kind: 'sell', sec: 'ASML', pf: PF_MAIN, day: iso('2023-01-16'), shares: 8, fee: fee1, note: 'Partial sale' },
  { kind: 'outbound', sec: 'ASML', pf: PF_MAIN, day: iso('2024-02-05'), shares: 3, note: 'Gift to family member' },
  { kind: 'buy', sec: 'BTC', pf: PF_MAIN, day: iso('2024-11-18'), shares: 0.05, fee: hecto(4.9), note: 'Add to position' },
  { kind: 'buy', sec: 'ASML', pf: PF_MAIN, day: iso('2026-03-09'), shares: 2, fee: fee1, note: 'Add to position' },
);

orders.push({
  kind: 'transfer',
  sec: 'EUNL',
  from: PF_PLAN,
  to: PF_MAIN,
  day: iso('2023-06-01'),
  shares: 40,
  note: 'Moved to main portfolio',
});
orders.push({
  kind: 'sell',
  sec: 'SXR8',
  pf: PF_PLAN,
  day: iso('2023-12-04'),
  shares: 25,
  fee: noFee,
  note: 'Partial sale to rebalance',
});

orders.push(
  { kind: 'buy', sec: 'AAPL', pf: PF_USD, day: iso('2017-01-17'), shares: 100, fee: hecto(2), note: 'Initial purchase' },
  { kind: 'buy', sec: 'MSFT', pf: PF_USD, day: iso('2017-01-17'), shares: 50, fee: hecto(2), note: 'Initial purchase' },
  { kind: 'buy', sec: 'AMZN', pf: PF_USD, day: iso('2017-01-17'), shares: 100, fee: hecto(2), note: 'Initial purchase' },
  { kind: 'buy', sec: 'GOOGL', pf: PF_USD, day: iso('2017-01-17'), shares: 80, fee: hecto(2), note: 'Initial purchase' },
  { kind: 'buy', sec: 'NVDA', pf: PF_USD, day: iso('2017-01-17'), shares: 150, fee: hecto(2), note: 'Initial purchase' },
  { kind: 'buy', sec: 'META', pf: PF_USD, day: iso('2018-04-09'), shares: 40, fee: hecto(2), note: 'Add to portfolio' },
  { kind: 'buy', sec: 'AAPL', pf: PF_USD, day: iso('2019-02-11'), shares: 40, fee: hecto(2), note: 'Add to position' },
  { kind: 'buy', sec: 'TSLA', pf: PF_USD, day: iso('2019-06-10'), shares: 100, fee: hecto(2), note: 'Early EV bet' },
  { kind: 'buy', sec: 'MSFT', pf: PF_USD, day: iso('2020-04-06'), shares: 20, fee: hecto(2), note: 'Add to position' },
  { kind: 'buy', sec: 'AMZN', pf: PF_USD, day: iso('2020-04-06'), shares: 40, fee: hecto(2), note: 'Add to position' },
  { kind: 'buy', sec: 'NVDA', pf: PF_USD, day: iso('2020-04-06'), shares: 150, fee: hecto(2), note: 'Add to position' },
  { kind: 'sell', sec: 'AAPL', pf: PF_USD, day: iso('2021-08-16'), shares: 60, fee: hecto(2), note: 'Partial sale' },
  { kind: 'sell', sec: 'TSLA', pf: PF_USD, day: iso('2021-08-16'), shares: 60, fee: hecto(2), note: 'Taking profits' },
  { kind: 'buy', sec: 'GOOGL', pf: PF_USD, day: iso('2021-08-16'), shares: 40, fee: hecto(2), note: 'Add to position' },
  { kind: 'buy', sec: 'MSFT', pf: PF_USD, day: iso('2022-11-14'), shares: 20, fee: hecto(2), note: 'Add to position' },
  { kind: 'buy', sec: 'META', pf: PF_USD, day: iso('2022-11-14'), shares: 30, fee: hecto(2), note: 'Bought the dip' },
  { kind: 'sell', sec: 'TSLA', pf: PF_USD, day: iso('2023-02-13'), shares: 'all', fee: hecto(2), note: 'Position closed' },
  { kind: 'sell', sec: 'AMZN', pf: PF_USD, day: iso('2023-03-13'), shares: 50, fee: hecto(2), note: 'Partial sale' },
  { kind: 'sell', sec: 'MSFT', pf: PF_USD, day: iso('2024-03-11'), shares: 20, fee: hecto(2), note: 'Partial sale' },
  { kind: 'sell', sec: 'NVDA', pf: PF_USD, day: iso('2024-03-11'), shares: 100, fee: hecto(2), note: 'Taking profits' },
  { kind: 'sell', sec: 'GOOGL', pf: PF_USD, day: iso('2024-06-10'), shares: 30, fee: hecto(2), note: 'Partial sale' },
  { kind: 'buy', sec: 'AAPL', pf: PF_USD, day: iso('2025-01-13'), shares: 25, fee: hecto(2), note: 'Add to position' },
  { kind: 'sell', sec: 'META', pf: PF_USD, day: iso('2025-02-10'), shares: 25, fee: hecto(2), note: 'Partial sale' },
);

async function main(): Promise<void> {
  const secs = new Map<SecKey, Sec>();
  for (const spec of SPECS) {
    process.stdout.write(`Yahoo ${spec.yahoo} … `);
    const series = await fetchYahoo(spec.yahoo);
    console.log(
      `${series.days.length} Kurse (${dayToIso(series.days[0]!)} bis ${dayToIso(series.days.at(-1)!)}), ${series.dividends.length} Dividenden`,
    );
    secs.set(spec.key, { spec, uuid: uuidFor(`security:${spec.key}`), series });
  }
  const sec = (key: SecKey): Sec => secs.get(key)!;

  const lastDay = Math.min(
    ...SPECS.filter((s) => s.key !== 'BTC').map((s) => sec(s.key).series.days.at(-1)!),
  );
  const firstDay = iso('2016-12-12');

  const planRate = (year: number): number =>
    ({ 2017: 200, 2018: 250, 2019: 300, 2020: 300, 2021: 400, 2022: 400, 2023: 500, 2024: 500, 2025: 600, 2026: 600 })[year] ?? 600;
  const plan: { day: number; amount: bigint }[] = [];
  for (let y = 2017; y <= 2026; y += 1) {
    for (let m = 1; m <= 12; m += 1) {
      const buyDay = nextWeekday(dayOf(y, m, 2));
      if (buyDay > lastDay) continue;
      const total = hecto(planRate(y));
      const eunl = (total * 60n) / 100n;
      const fee = y <= 2018 ? hecto(1.5) : noFee;
      plan.push({ day: dayOf(y, m, 1), amount: total });
      orders.push(
        { kind: 'buy', sec: 'EUNL', pf: PF_PLAN, day: buyDay, amount: eunl, fee, note: 'Savings plan' },
        { kind: 'buy', sec: 'SXR8', pf: PF_PLAN, day: buyDay, amount: total - eunl, fee, note: 'Savings plan' },
      );
    }
  }

  const resolved = orders.map((order, index) => {
    const price = priceOnOrAfter(sec(order.sec), order.day);
    return { order, index, day: price.day, close: price.close };
  });
  resolved.sort((a, b) => a.day - b.day || a.index - b.index);

  const transactions: PTransaction[] = [];
  let seq = 0;
  const newTx = (partial: Partial<PTransaction> & { type: T; day: number; currency: string; amount: bigint }): PTransaction => {
    const { day, currency, ...rest } = partial;
    seq += 1;
    return {
      uuid: uuidFor(`tx:${seq}`),
      type: T.DEPOSIT,
      account: null,
      portfolio: null,
      otherAccount: null,
      otherPortfolio: null,
      otherUuid: null,
      otherUpdatedAt: null,
      date: timestamp(day),
      currencyCode: currency,
      amount: 0n,
      shares: null,
      note: null,
      security: null,
      units: [],
      updatedAt: timestamp(day),
      source: 'demo',
      exDate: null,
      unknownFields: [],
      ...rest,
    };
  };
  const unit = (type: U, amount: bigint, currency: string): PTransactionUnit => ({
    type,
    amount,
    currencyCode: currency,
    fxAmount: null,
    fxCurrencyCode: null,
    fxRateToBase: null,
    unknownFields: [],
  });
  const unitsFor = (fee: bigint, tax: bigint, currency: string): PTransactionUnit[] => {
    const list: PTransactionUnit[] = [];
    if (fee > 0n) list.push(unit(U.FEE, fee, currency));
    if (tax > 0n) list.push(unit(U.TAX, tax, currency));
    return list;
  };

  const positions = new Map<string, { shares: bigint; cost: bigint }>();
  const position = (pf: string, key: SecKey) => {
    const id = `${pf}|${key}`;
    let pos = positions.get(id);
    if (!pos) {
      pos = { shares: 0n, cost: 0n };
      positions.set(id, pos);
    }
    return pos;
  };
  const shareDeltas: { day: number; key: SecKey; pf: string; delta: bigint }[] = [];

  for (const { order, day, close } of resolved) {
    const s = sec(order.sec);
    const currency = s.series.currency;
    const q = quote(close);

    if (order.kind === 'buy') {
      let sharesNano: bigint;
      let gross: bigint;
      if (order.amount !== undefined) {
        gross = order.amount - order.fee;
        sharesNano = (gross * ((SHARE * SHARE) / 100n)) / q;
      } else {
        sharesNano = nano(order.shares!);
        gross = valueHecto(sharesNano, q);
      }
      const amount = gross + order.fee;
      const pos = position(order.pf, order.sec);
      pos.shares += sharesNano;
      pos.cost += amount;
      shareDeltas.push({ day, key: order.sec, pf: order.pf, delta: sharesNano });
      transactions.push(
        newTx({
          type: T.PURCHASE, day, currency, amount, shares: sharesNano,
          account: PORTFOLIO_REF.get(order.pf)!, portfolio: order.pf, security: s.uuid,
          note: order.note, units: unitsFor(order.fee, 0n, currency),
        }),
      );
    } else if (order.kind === 'sell') {
      const pos = position(order.pf, order.sec);
      const sharesNano = order.shares === 'all' ? pos.shares : nano(order.shares);
      if (sharesNano <= 0n || sharesNano > pos.shares) {
        throw new Error(`Verkauf ${order.sec} ${dayToIso(day)}: Bestand ${pos.shares} reicht nicht für ${sharesNano}`);
      }
      const gross = valueHecto(sharesNano, q);
      const costPart = (pos.cost * sharesNano) / pos.shares;
      const gain = gross - order.fee - costPart;
      const tax = gain > 0n ? (gain * 25_000n) / 100_000n : 0n;
      pos.shares -= sharesNano;
      pos.cost -= costPart;
      shareDeltas.push({ day, key: order.sec, pf: order.pf, delta: -sharesNano });
      transactions.push(
        newTx({
          type: T.SALE, day, currency, amount: gross - order.fee - tax, shares: sharesNano,
          account: PORTFOLIO_REF.get(order.pf)!, portfolio: order.pf, security: s.uuid,
          note: order.note, units: unitsFor(order.fee, tax, currency),
        }),
      );
    } else if (order.kind === 'inbound') {
      const sharesNano = nano(order.shares);
      const amount = valueHecto(sharesNano, q);
      const pos = position(order.pf, order.sec);
      pos.shares += sharesNano;
      pos.cost += amount;
      shareDeltas.push({ day, key: order.sec, pf: order.pf, delta: sharesNano });
      transactions.push(
        newTx({ type: T.INBOUND_DELIVERY, day, currency, amount, shares: sharesNano, portfolio: order.pf, security: s.uuid, note: order.note }),
      );
    } else if (order.kind === 'outbound') {
      const pos = position(order.pf, order.sec);
      const sharesNano = nano(order.shares);
      if (sharesNano > pos.shares) throw new Error(`Auslieferung ${order.sec}: Bestand reicht nicht`);
      const costPart = (pos.cost * sharesNano) / pos.shares;
      pos.shares -= sharesNano;
      pos.cost -= costPart;
      shareDeltas.push({ day, key: order.sec, pf: order.pf, delta: -sharesNano });
      transactions.push(
        newTx({ type: T.OUTBOUND_DELIVERY, day, currency, amount: valueHecto(sharesNano, q), shares: sharesNano, portfolio: order.pf, security: s.uuid, note: order.note }),
      );
    } else {
      const from = position(order.from, order.sec);
      const to = position(order.to, order.sec);
      const sharesNano = nano(order.shares);
      if (sharesNano > from.shares) throw new Error(`Umbuchung ${order.sec}: Bestand reicht nicht`);
      const costPart = (from.cost * sharesNano) / from.shares;
      from.shares -= sharesNano;
      from.cost -= costPart;
      to.shares += sharesNano;
      to.cost += costPart;
      shareDeltas.push({ day, key: order.sec, pf: order.from, delta: -sharesNano });
      shareDeltas.push({ day, key: order.sec, pf: order.to, delta: sharesNano });
      transactions.push(
        newTx({
          type: T.SECURITY_TRANSFER, day, currency, amount: valueHecto(sharesNano, q), shares: sharesNano,
          portfolio: order.from, otherPortfolio: order.to, security: s.uuid, note: order.note,
        }),
      );
    }
  }

  for (const spec of SPECS) {
    const s = sec(spec.key);
    for (const div of s.series.dividends) {
      if (div.day < firstDay) continue;
      const payDay = nextWeekday(div.day + 2);
      if (payDay > lastDay) continue;
      const heldByPortfolio = new Map<string, bigint>();
      for (const delta of shareDeltas) {
        if (delta.key !== spec.key || delta.day >= div.day) continue;
        heldByPortfolio.set(delta.pf, (heldByPortfolio.get(delta.pf) ?? 0n) + delta.delta);
      }
      for (const [pf, held] of heldByPortfolio) {
        if (held <= 0n) continue;
        const currency = s.series.currency;
        const gross = valueHecto(held, quote(div.amount));
        if (gross <= 0n) continue;
        const tax = (gross * BigInt(Math.round(spec.dividendTaxRate * 100_000))) / 100_000n;
        transactions.push(
          newTx({
            type: T.DIVIDEND, day: payDay, currency, amount: gross - tax, shares: held,
            account: PORTFOLIO_REF.get(pf)!, portfolio: pf, security: s.uuid,
            note: `Dividend ${spec.name}`, units: unitsFor(0n, tax, currency),
            exDate: timestamp(div.day),
          }),
        );
      }
    }
  }

  for (const entry of plan) {
    const { y, m } = dayParts(entry.day);
    const salary = hecto(Math.round((2600 * 1.035 ** (y - 2017)) / 10) * 10);
    const living = salary - entry.amount - hecto(100);
    const salaryDay = dayOf(y, m, 28);
    const livingDay = dayOf(y, m, 3);
    if (salaryDay <= lastDay) {
      transactions.push(newTx({ type: T.DEPOSIT, day: salaryDay, currency: 'EUR', amount: salary, account: GIRO, note: 'Salary' }));
    }
    transactions.push(
      newTx({
        type: T.CASH_TRANSFER, day: entry.day, currency: 'EUR', amount: entry.amount,
        account: GIRO, otherAccount: ACC_PLAN, note: 'Savings plan contribution',
      }),
    );
    if (livingDay <= lastDay) {
      transactions.push(newTx({ type: T.REMOVAL, day: livingDay, currency: 'EUR', amount: living, account: GIRO, note: 'Living expenses and rent' }));
    }
  }

  const extra = (type: T, date: string, account: string, amount: number, note: string, currency = 'EUR') =>
    transactions.push(newTx({ type, day: iso(date), currency, amount: hecto(amount), account, note }));

  for (let y = 2018; y <= 2026; y += 1) {
    extra(T.FEE, `${y}-01-15`, ACC_MAIN, 15, 'Custody fee');
  }
  extra(T.FEE_REFUND, '2020-02-10', ACC_MAIN, 15, 'Custody fee refund (promotion)');
  extra(T.FEE_REFUND, '2023-06-05', ACC_MAIN, 7.5, 'Account fee refund');
  extra(T.TAX, '2024-01-03', ACC_PLAN, 28.4, 'Tax on accumulated ETF income 2023');
  extra(T.TAX, '2025-01-03', ACC_PLAN, 61.95, 'Tax on accumulated ETF income 2024');
  extra(T.TAX, '2026-01-05', ACC_PLAN, 84.1, 'Tax on accumulated ETF income 2025');
  extra(T.TAX_REFUND, '2021-03-22', ACC_MAIN, 126.43, 'Tax refund after loss offset');
  extra(T.TAX_REFUND, '2025-03-14', ACC_MAIN, 57.9, 'Tax refund after loss offset');
  extra(T.REMOVAL, '2021-05-17', ACC_MAIN, 2000, 'Profit withdrawal');
  transactions.push(
    newTx({
      type: T.CASH_TRANSFER, day: iso('2022-01-17'), currency: 'EUR', amount: hecto(1000),
      account: ACC_MAIN, otherAccount: GIRO, note: 'Transfer back',
    }),
  );

  const goldSec = sec('GOLD');
  const goldPlan: PInvestmentPlan = {
    name: 'Gold quarterly',
    note: 'Quarterly gold purchase',
    security: goldSec.uuid,
    portfolio: PF_MAIN,
    account: ACC_MAIN,
    attributes: [],
    autoGenerate: false,
    date: BigInt(iso('2025-12-01')),
    interval: 3,
    amount: hecto(300),
    fees: hecto(1),
    taxes: 0n,
    transactions: [],
    type: PInvestmentPlanType.PURCHASE_OR_DELIVERY,
    unknownFields: [],
  };
  const goldClient = {
    securities: [
      {
        uuid: goldSec.uuid,
        currencyCode: goldSec.series.currency,
        prices: goldSec.series.days.map((day, i) => ({
          date: BigInt(day),
          close: quote(goldSec.series.close[i]!),
        })),
      },
    ],
    accounts: ACCOUNTS.map((a) => ({ uuid: a.uuid, currencyCode: a.currency })),
    portfolios: PORTFOLIOS.map((p) => ({ uuid: p.uuid, referenceAccount: p.ref })),
    transactions: [],
    baseCurrency: 'EUR',
  } as unknown as PClient;
  const generated = generatePlanTransactions(
    goldClient,
    goldPlan,
    iso('2026-09-30'),
    { convert: () => null } as unknown as FxRates,
  );
  if (generated.error) throw new Error(`Gold-Sparplan: ${generated.error.kind}`);
  for (const t of generated.transactions) {
    t.uuid = uuidFor(`tx:gold-plan:${goldPlan.transactions.length}`);
    t.note = `Savings plan ${goldPlan.name}`;
    goldPlan.transactions.push(t.uuid);
    transactions.push(t);
  }
  console.log(`Gold-Sparplan: ${generated.transactions.length} Buchungen erzeugt`);

  const planSale = transactions.find(
    (t) => t.type === T.SALE && t.portfolio === PF_PLAN,
  );
  if (planSale) {
    const saleDay = Number(planSale.date!.seconds / 86_400n);
    transactions.push(
      newTx({
        type: T.CASH_TRANSFER,
        day: nextWeekday(saleDay + 2),
        currency: 'EUR',
        amount: (planSale.amount / hecto(100)) * hecto(100),
        account: ACC_PLAN,
        otherAccount: ACC_MAIN,
        note: 'Proceeds moved to main portfolio',
      }),
    );
  }

  const cashDeltas = (t: PTransaction): [string, bigint][] => {
    switch (t.type) {
      case T.DEPOSIT: case T.SALE: case T.DIVIDEND: case T.INTEREST: case T.TAX_REFUND: case T.FEE_REFUND:
        return t.account ? [[t.account, t.amount]] : [];
      case T.REMOVAL: case T.PURCHASE: case T.INTEREST_CHARGE: case T.TAX: case T.FEE:
        return t.account ? [[t.account, -t.amount]] : [];
      case T.CASH_TRANSFER:
        return [[t.account!, -t.amount], [t.otherAccount!, t.amount]];
      default:
        return [];
    }
  };
  const bySecond = (a: PTransaction, b: PTransaction) =>
    a.date!.seconds < b.date!.seconds ? -1 : a.date!.seconds > b.date!.seconds ? 1 : 0;
  const rank = (t: PTransaction) => (cashDeltas(t).some(([, d]) => d > 0n) ? 0 : 1);
  const chronological = (list: PTransaction[]) =>
    [...list].sort((a, b) => bySecond(a, b) || rank(a) - rank(b));

  const funded: PTransaction[] = [];
  const balances = new Map<string, bigint>();
  for (const t of chronological(transactions)) {
    const day = Number(t.date!.seconds / 86_400n);
    for (const [account, delta] of cashDeltas(t)) {
      if (account === GIRO || delta >= 0n) continue;
      const balance = balances.get(account) ?? 0n;
      if (balance + delta >= 0n) continue;
      const currency = ACCOUNT_CURRENCY.get(account)!;
      const shortfall = -(balance + delta);
      const amount = ceilTo(shortfall, currency === 'EUR' ? hecto(100) : hecto(500));
      const funding =
        currency === 'EUR'
          ? newTx({ type: T.CASH_TRANSFER, day, currency, amount, account: GIRO, otherAccount: account, note: 'Top-up transfer' })
          : newTx({ type: T.DEPOSIT, day, currency, amount, account, note: 'Deposit' });
      funded.push(funding);
      for (const [a, d] of cashDeltas(funding)) balances.set(a, (balances.get(a) ?? 0n) + d);
    }
    funded.push(t);
    for (const [a, d] of cashDeltas(t)) balances.set(a, (balances.get(a) ?? 0n) + d);
  }

  let running = 0n;
  let lowest = 0n;
  for (const t of chronological(funded)) {
    for (const [account, delta] of cashDeltas(t)) {
      if (account !== GIRO) continue;
      running += delta;
      if (running < lowest) lowest = running;
    }
  }
  const opening = ceilTo(-lowest + hecto(2000), hecto(1000));
  funded.push(
    newTx({ type: T.DEPOSIT, day: firstDay, currency: 'EUR', amount: opening, account: GIRO, note: 'Opening balance' }),
  );

  const girokontoBalanceOn = (day: number): bigint => {
    let sum = 0n;
    for (const t of funded) {
      if (Number(t.date!.seconds / 86_400n) > day) continue;
      for (const [account, delta] of cashDeltas(t)) if (account === GIRO) sum += delta;
    }
    return sum;
  };
  const interestRate = (y: number): number => ({ 2023: 0.015, 2024: 0.02, 2025: 0.012, 2026: 0.01 })[y] ?? 0;
  for (let y = 2020; y <= 2026; y += 1) {
    for (const m of [3, 6, 9, 12]) {
      const day = lastDayOfMonth(y, m);
      if (day > lastDay) continue;
      const balance = girokontoBalanceOn(day);
      const rate = interestRate(y);
      if (rate > 0 && balance > 0n) {
        const amount = (balance * BigInt(Math.round(rate * 10_000))) / 40_000n;
        funded.push(newTx({ type: T.INTEREST, day, currency: 'EUR', amount, account: GIRO, note: 'Savings interest' }));
      }
      const negative = (y === 2020 && m >= 9) || y === 2021 || (y === 2022 && m <= 6);
      if (negative && balance > hecto(5000)) {
        const amount = ((balance - hecto(5000)) * 5n) / 4000n;
        funded.push(newTx({ type: T.INTEREST_CHARGE, day, currency: 'EUR', amount, account: GIRO, note: 'Negative interest charge' }));
      }
    }
  }

  const finalTransactions = chronological(funded);

  const securities: PSecurity[] = SPECS.map((spec) => {
    const s = sec(spec.key);
    const lastIndex = s.series.days.length - 1;
    return {
      uuid: s.uuid,
      onlineId: null,
      name: spec.name,
      currencyCode: s.series.currency,
      targetCurrencyCode: null,
      note: spec.note,
      isin: spec.isin,
      tickerSymbol: spec.yahoo,
      wkn: spec.wkn,
      calendar: null,
      feed: 'YAHOO',
      feedURL: null,
      prices: s.series.days.map((day, i) => ({
        date: BigInt(day),
        close: quote(s.series.close[i]!),
        unknownFields: [],
      })),
      latest: {
        date: BigInt(s.series.days[lastIndex]!),
        close: quote(s.series.close[lastIndex]!),
        high: quote(s.series.high[lastIndex]!),
        low: quote(s.series.low[lastIndex]!),
        volume: BigInt(Math.round(s.series.volume[lastIndex]!)),
        unknownFields: [],
      },
      latestFeed: null,
      latestFeedURL: null,
      attributes: [],
      events: [],
      properties: [],
      isRetired: false,
      updatedAt: timestamp(lastDay),
      unknownFields: [],
    };
  });

  const accounts: PAccount[] = ACCOUNTS.map((a) => ({
    uuid: a.uuid,
    name: a.name,
    currencyCode: a.currency,
    note: a.note || null,
    isRetired: false,
    attributes: [],
    updatedAt: timestamp(lastDay),
    unknownFields: [],
  }));

  const portfolios: PPortfolio[] = PORTFOLIOS.map((p) => ({
    uuid: p.uuid,
    name: p.name,
    note: p.note,
    isRetired: false,
    referenceAccount: p.ref,
    attributes: [],
    updatedAt: timestamp(lastDay),
    unknownFields: [],
  }));

  const client: PClient = {
    version: 70,
    securities,
    accounts,
    portfolios,
    transactions: finalTransactions,
    plans: buildPlans(finalTransactions, goldPlan, sec),
    watchlists: [{ name: 'Watchlist', securities: [sec('NFLX').uuid], unknownFields: [] }],
    properties: {},
    extensions: [],
    baseCurrency: 'EUR',
    unknownFields: [taxonomyField(secs)],
  };

  const protobuf = encodePClient(client);
  const header = new TextEncoder().encode('PPPBV1');
  const dataPortfolio = new Uint8Array(header.byteLength + protobuf.byteLength);
  dataPortfolio.set(header, 0);
  dataPortfolio.set(protobuf, header.byteLength);
  const archive = zipSync({ 'data.portfolio': dataPortfolio }, { level: 9 });

  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, archive);

  const decoded = decodePClient(protobuf);
  if (
    decoded.transactions.length !== client.transactions.length ||
    decoded.securities.length !== client.securities.length
  ) {
    throw new Error('Rundreise Kodierung/Dekodierung stimmt nicht überein');
  }

  const perType = new Map<string, number>();
  for (const t of finalTransactions) perType.set(T[t.type]!, (perType.get(T[t.type]!) ?? 0) + 1);
  console.log(`\n${OUTPUT}: ${archive.byteLength} Bytes, ${finalTransactions.length} Buchungen`);
  console.log('Buchungen je Typ:', Object.fromEntries(perType));
  const missing = Object.values(T).filter((v): v is T => typeof v === 'number' && !perType.has(T[v]!));
  if (missing.length > 0) throw new Error(`Buchungstypen ohne Buchung: ${missing.map((v) => T[v]).join(', ')}`);

  const finalBalances = new Map<string, bigint>();
  for (const t of finalTransactions) {
    for (const [a, d] of cashDeltas(t)) finalBalances.set(a, (finalBalances.get(a) ?? 0n) + d);
  }
  for (const a of ACCOUNTS) {
    console.log(`Kontostand ${a.name}: ${Number(finalBalances.get(a.uuid) ?? 0n) / 100} ${a.currency}`);
  }
  for (const [id, pos] of positions) {
    if (pos.shares !== 0n) console.log(`Bestand ${id}: ${Number(pos.shares) / 1e8}`);
  }
  console.log(`Startguthaben Girokonto: ${Number(opening) / 100} EUR`);
  console.log(`Letzter Kurstag: ${dayToIso(lastDay)}, erste Buchung: ${dayToIso(Number(finalTransactions[0]!.date!.seconds / 86_400n))}`);
}

function buildPlans(
  transactions: readonly PTransaction[],
  goldPlan: PInvestmentPlan,
  sec: (key: SecKey) => Sec,
): PInvestmentPlan[] {
  const uuids = (predicate: (t: PTransaction) => boolean) =>
    transactions.filter(predicate).map((t) => t.uuid);
  const base = {
    note: null,
    attributes: [],
    fees: 0n,
    taxes: 0n,
    unknownFields: [],
  };
  const etfPlan = (key: SecKey, name: string, amount: bigint): PInvestmentPlan => ({
    ...base,
    name,
    security: sec(key).uuid,
    portfolio: PF_PLAN,
    account: ACC_PLAN,
    autoGenerate: true,
    date: BigInt(iso('2017-01-02')),
    interval: 1,
    amount,
    transactions: uuids(
      (t) =>
        t.type === T.PURCHASE &&
        t.portfolio === PF_PLAN &&
        t.security === sec(key).uuid &&
        t.note === 'Savings plan',
    ),
    type: PInvestmentPlanType.PURCHASE_OR_DELIVERY,
  });
  const salaries = transactions
    .filter((t) => t.account === GIRO && t.note === 'Salary')
    .sort((a, b) => Number(b.date!.seconds - a.date!.seconds));
  return [
    etfPlan('EUNL', 'MSCI World savings plan', hecto(360)),
    etfPlan('SXR8', 'S&P 500 savings plan', hecto(240)),
    {
      ...base,
      name: 'Salary',
      security: null,
      portfolio: null,
      account: GIRO,
      autoGenerate: false,
      date: BigInt(iso('2017-01-28')),
      interval: 1,
      amount: salaries[0]!.amount,
      transactions: uuids((t) => t.account === GIRO && t.note === 'Salary'),
      type: PInvestmentPlanType.DEPOSIT,
    },
    goldPlan,
  ];
}

function taxonomyField(secs: Map<SecKey, Sec>) {
  const classification = (
    id: string,
    parent: string | null,
    name: string,
    color: string,
    rank: number,
    assigned: SecKey[],
  ): Uint8Array => {
    const w = new BinaryWriter();
    w.tag(1, WireType.LengthDelimited).string(id);
    if (parent) w.tag(2, WireType.LengthDelimited).string(parent);
    w.tag(3, WireType.LengthDelimited).string(name);
    w.tag(5, WireType.LengthDelimited).string(color);
    w.tag(7, WireType.Varint).int32(rank);
    for (const key of assigned) {
      const a = new BinaryWriter();
      a.tag(1, WireType.LengthDelimited).string(secs.get(key)!.uuid);
      a.tag(2, WireType.Varint).int32(10_000);
      w.tag(9, WireType.LengthDelimited).bytes(a.finish());
    }
    return w.finish();
  };

  const tax = new BinaryWriter();
  tax.tag(1, WireType.LengthDelimited).string('asset-classes');
  tax.tag(2, WireType.LengthDelimited).string('Asset classes');
  const parts = [
    classification('ac-root', null, 'Asset classes', '#999999', 0, []),
    classification('ac-equity', 'ac-root', 'Equities', '#4e79a7', 1, ['ASML', 'EUNL', 'SXR8', 'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'NVDA', 'TSLA', 'NFLX']),
    classification('ac-commodity', 'ac-root', 'Commodities', '#edc948', 2, ['GOLD']),
    classification('ac-crypto', 'ac-root', 'Crypto', '#f28e2b', 3, ['BTC']),
  ];
  for (const bytes of parts) tax.tag(5, WireType.LengthDelimited).bytes(bytes);

  const data = new BinaryWriter().bytes(tax.finish()).finish();
  return { no: 8, wireType: WireType.LengthDelimited, data };
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
