import {
  PTransactionType,
  PTransactionUnitType,
  type PClient,
  type PSecurity,
  type PTransaction,
} from '../types/portfolioModel';
import {
  computeMarketValueHecto,
  computeSecurityHoldings,
  processTransactionCashFlow,
  resolveLatestSecurityPrice,
  type SecurityHolding,
} from './holdings';
import { REPORTING_CURRENCY_KEY, type FxRates } from './fx';

export interface AnalyticsOptions {
  currency: string;
  fx: FxRates;
  portfolioUuids: ReadonlySet<string> | null;
  nowMs: number;
}

const SECONDS_PER_DAY = 86_400n;
const MAX_DATE_EPOCH_MS = 8_640_000_000_000_000;
const MAX_VALUE_SERIES_YEARS = 200;

export function txSeconds(tx: PTransaction): bigint {
  return tx.date?.seconds ?? 0n;
}

export function txEpochMs(tx: PTransaction): number {
  return Number(txSeconds(tx)) * 1000;
}

export function convertAtTx(
  options: Pick<AnalyticsOptions, 'currency' | 'fx'>,
  amount: bigint,
  currency: string,
  tx: PTransaction,
): bigint | null {
  return options.fx.convert(amount, currency, options.currency, txEpochMs(tx));
}

export function holdingValueIn(
  row: SecurityHolding,
  options: Pick<AnalyticsOptions, 'currency' | 'fx'>,
): bigint | null {
  if (row.marketValueHecto === null) return null;
  return options.fx.convert(
    row.marketValueHecto,
    row.latestPriceCurrency,
    options.currency,
    null,
  );
}

function securityCurrency(client: PClient, security: PSecurity): string {
  return security.currencyCode || client.baseCurrency || 'EUR';
}

interface Position {
  sharesNano: bigint;
  costHecto: bigint;
  costReliable: boolean;
}

export class PositionLedger {
  readonly positions = new Map<string, Position>();

  constructor(
    private readonly securities: Map<string, PSecurity>,
    private readonly portfolioUuids: ReadonlySet<string> | null,
    private readonly options: Pick<AnalyticsOptions, 'currency' | 'fx'>,
  ) {}

  private position(uuid: string): Position {
    let pos = this.positions.get(uuid);
    if (!pos) {
      pos = { sharesNano: 0n, costHecto: 0n, costReliable: true };
      this.positions.set(uuid, pos);
    }
    return pos;
  }

  apply(tx: PTransaction): void {
    if (!tx.security || tx.shares === null) return;
    const security = this.securities.get(tx.security);
    if (!security) return;

    const filter = this.portfolioUuids;
    const matchesPrimary =
      filter === null || (tx.portfolio !== null && filter.has(tx.portfolio));
    const matchesOther =
      filter !== null &&
      tx.otherPortfolio !== null &&
      filter.has(tx.otherPortfolio);
    const shares = tx.shares;

    switch (tx.type) {
      case PTransactionType.PURCHASE:
      case PTransactionType.INBOUND_DELIVERY: {
        if (!matchesPrimary) return;
        const pos = this.position(tx.security);
        pos.sharesNano += shares;
        const cost = convertAtTx(this.options, tx.amount, tx.currencyCode, tx);
        if (cost === null) pos.costReliable = false;
        else pos.costHecto += cost;
        return;
      }
      case PTransactionType.SALE:
      case PTransactionType.OUTBOUND_DELIVERY: {
        if (!matchesPrimary) return;
        const pos = this.position(tx.security);
        if (pos.sharesNano > 0n) {
          const sold = shares < pos.sharesNano ? shares : pos.sharesNano;
          pos.costHecto -= (pos.costHecto * sold) / pos.sharesNano;
        }
        pos.sharesNano -= shares;
        if (pos.sharesNano <= 0n) pos.costHecto = 0n;
        return;
      }
      case PTransactionType.SECURITY_TRANSFER: {
        if (filter === null) return;
        if (matchesPrimary && matchesOther) return;
        if (matchesPrimary) {
          const pos = this.position(tx.security);
          pos.sharesNano -= shares;
          pos.costReliable = false;
        }
        if (matchesOther) {
          const pos = this.position(tx.security);
          pos.sharesNano += shares;
          pos.costReliable = false;
        }
        return;
      }
      default:
        return;
    }
  }
}

export function sortedPositionTransactions(
  client: PClient,
  securityUuid?: string,
): PTransaction[] {
  return client.transactions
    .filter(
      (tx) =>
        tx.security !== null &&
        tx.shares !== null &&
        (securityUuid === undefined || tx.security === securityUuid),
    )
    .sort((a, b) => {
      const sa = txSeconds(a);
      const sb = txSeconds(b);
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    });
}

