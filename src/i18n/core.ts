import { de, type MessageKey, type Messages } from './messages.de';

export type { MessageKey };

export const LOCALES = ['de', 'en', 'fr', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_LABELS: Record<Locale, string> = {
  de: 'Deutsch',
  en: 'English',
  fr: 'Français',
  es: 'Español',
};

const CATALOGS: Partial<Record<Locale, Messages>> = { de };

const LOADERS: Record<Exclude<Locale, 'de'>, () => Promise<Messages>> = {
  en: () => import('./messages.en').then((module) => module.en),
  fr: () => import('./messages.fr').then((module) => module.fr),
  es: () => import('./messages.es').then((module) => module.es),
};

export async function loadCatalog(locale: Locale): Promise<boolean> {
  if (CATALOGS[locale]) return true;
  if (locale === 'de') return true;
  try {
    CATALOGS[locale] = await LOADERS[locale]();
    return true;
  } catch {
    return false;
  }
}

export const DEFAULT_LOCALE: Locale = 'en';

export type TranslateParams = Record<string, string | number>;

export interface NumberSymbols {
  decimal: ',' | '.';
  grouping: '.' | ',' | ' ';
}

const NUMBER_SYMBOLS: Record<Locale, NumberSymbols> = {
  de: { decimal: ',', grouping: '.' },
  en: { decimal: '.', grouping: ',' },
  fr: { decimal: ',', grouping: ' ' },
  es: { decimal: ',', grouping: '.' },
};

let currentLocale: Locale = DEFAULT_LOCALE;

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === 'string' && (LOCALES as readonly string[]).includes(value)
  );
}

export function matchLocale(languageTag: string | undefined | null): Locale | null {
  const base = languageTag?.toLowerCase().split('-')[0];
  return isLocale(base) ? base : null;
}

export function setLocaleRaw(locale: Locale): void {
  currentLocale = locale;
}

export function translateFor(
  locale: Locale,
  key: MessageKey,
  params?: TranslateParams,
): string {
  const template = CATALOGS[locale]?.[key] ?? de[key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

export function tr(key: MessageKey, params?: TranslateParams): string {
  return translateFor(currentLocale, key, params);
}

export function numberSymbolsFor(locale: Locale): NumberSymbols {
  return NUMBER_SYMBOLS[locale];
}
