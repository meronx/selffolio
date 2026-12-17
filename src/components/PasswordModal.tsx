import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { t } from '../i18n';
import Icon from './Icon';
import styles from './Modal.module.css';
import ui from '../styles/ui.module.css';
import { trapFocus } from '../utils/focusTrap';

export type PasswordModalProps =
  | {
      mode: 'unlock';
      fileName: string;
      isBusy: boolean;
      errorMessage: string | null;
      onSubmitPassword: (password: string) => void;
      onCancel: () => void;
    }
  | {
      mode: 'configure';
      fileName: string;
      currentlyEncrypted: boolean;
      onSavePassword: (password: string) => void;
      onRemovePassword: () => void;
      onCancel: () => void;
    };

const MIN_NEW_PASSWORD_LENGTH = 8;

export default function PasswordModal(props: PasswordModalProps) {
  const [password, setPassword] = createSignal('');
  const [confirmPassword, setConfirmPassword] = createSignal('');
  const [localError, setLocalError] = createSignal<string | null>(null);
  let inputRef: HTMLInputElement | undefined;

  const isBusy = () => (props.mode === 'unlock' ? props.isBusy : false);

  createEffect(() => {
    props.mode;
    setPassword('');
    setConfirmPassword('');
    setLocalError(null);
  });

  onMount(() => {
    inputRef?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isBusy()) {
        props.onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    setLocalError(null);

    if (props.mode === 'unlock') {
      if (!password()) {
        setLocalError(t('pw.errEmpty'));
        return;
      }
      props.onSubmitPassword(password());
      return;
    }

    if (password().length < MIN_NEW_PASSWORD_LENGTH) {
      setLocalError(t('pw.errShort'));
      return;
    }
    if (password() !== confirmPassword()) {
      setLocalError(t('pw.errMismatch'));
      return;
    }
    props.onSavePassword(password());
  };

  const displayedError = () => {
    if (localError()) return localError();
    if (props.mode === 'unlock') return props.errorMessage;
    return null;
  };

  return (
    <div
      ref={trapFocus}
      class={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pw-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy()) {
          props.onCancel();
        }
      }}
    >
      <div class={`${styles.dialog} ${styles.sizeSm} ${styles.padded}`}>
        <div class={styles.dialogHeader}>
          <div class={styles.iconWrap} aria-hidden="true">
            <Icon name="lock" size={20} />
          </div>
          <div class={styles.headerCopy}>
            <h2 id="pw-modal-title">
              {props.mode === 'unlock'
                ? t('pw.unlockTitle')
                : t('pw.configureTitle')}
            </h2>
            <p>
              {props.mode === 'unlock'
                ? t('pw.unlockText', { file: props.fileName })
                : t('pw.configureText', { file: props.fileName })}
            </p>
          </div>
        </div>

        <form class={styles.form} onSubmit={handleSubmit}>
          <Show when={displayedError()}>
            {(msg) => (
              <div class={ui.inlineError} role="alert">
                {msg()}
              </div>
            )}
          </Show>

          <div class={ui.field}>
            <label for="portfolio-password">{t('pw.label')}</label>
            <input
              ref={(el) => (inputRef = el)}
              id="portfolio-password"
              type="password"
              autocomplete={
                props.mode === 'unlock' ? 'current-password' : 'new-password'
              }
              value={password()}
              onInput={(e) => setPassword(e.currentTarget.value)}
            />
          </div>

          <Show when={props.mode === 'configure'}>
            <div class={ui.field}>
              <label for="portfolio-password-confirm">
                {t('pw.confirmLabel')}
              </label>
              <input
                id="portfolio-password-confirm"
                type="password"
                autocomplete="new-password"
                value={confirmPassword()}
                onInput={(e) => setConfirmPassword(e.currentTarget.value)}
              />
            </div>
          </Show>

          <div class={styles.actions}>
            <Show when={props.mode === 'configure' && props.currentlyEncrypted}>
              <button
                type="button"
                class={ui.btnDanger}
                onClick={() => {
                  if (props.mode === 'configure') {
                    props.onRemovePassword();
                  }
                }}
              >
                {t('pw.remove')}
              </button>
            </Show>

            <div class={styles.actionGroup}>
              <button
                type="button"
                class={ui.btnOutline}
                disabled={isBusy()}
                onClick={() => props.onCancel()}
              >
                {t('pw.cancel')}
              </button>

              <button
                type="submit"
                class={ui.btn}
                disabled={isBusy()}
              >
                {props.mode === 'unlock'
                  ? props.isBusy
                    ? t('pw.unlocking')
                    : t('pw.unlock')
                  : t('pw.set')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
