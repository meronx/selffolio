import { createMemo, createSignal } from 'solid-js';
import { createStore, produce } from 'solid-js/store';
import type {
  LocalFileHandle,
  OpenedPortfolioResult,
  PortfolioContainerFormat,
  SavedPortfolioResult,
} from '../types/portfolioFile';
import {
  PTransactionType,
  type PAccount,
  type PClient,
  type PInvestmentPlan,
  type PPortfolio,
  type PSecurity,
  type PTimestamp,
  type PTransaction,
} from '../types/portfolioModel';
import {
  DEFAULT_ENCRYPTION_KDF,
  type EncryptionKdfMode,
} from '../utils/cryptoPortfolio';

import { loadEcbRates } from '../services/exchangeRates';
import {
  MAX_AUTO_GENERATED_PER_PLAN,
  dueCount,
  generatePlanTransactions,
  type PlanGenerationResult,
} from '../utils/investmentPlans';
import {
  buildFxRates,
  manualRateKey,
  REPORTING_CURRENCY_KEY,
  type RatePoint,
} from '../utils/fx';
export type WorkbenchSection =
  | 'holdings'
  | 'transactions'
  | 'income'
  | 'taxes'
  | 'securities'
  | 'portfolios'
  | 'accounts'
  | 'plans'
  | 'settings';

export interface PortfolioFileMeta {
  fileName: string;
  fileSizeBytes: number;
  lastModified: number;
  headerSignature: string;
  containerFormat: PortfolioContainerFormat;
  archiveEntries: string[];
  isEncrypted: boolean;
  encryptionKdf: EncryptionKdfMode | null;
  sourceMode: 'fs-access' | 'file-input';
}

export interface PortfolioWorkspaceState {
  isLoaded: boolean;
  isDirty: boolean;
  fileMeta: PortfolioFileMeta | null;
  client: PClient | null;
  activeSection: WorkbenchSection;
  selectedAccountUuid: string | null;
  selectedPortfolioUuid: string | null;
  selectedSecurityUuid: string | null;
  selectedTransactionUuid: string | null;
}

const initialState: PortfolioWorkspaceState = {
  isLoaded: false,
  isDirty: false,
  fileMeta: null,
  client: null,
  activeSection: 'holdings',
  selectedAccountUuid: null,
  selectedPortfolioUuid: null,
  selectedSecurityUuid: null,
  selectedTransactionUuid: null,
};

const [workspace, setWorkspace] =
  createStore<PortfolioWorkspaceState>(initialState);

const [activeFileHandle, setActiveFileHandle] =
  createSignal<LocalFileHandle | null>(null);

const [extraArchiveEntries, setExtraArchiveEntries] = createSignal<
  Record<string, Uint8Array>
>({});

const [activePassword, setActivePassword] = createSignal<string | null>(null);

function nowTimestamp(): PTimestamp {
  return {
    seconds: BigInt(Math.floor(Date.now() / 1000)),
    nanos: 0,
    unknownFields: [],
  };
}

export const securityMap = createMemo(() => {
  const map = new Map<string, PSecurity>();
  const securities = workspace.client?.securities;
  if (!securities) return map;
  for (const sec of securities) {
    map.set(sec.uuid, sec);
  }
  return map;
});

export const accountMap = createMemo(() => {
  const map = new Map<string, PAccount>();
  const accounts = workspace.client?.accounts;
  if (!accounts) return map;
  for (const acc of accounts) {
    map.set(acc.uuid, acc);
  }
  return map;
});

export const portfolioMap = createMemo(() => {
  const map = new Map<string, PPortfolio>();
  const portfolios = workspace.client?.portfolios;
  if (!portfolios) return map;
  for (const pf of portfolios) {
    map.set(pf.uuid, pf);
  }
  return map;
});

const [onlineRates, setOnlineRates] = createSignal<
  ReadonlyMap<string, readonly RatePoint[]>
>(new Map());

