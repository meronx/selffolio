import { createMemo, createSignal, For, Show } from 'solid-js';
import ConfirmModal from '../../components/ConfirmModal';
import SecurityLink from '../../components/SecurityLink';
import {
  Card,
  DeleteButton,
  EditButton,
  EditorHeader,
  MobileTableBar,
  PageHeader,
  PrimaryAction,
  SortableTh,
} from '../../components/ListUi';
import { t } from '../../i18n';
import {
  accountMap,
  addInvestmentPlan,
  deleteInvestmentPlans,
  generateDuePlans,
  portfolioMap,
  securityMap,
  updateInvestmentPlan,
  workspace,
  type PlanRunSummary,
} from '../../stores/portfolioStore';
import styles from '../../styles/ui.module.css';
import { PInvestmentPlanType, type PInvestmentPlan } from '../../types/portfolioModel';
import {
  WEEKS_THRESHOLD,
  dueCount,
  nextDueDay,
  planCurrency,
  planProblem,
} from '../../utils/investmentPlans';
import { createSort, sortRows } from '../../utils/sorting';
import {
  UnitConversionError,
  amountStringToHecto,
  epochDayToIsoDate,
  formatCurrencyHecto,
  hectoToAmountString,
  isoDateToEpochDay,
} from '../../utils/units';
import localStyles from './PlansView.module.css';

const TYPE_LABELS: Record<PInvestmentPlanType, Parameters<typeof t>[0]> = {
  [PInvestmentPlanType.PURCHASE_OR_DELIVERY]: 'plans.typePurchase',
  [PInvestmentPlanType.DEPOSIT]: 'tx.type.deposit',
  [PInvestmentPlanType.REMOVAL]: 'tx.type.removal',
  [PInvestmentPlanType.INTEREST]: 'tx.type.interest',
};

const todayDay = () => Math.floor(Date.now() / 86_400_000);

