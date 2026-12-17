export type ShortcutAction = 'open' | 'save' | 'saveAs' | 'close';

export const IS_MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export const SHORTCUT_LABELS: Record<ShortcutAction, string> = IS_MAC
  ? { open: '⌘O', save: '⌘S', saveAs: '⇧⌘S', close: '⌥W' }
  : { open: 'Ctrl+O', save: 'Ctrl+S', saveAs: 'Ctrl+Shift+S', close: 'Alt+W' };

export function matchShortcut(event: KeyboardEvent): ShortcutAction | null {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if (mod && !event.altKey) {
    if (key === 's') return event.shiftKey ? 'saveAs' : 'save';
    if (key === 'o' && !event.shiftKey) return 'open';
    return null;
  }
  if (event.altKey && !mod && !event.shiftKey && event.code === 'KeyW') {
    return 'close';
  }
  return null;
}
