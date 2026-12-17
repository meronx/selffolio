import { numberSymbols, tr } from '../i18n';

export const SHARES_DECIMALS = 8;
export const QUOTE_DECIMALS = 8;
export const MONEY_DECIMALS = 2;

export const SHARE_FACTOR = 100_000_000n;
export const QUOTE_FACTOR = 100_000_000n;
export const HECTO_FACTOR = 100n;

const MAX_DECIMALS = 30;
const MAX_DECIMAL_INPUT_LENGTH = 100;
const MAX_DATE_EPOCH_MS = 8_640_000_000_000_000n;

export class UnitConversionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnitConversionError';
  }
}

export interface ParseDecimalOptions {
  allowTruncate?: boolean;
}

export interface FormatDecimalOptions {
  decimalSeparator?: ',' | '.';
  trimTrailingZeros?: boolean;
  minFractionDigits?: number;
  useGrouping?: boolean;
  groupingSeparator?: '.' | ',' | ' ';
}

function pow10(exponent: number): bigint {
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > MAX_DECIMALS) {
    throw new UnitConversionError(tr('units.invalidExponent', { value: exponent }));
  }
  return 10n ** BigInt(exponent);
}

function normalizeDecimalInput(rawInput: string): {
  negative: boolean;
  integerDigits: string;
  fractionDigits: string;
} {
  if (rawInput.length > 256) {
    throw new UnitConversionError(
      tr('units.invalidNumber', { input: `${rawInput.slice(0, 32)}…` }),
    );
  }
  const trimmed = rawInput.trim().replace(/\s+/g, '');
  if (trimmed.length === 0) {
    throw new UnitConversionError(tr('units.emptyInput'));
  }
  if (trimmed.length > MAX_DECIMAL_INPUT_LENGTH) {
    throw new UnitConversionError(
      tr('units.invalidNumber', { input: `${trimmed.slice(0, 32)}…` }),
    );
  }

  let body = trimmed;
  let negative = false;
  if (body.startsWith('-')) {
    negative = true;
    body = body.slice(1);
  } else if (body.startsWith('+')) {
    body = body.slice(1);
  }

  if (body.length === 0) {
    throw new UnitConversionError(tr('units.invalidNumber', { input: rawInput }));
  }

  const lastComma = body.lastIndexOf(',');
  const lastDot = body.lastIndexOf('.');

  let decimalIndex = -1;
  if (lastComma !== -1 && lastDot !== -1) {
    decimalIndex = Math.max(lastComma, lastDot);
  } else if (lastComma !== -1) {
    const firstComma = body.indexOf(',');
    if (firstComma !== lastComma) {
      throw new UnitConversionError(tr('units.ambiguousComma', { input: rawInput }));
    }
    decimalIndex = lastComma;
  } else if (lastDot !== -1) {
    const firstDot = body.indexOf('.');
    if (firstDot !== lastDot) {
      throw new UnitConversionError(tr('units.ambiguousDot', { input: rawInput }));
    }
    decimalIndex = lastDot;
  }

  let rawInteger: string;
  let rawFraction: string;

  if (decimalIndex === -1) {
    rawInteger = body;
    rawFraction = '';
  } else {
    rawInteger = body.slice(0, decimalIndex);
    rawFraction = body.slice(decimalIndex + 1);
  }

  const cleanInteger = rawInteger.replace(/[.,']/g, '');
  if (!/^\d*$/.test(cleanInteger) || !/^\d*$/.test(rawFraction)) {
    throw new UnitConversionError(tr('units.invalidDigits', { input: rawInput }));
  }

  if (cleanInteger.length === 0 && rawFraction.length === 0) {
    throw new UnitConversionError(tr('units.invalidNumber', { input: rawInput }));
  }

  return {
    negative,
    integerDigits: cleanInteger.length === 0 ? '0' : cleanInteger,
    fractionDigits: rawFraction,
  };
}

export function parseDecimalToBigInt(
  input: string,
  decimals: number,
  options: ParseDecimalOptions = {},
): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) {
    throw new UnitConversionError(tr('units.invalidDecimals', { value: decimals }));
  }

  const { negative, integerDigits, fractionDigits } = normalizeDecimalInput(input);

  let effectiveFraction = fractionDigits;
  if (effectiveFraction.length > decimals) {
    const overflow = effectiveFraction.slice(decimals);
    const hasNonZeroOverflow = /[1-9]/.test(overflow);
    if (hasNonZeroOverflow && !options.allowTruncate) {
      throw new UnitConversionError(
        tr('units.precisionLoss', { input, decimals }),
      );
    }
    effectiveFraction = effectiveFraction.slice(0, decimals);
  }

  const paddedFraction = effectiveFraction.padEnd(decimals, '0');
  const combinedDigits = `${integerDigits}${paddedFraction}`;
  const magnitude = BigInt(combinedDigits);

  if (magnitude === 0n) {
    return 0n;
  }
  return negative ? -magnitude : magnitude;
}

function groupDigits(digits: string, separator: '.' | ',' | ' '): string {
  if (digits.length <= 3) {
    return digits;
  }
  const parts: string[] = [];
  for (let i = digits.length; i > 0; i -= 3) {
    const start = Math.max(0, i - 3);
    parts.unshift(digits.slice(start, i));
  }
  return parts.join(separator);
}

