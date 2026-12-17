import { createSignal } from 'solid-js';
import {
  DEFAULT_LOCALE,
  isLocale,
  loadCatalog,
  matchLocale,
  numberSymbolsFor,
  setLocaleRaw,
  translateFor,
  type Locale,
  type MessageKey,
  type NumberSymbols,
  type TranslateParams,
} from './core';

export {
  LOCALES,
  LOCALE_LABELS,
  tr,
  type Locale,
  type MessageKey,
} from './core';

const LOCALE_STORAGE_KEY = 'depot-editor-locale';

function readInitialLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(stored)) return stored;
  } catch {
  }
  const candidates = navigator.languages?.length
    ? navigator.languages
    : [navigator.language];
  for (const tag of candidates) {
    const match = matchLocale(tag);
    if (match) return match;
  }
  return DEFAULT_LOCALE;
}

const [locale, setLocaleSignal] = createSignal<Locale>(readInitialLocale());

function applyLocaleToDocument(next: Locale): void {
  setLocaleRaw(next);
  document.documentElement.lang = next;
}

export async function initLocale(): Promise<void> {
  await loadCatalog(locale());
  applyLocaleToDocument(locale());
}

export async function setLocale(next: Locale): Promise<void> {
  if (!(await loadCatalog(next))) return;
  setLocaleSignal(next);
  applyLocaleToDocument(next);
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
  } catch {
  }
}

export function t(key: MessageKey, params?: TranslateParams): string {
  return translateFor(locale(), key, params);
}

export function numberSymbols(): NumberSymbols {
  return numberSymbolsFor(locale());
}

export { locale };
