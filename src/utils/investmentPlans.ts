import { tr } from '../i18n/core';
import {
  PInvestmentPlanType,
  PTransactionType,
  PTransactionUnitType,
  type PClient,
  type PInvestmentPlan,
  type PSecurity,
  type PTransaction,
  type PTransactionUnit,
} from '../types/portfolioModel';
import type { FxRates } from './fx';

export const WEEKS_THRESHOLD = 100;

export const MAX_AUTO_GENERATED_PER_PLAN = 500;

const SECONDS_PER_DAY = 86_400n;
const MS_PER_DAY = 86_400_000;
const MIN_EPOCH_DAY = -100_000_000;
const MAX_EPOCH_DAY = 100_000_000;
const SHARE_QUOTE_TO_MONEY = 10n ** 14n;

function isValidEpochDay(day: number): boolean {
  return Number.isFinite(day) && day >= MIN_EPOCH_DAY && day <= MAX_EPOCH_DAY;
}

function clampEpochDay(day: number): number {
  if (!Number.isFinite(day)) return 0;
  const rounded = Math.trunc(day);
  if (rounded < MIN_EPOCH_DAY) return MIN_EPOCH_DAY;
  if (rounded > MAX_EPOCH_DAY) return MAX_EPOCH_DAY;
  return rounded;
}

function safeBigIntEpochDay(raw: bigint): number {
  if (raw < BigInt(MIN_EPOCH_DAY)) return MIN_EPOCH_DAY;
  if (raw > BigInt(MAX_EPOCH_DAY)) return MAX_EPOCH_DAY;
  return Number(raw);
}

function ymd(day: number): { y: number; m: number; d: number } {
  const date = new Date(clampEpochDay(day) * MS_PER_DAY);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth(), d: date.getUTCDate() };
}

function fromYmd(y: number, m: number, d: number): number {
  return Math.floor(Date.UTC(y, m, d) / MS_PER_DAY);
}

function lengthOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
}

function plusMonths(day: number, months: number): number {
  const { y, m, d } = ymd(day);
  const total = y * 12 + m + months;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  return fromYmd(ny, nm, Math.min(d, lengthOfMonth(ny, nm)));
}

function withDayOfMonth(day: number, dom: number): number {
  const { y, m } = ymd(day);
  return fromYmd(y, m, Math.min(dom, lengthOfMonth(y, m)));
}

function dayOfWeek(day: number): number {
  const d = clampEpochDay(day);
  return ((((d % 7) + 7) % 7) + 3) % 7 + 1;
}

function skipWeekend(day: number): number {
  let d = clampEpochDay(day);
  while (dayOfWeek(d) >= 6) d += 1;
  return d;
}

export function nextPlanDay(plan: PInvestmentPlan, transactionDay: number): number {
  const start = safeBigIntEpochDay(plan.date);
  let previous = clampEpochDay(transactionDay);
  let next: number;

  if (plan.interval < WEEKS_THRESHOLD) {
    const startDom = ymd(start).d;
    if (ymd(previous).d !== startDom) {
      let best = Number.POSITIVE_INFINITY;
      let test = withDayOfMonth(plusMonths(previous, -1), startDom);
      for (let i = 0; i < 3; i += 1) {
        const distance = Math.abs(test - previous);
        if (distance < best) {
          best = distance;
          previous = test;
        }
        test = withDayOfMonth(plusMonths(test, 1), startDom);
      }
    }
    next = withDayOfMonth(plusMonths(previous, plan.interval), startDom);
  } else {
    const startDow = dayOfWeek(start);
    if (dayOfWeek(previous) !== startDow) {
      let offset = dayOfWeek(previous) - startDow;
      offset = offset > 0 ? offset : offset + 7;
      previous = previous - offset;
    }
    next = previous + (plan.interval - WEEKS_THRESHOLD) * 7;
  }

  if (!isValidEpochDay(next) || next < start) next = start;
  return skipWeekend(next);
}