export default function PlansView() {
  const [mode, setMode] = createSignal<'list' | 'edit'>('list');
  const [editIndex, setEditIndex] = createSignal<number | null>(null);
  const [isNewRecord, setIsNewRecord] = createSignal(false);
  const [summary, setSummary] = createSignal<PlanRunSummary | null>(null);
  const [confirmIndex, setConfirmIndex] = createSignal<number | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  const rows = createMemo(() => {
    const client = workspace.client;
    if (!client) return [];
    const today = todayDay();
    return client.plans.map((plan, index) => ({
      plan,
      index,
      next: nextDueDay(client, plan),
      due: dueCount(client, plan, today),
      problem: planProblem(plan),
    }));
  });

  const totalDue = createMemo(() =>
    rows().reduce((sum, row) => sum + (row.problem === null ? row.due : 0), 0),
  );

  type SortKey = 'name' | 'type' | 'target' | 'amount';
  const sort = createSort<SortKey>();

  const targetName = (plan: PInvestmentPlan) =>
    plan.type === PInvestmentPlanType.PURCHASE_OR_DELIVERY
      ? (portfolioMap().get(plan.portfolio ?? '')?.name ?? '')
      : (accountMap().get(plan.account ?? '')?.name ?? '');

  const sortedRows = createMemo(() =>
    sortRows(rows(), sort.state(), {
      name: (row) => row.plan.name,
      type: (row) => t(TYPE_LABELS[row.plan.type]),
      target: (row) => targetName(row.plan),
      amount: (row) => row.plan.amount,
    }),
  );

  const intervalLabel = (interval: number) => {
    if (interval >= WEEKS_THRESHOLD) {
      const weeks = interval - WEEKS_THRESHOLD;
      return weeks === 1
        ? t('plans.intervalWeekly')
        : t('plans.intervalEveryWeeks', { count: weeks });
    }
    return interval === 1
      ? t('plans.intervalMonthly')
      : t('plans.intervalEveryMonths', { count: interval });
  };

  const money = (plan: PInvestmentPlan, hecto: bigint) =>
    formatCurrencyHecto(hecto, workspace.client ? planCurrency(workspace.client, plan) : '');

  const runGeneration = (indices?: number[]) => {
    setSummary(generateDuePlans({ indices }));
  };

  const errorText = (
    err: NonNullable<PlanRunSummary['errors']>[number],
  ): string => {
    if (err.kind === 'missingPrice') {
      return t('plans.errMissingPrice', {
        security: err.securityName ?? '',
        plan: err.planName,
      });
    }
    if (err.kind === 'missingRate') return t('plans.errMissingRate', { plan: err.planName });
    return t('plans.errInvalid', { plan: err.planName });
  };

  const [nameDraft, setNameDraft] = createSignal('');
  const [typeDraft, setTypeDraft] = createSignal<PInvestmentPlanType>(
    PInvestmentPlanType.PURCHASE_OR_DELIVERY,
  );
  const [securityDraft, setSecurityDraft] = createSignal('');
  const [portfolioDraft, setPortfolioDraft] = createSignal('');
  const [accountDraft, setAccountDraft] = createSignal('');
  const [amountDraft, setAmountDraft] = createSignal('');
  const [feesDraft, setFeesDraft] = createSignal('');
  const [taxesDraft, setTaxesDraft] = createSignal('');
  const [startDraft, setStartDraft] = createSignal('');
  const [unitDraft, setUnitDraft] = createSignal<'months' | 'weeks'>('months');
  const [countDraft, setCountDraft] = createSignal('1');
  const [autoDraft, setAutoDraft] = createSignal(false);
  const [noteDraft, setNoteDraft] = createSignal('');

  const isPurchase = () => typeDraft() === PInvestmentPlanType.PURCHASE_OR_DELIVERY;

  const draftCurrency = () => {
    const client = workspace.client;
    if (!client) return '';
    return planCurrency(client, {
      account: accountDraft() || null,
      portfolio: portfolioDraft() || null,
    } as PInvestmentPlan);
  };

  const loadDraft = (plan: PInvestmentPlan) => {
    setNameDraft(plan.name);
    setTypeDraft(plan.type);
    setSecurityDraft(plan.security ?? '');
    setPortfolioDraft(plan.portfolio ?? '');
    setAccountDraft(plan.account ?? '');
    setAmountDraft(plan.amount > 0n ? hectoToAmountString(plan.amount) : '');
    setFeesDraft(plan.fees > 0n ? hectoToAmountString(plan.fees) : '');
    setTaxesDraft(plan.taxes > 0n ? hectoToAmountString(plan.taxes) : '');
    setStartDraft(epochDayToIsoDate(plan.date));
    const weekly = plan.interval >= WEEKS_THRESHOLD;
    setUnitDraft(weekly ? 'weeks' : 'months');
    setCountDraft(String(weekly ? plan.interval - WEEKS_THRESHOLD : plan.interval));
    setAutoDraft(plan.autoGenerate);
    setNoteDraft(plan.note ?? '');
    setError(null);
  };

  const openEdit = (index: number, isNew = false) => {
    const plan = workspace.client?.plans[index];
    if (!plan) return;
    loadDraft(plan);
    setEditIndex(index);
    setIsNewRecord(isNew);
    setMode('edit');
  };

  const handleAdd = () => {
    const client = workspace.client;
    if (!client) return;
    const defaultPortfolio = client.portfolios.find((pf) => !pf.isRetired);
    const index = addInvestmentPlan({
      name: t('plans.new'),
      type: PInvestmentPlanType.PURCHASE_OR_DELIVERY,
      date: BigInt(todayDay()),
      interval: 1,
      amount: 0n,
      portfolio: defaultPortfolio?.uuid ?? null,
      account: defaultPortfolio?.referenceAccount ?? null,
    });
    openEdit(index, true);
  };

  const closeEditor = (discardNew: boolean) => {
    const index = editIndex();
    if (discardNew && isNewRecord() && index !== null) deleteInvestmentPlans([index]);
    setEditIndex(null);
    setIsNewRecord(false);
    setMode('list');
  };

  const handleSave = (event: SubmitEvent) => {
    event.preventDefault();
    const index = editIndex();
    if (index === null) return;
    try {
      const count = Number.parseInt(countDraft(), 10);
      const interval = unitDraft() === 'weeks' ? WEEKS_THRESHOLD + count : count;
      const patch = {
        name: nameDraft().trim() || t('plans.new'),
        type: typeDraft(),
        security: isPurchase() ? securityDraft() || null : null,
        portfolio: isPurchase() ? portfolioDraft() || null : null,
        account: accountDraft() || null,
        amount: amountDraft().trim() ? amountStringToHecto(amountDraft()) : 0n,
        fees: feesDraft().trim() && isPurchase() ? amountStringToHecto(feesDraft()) : 0n,
        taxes: taxesDraft().trim() ? amountStringToHecto(taxesDraft()) : 0n,
        date: isoDateToEpochDay(startDraft()),
        interval: Number.isFinite(count) ? interval : 0,
        autoGenerate: autoDraft(),
        note: noteDraft().trim() ? noteDraft().trim() : null,
      };
      const problem = planProblem({ ...patch } as PInvestmentPlan);
      if (problem === 'noSecurity') return setError(t('plans.errNoSecurity'));
      if (problem === 'noTarget') return setError(t('plans.errNoTarget'));
      if (problem === 'noAmount') return setError(t('plans.errNoAmount'));
      if (problem === 'badInterval') return setError(t('plans.errBadInterval'));
      if (patch.fees + patch.taxes >= patch.amount) return setError(t('plans.errFeesTooHigh'));
      updateInvestmentPlan(index, patch);
      setIsNewRecord(false);
      setEditIndex(null);
      setMode('list');
    } catch (err) {
      setError(
        err instanceof UnitConversionError || err instanceof Error
          ? err.message
          : t('tx.errInvalid'),
      );
    }
  };

  const editedPlan = () => {
    const index = editIndex();
    return index === null ? null : (workspace.client?.plans[index] ?? null);
  };

  return (
    <div class={styles.viewFrame}>
      <Show when={confirmIndex() !== null}>
        <ConfirmModal
          title={t('delete.confirmOne', {
            name: workspace.client?.plans[confirmIndex()!]?.name ?? '',
          })}
          message={t('delete.confirmOne', {
            name: workspace.client?.plans[confirmIndex()!]?.name ?? '',
          })}
          onConfirm={() => {
            deleteInvestmentPlans([confirmIndex()!]);
            setConfirmIndex(null);
          }}
          onCancel={() => setConfirmIndex(null)}
        />
      </Show>

      <Show
        when={mode() === 'edit' && editedPlan()}
        fallback={
          <>
            <PageHeader title={t('plans.title')} count={rows().length}>
              <button
                type="button"
                class={styles.btnOutline}
                disabled={totalDue() === 0}
                onClick={() => runGeneration()}
              >
                {t('plans.generateDue', { count: totalDue() })}
              </button>
              <PrimaryAction onClick={handleAdd}>{t('plans.add')}</PrimaryAction>
            </PageHeader>

            <div class={styles.pageBody}>
              <Show when={summary()}>
                {(result) => (
                  <>
                    <Show when={result().errors.length === 0 || result().created > 0}>
                      <p class={styles.notice} role="status">
                        {result().created > 0
                          ? t('plans.created', { count: result().created })
                          : t('plans.nothingDue')}
                      </p>
                    </Show>
                    <Show when={result().errors.length > 0}>
                      <ul class={`${styles.inlineError} ${localStyles.noticeList}`} role="alert">
                        <For each={result().errors}>{(err) => <li>{errorText(err)}</li>}</For>
                      </ul>
                    </Show>
                  </>
                )}
              </Show>

              <Card>
                <Show
                  when={rows().length > 0}
                  fallback={<div class={styles.emptyState}>{t('plans.empty')}</div>}
                >
                  <MobileTableBar
                    sort={sort}
                    sortOptions={[
                      { key: 'name', label: t('common.name'), defaultDirection: 'asc' },
                      { key: 'amount', label: t('tx.colAmount'), defaultDirection: 'desc' },
                      { key: 'type', label: t('tx.colType'), defaultDirection: 'asc' },
                      { key: 'target', label: t('plans.colTarget'), defaultDirection: 'asc' },
                    ]}
                  />
                  <table class={styles.dataTable}>
                    <thead>
                      <tr>
                        <SortableTh label={t('common.name')} sortKey="name" sort={sort} />
                        <SortableTh label={t('tx.colType')} sortKey="type" sort={sort} />
                        <th>{t('tx.colSecurity')}</th>
                        <SortableTh label={t('plans.colTarget')} sortKey="target" sort={sort} />
                        <SortableTh label={t('tx.colAmount')} sortKey="amount" sort={sort} numeric />
                        <th>{t('plans.colInterval')}</th>
                        <th class={styles.actionsCol} />
                      </tr>
                    </thead>
                    <tbody>
                      <For each={sortedRows()}>
                        {(row) => (
                          <tr onClick={() => openEdit(row.index)}>
                            <td class={`${styles.primaryCell} ${styles.mPrimary}`}>
                              {row.plan.name}
                              <Show when={row.due > 0 && row.problem === null}>
                                <span class={localStyles.dueBadge}>{t('plans.due')}</span>
                              </Show>
                            </td>
                            <td class={styles.mInline}>
                              <span class={styles.badge}>{t(TYPE_LABELS[row.plan.type])}</span>
                            </td>
                            <td class={row.plan.security ? styles.mInline : styles.mHide}>
                              <Show when={row.plan.security} fallback="–">
                                <SecurityLink
                                  uuid={row.plan.security!}
                                  name={securityMap().get(row.plan.security!)?.name ?? ''}
                                />
                              </Show>
                            </td>
                            <td class={targetName(row.plan) ? styles.mInline : styles.mHide}>
                              {targetName(row.plan) || '–'}
                            </td>
                            <td class={`${styles.num} ${styles.mHero}`}>
                              {money(row.plan, row.plan.amount)}
                            </td>
                            <td class={styles.mInline}>{intervalLabel(row.plan.interval)}</td>
                            <td class={styles.actionsCol}>
                              <div class={styles.rowActions}>
                                <EditButton name={row.plan.name} onClick={() => openEdit(row.index)} />
                                <DeleteButton
                                  name={row.plan.name}
                                  onClick={() => setConfirmIndex(row.index)}
                                />
                              </div>
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </Show>
              </Card>
              <p class={styles.hint}>{t('plans.weekendNote')}</p>
            </div>
          </>
        }
      >
        {(plan) => (
          <>
            <EditorHeader
              parentLabel={t('plans.title')}
              onBack={() => closeEditor(true)}
              onDiscard={isNewRecord() ? () => closeEditor(true) : undefined}
              discardLabel={t('common.close')}
              title={`${t('plans.edit')} · ${plan().name}`}
            >
              <Show when={!isNewRecord() && dueCount(workspace.client!, plan(), todayDay()) > 0}>
                <button
                  type="button"
                  class={styles.btnOutline}
                  onClick={() => {
                    runGeneration([editIndex()!]);
                    setMode('list');
                  }}
                >
                  {t('plans.generate')}
                </button>
              </Show>
              <button type="submit" form="plan-form" class={styles.btn}>
                {t('common.applyChanges')}
              </button>
            </EditorHeader>

            <form
              id="plan-form"
              class={`${styles.editorBody} ${styles.formGrid}`}
              onSubmit={handleSave}
            >
              <Show when={error()}>
                {(msg) => (
                  <div class={styles.inlineError} role="alert">
                    {msg()}
                  </div>
                )}
              </Show>

              <div class={styles.fieldRow}>
                <div class={styles.field}>
                  <label for="plan-name">{t('common.name')}</label>
                  <input
                    id="plan-name"
                    type="text"
                    value={nameDraft()}
                    onInput={(e) => setNameDraft(e.currentTarget.value)}
                  />
                </div>
                <div class={styles.field}>
                  <label for="plan-type">{t('plans.fieldType')}</label>
                  <select
                    id="plan-type"
                    value={String(typeDraft())}
                    onChange={(e) =>
                      setTypeDraft(Number(e.currentTarget.value) as PInvestmentPlanType)
                    }
                  >
                    <For each={Object.keys(TYPE_LABELS).map(Number) as PInvestmentPlanType[]}>
                      {(type) => <option value={String(type)}>{t(TYPE_LABELS[type])}</option>}
                    </For>
                  </select>
                </div>
              </div>

              <Show when={isPurchase()}>
                <div class={styles.field}>
                  <label for="plan-security">{t('tx.fieldSecurity')}</label>
                  <select
                    id="plan-security"
                    value={securityDraft()}
                    onChange={(e) => setSecurityDraft(e.currentTarget.value)}
                  >
                    <option value="">{t('tx.noSecurity')}</option>
                    <For each={workspace.client?.securities ?? []}>
                      {(sec) => <option value={sec.uuid}>{sec.name}</option>}
                    </For>
                  </select>
                </div>
                <div class={styles.fieldRow}>
                  <div class={styles.field}>
                    <label for="plan-portfolio">{t('tx.fieldDepot')}</label>
                    <select
                      id="plan-portfolio"
                      value={portfolioDraft()}
                      onChange={(e) => setPortfolioDraft(e.currentTarget.value)}
                    >
                      <option value="">{t('tx.noDepot')}</option>
                      <For each={workspace.client?.portfolios ?? []}>
                        {(pf) => <option value={pf.uuid}>{pf.name}</option>}
                      </For>
                    </select>
                  </div>
                  <div class={styles.field}>
                    <label for="plan-account">{t('tx.fieldAccount')}</label>
                    <select
                      id="plan-account"
                      value={accountDraft()}
                      onChange={(e) => setAccountDraft(e.currentTarget.value)}
                    >
                      <option value="">{t('plans.noAccountDelivery')}</option>
                      <For each={workspace.client?.accounts ?? []}>
                        {(acc) => (
                          <option value={acc.uuid}>
                            {acc.name} ({acc.currencyCode})
                          </option>
                        )}
                      </For>
                    </select>
                  </div>
                </div>
              </Show>

              <Show when={!isPurchase()}>
                <div class={styles.field}>
                  <label for="plan-account-only">{t('tx.fieldAccount')}</label>
                  <select
                    id="plan-account-only"
                    value={accountDraft()}
                    onChange={(e) => setAccountDraft(e.currentTarget.value)}
                  >
                    <option value="">{t('tx.noAccount')}</option>
                    <For each={workspace.client?.accounts ?? []}>
                      {(acc) => (
                        <option value={acc.uuid}>
                          {acc.name} ({acc.currencyCode})
                        </option>
                      )}
                    </For>
                  </select>
                </div>
              </Show>

              <div class={styles.fieldRow}>
                <div class={styles.field}>
                  <label for="plan-amount">
                    {t('plans.fieldAmount')} ({draftCurrency()})
                  </label>
                  <input
                    id="plan-amount"
                    class={styles.monoInput}
                    type="text"
                    inputmode="decimal"
                    value={amountDraft()}
                    onInput={(e) => setAmountDraft(e.currentTarget.value)}
                  />
                </div>
                <Show when={isPurchase()}>
                  <div class={styles.field}>
                    <label for="plan-fees">{t('plans.fieldFees')}</label>
                    <input
                      id="plan-fees"
                      class={styles.monoInput}
                      type="text"
                      inputmode="decimal"
                      value={feesDraft()}
                      onInput={(e) => setFeesDraft(e.currentTarget.value)}
                    />
                  </div>
                </Show>
                <div class={styles.field}>
                  <label for="plan-taxes">{t('plans.fieldTaxes')}</label>
                  <input
                    id="plan-taxes"
                    class={styles.monoInput}
                    type="text"
                    inputmode="decimal"
                    value={taxesDraft()}
                    onInput={(e) => setTaxesDraft(e.currentTarget.value)}
                  />
                </div>
              </div>

              <div class={styles.fieldRow}>
                <div class={styles.field}>
                  <label for="plan-start">{t('plans.fieldStart')}</label>
                  <input
                    id="plan-start"
                    type="date"
                    value={startDraft()}
                    onInput={(e) => setStartDraft(e.currentTarget.value)}
                  />
                </div>
                <div class={styles.field}>
                  <label for="plan-count">{t('plans.fieldInterval')}</label>
                  <input
                    id="plan-count"
                    class={styles.monoInput}
                    type="number"
                    min="1"
                    max="99"
                    value={countDraft()}
                    onInput={(e) => setCountDraft(e.currentTarget.value)}
                  />
                </div>
                <div class={styles.field}>
                  <label for="plan-unit">&nbsp;</label>
                  <select
                    id="plan-unit"
                    aria-label={t('plans.fieldInterval')}
                    value={unitDraft()}
                    onChange={(e) => setUnitDraft(e.currentTarget.value as 'months' | 'weeks')}
                  >
                    <option value="months">{t('plans.unitMonths')}</option>
                    <option value="weeks">{t('plans.unitWeeks')}</option>
                  </select>
                </div>
              </div>
              <p class={styles.hint}>{t('plans.weekendNote')}</p>

              <label class={styles.checkboxField}>
                <input
                  type="checkbox"
                  checked={autoDraft()}
                  onChange={(e) => setAutoDraft(e.currentTarget.checked)}
                />
                <span>{t('plans.fieldAuto')}</span>
              </label>

              <div class={styles.field}>
                <label for="plan-note">{t('common.note')}</label>
                <textarea
                  id="plan-note"
                  value={noteDraft()}
                  onInput={(e) => setNoteDraft(e.currentTarget.value)}
                />
              </div>

              <Show when={!isNewRecord() && workspace.client}>
                <div class={localStyles.summaryRow}>
                  <span>
                    {t('plans.nextDate', {
                      date: epochDayToIsoDate(BigInt(nextDueDay(workspace.client!, plan()))),
                    })}
                  </span>
                  <span>
                    {t('plans.colCount')}: {plan().transactions.length}
                  </span>
                </div>
              </Show>
            </form>
          </>
        )}
      </Show>
    </div>
  );
}
