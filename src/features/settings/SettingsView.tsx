import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import Icon from '../../components/Icon';
import { Card, PageHeader } from '../../components/ListUi';
import { t } from '../../i18n';
import {
  exchangeRates,
  fxStatus,
  fxUnsupported,
  fxUpdated,
  setManualExchangeRates,
  setReportingCurrency,
  workspace,
} from '../../stores/portfolioStore';
import editorStyles from '../../styles/ui.module.css';
import { formatIsoDate as isoDay } from '../../utils/format';
import { availableCurrencies, defaultCurrency } from '../../utils/analytics';
import { foreignCurrencies, parseRateInput, rateToQuoteUnits } from '../../utils/fx';
import { quoteUnitsToString } from '../../utils/units';
import styles from './SettingsView.module.css';

const formatRate = (rate: bigint) =>
  quoteUnitsToString(rateToQuoteUnits(rate), { minFractionDigits: 4 });

export default function SettingsView(props: { onConfigureEncryption: () => void }) {
  const base = () => exchangeRates().base;

  const isEncrypted = () => workspace.fileMeta?.isEncrypted ?? false;
  const algorithm = () =>
    workspace.fileMeta?.encryptionKdf === 'pp-native-aes128' ? 'AES-128' : 'AES-256';
  const encryptionText = () =>
    isEncrypted() ? t('settings.encOn', { algorithm: algorithm() }) : t('settings.encOff');

  const currencies = createMemo(() =>
    workspace.client ? availableCurrencies(workspace.client) : [],
  );
  const reporting = createMemo(() =>
    workspace.client ? defaultCurrency(workspace.client, currencies()) : 'EUR',
  );

  const foreign = createMemo(() =>
    workspace.client ? foreignCurrencies(workspace.client) : [],
  );

  const initialDrafts = () =>
    Object.fromEntries(
      foreign().map((cur) => {
        const rate = exchangeRates().manual.get(cur);
        return [cur, rate !== undefined ? formatRate(rate) : ''];
      }),
    );
  const [drafts, setDrafts] = createSignal<Record<string, string>>(initialDrafts());
  const [error, setError] = createSignal<string | null>(null);
  const [saved, setSaved] = createSignal(false);
  let savedTimer: number | undefined;
  onCleanup(() => window.clearTimeout(savedTimer));

  createEffect(
    on(
      [() => workspace.client, () => exchangeRates().manual],
      () => {
        setDrafts(initialDrafts());
        setError(null);
      },
      { defer: true },
    ),
  );

  const latestOf = (map: ReadonlyMap<string, readonly { epochMs: number; rate: bigint }[]>, cur: string) => {
    const points = map.get(cur);
    return points?.[points.length - 1] ?? null;
  };

  const describePoint = (point: { epochMs: number; rate: bigint }) =>
    t('fx.fromBookings', { rate: formatRate(point.rate), date: isoDay(point.epochMs) });

  const handleSave = (event: SubmitEvent) => {
    event.preventDefault();
    const result: Record<string, string | null> = {};
    for (const currency of foreign()) {
      const text = (drafts()[currency] ?? '').trim();
      if (text === '') {
        result[currency] = null;
        continue;
      }
      const rate = parseRateInput(text);
      if (rate === null) {
        setError(t('fx.errInvalid', { currency }));
        setSaved(false);
        return;
      }
      result[currency] = quoteUnitsToString(rateToQuoteUnits(rate), {
        decimalSeparator: '.',
      });
    }
    setError(null);
    setManualExchangeRates(result);
    setSaved(true);
    window.clearTimeout(savedTimer);
    savedTimer = window.setTimeout(() => setSaved(false), 3000);
  };

  return (
    <div class={editorStyles.viewFrame}>
      <PageHeader title={t('nav.settings')} />

      <div class={editorStyles.pageBody}>
        <section class={editorStyles.section} aria-labelledby="settings-overview">
          <div class={editorStyles.sectionHeader}>
            <h2 id="settings-overview">{t('settings.overview')}</h2>
          </div>
          <Card>
            <dl class={styles.overview}>
              <div>
                <dt>{t('settings.ovBase')}</dt>
                <dd>{base()}</dd>
              </div>
              <div>
                <dt>{t('settings.ovReporting')}</dt>
                <dd>{reporting()}</dd>
              </div>
              <div>
                <dt>{t('settings.ovRates')}</dt>
                <dd>
                  {fxStatus() === 'ok'
                    ? t('fx.status.ok', { date: fxUpdated() ?? '–' })
                    : t(`fx.status.${fxStatus()}`)}
                </dd>
              </div>
              <div>
                <dt>{t('settings.ovEncryption')}</dt>
                <dd>{encryptionText()}</dd>
              </div>
            </dl>
          </Card>
        </section>

        <section class={editorStyles.section} aria-labelledby="settings-reporting">
          <div class={editorStyles.sectionHeader}>
            <h2 id="settings-reporting">{t('settings.reportingTitle')}</h2>
          </div>
          <Card>
            <div class={editorStyles.cardBody}>
              <p class={editorStyles.intro}>{t('settings.reportingIntro')}</p>
              <div class={`${editorStyles.field} ${styles.fieldNarrow}`}>
                <label for="settings-reporting-currency">
                  {t('settings.reportingLabel')}
                </label>
                <select
                  id="settings-reporting-currency"
                  value={reporting()}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setReportingCurrency(value === base() ? null : value);
                  }}
                >
                  <For each={currencies()}>
                    {(cur) => <option value={cur}>{cur}</option>}
                  </For>
                </select>
              </div>
            </div>
          </Card>
        </section>

        <section class={editorStyles.section} aria-labelledby="settings-fx">
          <div class={editorStyles.sectionHeader}>
            <h2 id="settings-fx">{t('fx.title')}</h2>
          </div>
          <Card>
            <form class={editorStyles.cardBody} onSubmit={handleSave}>
              <p class={editorStyles.intro}>{t('fx.intro')}</p>
              <Show when={error()}>
                {(msg) => (
                  <div class={editorStyles.inlineError} role="alert">
                    {msg()}
                  </div>
                )}
              </Show>
              <Show
                when={foreign().length > 0}
                fallback={<p class={editorStyles.intro}>{t('fx.none')}</p>}
              >
                <table class={editorStyles.dataTable}>
                  <thead>
                    <tr>
                      <th>{t('common.currency')}</th>
                      <th>{t('fx.colEcb')}</th>
                      <th>{t('fx.colFromBookings')}</th>
                      <th>{t('fx.colManual', { base: base() })}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={foreign()}>
                      {(currency) => (
                        <tr style={{ cursor: 'default' }}>
                          <td class={editorStyles.mPrimary}>
                            <span class={editorStyles.badge}>{currency}</span>
                          </td>
                          <td class={editorStyles.mMetric} data-label={t('fx.colEcb')}>
                            <Show
                              when={latestOf(exchangeRates().online, currency)}
                              fallback={
                                fxUnsupported().includes(currency)
                                  ? t('fx.unsupported')
                                  : '–'
                              }
                            >
                              {(point) => describePoint(point())}
                            </Show>
                          </td>
                          <td class={editorStyles.mMetric} data-label={t('fx.colFromBookings')}>
                            <Show
                              when={latestOf(exchangeRates().derived, currency)}
                              fallback="–"
                            >
                              {(point) => describePoint(point())}
                            </Show>
                          </td>
                          <td class={editorStyles.mHero}>
                            <span class={editorStyles.mMobileLabel}>
                              {t('fx.colManual', { base: base() })}
                            </span>
                            <input
                              class={`${editorStyles.input} ${editorStyles.monoInput} ${styles.rateInput}`}
                              type="text"
                              inputmode="decimal"
                              aria-label={`${currency} → ${base()}`}
                              value={drafts()[currency] ?? ''}
                              onInput={(e) => {
                                const value = e.currentTarget.value;
                                setDrafts((prev) => ({ ...prev, [currency]: value }));
                              }}
                            />
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
                <p class={editorStyles.hint}>{t('fx.saveHint', { base: base() })}</p>
                <div class={styles.actions}>
                  <Show when={saved()}>
                    <span class={styles.saved} role="status">
                      {t('settings.saved')}
                    </span>
                  </Show>
                  <button type="submit" class={editorStyles.btn}>
                    {t('common.applyChanges')}
                  </button>
                </div>
              </Show>
            </form>
          </Card>
        </section>

        <section class={editorStyles.section} aria-labelledby="settings-encryption">
          <div class={editorStyles.sectionHeader}>
            <h2 id="settings-encryption">{t('settings.encTitle')}</h2>
          </div>
          <Card>
            <div class={editorStyles.cardBody}>
              <p class={editorStyles.intro}>{t('settings.encIntro')}</p>
              <div class={styles.actions}>
                <span class={`${editorStyles.intro} ${styles.status}`}>{encryptionText()}</span>
                <button
                  type="button"
                  class={editorStyles.btnOutline}
                  onClick={props.onConfigureEncryption}
                >
                  <Icon name="lock" />
                  {isEncrypted() ? t('settings.encChange') : t('settings.encSet')}
                </button>
              </div>
            </div>
          </Card>
        </section>
      </div>
    </div>
  );
}
