import { t } from '../i18n';
import { effectiveTheme, toggleTheme } from '../stores/themeStore';
import Icon from './Icon';
import styles from './ThemeButton.module.css';

export default function ThemeButton() {
  const isDark = () => effectiveTheme() === 'dark';
  const label = () => (isDark() ? t('theme.toLight') : t('theme.toDark'));

  return (
    <button
      type="button"
      class={styles.iconBtn}
      onClick={() => toggleTheme()}
      title={label()}
      aria-label={label()}
    >
      <span class={`${styles.track} ${isDark() ? styles.trackOn : ''}`} aria-hidden="true">
        <Icon name="moon" size={12} />
        <span class={styles.knob} />
      </span>
    </button>
  );
}
