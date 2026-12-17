import { createSignal, For, Show } from 'solid-js';
import { supportsFileSystemAccess } from '../services/fileSystem';
import { t } from '../i18n';
import Icon from './Icon';
import LanguageSwitcher from './LanguageSwitcher';
import ThemeButton from './ThemeButton';
import styles from './WelcomeScreen.module.css';
import ui from '../styles/ui.module.css';

export interface WelcomeScreenProps {
  isLoading: boolean;
  error: {
    code: string;
    message: string;
    details?: string;
  } | null;
  onOpenFile: () => void;
  onDropFile: (file: File) => void;
  onCreateNew: () => void;
}

const FEATURES = [
  { title: 'welcome.f1Title', text: 'welcome.f1Text' },
  { title: 'welcome.f2Title', text: 'welcome.f2Text' },
  { title: 'welcome.f3Title', text: 'welcome.f3Text' },
] as const;

export default function WelcomeScreen(props: WelcomeScreenProps) {
  const [isDragging, setIsDragging] = createSignal(false);
  const [isDemoLoading, setIsDemoLoading] = createSignal(false);
  const [demoError, setDemoError] = createSignal<string | null>(null);

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    if (props.isLoading) return;
    setDemoError(null);
    const file = event.dataTransfer?.files[0];
    if (file) {
      props.onDropFile(file);
    }
  };

  const handleLoadDemo = async () => {
    if (props.isLoading || isDemoLoading()) return;
    setIsDemoLoading(true);
    setDemoError(null);
    try {
      const { DEMO_PORTFOLIO_BASE64 } = await import('../data/demoPortfolio');
      const binary = atob(DEMO_PORTFOLIO_BASE64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const file = new File([bytes], 'demo.portfolio', {
        type: 'application/octet-stream',
      });
      props.onDropFile(file);
    } catch {
      setDemoError(t('welcome.demoError'));
    } finally {
      setIsDemoLoading(false);
    }
  };

  return (
    <div class={styles.page}>
      <header class={styles.topbar}>
        <div class={styles.topbarInner}>
          <p class={styles.brand}>
            <span class={styles.brandName}>SelfFolio</span>
          </p>
          <div class={styles.tools}>
            <LanguageSwitcher />
            <ThemeButton />
          </div>
        </div>
      </header>

      <main class={styles.main}>
        <section class={styles.hero} aria-labelledby="welcome-heading">
          <h1 id="welcome-heading" class={styles.headline}>
            {t('welcome.title')}
          </h1>
          <p class={styles.lead}>
            {t('welcome.leadPre')}
            <code>.portfolio</code>
            {t('welcome.leadPost')}
          </p>
        </section>

        <section
          class={`${styles.dropzone} ${isDragging() ? styles.dragging : ''}`}
          aria-label={t('welcome.dropAria')}
          aria-busy={props.isLoading || isDemoLoading()}
          onClick={(e) => {
            if (e.target === e.currentTarget && !props.isLoading) {
              setDemoError(null);
              props.onOpenFile();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!props.isLoading) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
        >
          <div class={styles.dropIcon} aria-hidden="true">
            <Icon name="docArrowUp" size={20} />
          </div>
          <p class={styles.dropTitle}>
            {isDragging() ? t('welcome.dropRelease') : t('welcome.dropHere')}
          </p>
          <p class={styles.dropHint}>{t('welcome.dropHint')}</p>

          <div class={styles.actionButtons}>
            <button
              type="button"
              class={`${ui.btn} ${ui.btnLg}`}
              disabled={props.isLoading}
              onClick={(e) => {
                e.stopPropagation();
                setDemoError(null);
                props.onOpenFile();
              }}
            >
              {props.isLoading ? t('welcome.loading') : t('welcome.open')}
            </button>
            <button
              type="button"
              class={`${ui.btnOutline} ${ui.btnLg}`}
              disabled={props.isLoading || isDemoLoading()}
              onClick={(e) => {
                e.stopPropagation();
                void handleLoadDemo();
              }}
            >
              {isDemoLoading() ? t('welcome.loading') : t('welcome.demo')}
            </button>
          </div>

          <p class={styles.storageNote}>
            {supportsFileSystemAccess()
              ? t('welcome.footerFsa')
              : t('welcome.footerDownload')}
          </p>

          <div class={styles.status} role="status" aria-live="polite">
            <Show when={props.isLoading || isDemoLoading()}>
              <span class={styles.spinner} aria-hidden="true" />
              {t('welcome.loadingStatus')}
            </Show>
          </div>

          <Show when={props.error} fallback={
            <Show when={demoError()}>
              {(msg) => (
                <div class={`${ui.inlineError} ${styles.errorBox}`} role="alert">
                  <strong>{msg()}</strong>
                </div>
              )}
            </Show>
          }>
            {(err) => (
              <div class={`${ui.inlineError} ${styles.errorBox}`} role="alert">
                <strong>{err().message}</strong>
                <Show when={err().details}>
                  {(details) => <span>{details()}</span>}
                </Show>
                <span class={styles.errorCode}>
                  {t('common.errorCode', { code: err().code })}
                </span>
              </div>
            )}
          </Show>
        </section>

        <p class={styles.alternative}>
          <span>{t('welcome.noFile')}</span>
          <button
            type="button"
            class={styles.textTrigger}
            disabled={props.isLoading}
            onClick={() => props.onCreateNew()}
          >
            {t('welcome.createEmpty')}
          </button>
        </p>

        <ul class={styles.features}>
          <For each={FEATURES}>
            {(feature) => (
              <li class={styles.card}>
                <h2 class={styles.cardTitle}>{t(feature.title)}</h2>
                <p class={styles.cardText}>{t(feature.text)}</p>
              </li>
            )}
          </For>
        </ul>
      </main>
    </div>
  );
}
