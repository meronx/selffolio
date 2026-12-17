import { For, Show } from 'solid-js';
import Icon from '../../components/Icon';
import { Card, MobileTableBar, SortableTh } from '../../components/ListUi';
import { t } from '../../i18n';
import styles from '../../styles/ui.module.css';
import type { SortControl } from '../../utils/sorting';
import { nanoToSharesString } from '../../utils/units';

export type HoldingSortKey =
  | 'name'
  | 'shares'
  | 'price'
  | 'cost'
  | 'value'
  | 'gain'
  | 'weight';

export interface ListLine {
  key: string;
  name: string;
  sub: string | null;
  splitLabel: string | null;
  securityUuid: string | null;
  accountUuid: string | null;
  sharesNano: bigint | null;
  priceDisplay: string | null;
  priceSort: bigint | null;
  costHecto: bigint | null;
  valueHecto: bigint | null;
  gainHecto: bigint | null;
  gainPercent: number | null;
}

export interface ListGroup {
  key: string;
  name: string;
  color: string | null;
  valueHecto: bigint | null;
  costHecto: bigint | null;
  gainHecto: bigint | null;
  gainPercent: number | null;
  lines: ListLine[];
}

function weightPercent(value: bigint | null, total: bigint): number | null {
  if (value === null || total <= 0n) return null;
  return Number((value * 10_000n) / total) / 100;
}

