import {
  PTransactionType,
  PTransactionUnitType,
  type PClient,
  type PTransaction,
} from '../types/portfolioModel';
import {
  PositionLedger,
  computeDividendEvents,
  convertAtTx,
  securityIndex,
  sortedPositionTransactions,
  txEpochMs,
  txSeconds,
  type AnalyticsOptions,
  type ValuePoint,
} from './analytics';

export interface CostFlow {
  epochMs: number;
  deltaHecto: bigint;
}

export function computeCostFlows(
  client: PClient,
  options: AnalyticsOptions,
): CostFlow[] {
  const ledger = new PositionLedger(
    securityIndex(client),
    options.portfolioUuids,
    options,
  );
  const flows: CostFlow[] = [];
  for (const tx of sortedPositionTransactions(client)) {
    const before = ledger.positions.get(tx.security!)?.costHecto ?? 0n;
    ledger.apply(tx);
    const pos = ledger.positions.get(tx.security!);
    if (!pos || !pos.costReliable) continue;
    const delta = pos.costHecto - before;
    if (delta !== 0n) flows.push({ epochMs: txEpochMs(tx), deltaHecto: delta });
  }
  return flows;
}

export interface IrrCashFlow {
  epochMs: number;
  amount: number;
}

const MS_PER_YEAR = 365.25 * 86_400_000;

export function annualizedIrr(flows: readonly IrrCashFlow[]): number | null {
  if (flows.length < 2) return null;
  let hasOut = false;
  let hasIn = false;
  let t0 = Infinity;
  let t1 = -Infinity;
  for (let i = 0; i < flows.length; i += 1) {
    const f = flows[i]!;
    if (f.amount < 0) hasOut = true;
    else if (f.amount > 0) hasIn = true;
    if (f.epochMs < t0) t0 = f.epochMs;
    if (f.epochMs > t1) t1 = f.epochMs;
  }
  if (!hasOut || !hasIn || t1 - t0 < 86_400_000) return null;

  const n = flows.length;
  const amounts = new Float64Array(n);
  const years = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    amounts[i] = flows[i]!.amount;
    years[i] = (flows[i]!.epochMs - t0) / MS_PER_YEAR;
  }

  const evalNpv = (rate: number): [number, number] => {
    const base = 1 + rate;
    if (base <= 0) return [NaN, NaN];
    let val = 0;
    let deriv = 0;
    for (let i = 0; i < n; i += 1) {
      const y = years[i]!;
      const factor = amounts[i]! * base ** -y;
      val += factor;
      deriv -= (y * factor) / base;
    }
    return [val, deriv];
  };

  let lo = -0.999;
  let hi = 1;
  let fLo = evalNpv(lo)[0];
  let [fHi] = evalNpv(hi);
  for (let i = 0; i < 20 && fLo * fHi > 0; i += 1) {
    hi *= 2;
    fHi = evalNpv(hi)[0];
  }
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;

  let guess = hi > 0.05 && lo < 0.05 ? 0.05 : (lo + hi) * 0.5;
  for (let i = 0; i < 60; i += 1) {
    const [val, deriv] = evalNpv(guess);
    if (!Number.isFinite(val)) return null;
    if (Math.abs(val) < 1e-9 || hi - lo < 1e-7) return guess;
    if (fLo * val < 0) {
      hi = guess;
      fHi = val;
    } else {
      lo = guess;
      fLo = val;
    }
    const next = deriv !== 0 ? guess - val / deriv : NaN;
    guess = Number.isFinite(next) && next > lo && next < hi ? next : (lo + hi) * 0.5;
  }
  return (lo + hi) * 0.5;
}

export function computeDividendIrr(
  costFlows: readonly CostFlow[],
  dividends: readonly { epochMs: number; amountHecto: bigint }[],
  startMs: number | null,
  endMs: number,
): number | null {
  let costAtStart = 0n;
  let costAtEnd = 0n;
  for (const flow of costFlows) {
    if (flow.epochMs <= endMs) costAtEnd += flow.deltaHecto;
    if (startMs !== null && flow.epochMs <= startMs) costAtStart += flow.deltaHecto;
  }

  const cashFlows: IrrCashFlow[] = [];
  const inRange = (epochMs: number) =>
    (startMs === null || epochMs > startMs) && epochMs <= endMs;

  if (startMs !== null && costAtStart > 0n) {
    cashFlows.push({ epochMs: startMs, amount: -Number(costAtStart) / 100 });
  }
  for (const flow of costFlows) {
    if (inRange(flow.epochMs)) {
      cashFlows.push({ epochMs: flow.epochMs, amount: -Number(flow.deltaHecto) / 100 });
    }
  }
  for (const dividend of dividends) {
    if (inRange(dividend.epochMs)) {
      cashFlows.push({ epochMs: dividend.epochMs, amount: Number(dividend.amountHecto) / 100 });
    }
  }
  if (costAtEnd > 0n) cashFlows.push({ epochMs: endMs, amount: Number(costAtEnd) / 100 });

  return annualizedIrr(cashFlows);
}