export function planCurrency(client: PClient, plan: PInvestmentPlan): string {
  const accountUuid =
    plan.account ??
    client.portfolios.find((pf) => pf.uuid === plan.portfolio)?.referenceAccount ??
    null;
  const account = accountUuid
    ? client.accounts.find((acc) => acc.uuid === accountUuid)
    : undefined;
  return account?.currencyCode || client.baseCurrency || 'EUR';
}

export function lastGeneratedDay(client: PClient, plan: PInvestmentPlan): number | null {
  const wanted = new Set(plan.transactions);
  let last: number | null = null;
  for (const tx of client.transactions) {
    if (!wanted.has(tx.uuid) || !tx.date) continue;
    const day = safeBigIntEpochDay(tx.date.seconds / SECONDS_PER_DAY);
    if (last === null || day > last) last = day;
  }
  return last;
}

export function nextDueDay(client: PClient, plan: PInvestmentPlan): number {
  const last = lastGeneratedDay(client, plan);
  return last !== null ? nextPlanDay(plan, last) : skipWeekend(safeBigIntEpochDay(plan.date));
}

export function dueCount(client: PClient, plan: PInvestmentPlan, todayDay: number): number {
  if (!isValidEpochDay(todayDay)) return 0;
  let count = 0;
  let day = nextDueDay(client, plan);
  while (day <= todayDay && count < 10_000) {
    count += 1;
    const following = nextPlanDay(plan, day);
    if (following <= day) break;
    day = following;
  }
  return count;
}

export function planProblem(
  plan: PInvestmentPlan,
): 'noTarget' | 'noSecurity' | 'noAmount' | 'badInterval' | null {
  if (plan.interval < 1 || plan.interval === WEEKS_THRESHOLD || plan.interval >= 200) {
    return 'badInterval';
  }
  if (plan.date < BigInt(MIN_EPOCH_DAY) || plan.date > BigInt(MAX_EPOCH_DAY)) {
    return 'badInterval';
  }
  if (plan.amount <= 0n) return 'noAmount';
  if (plan.type === PInvestmentPlanType.PURCHASE_OR_DELIVERY) {
    if (!plan.security) return 'noSecurity';
    if (!plan.portfolio) return 'noTarget';
  } else if (!plan.account) {
    return 'noTarget';
  }
  return null;
}

function priceOnOrBefore(security: PSecurity, day: number): bigint {
  let best: { date: bigint; close: bigint } | null = null;
  const wanted = BigInt(day);
  for (const price of security.prices) {
    if (price.date <= wanted && (best === null || price.date > best.date)) best = price;
  }
  return best?.close ?? 0n;
}

export type PlanGenerationError = 'missingPrice' | 'missingRate' | 'invalid';

export interface PlanGenerationResult {
  transactions: PTransaction[];
  error: { kind: PlanGenerationError; planName: string; securityName?: string } | null;
}

function timestampOf(day: number) {
  return {
    seconds: BigInt(day) * SECONDS_PER_DAY,
    nanos: 0,
    unknownFields: [] as never[],
  };
}

function unit(
  type: PTransactionUnitType,
  amount: bigint,
  currencyCode: string,
  fx?: { amount: bigint; currencyCode: string },
): PTransactionUnit {
  return {
    type,
    amount,
    currencyCode,
    fxAmount: fx?.amount ?? null,
    fxCurrencyCode: fx?.currencyCode ?? null,
    fxRateToBase: null,
    unknownFields: [],
  };
}

