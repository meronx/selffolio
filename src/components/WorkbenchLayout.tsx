import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  type JSX,
  type ParentProps,
} from 'solid-js';
import { t, type MessageKey } from '../i18n';
import { supportsSaveFilePicker } from '../services/fileSystem';
import {
  activeFileHandle,
  setActiveSection,
  workspace,
  type WorkbenchSection,
} from '../stores/portfolioStore';
import { PTransactionType } from '../types/portfolioModel';
import Icon, { type IconName } from './Icon';
import LanguageSwitcher from './LanguageSwitcher';
import ThemeButton from './ThemeButton';
import { SHORTCUT_LABELS, type ShortcutAction } from '../utils/shortcuts';
import styles from './WorkbenchLayout.module.css';
import ui from '../styles/ui.module.css';

export interface WorkbenchLayoutProps {
  onOpenFile: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onCloseFile: () => void;
  isOpening: boolean;
  isSaving: boolean;
  saveNotice?: string | null;
  error?: {
    code: string;
    message: string;
    details?: string;
  } | null;
  onDismissError?: () => void;
}

interface NavItem {
  section: WorkbenchSection;
  label: MessageKey;
  icon: IconName;
  count?: () => number;
}

const OVERVIEW_ITEM: NavItem = {
  section: 'holdings',
  label: 'nav.holdings',
  icon: 'overview',
};

const ACTIVITY_ITEMS: readonly NavItem[] = [
  {
    section: 'transactions',
    label: 'nav.transactions',
    icon: 'transactions',
  },
  {
    section: 'income',
    label: 'nav.income',
    icon: 'dividends',
  },
  {
    section: 'taxes',
    label: 'nav.taxes',
    icon: 'percent',
  },
];

const DATA_ITEMS: readonly NavItem[] = [
  {
    section: 'securities',
    label: 'nav.securities',
    icon: 'securities',
    count: () => workspace.client?.securities.length ?? 0,
  },
  {
    section: 'portfolios',
    label: 'nav.depots',
    icon: 'depot',
    count: () => workspace.client?.portfolios.length ?? 0,
  },
  {
    section: 'accounts',
    label: 'nav.accounts',
    icon: 'accounts',
    count: () => workspace.client?.accounts.length ?? 0,
  },
  {
    section: 'plans',
    label: 'nav.plans',
    icon: 'repeat',
    count: () => workspace.client?.plans.length ?? 0,
  },
];

const SETTINGS_ITEM: NavItem = {
  section: 'settings',
  label: 'nav.general',
  icon: 'settings',
};

const DESKTOP_QUERY = '(min-width: 900px)';

const APP_NAME = 'SelfFolio';