export type FxStatus = 'idle' | 'loading' | 'ok' | 'error';
const [fxStatus, setFxStatus] = createSignal<FxStatus>('idle');
const [fxUnsupported, setFxUnsupported] = createSignal<readonly string[]>([]);
const [fxUpdated, setFxUpdated] = createSignal<string | null>(null);
export { fxStatus, fxUnsupported, fxUpdated };

let fxRequestId = 0;

export async function refreshExchangeRates(): Promise<void> {
  const client = workspace.client;
  const requestId = ++fxRequestId;
  if (!client) return;

  setFxStatus('loading');
  try {
    const result = await loadEcbRates(client);
    if (requestId !== fxRequestId) return;
    setOnlineRates(result.rates);
    setFxUnsupported(result.unsupported);
    setFxUpdated(result.updated);
    setFxStatus('ok');
  } catch {
    if (requestId !== fxRequestId) return;
    setFxStatus('error');
  }
}

export const exchangeRates = createMemo(() =>
  buildFxRates(workspace.client, onlineRates()),
);

export function setReportingCurrency(currency: string | null): void {
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      if (currency === null) delete draft.client.properties[REPORTING_CURRENCY_KEY];
      else draft.client.properties[REPORTING_CURRENCY_KEY] = currency;
      draft.isDirty = true;
    }),
  );
}

export function setManualExchangeRates(
  rates: Readonly<Record<string, string | null>>,
): void {
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      for (const [currency, value] of Object.entries(rates)) {
        const key = manualRateKey(currency);
        if (value === null) delete draft.client.properties[key];
        else draft.client.properties[key] = value;
      }
      draft.isDirty = true;
    }),
  );
}

export function loadOpenedPortfolio(
  result: OpenedPortfolioResult,
  password: string | null = null,
): number {
  setActiveFileHandle(result.fileHandle);
  setExtraArchiveEntries(result.extraEntries);
  setActivePassword(result.isEncrypted ? password : null);
  setWorkspace(
    produce((draft) => {
      draft.isLoaded = true;
      draft.isDirty = false;
      draft.fileMeta = {
        fileName: result.fileName,
        fileSizeBytes: result.fileSizeBytes,
        lastModified: result.lastModified,
        headerSignature: result.headerSignature,
        containerFormat: result.containerFormat,
        archiveEntries: [...result.archiveEntries],
        isEncrypted: result.isEncrypted,
        encryptionKdf: result.encryptionKdf,
        sourceMode: result.sourceMode,
      };
      draft.client = result.client;
      draft.selectedAccountUuid = result.client.accounts[0]?.uuid ?? null;
      draft.selectedPortfolioUuid = result.client.portfolios[0]?.uuid ?? null;
      draft.selectedSecurityUuid = result.client.securities[0]?.uuid ?? null;
      draft.selectedTransactionUuid =
        result.client.transactions[0]?.uuid ?? null;
    }),
  );
  return generateDuePlans({ onlyAutoGenerate: true }).created;
}

export function createNewEmptyPortfolio(
  fileName = 'mein-depot.portfolio',
  baseCurrency = 'EUR',
): void {
  setActiveFileHandle(null);
  setExtraArchiveEntries({});
  setActivePassword(null);
  setWorkspace(
    produce((draft) => {
      draft.isLoaded = true;
      draft.isDirty = true;
      draft.fileMeta = {
        fileName,
        fileSizeBytes: 0,
        lastModified: Date.now(),
        headerSignature: 'PPPBV1',
        containerFormat: 'zip',
        archiveEntries: ['data.portfolio'],
        isEncrypted: false,
        encryptionKdf: null,
        sourceMode: 'file-input',
      };
      draft.client = {
        version: 1,
        securities: [],
        accounts: [],
        portfolios: [],
        transactions: [],
        plans: [],
        watchlists: [],
        properties: {},
        extensions: [],
        baseCurrency,
        unknownFields: [],
      };
      draft.activeSection = 'accounts';
      draft.selectedAccountUuid = null;
      draft.selectedPortfolioUuid = null;
      draft.selectedSecurityUuid = null;
      draft.selectedTransactionUuid = null;
    }),
  );
}

