import {
  PTransactionType,
  type PAccount,
  type PClient,
  type PSecurity,
  type PTransaction,
} from '../types/portfolioModel';
import { HECTO_FACTOR, QUOTE_FACTOR, SHARE_FACTOR } from './units';

export interface SecurityHolding {
  security: PSecurity;
  sharesNano: bigint;
  latestPriceQuote: bigint | null;
  latestPriceDateEpochDay: bigint | null;
  latestPriceCurrency: string;
  marketValueHecto: bigint | null;
}

export interface AccountBalance {
  account: PAccount;
  balanceHecto: bigint;
}

const SHARES_QUOTE_TO_HECTO_DIVISOR =
  (SHARE_FACTOR * QUOTE_FACTOR) / HECTO_FACTOR;

export function computeMarketValueHecto(
  sharesUnits: bigint,
  quoteUnits: bigint,
): bigint {
  const product = sharesUnits * quoteUnits;
  const half = SHARES_QUOTE_TO_HECTO_DIVISOR / 2n;
  if (product >= 0n) {
    return (product + half) / SHARES_QUOTE_TO_HECTO_DIVISOR;
  }
  return -((-product + half) / SHARES_QUOTE_TO_HECTO_DIVISOR);
}

export function resolveLatestSecurityPrice(security: PSecurity): {
  closeQuote: bigint | null;
  dateEpochDay: bigint | null;
  currency: string;
} {
  const currency = security.currencyCode ?? '';
  if (security.latest !== null) {
    return {
      closeQuote: security.latest.close,
      dateEpochDay: security.latest.date,
      currency,
    };
  }
  if (security.prices.length > 0) {
    let newest = security.prices[0]!;
    for (const price of security.prices) {
      if (price.date > newest.date) {
        newest = price;
      }
    }
    return {
      closeQuote: newest.close,
      dateEpochDay: newest.date,
      currency,
    };
  }
  return {
    closeQuote: null,
    dateEpochDay: null,
    currency,
  };
}

export type PortfolioFilter = string | ReadonlySet<string> | null;

function normalizePortfolioFilter(
  filter: PortfolioFilter,
): ReadonlySet<string> | null {
  if (filter === null) return null;
  return typeof filter === 'string' ? new Set([filter]) : filter;
}

function applyShareDelta(
  deltas: Map<string, bigint>,
  securityUuid: string,
  deltaNano: bigint,
): void {
  const current = deltas.get(securityUuid) ?? 0n;
  deltas.set(securityUuid, current + deltaNano);
}

export function computeSecurityHoldings(
  client: PClient,
  portfolioFilter: PortfolioFilter = null,
  securityUuid?: string,
): SecurityHolding[] {
  const shareTotals = new Map<string, bigint>();
  const filter = normalizePortfolioFilter(portfolioFilter);

  for (const tx of client.transactions) {
    if (!tx.security || tx.shares === null) {
      continue;
    }
    if (securityUuid !== undefined && tx.security !== securityUuid) {
      continue;
    }

    const shares = tx.shares;
    const matchesPrimary =
      filter === null || (tx.portfolio !== null && filter.has(tx.portfolio));
    const matchesOther =
      filter !== null &&
      tx.otherPortfolio !== null &&
      filter.has(tx.otherPortfolio);

    switch (tx.type) {
      case PTransactionType.PURCHASE:
      case PTransactionType.INBOUND_DELIVERY:
        if (matchesPrimary) {
          applyShareDelta(shareTotals, tx.security, shares);
        }
        break;

      case PTransactionType.SALE:
      case PTransactionType.OUTBOUND_DELIVERY:
        if (matchesPrimary) {
          applyShareDelta(shareTotals, tx.security, -shares);
        }
        break;

      case PTransactionType.SECURITY_TRANSFER:
        if (filter !== null) {
          if (matchesPrimary) {
            applyShareDelta(shareTotals, tx.security, -shares);
          }
          if (matchesOther) {
            applyShareDelta(shareTotals, tx.security, shares);
          }
        }
        break;

      default:
        break;
    }
  }

  const holdings: SecurityHolding[] = [];
  for (const security of client.securities) {
    if (securityUuid !== undefined && security.uuid !== securityUuid) {
      continue;
    }
    const sharesNano = shareTotals.get(security.uuid) ?? 0n;
    const latest = resolveLatestSecurityPrice(security);
    const marketValueHecto =
      latest.closeQuote !== null
        ? computeMarketValueHecto(sharesNano, latest.closeQuote)
        : null;

    holdings.push({
      security,
      sharesNano,
      latestPriceQuote: latest.closeQuote,
      latestPriceDateEpochDay: latest.dateEpochDay,
      latestPriceCurrency: latest.currency || client.baseCurrency || 'EUR',
      marketValueHecto,
    });
  }

  return holdings;
}

function applyCashDelta(
  balances: Map<string, bigint>,
  accountUuid: string | null,
  deltaHecto: bigint,
): void {
  if (!accountUuid) return;
  const current = balances.get(accountUuid) ?? 0n;
  balances.set(accountUuid, current + deltaHecto);
}

export function processTransactionCashFlow(
  balances: Map<string, bigint>,
  tx: PTransaction,
): void {
  switch (tx.type) {
    case PTransactionType.DEPOSIT:
    case PTransactionType.SALE:
    case PTransactionType.DIVIDEND:
    case PTransactionType.INTEREST:
    case PTransactionType.TAX_REFUND:
    case PTransactionType.FEE_REFUND:
      applyCashDelta(balances, tx.account, tx.amount);
      break;

    case PTransactionType.REMOVAL:
    case PTransactionType.PURCHASE:
    case PTransactionType.INTEREST_CHARGE:
    case PTransactionType.TAX:
    case PTransactionType.FEE:
      applyCashDelta(balances, tx.account, -tx.amount);
      break;

    case PTransactionType.CASH_TRANSFER:
      applyCashDelta(balances, tx.account, -tx.amount);
      applyCashDelta(balances, tx.otherAccount, tx.amount);
      break;

    default:
      break;
  }
}

export function computeAccountBalances(client: PClient): AccountBalance[] {
  const balanceMap = new Map<string, bigint>();
  for (const acc of client.accounts) {
    balanceMap.set(acc.uuid, 0n);
  }
  for (const tx of client.transactions) {
    processTransactionCashFlow(balanceMap, tx);
  }
  return client.accounts.map((account) => ({
    account,
    balanceHecto: balanceMap.get(account.uuid) ?? 0n,
  }));
}
