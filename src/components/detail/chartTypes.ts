import type { PTransactionType } from '../../types/portfolioModel';

export interface PricePoint {
  x: number;
  close: bigint;
  reference?: bigint;
}

export type EventKind = 'buy' | 'sell' | 'dividend' | 'delivery';

export interface ChartEvent {
  uuid: string;
  x: number;
  kind: EventKind;
  type: PTransactionType;
  sharesNano: bigint | null;
  amountHecto: bigint;
  currency: string;
  priceQuote: bigint | null;
}