export function setActiveSection(section: WorkbenchSection): void {
  setWorkspace('activeSection', section);
  if (typeof window !== 'undefined') {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }
}

export function selectAccount(uuid: string | null): void {
  setWorkspace('selectedAccountUuid', uuid);
}

export function selectPortfolio(uuid: string | null): void {
  setWorkspace('selectedPortfolioUuid', uuid);
}

export function selectSecurity(uuid: string | null): void {
  setWorkspace('selectedSecurityUuid', uuid);
}

const [securityDetailRequest, setSecurityDetailRequest] = createSignal<
  string | null
>(null);

export { securityDetailRequest };

export function openSecurityDetail(uuid: string): void {
  selectSecurity(uuid);
  setSecurityDetailRequest(uuid);
  setActiveSection('securities');
}

const [accountDetailRequest, setAccountDetailRequest] = createSignal<string | null>(null);

export { accountDetailRequest };

export function openAccountDetail(uuid: string): void {
  selectAccount(uuid);
  setAccountDetailRequest(uuid);
  setActiveSection('accounts');
}

export function clearAccountDetailRequest(): void {
  setAccountDetailRequest(null);
}

export function clearSecurityDetailRequest(): void {
  setSecurityDetailRequest(null);
}

export function closePortfolio(): void {
  fxRequestId += 1;
  setActiveFileHandle(null);
  setExtraArchiveEntries({});
  setActivePassword(null);
  setOnlineRates(new Map());
  setFxStatus('idle');
  setFxUnsupported([]);
  setFxUpdated(null);
  setSecurityDetailRequest(null);
  setAccountDetailRequest(null);
  setWorkspace(
    produce((draft) => {
      draft.isLoaded = false;
      draft.isDirty = false;
      draft.fileMeta = null;
      draft.client = null;
      draft.activeSection = 'holdings';
      draft.selectedAccountUuid = null;
      draft.selectedPortfolioUuid = null;
      draft.selectedSecurityUuid = null;
      draft.selectedTransactionUuid = null;
    }),
  );
}

export function selectTransaction(uuid: string | null): void {
  setWorkspace('selectedTransactionUuid', uuid);
}

export function addAccount(input: {
  name: string;
  currencyCode: string;
  note?: string;
}): string {
  const uuid = crypto.randomUUID();
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      draft.client.accounts.push({
        uuid,
        name: input.name.trim(),
        currencyCode: input.currencyCode.trim().toUpperCase(),
        note: input.note?.trim() ? input.note.trim() : null,
        isRetired: false,
        attributes: [],
        updatedAt: nowTimestamp(),
        unknownFields: [],
      });
      draft.selectedAccountUuid = uuid;
      draft.isDirty = true;
    }),
  );
  return uuid;
}

export function updateAccount(
  uuid: string,
  patch: Partial<Pick<PAccount, 'name' | 'currencyCode' | 'note' | 'isRetired'>>,
): void {
  setWorkspace(
    produce((draft) => {
      const account = draft.client?.accounts.find((a) => a.uuid === uuid);
      if (!account) return;
      if (patch.name !== undefined) account.name = patch.name;
      if (patch.currencyCode !== undefined) {
        account.currencyCode = patch.currencyCode.toUpperCase();
      }
      if (patch.note !== undefined) account.note = patch.note;
      if (patch.isRetired !== undefined) account.isRetired = patch.isRetired;
      account.updatedAt = nowTimestamp();
      draft.isDirty = true;
    }),
  );
}

export function addPortfolio(input: {
  name: string;
  referenceAccount: string | null;
  note?: string;
}): string {
  const uuid = crypto.randomUUID();
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      draft.client.portfolios.push({
        uuid,
        name: input.name.trim(),
        note: input.note?.trim() ? input.note.trim() : null,
        isRetired: false,
        referenceAccount: input.referenceAccount,
        attributes: [],
        updatedAt: nowTimestamp(),
        unknownFields: [],
      });
      draft.selectedPortfolioUuid = uuid;
      draft.isDirty = true;
    }),
  );
  return uuid;
}