export interface ExternalFlow {
  epochMs: number;
  amountHecto: bigint;
}

type PerformanceEventKind = 'realized' | 'fees' | 'taxes' | 'interest';

interface PerformanceEvent {
  epochMs: number;
  kind: PerformanceEventKind;
  amountHecto: bigint;
}

interface PerformancePoint {
  epochMs: number;
  valueHecto: bigint;
  index: number;
  periodReturn: number;
}

export interface PerformanceModel {
  points: PerformancePoint[];
  flows: ExternalFlow[];
  events: PerformanceEvent[];
  dividends: { epochMs: number; amountHecto: bigint }[];
}

export function computeExternalFlows(
  client: PClient,
  options: AnalyticsOptions,
  cashAccountUuids: ReadonlySet<string>,
): ExternalFlow[] {
  const filter = options.portfolioUuids;
  const inFilter = (uuid: string | null) =>
    uuid !== null && (filter === null || filter.has(uuid));
  const flows: ExternalFlow[] = [];
  const add = (tx: PTransaction, sign: 1n | -1n) => {
    const amount = convertAtTx(options, tx.amount, tx.currencyCode, tx);
    if (amount !== null && amount !== 0n) {
      flows.push({ epochMs: txEpochMs(tx), amountHecto: sign * amount });
    }
  };

  for (const tx of client.transactions) {
    if (txSeconds(tx) === 0n) continue;
    switch (tx.type) {
      case PTransactionType.DEPOSIT:
        if (tx.account !== null && cashAccountUuids.has(tx.account)) add(tx, 1n);
        break;
      case PTransactionType.REMOVAL:
        if (tx.account !== null && cashAccountUuids.has(tx.account)) add(tx, -1n);
        break;
      case PTransactionType.INBOUND_DELIVERY:
        if (inFilter(tx.portfolio)) add(tx, 1n);
        break;
      case PTransactionType.OUTBOUND_DELIVERY:
        if (inFilter(tx.portfolio)) add(tx, -1n);
        break;
      case PTransactionType.CASH_TRANSFER: {
        const from = tx.account !== null && cashAccountUuids.has(tx.account);
        const to = tx.otherAccount !== null && cashAccountUuids.has(tx.otherAccount);
        if (from && !to) add(tx, -1n);
        else if (!from && to) add(tx, 1n);
        break;
      }
      case PTransactionType.SECURITY_TRANSFER: {
        if (filter === null) break;
        const from = inFilter(tx.portfolio);
        const to = inFilter(tx.otherPortfolio);
        if (from && !to) add(tx, -1n);
        else if (!from && to) add(tx, 1n);
        break;
      }
      default:
        break;
    }
  }
  return flows.sort((a, b) => a.epochMs - b.epochMs);
}

