import { onCleanup, onMount, Show } from 'solid-js';
import { t } from '../i18n';
import Icon from './Icon';
import styles from './Modal.module.css';
import ui from '../styles/ui.module.css';
import { trapFocus } from '../utils/focusTrap';

export interface ConfirmModalProps {
  title: string;
  message: string;
  relatedCount?: number;
  confirmLabel?: string;
  isDanger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal(props: ConfirmModalProps) {
  let cancelRef: HTMLButtonElement | undefined;

  onMount(() => {
    cancelRef?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        props.onCancel();
      }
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
      aria-labelledby="confirm-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          props.onCancel();
        }
      }}
    >
      <div class={`${styles.dialog} ${styles.sizeSm} ${styles.padded}`}>
        <div class={styles.dialogHeader}>
          <div
            class={`${styles.iconWrap} ${props.isDanger !== false ? styles.iconDanger : ''}`}
            aria-hidden="true"
          >
            <Icon name="trash" size={20} />
          </div>
          <div class={styles.headerCopy}>
            <h2 id="confirm-modal-title">{props.title}</h2>
            <p>{props.message}</p>
            <Show when={props.relatedCount !== undefined && props.relatedCount > 0}>
              <p class={styles.relatedNote}>
                {t('delete.relatedTransactions', { count: props.relatedCount! })}
              </p>
            </Show>
          </div>
        </div>

        <div class={styles.actions}>
          <button
            type="button"
            class={ui.btnOutline}
            ref={(el) => (cancelRef = el)}
            onClick={() => props.onCancel()}
          >
            {t('delete.cancel')}
          </button>
          <button
            type="button"
            class={props.isDanger !== false ? ui.btnDanger : ui.btn}
            onClick={() => {
              props.onConfirm();
            }}
          >
            {props.confirmLabel ?? t('common.delete')}
          </button>
        </div>
      </div>
    </div>
  );
}