export function updatePortfolio(
  uuid: string,
  patch: Partial<
    Pick<PPortfolio, 'name' | 'note' | 'referenceAccount' | 'isRetired'>
  >,
): void {
  setWorkspace(
    produce((draft) => {
      const portfolio = draft.client?.portfolios.find((p) => p.uuid === uuid);
      if (!portfolio) return;
      if (patch.name !== undefined) portfolio.name = patch.name;
      if (patch.note !== undefined) portfolio.note = patch.note;
      if (patch.referenceAccount !== undefined) {
        portfolio.referenceAccount = patch.referenceAccount;
      }
      if (patch.isRetired !== undefined) portfolio.isRetired = patch.isRetired;
      portfolio.updatedAt = nowTimestamp();
      draft.isDirty = true;
    }),
  );
}

export function addSecurity(input: {
  name: string;
  currencyCode: string;
  isin?: string;
  wkn?: string;
  tickerSymbol?: string;
}): string {
  const uuid = crypto.randomUUID();
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      draft.client.securities.push({
        uuid,
        onlineId: null,
        name: input.name.trim(),
        currencyCode: input.currencyCode.trim().toUpperCase() || null,
        targetCurrencyCode: null,
        note: null,
        isin: input.isin?.trim() ? input.isin.trim().toUpperCase() : null,
        tickerSymbol: input.tickerSymbol?.trim()
          ? input.tickerSymbol.trim().toUpperCase()
          : null,
        wkn: input.wkn?.trim() ? input.wkn.trim().toUpperCase() : null,
        calendar: null,
        feed: null,
        feedURL: null,
        prices: [],
        latest: null,
        latestFeed: null,
        latestFeedURL: null,
        attributes: [],
        events: [],
        properties: [],
        isRetired: false,
        updatedAt: nowTimestamp(),
        unknownFields: [],
      });
      draft.selectedSecurityUuid = uuid;
      draft.isDirty = true;
    }),
  );
  return uuid;
}

export function updateSecurity(
  uuid: string,
  patch: Partial<
    Pick<
      PSecurity,
      | 'name'
      | 'isin'
      | 'wkn'
      | 'tickerSymbol'
      | 'currencyCode'
      | 'note'
      | 'isRetired'
    >
  >,
): void {
  setWorkspace(
    produce((draft) => {
      const sec = draft.client?.securities.find((s) => s.uuid === uuid);
      if (!sec) return;
      if (patch.name !== undefined) sec.name = patch.name;
      if (patch.isin !== undefined) sec.isin = patch.isin;
      if (patch.wkn !== undefined) sec.wkn = patch.wkn;
      if (patch.tickerSymbol !== undefined) sec.tickerSymbol = patch.tickerSymbol;
      if (patch.currencyCode !== undefined) sec.currencyCode = patch.currencyCode;
      if (patch.note !== undefined) sec.note = patch.note;
      if (patch.isRetired !== undefined) sec.isRetired = patch.isRetired;
      sec.updatedAt = nowTimestamp();
      draft.isDirty = true;
    }),
  );
}

export function addSecurityPrice(
  uuid: string,
  dateEpochDay: bigint,
  closeQuote: bigint,
): void {
  setWorkspace(
    produce((draft) => {
      const sec = draft.client?.securities.find((s) => s.uuid === uuid);
      if (!sec) return;

      const existing = sec.prices.find((p) => p.date === dateEpochDay);
      if (existing) {
        existing.close = closeQuote;
      } else {
        sec.prices.push({
          date: dateEpochDay,
          close: closeQuote,
          unknownFields: [],
        });
        sec.prices.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      }

      if (sec.latest === null || dateEpochDay >= sec.latest.date) {
        sec.latest = {
          date: dateEpochDay,
          close: closeQuote,
          high: closeQuote,
          low: closeQuote,
          volume: 0n,
          unknownFields: [],
        };
      }

      sec.updatedAt = nowTimestamp();
      draft.isDirty = true;
    }),
  );
}