export function securityIndex(client: PClient): Map<string, PSecurity> {
  return new Map(client.securities.map((sec) => [sec.uuid, sec]));
}

export interface PositionBasis {
  costHecto: bigint;
  reliable: boolean;
}

export function computePositionBasis(
  client: PClient,
  options: AnalyticsOptions,
  securityUuid?: string,
): Map<string, PositionBasis> {
  const ledger = new PositionLedger(
    securityIndex(client),
    options.portfolioUuids,
    options,
  );
  for (const tx of sortedPositionTransactions(client, securityUuid)) ledger.apply(tx);

  const result = new Map<string, PositionBasis>();
  for (const [uuid, pos] of ledger.positions) {
    result.set(uuid, { costHecto: pos.costHecto, reliable: pos.costReliable });
  }
  return result;
}

export function availableCurrencies(client: PClient): string[] {
  const base = client.baseCurrency || 'EUR';
  const totals = new Map<string, bigint>();
  for (const row of computeSecurityHoldings(client, null)) {
    if (row.sharesNano === 0n) continue;
    const cur = row.latestPriceCurrency;
    totals.set(cur, (totals.get(cur) ?? 0n) + (row.marketValueHecto ?? 0n));
  }
  for (const tx of client.transactions) {
    if (tx.type === PTransactionType.DIVIDEND && !totals.has(tx.currencyCode)) {
      totals.set(tx.currencyCode, 0n);
    }
  }
  for (const acc of client.accounts) {
    if (!acc.isRetired && !totals.has(acc.currencyCode)) totals.set(acc.currencyCode, 0n);
  }
  const others = [...totals.entries()]
    .filter(([cur]) => cur !== base)
    .sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0))
    .map(([cur]) => cur);
  return [base, ...others];
}

export function defaultCurrency(client: PClient, currencies: string[]): string {
  const base = client.baseCurrency || 'EUR';
  const chosen = client.properties[REPORTING_CURRENCY_KEY];
  if (chosen && currencies.includes(chosen)) return chosen;
  return currencies.includes(base) ? base : (currencies[0] ?? base);
}

function dividendTransactions(
  client: PClient,
  options: AnalyticsOptions,
): PTransaction[] {
  const filter = options.portfolioUuids;
  const heldInFilter = new Set<string>();
  if (filter !== null) {
    for (const row of computeSecurityHoldings(client, filter)) {
      if (row.sharesNano !== 0n) heldInFilter.add(row.security.uuid);
    }
  }
  return client.transactions.filter((tx) => {
    if (tx.type !== PTransactionType.DIVIDEND) return false;
    if (filter === null) return true;
    if (tx.portfolio !== null && filter.has(tx.portfolio)) return true;
    return tx.portfolio === null && tx.security !== null && heldInFilter.has(tx.security);
  });
}

export interface DividendEvent {
  epochMs: number;
  amountHecto: bigint;
  securityUuid: string | null;
}

export function computeDividendEvents(
  client: PClient,
  options: AnalyticsOptions,
): DividendEvent[] {
  return dividendTransactions(client, options).flatMap((tx) => {
    const amountHecto = convertAtTx(options, tx.amount, tx.currencyCode, tx);
    return amountHecto === null
      ? []
      : [{ epochMs: txEpochMs(tx), amountHecto, securityUuid: tx.security }];
  });
}

export interface DividendBucket {
  key: string;
  year: number;
  month: number | null;
  amountHecto: bigint;
}

export interface IncomeStats {
  yearly: DividendBucket[];
  monthly: DividendBucket[];
  ttmHecto: bigint;
  ttmCount: number;
}