export default function AssetGroupList(props: {
  groups: ListGroup[];
  totalHecto: bigint;
  sort: SortControl<HoldingSortKey>;
  expanded: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onOpenSecurity: (securityUuid: string) => void;
  onOpenTransactions: (securityUuid: string) => void;
  onOpenAccount: (accountUuid: string) => void;
  onOpenAccountTransactions: (accountUuid: string) => void;
  money: (hecto: bigint) => string;
  signed: (hecto: bigint) => string;
  percent: (value: number, signed?: boolean) => string;
}) {
  const gainClass = (gain: bigint | null) =>
    gain === null || gain === 0n
      ? ''
      : gain > 0n
        ? styles.positiveNum
        : styles.negativeNum;

  const deltaBadgeClass = (gain: bigint | null) =>
    gain === null || gain === 0n
      ? styles.deltaBadge
      : gain > 0n
        ? `${styles.deltaBadge} ${styles.deltaBadgeUp}`
        : `${styles.deltaBadge} ${styles.deltaBadgeDown}`;

  const gainCell = (gain: bigint | null, percent: number | null) => (
    <Show when={gain !== null} fallback="–">
      <div class={styles.nameCell}>
        <span>{props.signed(gain!)}</span>
        <Show when={percent !== null}>
          <span class={deltaBadgeClass(gain)}>{props.percent(percent!, true)}</span>
        </Show>
      </div>
    </Show>
  );

  const weightCell = (value: bigint | null) => {
    const w = weightPercent(value, props.totalHecto);
    return w === null ? '–' : props.percent(w);
  };

  return (
    <Card>
      <MobileTableBar
        sort={props.sort}
        sortOptions={[
          { key: 'name', label: t('dash.colAssetClass'), defaultDirection: 'asc' },
          { key: 'value', label: t('holdings.colMarketValue'), defaultDirection: 'desc' },
          { key: 'gain', label: t('dash.colGain'), defaultDirection: 'desc' },
          { key: 'cost', label: t('dash.colCost'), defaultDirection: 'desc' },
          { key: 'weight', label: t('dash.colWeight'), defaultDirection: 'desc' },
          { key: 'shares', label: t('holdings.colShares'), defaultDirection: 'desc' },
          { key: 'price', label: t('holdings.colLatestPrice'), defaultDirection: 'desc' },
        ]}
      />
      <table class={styles.dataTable}>
        <thead>
          <tr>
            <SortableTh label={t('dash.colAssetClass')} sortKey="name" sort={props.sort} />
            <SortableTh label={t('holdings.colShares')} sortKey="shares" sort={props.sort} numeric />
            <SortableTh label={t('holdings.colLatestPrice')} sortKey="price" sort={props.sort} numeric />
            <SortableTh label={t('dash.colCost')} sortKey="cost" sort={props.sort} numeric />
            <SortableTh label={t('holdings.colMarketValue')} sortKey="value" sort={props.sort} numeric />
            <SortableTh label={t('dash.colGain')} sortKey="gain" sort={props.sort} numeric />
            <SortableTh label={t('dash.colWeight')} sortKey="weight" sort={props.sort} numeric />
            <th class={styles.actionsCol} />
          </tr>
        </thead>
        <tbody>
          <For each={props.groups}>
            {(group) => {
              const open = () => props.expanded.has(group.key);
              return (
                <>
                  <tr
                    class={styles.groupRow}
                    onClick={() => props.onToggle(group.key)}
                  >
                    <td class={styles.mPrimary}>
                      <button
                        type="button"
                        class={styles.groupToggle}
                        aria-expanded={open()}
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onToggle(group.key);
                        }}
                      >
                        <span
                          class={`${styles.chevron} ${open() ? styles.chevronOpen : ''}`}
                        >
                          <Icon name="chevronRight" />
                        </span>
                        <span
                          class={styles.colorDot}
                          style={{
                            'background-color': group.color ?? 'var(--border-strong)',
                          }}
                          aria-hidden="true"
                        />
                        <span>{group.name}</span>
                        <span class={styles.badge}>{group.lines.length}</span>
                      </button>
                    </td>
                    <td />
                    <td />
                    <td
                      class={`${styles.num} ${group.costHecto !== null ? styles.mMetric : styles.mHide}`}
                      data-label={t('dash.colCost')}
                    >
                      {group.costHecto !== null ? props.money(group.costHecto) : '–'}
                    </td>
                    <td class={`${styles.num} ${styles.mHero}`}>
                      {group.valueHecto !== null ? props.money(group.valueHecto) : '–'}
                    </td>
                    <td
                      class={`${styles.num} ${gainClass(group.gainHecto)} ${
                        group.gainHecto !== null ? styles.mMetric : styles.mHide
                      }`}
                      data-label={t('dash.colGain')}
                    >
                      {gainCell(group.gainHecto, group.gainPercent)}
                    </td>
                    <td
                      class={`${styles.num} ${styles.mMetric}`}
                      data-label={t('dash.colWeight')}
                    >
                      {weightCell(group.valueHecto)}
                    </td>
                    <td class={styles.actionsCol} />
                  </tr>

                  <Show when={open()}>
                    <For each={group.lines}>
                      {(line) => (
                        <tr
                          class={styles.childRow}
                          style={
                            line.securityUuid || line.accountUuid
                              ? undefined
                              : { cursor: 'default' }
                          }
                          onClick={() => {
                            if (line.securityUuid) props.onOpenSecurity(line.securityUuid);
                            else if (line.accountUuid) props.onOpenAccount(line.accountUuid);
                          }}
                        >
                          <td class={styles.mPrimary}>
                            <div class={styles.nameCell}>
                              <span class={styles.primaryCell}>
                                {line.name}
                                <Show when={line.splitLabel}>
                                  <span class={styles.subText}> · {line.splitLabel}</span>
                                </Show>
                              </span>
                              <Show when={line.sub}>
                                <span class={styles.subText}>{line.sub}</span>
                              </Show>
                            </div>
                          </td>
                          <td
                            class={`${styles.num} ${line.sharesNano !== null ? styles.mMetric : styles.mHide}`}
                            data-label={t('holdings.colShares')}
                          >
                            {line.sharesNano !== null
                              ? nanoToSharesString(line.sharesNano)
                              : ''}
                          </td>
                          <td
                            class={`${styles.num} ${line.priceDisplay !== null ? styles.mMetric : styles.mHide}`}
                            data-label={t('holdings.colLatestPrice')}
                          >
                            {line.priceDisplay ?? ''}
                          </td>
                          <td
                            class={`${styles.num} ${line.costHecto !== null ? styles.mMetric : styles.mHide}`}
                            data-label={t('dash.colCost')}
                          >
                            {line.costHecto !== null ? props.money(line.costHecto) : '–'}
                          </td>
                          <td class={`${styles.num} ${styles.mHero}`}>
                            {line.valueHecto !== null ? props.money(line.valueHecto) : '–'}
                          </td>
                          <td
                            class={`${styles.num} ${gainClass(line.gainHecto)} ${
                              line.gainHecto !== null ? styles.mMetric : styles.mHide
                            }`}
                            data-label={t('dash.colGain')}
                          >
                            {gainCell(line.gainHecto, line.gainPercent)}
                          </td>
                          <td
                            class={`${styles.num} ${styles.mMetric}`}
                            data-label={t('dash.colWeight')}
                          >
                            {weightCell(line.valueHecto)}
                          </td>
                          <td class={styles.actionsCol}>
                            <Show when={line.securityUuid || line.accountUuid}>
                              <div class={styles.rowActions}>
                                <button
                                  type="button"
                                  class={`${styles.btnOutline} ${styles.btnSm} ${styles.btnIcon}`}
                                  aria-label={`${t('holdings.txQuick')}: ${line.name}`}
                                  title={t('holdings.txQuick')}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (line.securityUuid) props.onOpenTransactions(line.securityUuid);
                                    else props.onOpenAccountTransactions(line.accountUuid!);
                                  }}
                                >
                                  <Icon name="transactions" />
                                </button>
                              </div>
                            </Show>
                          </td>
                        </tr>
                      )}
                    </For>
                  </Show>
                </>
              );
            }}
          </For>
        </tbody>
      </table>
    </Card>
  );
}