export interface TransactionPatch {
  type?: PTransactionType;
  account?: string | null;
  portfolio?: string | null;
  security?: string | null;
  date?: PTimestamp | null;
  currencyCode?: string;
  amount?: bigint;
  shares?: bigint | null;
  note?: string | null;
}

export function addTransaction(input: {
  type: PTransactionType;
  account: string | null;
  portfolio: string | null;
  security: string | null;
  date: PTimestamp;
  currencyCode: string;
  amount: bigint;
  shares: bigint | null;
  note: string | null;
}): string {
  const uuid = crypto.randomUUID();
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      const newTx: PTransaction = {
        uuid,
        type: input.type,
        account: input.account,
        portfolio: input.portfolio,
        otherAccount: null,
        otherPortfolio: null,
        otherUuid: null,
        otherUpdatedAt: null,
        date: input.date,
        currencyCode: input.currencyCode.trim().toUpperCase(),
        amount: input.amount,
        shares: input.shares,
        note: input.note,
        security: input.security,
        units: [],
        updatedAt: nowTimestamp(),
        source: 'pp-web-editor',
        exDate: null,
        unknownFields: [],
      };
      draft.client.transactions.unshift(newTx);
      draft.selectedTransactionUuid = uuid;
      draft.isDirty = true;
    }),
  );
  return uuid;
}

export function updateTransaction(uuid: string, patch: TransactionPatch): void {
  setWorkspace(
    produce((draft) => {
      const tx = draft.client?.transactions.find((t) => t.uuid === uuid);
      if (!tx) return;
      if (patch.type !== undefined) tx.type = patch.type;
      if (patch.account !== undefined) tx.account = patch.account;
      if (patch.portfolio !== undefined) tx.portfolio = patch.portfolio;
      if (patch.security !== undefined) tx.security = patch.security;
      if (patch.date !== undefined) tx.date = patch.date;
      if (patch.currencyCode !== undefined) {
        tx.currencyCode = patch.currencyCode.toUpperCase();
      }
      if (patch.amount !== undefined) tx.amount = patch.amount;
      if (patch.shares !== undefined) tx.shares = patch.shares;
      if (patch.note !== undefined) tx.note = patch.note;
      tx.updatedAt = nowTimestamp();
      draft.isDirty = true;
    }),
  );
}

export type DeletableKind = 'security' | 'account' | 'portfolio';

function collectTransactionUuids(
  transactions: readonly PTransaction[],
  matches: (tx: PTransaction) => boolean,
): Set<string> {
  const doomed = new Set<string>();
  for (const tx of transactions) {
    if (matches(tx)) doomed.add(tx.uuid);
  }
  for (const tx of transactions) {
    if (tx.otherUuid && doomed.has(tx.otherUuid)) doomed.add(tx.uuid);
  }
  for (const tx of transactions) {
    if (doomed.has(tx.uuid) && tx.otherUuid) doomed.add(tx.otherUuid);
  }
  return doomed;
}

function relatedMatcher(
  kind: DeletableKind,
  uuids: ReadonlySet<string>,
): (tx: PTransaction) => boolean {
  switch (kind) {
    case 'security':
      return (tx) => tx.security !== null && uuids.has(tx.security);
    case 'account':
      return (tx) =>
        (tx.account !== null && uuids.has(tx.account)) ||
        (tx.otherAccount !== null && uuids.has(tx.otherAccount));
    case 'portfolio':
      return (tx) =>
        (tx.portfolio !== null && uuids.has(tx.portfolio)) ||
        (tx.otherPortfolio !== null && uuids.has(tx.otherPortfolio));
  }
}

export function countRelatedTransactions(
  kind: DeletableKind,
  uuids: ReadonlySet<string>,
): number {
  const transactions = workspace.client?.transactions ?? [];
  return collectTransactionUuids(transactions, relatedMatcher(kind, uuids)).size;
}

function firstOrNull(list: readonly { uuid: string }[]): string | null {
  return list[0]?.uuid ?? null;
}

