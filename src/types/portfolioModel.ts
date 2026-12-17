import type { WireType } from '@bufbuild/protobuf/wire';

export interface UnknownProtoField {
  no: number;
  wireType: WireType;
  data: Uint8Array;
}

export interface PTimestamp {
  seconds: bigint;
  nanos: number;
  unknownFields: UnknownProtoField[];
}

export interface PDecimalValue {
  scale: number;
  precision: number;
  value: Uint8Array;
  unknownFields: UnknownProtoField[];
}

export type PAnyValueKind =
  | { case: 'none' }
  | { case: 'string'; value: string }
  | { case: 'int32'; value: number }
  | { case: 'int64'; value: bigint }
  | { case: 'double'; value: number }
  | { case: 'boolean'; value: boolean }
  | { case: 'map'; value: PMap };

export interface PAnyValue {
  kind: PAnyValueKind;
  unknownFields: UnknownProtoField[];
}

export interface PKeyValue {
  key: string;
  value: PAnyValue | null;
  unknownFields: UnknownProtoField[];
}

export interface PMap {
  entries: PKeyValue[];
  unknownFields: UnknownProtoField[];
}

export interface PHistoricalPrice {
  date: bigint;
  close: bigint;
  unknownFields: UnknownProtoField[];
}

export interface PFullHistoricalPrice {
  date: bigint;
  close: bigint;
  high: bigint;
  low: bigint;
  volume: bigint;
  unknownFields: UnknownProtoField[];
}

export interface PSecurityEvent {
  date: bigint;
  type: number;
  details: string;
  source: string;
  unknownFields: UnknownProtoField[];
}

export interface PSecurity {
  uuid: string;
  onlineId: string | null;
  name: string;
  currencyCode: string | null;
  targetCurrencyCode: string | null;
  note: string | null;
  isin: string | null;
  tickerSymbol: string | null;
  wkn: string | null;
  calendar: string | null;
  feed: string | null;
  feedURL: string | null;
  prices: PHistoricalPrice[];
  latest: PFullHistoricalPrice | null;
  latestFeed: string | null;
  latestFeedURL: string | null;
  attributes: PKeyValue[];
  events: PSecurityEvent[];
  properties: PKeyValue[];
  isRetired: boolean;
  updatedAt: PTimestamp | null;
  unknownFields: UnknownProtoField[];
}

export interface PAccount {
  uuid: string;
  name: string;
  currencyCode: string;
  note: string | null;
  isRetired: boolean;
  attributes: PKeyValue[];
  updatedAt: PTimestamp | null;
  unknownFields: UnknownProtoField[];
}

export interface PPortfolio {
  uuid: string;
  name: string;
  note: string | null;
  isRetired: boolean;
  referenceAccount: string | null;
  attributes: PKeyValue[];
  updatedAt: PTimestamp | null;
  unknownFields: UnknownProtoField[];
}

export enum PTransactionType {
  PURCHASE = 0,
  SALE = 1,
  INBOUND_DELIVERY = 2,
  OUTBOUND_DELIVERY = 3,
  SECURITY_TRANSFER = 4,
  CASH_TRANSFER = 5,
  DEPOSIT = 6,
  REMOVAL = 7,
  DIVIDEND = 8,
  INTEREST = 9,
  INTEREST_CHARGE = 10,
  TAX = 11,
  TAX_REFUND = 12,
  FEE = 13,
  FEE_REFUND = 14,
}

export enum PTransactionUnitType {
  GROSS_VALUE = 0,
  TAX = 1,
  FEE = 2,
}

export interface PTransactionUnit {
  type: PTransactionUnitType;
  amount: bigint;
  currencyCode: string;
  fxAmount: bigint | null;
  fxCurrencyCode: string | null;
  fxRateToBase: PDecimalValue | null;
  unknownFields: UnknownProtoField[];
}

export interface PTransaction {
  uuid: string;
  type: PTransactionType;
  account: string | null;
  portfolio: string | null;
  otherAccount: string | null;
  otherPortfolio: string | null;
  otherUuid: string | null;
  otherUpdatedAt: PTimestamp | null;
  date: PTimestamp | null;
  currencyCode: string;
  amount: bigint;
  shares: bigint | null;
  note: string | null;
  security: string | null;
  units: PTransactionUnit[];
  updatedAt: PTimestamp | null;
  source: string | null;
  exDate: PTimestamp | null;
  unknownFields: UnknownProtoField[];
}

export enum PInvestmentPlanType {
  PURCHASE_OR_DELIVERY = 0,
  DEPOSIT = 1,
  REMOVAL = 2,
  INTEREST = 3,
}

export interface PInvestmentPlan {
  name: string;
  note: string | null;
  security: string | null;
  portfolio: string | null;
  account: string | null;
  attributes: PKeyValue[];
  autoGenerate: boolean;
  date: bigint;
  interval: number;
  amount: bigint;
  fees: bigint;
  taxes: bigint;
  transactions: string[];
  type: PInvestmentPlanType;
  unknownFields: UnknownProtoField[];
}

export interface PWatchlist {
  name: string;
  securities: string[];
  unknownFields: UnknownProtoField[];
}

export interface PClient {
  version: number;
  securities: PSecurity[];
  accounts: PAccount[];
  portfolios: PPortfolio[];
  transactions: PTransaction[];
  plans: PInvestmentPlan[];
  watchlists: PWatchlist[];
  properties: Record<string, string>;
  extensions: string[];
  baseCurrency: string;
  unknownFields: UnknownProtoField[];
}

export interface PortfolioDecodeStats {
  version: number;
  baseCurrency: string;
  securityCount: number;
  accountCount: number;
  portfolioCount: number;
  transactionCount: number;
  watchlistCount: number;
  unknownRootFieldCount: number;
}
