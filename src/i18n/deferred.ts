import type { MessageKey } from './messages.de';

type Params = Record<string, string | number>;
type Translate = (key: MessageKey, params?: Params) => string;

const PREFIX = '\u0000i18n:';

export function tr(key: MessageKey, params?: Params): string {
  return PREFIX + JSON.stringify(params ? { key, params } : { key });
}

export function resolveDeferred(
  text: string | undefined,
  translate: Translate,
): string | undefined {
  if (text === undefined || !text.startsWith(PREFIX)) return text;
  try {
    const parsed = JSON.parse(text.slice(PREFIX.length)) as {
      key: MessageKey;
      params?: Params;
    };
    const params = parsed.params
      ? Object.fromEntries(
          Object.entries(parsed.params).map(([name, value]) => [
            name,
            typeof value === 'string' ? (resolveDeferred(value, translate) ?? value) : value,
          ]),
        )
      : undefined;
    return translate(parsed.key, params);
  } catch {
    return text;
  }
}