export function generatePlanTransactions(
  client: PClient,
  plan: PInvestmentPlan,
  todayDay: number,
  fx: FxRates,
): PlanGenerationResult {
  const result: PlanGenerationResult = { transactions: [], error: null };
  if (planProblem(plan) !== null) {
    result.error = { kind: 'invalid', planName: plan.name };
    return result;
  }

  const currency = planCurrency(client, plan);
  const security =
    plan.type === PInvestmentPlanType.PURCHASE_OR_DELIVERY
      ? client.securities.find((sec) => sec.uuid === plan.security)
      : undefined;
  if (plan.type === PInvestmentPlanType.PURCHASE_OR_DELIVERY && !security) {
    result.error = { kind: 'invalid', planName: plan.name };
    return result;
  }

  let day = nextDueDay(client, plan);
  let guard = 0;
  while (day <= todayDay && guard < 10_000) {
    guard += 1;
    const created =
      security !== undefined
        ? createSecurityTx(client, plan, security, currency, day, fx)
        : createAccountTx(plan, currency, day);
    if ('error' in created) {
      result.error = { ...created.error, planName: plan.name, securityName: security?.name };
      break;
    }
    result.transactions.push(created.tx);
    const following = nextPlanDay(plan, day);
    if (following <= day) break;
    day = following;
  }
  return result;
}

function newTx(
  partial: Partial<PTransaction> & { type: PTransactionType; day: number; currencyCode: string; amount: bigint },
  plan: PInvestmentPlan,
): PTransaction {
  const { day, ...rest } = partial;
  return {
    uuid: crypto.randomUUID(),
    account: null,
    portfolio: null,
    otherAccount: null,
    otherPortfolio: null,
    otherUuid: null,
    otherUpdatedAt: null,
    date: timestampOf(day),
    shares: null,
    note: tr('plans.autoNote', { name: plan.name }),
    security: null,
    units: [],
    updatedAt: {
      seconds: BigInt(Math.floor(Date.now() / 1000)),
      nanos: 0,
      unknownFields: [],
    },
    source: 'investment-plan',
    exDate: null,
    unknownFields: [],
    ...rest,
  };
}

function createSecurityTx(
  client: PClient,
  plan: PInvestmentPlan,
  security: PSecurity,
  currency: string,
  day: number,
  fx: FxRates,
): { tx: PTransaction } | { error: { kind: PlanGenerationError } } {
  const price = priceOnOrBefore(security, day);
  if (price === 0n) return { error: { kind: 'missingPrice' } };

  const securityCurrency = security.currencyCode || client.baseCurrency || 'EUR';
  let available = plan.amount - plan.fees - plan.taxes;
  const units: PTransactionUnit[] = [];
  if (plan.fees !== 0n) units.push(unit(PTransactionUnitType.FEE, plan.fees, currency));
  if (plan.taxes !== 0n) units.push(unit(PTransactionUnitType.TAX, plan.taxes, currency));

  if (securityCurrency !== currency) {
    const converted = fx.convert(available, currency, securityCurrency, day * MS_PER_DAY);
    if (converted === null) return { error: { kind: 'missingRate' } };
    units.push(
      unit(PTransactionUnitType.GROSS_VALUE, available, currency, {
        amount: converted,
        currencyCode: securityCurrency,
      }),
    );
    available = converted;
  }

  if (available <= 0n) return { error: { kind: 'invalid' } };
  const shares = (available * SHARE_QUOTE_TO_MONEY * 2n + price) / (price * 2n);

  const isPurchase = plan.account !== null;
  return {
    tx: newTx(
      {
        type: isPurchase ? PTransactionType.PURCHASE : PTransactionType.INBOUND_DELIVERY,
        day,
        currencyCode: currency,
        amount: plan.amount,
        shares,
        security: security.uuid,
        portfolio: plan.portfolio,
        account: isPurchase ? plan.account : null,
        units,
      },
      plan,
    ),
  };
}

function createAccountTx(
  plan: PInvestmentPlan,
  currency: string,
  day: number,
): { tx: PTransaction } | { error: { kind: PlanGenerationError } } {
  const type =
    plan.type === PInvestmentPlanType.DEPOSIT
      ? PTransactionType.DEPOSIT
      : plan.type === PInvestmentPlanType.REMOVAL
        ? PTransactionType.REMOVAL
        : PTransactionType.INTEREST;
  return {
    tx: newTx(
      {
        type,
        day,
        currencyCode: currency,
        amount: plan.amount,
        account: plan.account,
        units:
          plan.taxes !== 0n ? [unit(PTransactionUnitType.TAX, plan.taxes, currency)] : [],
      },
      plan,
    ),
  };
}