function computePerformanceEvents(
  client: PClient,
  options: AnalyticsOptions,
  cashAccountUuids: ReadonlySet<string>,
): PerformanceEvent[] {
  const filter = options.portfolioUuids;
  const events: PerformanceEvent[] = [];
  const inScope = (tx: PTransaction) =>
    filter === null ||
    (tx.portfolio !== null && filter.has(tx.portfolio)) ||
    (tx.account !== null && cashAccountUuids.has(tx.account));
  const push = (tx: PTransaction, kind: PerformanceEventKind, amount: bigint | null) => {
    if (amount !== null && amount !== 0n) {
      events.push({ epochMs: txEpochMs(tx), kind, amountHecto: amount });
    }
  };

  for (const tx of client.transactions) {
    if (txSeconds(tx) === 0n || !inScope(tx)) continue;
    const amount = () => convertAtTx(options, tx.amount, tx.currencyCode, tx);
    switch (tx.type) {
      case PTransactionType.FEE:
        push(tx, 'fees', amount());
        break;
      case PTransactionType.FEE_REFUND: {
        const value = amount();
        push(tx, 'fees', value === null ? null : -value);
        break;
      }
      case PTransactionType.TAX:
        push(tx, 'taxes', amount());
        break;
      case PTransactionType.TAX_REFUND: {
        const value = amount();
        push(tx, 'taxes', value === null ? null : -value);
        break;
      }
      case PTransactionType.INTEREST:
        push(tx, 'interest', amount());
        break;
      case PTransactionType.INTEREST_CHARGE: {
        const value = amount();
        push(tx, 'interest', value === null ? null : -value);
        break;
      }
      default:
        break;
    }
    for (const unit of tx.units) {
      if (unit.type === PTransactionUnitType.FEE) {
        push(tx, 'fees', convertAtTx(options, unit.amount, unit.currencyCode, tx));
      } else if (unit.type === PTransactionUnitType.TAX) {
        push(tx, 'taxes', convertAtTx(options, unit.amount, unit.currencyCode, tx));
      }
    }
  }

  const ledger = new PositionLedger(securityIndex(client), filter, options);
  for (const tx of sortedPositionTransactions(client)) {
    if (tx.type !== PTransactionType.SALE) {
      ledger.apply(tx);
      continue;
    }
    const pos = ledger.positions.get(tx.security!);
    const sharesBefore = pos?.sharesNano ?? 0n;
    const costBefore = pos?.costHecto ?? 0n;
    ledger.apply(tx);
    const after = ledger.positions.get(tx.security!);
    if (!after || after.sharesNano === sharesBefore || !after.costReliable) continue;
    const proceeds = convertAtTx(options, tx.amount, tx.currencyCode, tx);
    if (proceeds === null) continue;
    push(tx, 'realized', proceeds - (costBefore - after.costHecto));
  }

  return events.sort((a, b) => a.epochMs - b.epochMs);
}

export function buildPerformanceModel(
  client: PClient,
  options: AnalyticsOptions,
  cashAccountUuids: ReadonlySet<string>,
  series: readonly ValuePoint[],
): PerformanceModel {
  const flows = computeExternalFlows(client, options, cashAccountUuids);
  const events = computePerformanceEvents(client, options, cashAccountUuids);
  const dividends = computeDividendEvents(client, options);
  const points: PerformancePoint[] = [];

  if (series.length > 0) {
    const first = new Date(series[0]!.epochMs);
    points.push({
      epochMs: Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1),
      valueHecto: 0n,
      index: 1,
      periodReturn: 0,
    });
    let cursor = 0;
    for (const point of series) {
      const previous = points[points.length - 1]!;
      const span = point.epochMs - previous.epochMs;
      let flowSum = 0;
      let weighted = 0;
      while (cursor < flows.length && flows[cursor]!.epochMs <= point.epochMs) {
        const flow = flows[cursor]!;
        cursor += 1;
        if (flow.epochMs <= previous.epochMs) continue;
        const amount = Number(flow.amountHecto);
        flowSum += amount;
        weighted += (amount * (point.epochMs - flow.epochMs)) / span;
      }
      const denominator = Number(previous.valueHecto) + weighted;
      const periodReturn =
        denominator > 0
          ? (Number(point.valueHecto) - Number(previous.valueHecto) - flowSum) / denominator
          : 0;
      points.push({
        epochMs: point.epochMs,
        valueHecto: point.valueHecto,
        index: previous.index * (1 + periodReturn),
        periodReturn,
      });
    }
  }
  return { points, flows, events, dividends };
}

export interface PerformanceMetrics {
  startValueHecto: bigint;
  endValueHecto: bigint;
  netFlowsHecto: bigint;
  absoluteHecto: bigint;
  ttwror: number | null;
  ttwrorAnnual: number | null;
  irr: number | null;
  volatility: number | null;
  maxDrawdown: { depth: number; peakMs: number; troughMs: number } | null;
  realizedHecto: bigint;
  dividendsHecto: bigint;
  dividendCount: number;
  interestHecto: bigint;
  feesHecto: bigint;
  taxesHecto: bigint;
}

const DAY_MS = 86_400_000;