export function summarizeIncome(
  events: readonly { epochMs: number; amountHecto: bigint }[],
  nowMs: number,
): IncomeStats {
  const cutoff = new Date(nowMs);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  const cutoffMs = cutoff.getTime();

  const byYear = new Map<number, bigint>();
  const byMonth = new Map<string, bigint>();
  let ttm = 0n;
  let ttmCount = 0;

  for (const event of events) {
    if (!Number.isFinite(event.epochMs) || Math.abs(event.epochMs) > MAX_DATE_EPOCH_MS) {
      continue;
    }
    const date = new Date(event.epochMs);
    const year = date.getUTCFullYear();
    byYear.set(year, (byYear.get(year) ?? 0n) + event.amountHecto);
    const monthKey = `${year}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    byMonth.set(monthKey, (byMonth.get(monthKey) ?? 0n) + event.amountHecto);

    if (event.epochMs >= cutoffMs && event.epochMs <= nowMs) {
      ttm += event.amountHecto;
      ttmCount += 1;
    }
  }

  const yearly = [...byYear.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, amountHecto]) => ({
      key: String(year),
      year,
      month: null,
      amountHecto,
    }));

  const now = new Date(nowMs);
  const monthly: DividendBucket[] = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth();
    const key = `${year}-${String(month + 1).padStart(2, '0')}`;
    monthly.push({ key, year, month, amountHecto: byMonth.get(key) ?? 0n });
  }

  return { yearly, monthly, ttmHecto: ttm, ttmCount };
}

export function computeDividendStats(
  client: PClient,
  options: AnalyticsOptions,
): IncomeStats {
  return summarizeIncome(computeDividendEvents(client, options), options.nowMs);
}

export type IncomeKind = 'dividend' | 'interest' | 'interestCharge';

export interface IncomeEvent {
  epochMs: number;
  amountHecto: bigint;
  kind: IncomeKind;
  securityUuid: string | null;
  accountUuid: string | null;
}

export interface IncomeReport {
  events: IncomeEvent[];
  missingCurrencies: string[];
}

export function computeIncomeReport(
  client: PClient,
  options: AnalyticsOptions,
  include: { dividends: boolean; interest: boolean },
  referenceAccounts: ReadonlySet<string> | null,
): IncomeReport {
  const events: IncomeEvent[] = [];
  const missing = new Set<string>();

  if (include.dividends) {
    for (const tx of dividendTransactions(client, options)) {
      const amountHecto = convertAtTx(options, tx.amount, tx.currencyCode, tx);
      if (amountHecto === null) {
        if (tx.currencyCode) missing.add(tx.currencyCode);
        continue;
      }
      events.push({
        epochMs: txEpochMs(tx),
        amountHecto,
        kind: 'dividend',
        securityUuid: tx.security,
        accountUuid: tx.account,
      });
    }
  }

  if (include.interest) {
    for (const tx of client.transactions) {
      const isInterest = tx.type === PTransactionType.INTEREST;
      const isCharge = tx.type === PTransactionType.INTEREST_CHARGE;
      if (!isInterest && !isCharge) continue;
      if (
        referenceAccounts !== null &&
        !(tx.account !== null && referenceAccounts.has(tx.account))
      ) {
        continue;
      }
      const amountHecto = convertAtTx(options, tx.amount, tx.currencyCode, tx);
      if (amountHecto === null) {
        if (tx.currencyCode) missing.add(tx.currencyCode);
        continue;
      }
      events.push({
        epochMs: txEpochMs(tx),
        amountHecto: isCharge ? -amountHecto : amountHecto,
        kind: isCharge ? 'interestCharge' : 'interest',
        securityUuid: tx.security,
        accountUuid: tx.account,
      });
    }
  }

  return { events, missingCurrencies: [...missing].sort() };
}

export interface TaxEvent {
  epochMs: number;
  amountHecto: bigint;
  source: 'booking' | 'withheld';
  txType: PTransactionType;
  securityUuid: string | null;
  accountUuid: string | null;
}

export interface TaxReport {
  events: TaxEvent[];
  missingCurrencies: string[];
}

export function computeTaxReport(
  client: PClient,
  options: Pick<AnalyticsOptions, 'currency' | 'fx'>,
): TaxReport {
  const events: TaxEvent[] = [];
  const missing = new Set<string>();

  for (const tx of client.transactions) {
    const epochMs = Number(txSeconds(tx)) * 1000;

    if (tx.type === PTransactionType.TAX || tx.type === PTransactionType.TAX_REFUND) {
      const amount = convertAtTx(options, tx.amount, tx.currencyCode, tx);
      if (amount === null) {
        if (tx.currencyCode) missing.add(tx.currencyCode);
        continue;
      }
      events.push({
        epochMs,
        amountHecto: tx.type === PTransactionType.TAX ? -amount : amount,
        source: 'booking',
        txType: tx.type,
        securityUuid: tx.security,
        accountUuid: tx.account,
      });
      continue;
    }

    for (const unit of tx.units) {
      if (unit.type !== PTransactionUnitType.TAX) continue;
      const amount = convertAtTx(options, unit.amount, unit.currencyCode, tx);
      if (amount === null) {
        if (unit.currencyCode) missing.add(unit.currencyCode);
        continue;
      }
      events.push({
        epochMs,
        amountHecto: -amount,
        source: 'withheld',
        txType: tx.type,
        securityUuid: tx.security,
        accountUuid: tx.account,
      });
    }
  }

  return { events, missingCurrencies: [...missing].sort() };
}

export interface ValuePoint {
  epochMs: number;
  valueHecto: bigint;
  capitalHecto: bigint;
  securitiesHecto: bigint;
  costHecto: bigint;
  cashHecto: bigint;
}

export function computeValueSeries(
  client: PClient,
  options: AnalyticsOptions,
  cashAccountUuids: ReadonlySet<string>,
): ValuePoint[] {
  const txs = [...client.transactions].sort((a, b) => {
    const sa = txSeconds(a);
    const sb = txSeconds(b);
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  });
  const dated = txs.filter((tx) => {
    const sec = txSeconds(tx);
    return sec > 0n && Math.abs(Number(sec) * 1000) <= MAX_DATE_EPOCH_MS;
  });
  if (dated.length === 0) return [];

  const securities = securityIndex(client);
  const ledger = new PositionLedger(securities, options.portfolioUuids, options);
  const balances = new Map<string, bigint>();
  const accountCurrency = new Map(
    client.accounts.map((acc) => [acc.uuid, acc.currencyCode]),
  );

  const sortedPrices = new Map<string, { date: bigint; close: bigint }[]>();
  const priceCursor = new Map<string, number>();
  const sortedPricesFor = (sec: PSecurity) => {
    let prices = sortedPrices.get(sec.uuid);
    if (!prices) {
      prices = [...sec.prices].sort((a, b) =>
        a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
      );
      sortedPrices.set(sec.uuid, prices);
    }
    return prices;
  };

  const first = new Date(Number(txSeconds(dated[0]!)) * 1000);
  const now = new Date(options.nowMs);
  const nowSeconds = BigInt(Math.floor(options.nowMs / 1000));
  const points: ValuePoint[] = [];

  let cursor = 0;
  const lastYear = now.getUTCFullYear();
  const lastMonth = now.getUTCMonth();
  const minYear = lastYear - MAX_VALUE_SERIES_YEARS;
  let year = first.getUTCFullYear();
  let month = first.getUTCMonth();
  if (year < minYear) {
    year = minYear;
    month = 0;
  }

  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    const isLast = year === lastYear && month === lastMonth;
    const monthEnd = isLast ? now.getTime() : Date.UTC(year, month + 1, 1) - 1;
    const endSeconds = isLast ? nowSeconds : BigInt(Math.floor(monthEnd / 1000));
    const endEpochDay = endSeconds / SECONDS_PER_DAY;

    while (cursor < txs.length && txSeconds(txs[cursor]!) <= endSeconds) {
      const tx = txs[cursor]!;
      ledger.apply(tx);
      processTransactionCashFlow(balances, tx);
      cursor += 1;
    }

    let securitiesValue = 0n;
    let cost = 0n;
    for (const [uuid, pos] of ledger.positions) {
      const sec = securities.get(uuid);
      if (!sec || pos.sharesNano <= 0n) continue;

      cost += pos.costHecto;

      let close: bigint | null = null;
      if (isLast) {
        close = resolveLatestSecurityPrice(sec).closeQuote;
      } else {
        const prices = sortedPricesFor(sec);
        let idx = priceCursor.get(uuid) ?? 0;
        while (idx < prices.length && prices[idx]!.date <= endEpochDay) idx += 1;
        priceCursor.set(uuid, idx);
        close = idx > 0 ? prices[idx - 1]!.close : null;
      }
      const nativeValue =
        close !== null ? computeMarketValueHecto(pos.sharesNano, close) : null;
      const converted =
        nativeValue !== null
          ? options.fx.convert(
              nativeValue,
              securityCurrency(client, sec),
              options.currency,
              isLast ? null : monthEnd,
            )
          : null;
      securitiesValue += converted ?? pos.costHecto;
    }

    let cash = 0n;
    for (const uuid of cashAccountUuids) {
      const balance = balances.get(uuid) ?? 0n;
      cash +=
        options.fx.convert(
          balance,
          accountCurrency.get(uuid) ?? options.currency,
          options.currency,
          isLast ? null : monthEnd,
        ) ?? 0n;
    }

    if (securitiesValue !== 0n || cost !== 0n || cash !== 0n) {
      points.push({
        epochMs: monthEnd,
        valueHecto: securitiesValue + cash,
        capitalHecto: cost + cash,
        securitiesHecto: securitiesValue,
        costHecto: cost,
        cashHecto: cash,
      });
    }

    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }

  return points;
}
