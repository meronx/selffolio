import {
  PTransactionType,
  PTransactionUnitType,
  type PSecurity,
  type PTransaction,
} from '../../types/portfolioModel';
import type { ChartEvent, EventKind, PricePoint } from '../../components/detail/chartTypes';
import { SHARE_FACTOR } from '../../utils/units';

const MS_PER_DAY = 86_400_000;

const KIND_BY_TYPE = new Map<PTransactionType, EventKind>([
  [PTransactionType.PURCHASE, 'buy'],
  [PTransactionType.SALE, 'sell'],
  [PTransactionType.DIVIDEND, 'dividend'],
  [PTransactionType.INBOUND_DELIVERY, 'delivery'],
  [PTransactionType.OUTBOUND_DELIVERY, 'delivery'],
]);

export function buildPriceSeries(security: PSecurity): PricePoint[] {
  const byDay = new Map<bigint, bigint>();
  for (const price of security.prices) byDay.set(price.date, price.close);
  if (security.latest && !byDay.has(security.latest.date)) {
    byDay.set(security.latest.date, security.latest.close);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([day, close]) => ({ x: Number(day) * MS_PER_DAY, close }));
}

function unitSum(tx: PTransaction): bigint {
  let sum = 0n;
  for (const unit of tx.units) {
    if (
      unit.type === PTransactionUnitType.FEE ||
      unit.type === PTransactionUnitType.TAX
    ) {
      sum += unit.amount;
    }
  }
  return sum;
}

function executionPrice(tx: PTransaction): bigint | null {
  if (tx.shares === null || tx.shares <= 0n) return null;
  let gross: bigint;
  switch (tx.type) {
    case PTransactionType.PURCHASE:
      gross = tx.amount - unitSum(tx);
      break;
    case PTransactionType.SALE:
      gross = tx.amount + unitSum(tx);
      break;
    case PTransactionType.INBOUND_DELIVERY:
    case PTransactionType.OUTBOUND_DELIVERY:
      gross = tx.amount;
      break;
    default:
      return null;
  }
  if (gross <= 0n) return null;
  return (gross * (SHARE_FACTOR * SHARE_FACTOR) / 100n) / tx.shares;
}

export function collectSecurityEvents(
  transactions: readonly PTransaction[],
  securityUuid: string,
): ChartEvent[] {
  const events: ChartEvent[] = [];
  for (const tx of transactions) {
    if (tx.security !== securityUuid || !tx.date) continue;
    const kind = KIND_BY_TYPE.get(tx.type);
    if (!kind) continue;
    const day = Math.floor(Number(tx.date.seconds) / 86_400);
    events.push({
      uuid: tx.uuid,
      x: day * MS_PER_DAY,
      kind,
      type: tx.type,
      sharesNano: tx.shares,
      amountHecto: tx.amount,
      currency: tx.currencyCode,
      priceQuote: executionPrice(tx),
    });
  }
  return events.sort((a, b) => a.x - b.x);
}