function upperBoundIndex(items: readonly { epochMs: number }[], targetMs: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid]!.epochMs <= targetMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function performanceForRange(
  model: PerformanceModel,
  startMs: number | null,
  endMs: number,
): PerformanceMetrics | null {
  const { points } = model;
  if (points.length < 2) return null;

  const startIdx = startMs === null ? 0 : Math.max(0, upperBoundIndex(points, startMs) - 1);
  const endIdx = Math.max(0, upperBoundIndex(points, endMs) - 1);
  const startPoint = points[startIdx]!;
  const endPoint = points[endIdx]!;
  if (endPoint.epochMs <= startPoint.epochMs) return null;

  const rangeStartMs = startPoint.epochMs;
  const rangeEndMs = endPoint.epochMs;

  const flowStart = upperBoundIndex(model.flows, rangeStartMs);
  const flowEnd = upperBoundIndex(model.flows, rangeEndMs);
  let netFlows = 0n;
  const irrFlows: IrrCashFlow[] = [];
  if (startPoint.valueHecto > 0n) {
    irrFlows.push({ epochMs: rangeStartMs, amount: -Number(startPoint.valueHecto) / 100 });
  }
  for (let i = flowStart; i < flowEnd; i += 1) {
    const flow = model.flows[i]!;
    netFlows += flow.amountHecto;
    irrFlows.push({ epochMs: flow.epochMs, amount: -Number(flow.amountHecto) / 100 });
  }
  if (endPoint.valueHecto > 0n) {
    irrFlows.push({ epochMs: rangeEndMs, amount: Number(endPoint.valueHecto) / 100 });
  }

  const absolute = endPoint.valueHecto - startPoint.valueHecto - netFlows;
  const total = endPoint.index / startPoint.index - 1;
  const days = (rangeEndMs - rangeStartMs) / DAY_MS;
  const annual =
    days > 0 && 1 + total > 0 ? (1 + total) ** (365.25 / days) - 1 : null;

  const windowCount = endIdx - startIdx;
  let meanReturn = 0;
  let drawdown: PerformanceMetrics['maxDrawdown'] = null;
  let peak = startPoint;
  for (let i = startIdx + 1; i <= endIdx; i += 1) {
    const p = points[i]!;
    meanReturn += p.periodReturn;
    if (p.index > peak.index) peak = p;
    const depth = p.index / peak.index - 1;
    if (depth < (drawdown?.depth ?? 0)) {
      drawdown = { depth, peakMs: peak.epochMs, troughMs: p.epochMs };
    }
  }

  let volatility: number | null = null;
  if (windowCount >= 3) {
    meanReturn /= windowCount;
    let sumSq = 0;
    for (let i = startIdx + 1; i <= endIdx; i += 1) {
      const diff = points[i]!.periodReturn - meanReturn;
      sumSq += diff * diff;
    }
    volatility = Math.sqrt(sumSq / (windowCount - 1)) * Math.sqrt(12);
  }

  const divStart = upperBoundIndex(model.dividends, rangeStartMs);
  const divEnd = upperBoundIndex(model.dividends, rangeEndMs);
  let dividendsHecto = 0n;
  for (let i = divStart; i < divEnd; i += 1) {
    dividendsHecto += model.dividends[i]!.amountHecto;
  }

  const evtStart = upperBoundIndex(model.events, rangeStartMs);
  const evtEnd = upperBoundIndex(model.events, rangeEndMs);
  let realizedHecto = 0n;
  let interestHecto = 0n;
  let feesHecto = 0n;
  let taxesHecto = 0n;
  for (let i = evtStart; i < evtEnd; i += 1) {
    const e = model.events[i]!;
    if (e.kind === 'realized') realizedHecto += e.amountHecto;
    else if (e.kind === 'interest') interestHecto += e.amountHecto;
    else if (e.kind === 'fees') feesHecto += e.amountHecto;
    else taxesHecto += e.amountHecto;
  }

  return {
    startValueHecto: startPoint.valueHecto,
    endValueHecto: endPoint.valueHecto,
    netFlowsHecto: netFlows,
    absoluteHecto: absolute,
    ttwror: total,
    ttwrorAnnual: annual,
    irr: annualizedIrr(irrFlows),
    volatility,
    maxDrawdown: drawdown,
    realizedHecto,
    dividendsHecto,
    dividendCount: divEnd - divStart,
    interestHecto,
    feesHecto,
    taxesHecto,
  };
}
