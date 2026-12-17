import { onCleanup, onMount } from 'solid-js';
import { t } from '../i18n';
import Icon from './Icon';
import styles from './Modal.module.css';
import ui from '../styles/ui.module.css';
import { trapFocus } from '../utils/focusTrap';

export default function UnsavedChangesModal(props: {
  fileName: string;
  isBusy: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  let saveRef: HTMLButtonElement | undefined;

  onMount(() => {
    saveRef?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !props.isBusy) props.onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  return (
    <div
      ref={trapFocus}
      class={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsaved-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !props.isBusy) props.onCancel();
      }}
    >
      <div class={`${styles.dialog} ${styles.sizeSm} ${styles.padded}`}>
        <div class={styles.dialogHeader}>
          <div class={styles.iconWrap} aria-hidden="true">
            <Icon name="save" size={20} />
          </div>
          <div class={styles.headerCopy}>
            <h2 id="unsaved-modal-title">{t('close.title')}</h2>
            <p>{t('close.message', { file: props.fileName })}</p>
          </div>
        </div>
        <div class={styles.actions}>
          <button
            type="button"
            class={ui.btnOutline}
            disabled={props.isBusy}
            onClick={() => props.onCancel()}
          >
            {t('delete.cancel')}
          </button>
          <button
            type="button"
            class={ui.btnDanger}
            disabled={props.isBusy}
            onClick={() => props.onDiscard()}
          >
            {t('close.discard')}
          </button>
          <button
            type="button"
            class={ui.btn}
            ref={(el) => (saveRef = el)}
            disabled={props.isBusy}
            onClick={() => props.onSave()}
          >
            {props.isBusy ? t('wb.saving') : t('close.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