export default function WorkbenchLayout(
  props: ParentProps<WorkbenchLayoutProps>,
) {
  const [menuOpen, setMenuOpen] = createSignal(false);
  let sidebarRef: HTMLElement | undefined;
  let toggleRef: HTMLButtonElement | undefined;
  let mainRef: HTMLElement | undefined;
  let contentRef: HTMLDivElement | undefined;

  const activityCounts = createMemo(() => {
    const txs = workspace.client?.transactions ?? [];
    let income = 0;
    let taxes = 0;
    for (let i = 0; i < txs.length; i += 1) {
      const type = txs[i]!.type;
      if (
        type === PTransactionType.DIVIDEND ||
        type === PTransactionType.INTEREST ||
        type === PTransactionType.INTEREST_CHARGE
      ) {
        income += 1;
      } else if (type === PTransactionType.TAX || type === PTransactionType.TAX_REFUND) {
        taxes += 1;
      }
    }
    return { transactions: txs.length, income, taxes };
  });

  const navCount = (item: NavItem): number | null => {
    if (item.section === 'transactions') return activityCounts().transactions;
    if (item.section === 'income') return activityCounts().income;
    if (item.section === 'taxes') return activityCounts().taxes;
    return item.count ? item.count() : null;
  };

  const closeMenu = (returnFocusTo?: HTMLElement) => {
    if (!menuOpen()) return;
    setMenuOpen(false);
    returnFocusTo?.focus();
  };

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && menuOpen()) {
        closeMenu(toggleRef);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const media = window.matchMedia(DESKTOP_QUERY);
    const onMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) setMenuOpen(false);
    };
    media.addEventListener('change', onMediaChange);

    onCleanup(() => {
      window.removeEventListener('keydown', onKeyDown);
      media.removeEventListener('change', onMediaChange);
    });
  });

  createEffect(() => {
    if (!menuOpen()) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    contentRef?.setAttribute('inert', '');
    queueMicrotask(() =>
      sidebarRef?.querySelector<HTMLElement>('nav button')?.focus(),
    );
    onCleanup(() => {
      document.body.style.overflow = previous;
      contentRef?.removeAttribute('inert');
    });
  });

  createEffect(() => {
    const name = workspace.fileMeta?.fileName ?? t('wb.untitled');
    document.title = `${workspace.isDirty ? '• ' : ''}${name} · ${APP_NAME}`;
  });
  onCleanup(() => {
    document.title = APP_NAME;
  });

  const busy = () => props.isOpening || props.isSaving;

  const leaveMenu = () => {
    if (!menuOpen()) return;
    closeMenu(mainRef);
  };

  const selectSection = (section: WorkbenchSection) => {
    setActiveSection(section);
    leaveMenu();
  };

  const runAction = (action: () => void) => {
    leaveMenu();
    action();
  };

  const saveLabel = () => {
    if (props.isSaving) return t('wb.saving');
    if (activeFileHandle() !== null) return t('wb.save');
    return supportsSaveFilePicker() ? t('wb.save') : t('wb.export');
  };

  const fileName = () => workspace.fileMeta?.fileName ?? t('wb.untitled');

  const shortcut = (action: ShortcutAction) => (
    <kbd class={styles.kbd} aria-hidden="true">
      {SHORTCUT_LABELS[action]}
    </kbd>
  );

  const renderNavItem = (item: NavItem) => (
    <li>
      <button
        type="button"
        class={`${styles.navItem} ${
          workspace.activeSection === item.section ? styles.navItemActive : ''
        }`}
        aria-current={
          workspace.activeSection === item.section ? 'page' : undefined
        }
        onClick={() => selectSection(item.section)}
      >
        <Icon name={item.icon} size={18} />
        <span class={styles.navLabel}>{t(item.label)}</span>
        <Show when={navCount(item) !== null}>
          <span class={styles.navCount} aria-hidden="true">
            {navCount(item)}
          </span>
          <span class="sr-only">{`(${navCount(item)})`}</span>
        </Show>
      </button>
    </li>
  );

  const renderGroup = (id: string, label: string, children: JSX.Element) => (
    <div class={styles.navSection} role="group" aria-labelledby={id}>
      <p class={styles.navGroupLabel} id={id}>
        {label}
      </p>
      <ul class={styles.navList}>{children}</ul>
    </div>
  );

  const renderFileButton = (
    icon: IconName,
    label: string,
    action: ShortcutAction,
    onClick: () => void,
    highlight = false,
  ) => (
    <li>
      <button
        type="button"
        class={styles.navItem}
        disabled={busy()}
        onClick={() => runAction(onClick)}
        title={`${label} (${SHORTCUT_LABELS[action]})`}
      >
        <Icon name={icon} size={18} />
        <span class={styles.navLabel}>{label}</span>
        <Show when={highlight}>
          <span class={styles.dirtyDot} aria-hidden="true" />
        </Show>
        {shortcut(action)}
      </button>
    </li>
  );

  return (
    <div class={styles.shell}>
      <a
        class={styles.skipLink}
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          mainRef?.focus();
        }}
      >
        {t('wb.skipToContent')}
      </a>

      <aside
        id="app-sidebar"
        ref={sidebarRef}
        class={`${styles.sidebar} ${menuOpen() ? styles.sidebarOpen : ''}`}
      >
        <div class={styles.sideHeader}>
          <button
            type="button"
            class={styles.brand}
            onClick={() => selectSection('holdings')}
          >
            {APP_NAME}
          </button>
          <button
            type="button"
            class={styles.closeBtn}
            aria-label={t('common.close')}
            onClick={() => closeMenu(toggleRef)}
          >
            <Icon name="close" size={20} />
          </button>
        </div>

        <nav class={styles.sideNav} aria-label={t('wb.navAria')}>
          {renderGroup(
            'nav-group-portfolio',
            t('nav.groupPortfolio'),
            renderNavItem(OVERVIEW_ITEM),
          )}
          {renderGroup(
            'nav-group-activity',
            t('nav.groupActivity'),
            <For each={ACTIVITY_ITEMS}>{(item) => renderNavItem(item)}</For>,
          )}
          {renderGroup(
            'nav-group-data',
            t('nav.groupData'),
            <For each={DATA_ITEMS}>{(item) => renderNavItem(item)}</For>,
          )}
          {renderGroup(
            'nav-group-settings',
            t('nav.groupSettings'),
            renderNavItem(SETTINGS_ITEM),
          )}
          {renderGroup(
            'nav-group-file',
            t('nav.groupFile'),
            <>
              {renderFileButton(
                'folder',
                props.isOpening ? t('wb.opening') : t('wb.open'),
                'open',
                props.onOpenFile,
              )}
              {renderFileButton(
                'save',
                saveLabel(),
                'save',
                props.onSave,
                workspace.isDirty,
              )}
              <Show when={activeFileHandle() !== null}>
                {renderFileButton(
                  'saveAs',
                  t('wb.saveAs'),
                  'saveAs',
                  props.onSaveAs,
                )}
              </Show>
              {renderFileButton(
                'close',
                t('wb.close'),
                'close',
                props.onCloseFile,
              )}
            </>,
          )}
        </nav>

        <div class={styles.sideFooter}>
          <div class={styles.fileBlock}>
            <div class={styles.fileNameRow}>
              <span
                class={`${styles.fileDot} ${workspace.isDirty ? styles.fileDotDirty : ''}`}
                role="img"
                aria-label={workspace.isDirty ? t('wb.unsaved') : t('wb.allSaved')}
                title={workspace.isDirty ? t('wb.unsaved') : t('wb.allSaved')}
              />
              <p class={styles.fileName} title={fileName()}>
                {fileName()}
              </p>
            </div>
          </div>
          <div class={styles.footerTools}>
            <LanguageSwitcher />
            <ThemeButton />
          </div>
        </div>
      </aside>

      <Show when={menuOpen()}>
        <button
          type="button"
          class={styles.backdrop}
          aria-label={t('common.close')}
          tabindex="-1"
          onClick={() => closeMenu(toggleRef)}
        />
      </Show>

      <div class={styles.content} ref={contentRef}>
        <header class={styles.topBar}>
          <button
            type="button"
            ref={toggleRef}
            class={styles.menuBtn}
            aria-label={t('wb.menuToggle')}
            aria-expanded={menuOpen()}
            aria-controls="app-sidebar"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <Icon name="menu" size={22} />
          </button>
          <span class={styles.topTitle} title={fileName()}>
            {fileName()}
          </span>
          <Show when={workspace.isDirty}>
            <span
              class={styles.dirtyDot}
              role="img"
              aria-label={t('wb.unsaved')}
            />
          </Show>
          <button
            type="button"
            class={`${workspace.isDirty ? ui.btn : ui.btnOutline} ${ui.btnSm}`}
            disabled={busy()}
            onClick={() => props.onSave()}
          >
            {saveLabel()}
          </button>
        </header>

        <Show when={props.error}>
          {(err) => (
            <div class={`${ui.inlineError} ${styles.errorBanner}`} role="alert">
              <div class={styles.errorCopy}>
                <strong>{err().message}</strong>
                <Show when={err().details}>
                  {(details) => <span>{details()}</span>}
                </Show>
                <span>{t('common.errorCode', { code: err().code })}</span>
              </div>
              <Show when={props.onDismissError}>
                {(dismiss) => (
                  <button
                    type="button"
                    class={`${ui.btnOutline} ${ui.btnSm}`}
                    onClick={() => dismiss()()}
                  >
                    {t('common.close')}
                  </button>
                )}
              </Show>
            </div>
          )}
        </Show>

        <main id="main-content" ref={mainRef} class={styles.main} tabindex="-1">
          {props.children}
        </main>

        <nav class={styles.mobileBottomNav} aria-label={t('wb.navAria')}>
          <button
            type="button"
            class={`${styles.mobileBottomItem} ${
              workspace.activeSection === 'holdings' ? styles.mobileBottomItemActive : ''
            }`}
            onClick={() => setActiveSection('holdings')}
          >
            <Icon name="overview" size={20} />
            <span>{t('nav.holdings')}</span>
          </button>
          <button
            type="button"
            class={`${styles.mobileBottomItem} ${
              workspace.activeSection === 'transactions' ? styles.mobileBottomItemActive : ''
            }`}
            onClick={() => setActiveSection('transactions')}
          >
            <Icon name="transactions" size={20} />
            <span>{t('nav.transactions')}</span>
          </button>
          <button
            type="button"
            class={`${styles.mobileBottomItem} ${
              workspace.activeSection === 'securities' ? styles.mobileBottomItemActive : ''
            }`}
            onClick={() => setActiveSection('securities')}
          >
            <Icon name="securities" size={20} />
            <span>{t('nav.securities')}</span>
          </button>
          <button
            type="button"
            class={`${styles.mobileBottomItem} ${
              workspace.activeSection === 'income' ? styles.mobileBottomItemActive : ''
            }`}
            onClick={() => setActiveSection('income')}
          >
            <Icon name="dividends" size={20} />
            <span>{t('nav.income')}</span>
          </button>
        </nav>
      </div>

      <div class={styles.toastRegion} role="status" aria-live="polite">
        <Show when={props.saveNotice}>
          {(notice) => (
            <div class={styles.toast}>
              <Icon name="check" />
              <span>{notice()}</span>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}