export function formatBigIntToDecimal(
  value: bigint,
  decimals: number,
  options: FormatDecimalOptions = {},
): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) {
    throw new UnitConversionError(tr('units.invalidDecimals', { value: decimals }));
  }

  const symbols = numberSymbols();
  const decimalSeparator = options.decimalSeparator ?? symbols.decimal;
  const trimTrailingZeros = options.trimTrailingZeros ?? false;
  const minFractionDigits = options.minFractionDigits ?? (trimTrailingZeros ? 0 : decimals);
  const useGrouping = options.useGrouping ?? false;
  const groupingSeparator =
    options.groupingSeparator ??
    (options.decimalSeparator === undefined
      ? symbols.grouping
      : decimalSeparator === ','
        ? '.'
        : ',');

  const isNegative = value < 0n;
  const absValue = isNegative ? -value : value;
  const factor = pow10(decimals);

  const integerPart = absValue / factor;
  const remainderPart = absValue % factor;

  let integerStr = integerPart.toString();
  if (useGrouping) {
    integerStr = groupDigits(integerStr, groupingSeparator);
  }

  const sign = isNegative ? '-' : '';
  if (decimals === 0) {
    return `${sign}${integerStr}`;
  }

  let fractionStr = remainderPart.toString().padStart(decimals, '0');
  if (trimTrailingZeros) {
    fractionStr = fractionStr.replace(/0+$/, '');
    if (fractionStr.length < minFractionDigits) {
      fractionStr = fractionStr.padEnd(minFractionDigits, '0');
    }
  }

  if (fractionStr.length === 0) {
    return `${sign}${integerStr}`;
  }

  return `${sign}${integerStr}${decimalSeparator}${fractionStr}`;
}

export function nanoToSharesString(
  shareUnits: bigint,
  options: FormatDecimalOptions = {},
): string {
  return formatBigIntToDecimal(shareUnits, SHARES_DECIMALS, {
    trimTrailingZeros: true,
    minFractionDigits: 0,
    ...options,
  });
}

export function sharesStringToNano(
  input: string,
  options: ParseDecimalOptions = {},
): bigint {
  return parseDecimalToBigInt(input, SHARES_DECIMALS, options);
}

export function quoteUnitsToString(
  quoteUnits: bigint,
  options: FormatDecimalOptions = {},
): string {
  return formatBigIntToDecimal(quoteUnits, QUOTE_DECIMALS, {
    trimTrailingZeros: true,
    minFractionDigits: MONEY_DECIMALS,
    ...options,
  });
}

export function quoteStringToUnits(
  input: string,
  options: ParseDecimalOptions = {},
): bigint {
  return parseDecimalToBigInt(input, QUOTE_DECIMALS, options);
}

export function formatCurrencyQuote(
  quoteUnits: bigint,
  currencyCode: string,
  decimalSeparator?: ',' | '.',
): string {
  const formatted = formatQuoteAmount(quoteUnits, decimalSeparator);
  return currencyCode.trim().length > 0 ? `${formatted} ${currencyCode}` : formatted;
}

export function formatQuoteAmount(
  quoteUnits: bigint,
  decimalSeparator?: ',' | '.',
): string {
  const divisor = 10n ** BigInt(QUOTE_DECIMALS - MONEY_DECIMALS);
  const magnitude = quoteUnits < 0n ? -quoteUnits : quoteUnits;
  const rounded = (magnitude + divisor / 2n) / divisor;
  return hectoToAmountString(quoteUnits < 0n && rounded > 0n ? -rounded : rounded, {
    decimalSeparator,
    useGrouping: true,
  });
}

export function hectoToAmountString(
  hectoAmount: bigint,
  options: FormatDecimalOptions = {},
): string {
  return formatBigIntToDecimal(hectoAmount, MONEY_DECIMALS, {
    trimTrailingZeros: false,
    minFractionDigits: MONEY_DECIMALS,
    ...options,
  });
}

export function amountStringToHecto(
  input: string,
  options: ParseDecimalOptions = {},
): bigint {
  return parseDecimalToBigInt(input, MONEY_DECIMALS, options);
}

export function formatCurrencyHecto(
  hectoAmount: bigint,
  currencyCode: string,
  decimalSeparator?: ',' | '.',
): string {
  const formatted = hectoToAmountString(hectoAmount, {
    decimalSeparator,
    useGrouping: true,
  });
  return currencyCode.trim().length > 0 ? `${formatted} ${currencyCode}` : formatted;
}

function parseValidatedIsoDateUtcMs(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    throw new UnitConversionError(tr('units.invalidDate', { input: isoDate }));
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const check = new Date(utcMs);
  if (
    Number.isNaN(utcMs) ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new UnitConversionError(tr('units.invalidDate', { input: isoDate }));
  }
  return utcMs;
}

export function epochDayToIsoDate(epochDay: bigint): string {
  const msPerDay = 86_400_000n;
  const ms = epochDay * msPerDay;
  if (ms < -MAX_DATE_EPOCH_MS || ms > MAX_DATE_EPOCH_MS) {
    return epochDay.toString();
  }
  const date = new Date(Number(ms));
  if (Number.isNaN(date.getTime())) {
    return epochDay.toString();
  }
  return date.toISOString().slice(0, 10);
}

export function isoDateToEpochDay(isoDate: string): bigint {
  const utcMs = parseValidatedIsoDateUtcMs(isoDate);
  return BigInt(Math.floor(utcMs / 86_400_000));
}

export function timestampToIsoDate(
  timestamp: { seconds: bigint; nanos: number } | null,
): string {
  if (!timestamp) {
    return '';
  }
  const ms = timestamp.seconds * 1000n;
  if (ms < -MAX_DATE_EPOCH_MS || ms > MAX_DATE_EPOCH_MS) {
    return '';
  }
  const date = new Date(Number(ms));
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toISOString().slice(0, 10);
}

export function isoDateToTimestamp(isoDate: string): {
  seconds: bigint;
  nanos: number;
  unknownFields: [];
} {
  const utcMs = parseValidatedIsoDateUtcMs(isoDate);
  return {
    seconds: BigInt(Math.floor(utcMs / 1000)),
    nanos: 0,
    unknownFields: [],
  };
}

