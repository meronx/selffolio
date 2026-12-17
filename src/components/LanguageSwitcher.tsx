import { For } from 'solid-js';
import { LOCALES, LOCALE_LABELS, locale, setLocale, t, type Locale } from '../i18n';
import Icon from './Icon';
import styles from './LanguageSwitcher.module.css';

export default function LanguageSwitcher() {
  return (
    <label class={styles.switcher} title={t('lang.label')}>
      <Icon name="globe" size={18} />
      <span class={styles.code} aria-hidden="true">
        {locale()}
      </span>
      <select
        class={styles.select}
        aria-label={t('lang.label')}
        value={locale()}
        onChange={(e) => {
          const select = e.currentTarget;
          void setLocale(select.value as Locale).then(() => {
            select.value = locale();
          });
        }}
      >
        <For each={LOCALES}>
          {(code) => (
            <option value={code} lang={code} selected={code === locale()}>
              {LOCALE_LABELS[code]}
            </option>
          )}
        </For>
      </select>
    </label>
  );
}