function removeTransactions(draft: PortfolioWorkspaceState, doomed: Set<string>): void {
  if (!draft.client || doomed.size === 0) return;
  draft.client.transactions = draft.client.transactions.filter(
    (tx) => !doomed.has(tx.uuid),
  );
  for (const plan of draft.client.plans) {
    plan.transactions = plan.transactions.filter((uuid) => !doomed.has(uuid));
  }
  if (
    draft.selectedTransactionUuid &&
    doomed.has(draft.selectedTransactionUuid)
  ) {
    draft.selectedTransactionUuid = firstOrNull(draft.client.transactions);
  }
}

export function deleteTransactions(uuids: readonly string[]): void {
  const requested = new Set(uuids);
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      const doomed = collectTransactionUuids(draft.client.transactions, (tx) =>
        requested.has(tx.uuid),
      );
      removeTransactions(draft, doomed);
      draft.isDirty = true;
    }),
  );
}

export function deleteSecurities(uuids: readonly string[]): void {
  const requested = new Set(uuids);
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      removeTransactions(
        draft,
        collectTransactionUuids(
          draft.client.transactions,
          relatedMatcher('security', requested),
        ),
      );
      draft.client.securities = draft.client.securities.filter(
        (sec) => !requested.has(sec.uuid),
      );
      draft.client.plans = draft.client.plans.filter(
        (plan) => !(plan.security && requested.has(plan.security)),
      );
      for (const list of draft.client.watchlists) {
        list.securities = list.securities.filter((uuid) => !requested.has(uuid));
      }
      if (draft.selectedSecurityUuid && requested.has(draft.selectedSecurityUuid)) {
        draft.selectedSecurityUuid = firstOrNull(draft.client.securities);
      }
      draft.isDirty = true;
    }),
  );
}

export type NewInvestmentPlan = Pick<
  PInvestmentPlan,
  'name' | 'type' | 'date' | 'interval' | 'amount'
> &
  Partial<Omit<PInvestmentPlan, 'transactions' | 'unknownFields'>>;

export function addInvestmentPlan(input: NewInvestmentPlan): number {
  let index = -1;
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      index =
        draft.client.plans.push({
          name: input.name.trim(),
          note: input.note ?? null,
          security: input.security ?? null,
          portfolio: input.portfolio ?? null,
          account: input.account ?? null,
          attributes: [],
          autoGenerate: input.autoGenerate ?? false,
          date: input.date,
          interval: input.interval,
          amount: input.amount,
          fees: input.fees ?? 0n,
          taxes: input.taxes ?? 0n,
          transactions: [],
          type: input.type,
          unknownFields: [],
        }) - 1;
      draft.isDirty = true;
    }),
  );
  return index;
}

export type InvestmentPlanPatch = Partial<
  Omit<PInvestmentPlan, 'transactions' | 'attributes' | 'unknownFields'>
>;

export function updateInvestmentPlan(index: number, patch: InvestmentPlanPatch): void {
  setWorkspace(
    produce((draft) => {
      const plan = draft.client?.plans[index];
      if (!plan) return;
      Object.assign(plan, patch);
      draft.isDirty = true;
    }),
  );
}

export function deleteInvestmentPlans(indices: readonly number[]): void {
  const doomed = new Set(indices);
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      draft.client.plans = draft.client.plans.filter((_, i) => !doomed.has(i));
      draft.isDirty = true;
    }),
  );
}

export interface PlanRunSummary {
  created: number;
  errors: NonNullable<PlanGenerationResult['error']>[];
}

