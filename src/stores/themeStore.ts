import { createSignal } from 'solid-js';

export type ThemePreference = 'system' | 'light' | 'dark';

const THEME_STORAGE_KEY = 'pp-web-theme';

function readInitialTheme(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return stored;
    }
  } catch {
  }
  return 'system';
}

const media =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

const [systemPrefersDark, setSystemPrefersDark] = createSignal(
  media?.matches ?? false,
);
media?.addEventListener('change', (event) => {
  setSystemPrefersDark(event.matches);
  syncThemeColor(themePreference());
});

const [themePreference, setThemePreference] =
  createSignal<ThemePreference>(readInitialTheme());

function syncThemeColor(pref: ThemePreference): void {
  const dark = pref === 'dark' || (pref === 'system' && (media?.matches ?? false));
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#151719' : '#ffffff');
}

function applyThemeToDocument(pref: ThemePreference): void {
  const root = document.documentElement;
  if (pref === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', pref);
  }
  syncThemeColor(pref);
}

export function initTheme(): void {
  applyThemeToDocument(themePreference());
}

export function setTheme(pref: ThemePreference): void {
  setThemePreference(pref);
  applyThemeToDocument(pref);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
  }
}

export function effectiveTheme(): 'light' | 'dark' {
  const pref = themePreference();
  return pref === 'system' ? (systemPrefersDark() ? 'dark' : 'light') : pref;
}

export function toggleTheme(): void {
  setTheme(effectiveTheme() === 'dark' ? 'light' : 'dark');
}

export { themePreference };