export function generateDuePlans(
  options: { indices?: readonly number[]; onlyAutoGenerate?: boolean } = {},
): PlanRunSummary {
  const summary: PlanRunSummary = { created: 0, errors: [] };
  const client = workspace.client;
  if (!client) return summary;
  const todayDay = Math.floor(Date.now() / 86_400_000);
  const fx = exchangeRates();
  const wanted = options.indices ? new Set(options.indices) : null;
  const pending: { index: number; transactions: ReturnType<typeof generatePlanTransactions>['transactions'] }[] = [];

  client.plans.forEach((plan, index) => {
    if (wanted && !wanted.has(index)) return;
    if (options.onlyAutoGenerate) {
      if (!plan.autoGenerate) return;
      if (dueCount(client, plan, todayDay) > MAX_AUTO_GENERATED_PER_PLAN) return;
    }
    const result = generatePlanTransactions(client, plan, todayDay, fx);
    if (result.error) summary.errors.push(result.error);
    if (result.transactions.length === 0) return;
    summary.created += result.transactions.length;
    pending.push({ index, transactions: result.transactions });
  });

  if (pending.length > 0) {
    setWorkspace(
      produce((draft) => {
        if (!draft.client) return;
        for (const item of pending) {
          const target = draft.client.plans[item.index];
          if (!target) continue;
          draft.client.transactions.push(...item.transactions);
          for (const tx of item.transactions) {
            target.transactions.push(tx.uuid);
          }
        }
        draft.isDirty = true;
      }),
    );
  }
  return summary;
}

export function deleteAccounts(uuids: readonly string[]): void {
  const requested = new Set(uuids);
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      removeTransactions(
        draft,
        collectTransactionUuids(
          draft.client.transactions,
          relatedMatcher('account', requested),
        ),
      );
      draft.client.accounts = draft.client.accounts.filter(
        (acc) => !requested.has(acc.uuid),
      );
      draft.client.plans = draft.client.plans.filter(
        (plan) => !(plan.account && requested.has(plan.account)),
      );
      for (const pf of draft.client.portfolios) {
        if (pf.referenceAccount && requested.has(pf.referenceAccount)) {
          pf.referenceAccount = null;
          pf.updatedAt = nowTimestamp();
        }
      }
      if (draft.selectedAccountUuid && requested.has(draft.selectedAccountUuid)) {
        draft.selectedAccountUuid = firstOrNull(draft.client.accounts);
      }
      draft.isDirty = true;
    }),
  );
}

export function deletePortfolios(uuids: readonly string[]): void {
  const requested = new Set(uuids);
  setWorkspace(
    produce((draft) => {
      if (!draft.client) return;
      removeTransactions(
        draft,
        collectTransactionUuids(
          draft.client.transactions,
          relatedMatcher('portfolio', requested),
        ),
      );
      draft.client.portfolios = draft.client.portfolios.filter(
        (pf) => !requested.has(pf.uuid),
      );
      draft.client.plans = draft.client.plans.filter(
        (plan) => !(plan.portfolio && requested.has(plan.portfolio)),
      );
      if (draft.selectedPortfolioUuid && requested.has(draft.selectedPortfolioUuid)) {
        draft.selectedPortfolioUuid = firstOrNull(draft.client.portfolios);
      }
      draft.isDirty = true;
    }),
  );
}

export function markPortfolioSaved(saved: SavedPortfolioResult): void {
  setActiveFileHandle(saved.fileHandle);
  setWorkspace(
    produce((draft) => {
      draft.isDirty = false;
      if (draft.fileMeta) {
        draft.fileMeta.fileName = saved.fileName;
        draft.fileMeta.fileSizeBytes = saved.savedByteLength;
        draft.fileMeta.lastModified = Date.now();
        draft.fileMeta.sourceMode = saved.fileHandle
          ? 'fs-access'
          : 'file-input';
      }
    }),
  );
}

export function setPortfolioEncryption(password: string | null): void {
  setActivePassword(password);
  setWorkspace(
    produce((draft) => {
      if (!draft.fileMeta) return;
      if (password !== null) {
        draft.fileMeta.isEncrypted = true;
        draft.fileMeta.encryptionKdf =
          draft.fileMeta.encryptionKdf ?? DEFAULT_ENCRYPTION_KDF;
      } else {
        draft.fileMeta.isEncrypted = false;
        draft.fileMeta.encryptionKdf = null;
      }
      draft.isDirty = true;
    }),
  );
}

export { activeFileHandle, activePassword, extraArchiveEntries, workspace };
