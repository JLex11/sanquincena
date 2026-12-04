import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createEmptyFinancialState,
  createSampleFinancialState,
  exportBackupJson,
  importBackupJson,
} from '../domain/backup';
import { daysInTwelveMonthHorizon, todayISODate } from '../domain/format';
import { blockPreviousDebtPaymentReversals, recordDebtInstallment, reverseDebtInstallment } from '../domain/debtPayment';
import { hasOverdueDebtInstallment } from '../domain/amortization';
import { projectCashFlow } from '../domain/projection';
import { accruePastPocketYield, futureFinancialDate } from '../domain/advanceDate';
import { setOccurrencePaid } from '../domain/occurrencePayment';
import { updateOccurrenceException } from '../domain/occurrenceException';
import { reconcileRealBalanceToday } from '../domain/reconciliation';
import { setReceivableCollected } from '../domain/receivable';
import type {
  AppPreferences,
  Debt,
  ExtraPaymentRecord,
  FinancialState,
  MovementRule,
  OccurrenceException,
  PocketId,
  PocketTransfer,
  ProjectionResult,
  Receivable,
  ReconcileBalanceInput,
  SimulationPatch,
  ThemeMode,
} from '../domain/types';
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv';
import {
  DEFAULT_PREFERENCES,
  RECOVERY_STATE_KEY,
  loadFinancialState,
  loadPreferences,
  loadProfileName,
  resetRepository,
  saveFinancialState,
  savePreferences,
  saveProfileName,
} from '../storage/repository';

const DEFAULT_MMKV_STORE_ID = 'sanquincena.main';

const DEFAULT_SIMULATION: SimulationPatch = {
  enabled: false,
  extraMonthlyIncome: 0,
  extraMonthlyExpense: 0,
  oneTimeDeltaToday: 0,
  extraDebtMonthlyPayment: 0,
};

function generateEntityId(prefix: string): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${ts}-${rand}`;
}

export type UpsertRuleInput = Omit<MovementRule, 'id'> & { id?: string };
export type UpsertDebtInput = Omit<Debt, 'id' | 'extraPayments'> & {
  id?: string;
  extraPayments?: ExtraPaymentRecord[];
};
export type UpsertReceivableInput = Omit<Receivable, 'id'> & { id?: string };

export interface TransferInput {
  from: PocketId;
  to: PocketId;
  amount: number;
  dateISO?: string;
  note?: string;
}

export interface FinancialStoreContextValue {
  state: FinancialState;
  preferences: AppPreferences;
  profileName: string;
  todayISO: string;
  horizonDays: 90 | 365;
  projectionHorizonDays: number;
  projection: ProjectionResult;
  fullYearProjection: ProjectionResult;
  simulation: SimulationPatch;
  simulatedProjection: ProjectionResult | null;
  recoveryRawJson: string | undefined;
  futureStateDateISO: string | undefined;
  numericError: string | undefined;
  projectionError: string | undefined;

  setSimulation: (
    patch:
      | Partial<SimulationPatch>
      | ((prev: SimulationPatch) => SimulationPatch),
  ) => void;
  resetSimulation: () => void;

  setThemeMode: (mode: ThemeMode) => void;
  setDefaultHorizonDays: (days: 90 | 365) => void;
  setProfileName: (name: string) => void;
  setHorizonDays: (days: 90 | 365) => void;
  loadSampleData: () => void;
  exportBackup: () => string;
  exportToJson: () => string;
  importBackup: (
    rawJson: string,
  ) => { ok: true } | { ok: false; error: string };
  importFromJson: (
    rawJson: string,
  ) => { ok: true } | { ok: false; error: string };
  resetAllData: () => void;

  reconcileBalanceToday: (input: ReconcileBalanceInput) => void;
  adjustRealBalanceToday: (input: ReconcileBalanceInput) => void;
  updatePocketBalances: (input: {
    operatingBalance?: number;
    remuneratedBalance?: number;
  }) => void;
  setLiquidityFloor: (floor: number) => void;

  toggleOccurrencePaid: (occurrenceKey: string, paid?: boolean, affectBalance?: boolean) => void;
  setOccurrenceException: (exception: OccurrenceException) => { ok: true } | { ok: false; error: string };
  removeOccurrenceException: (key: string) => { ok: true } | { ok: false; error: string };
  clearOccurrenceException: (key: string) => { ok: true } | { ok: false; error: string };

  upsertDebt: (input: UpsertDebtInput) => Debt;
  addOrUpdateDebt: (input: UpsertDebtInput) => Debt;
  deleteDebt: (debtId: string) => void;
  recordExtraDebtPayment: (
    debtId: string,
    amount: number,
    options?: { dateISO?: string; deductFromOperating?: boolean },
  ) => ExtraPaymentRecord | null;
  payDebtInstallment: (debtId: string, expectedDueDateISO?: string, deductFromOperating?: boolean) => { ok: boolean; error?: string };
  undoDebtInstallment: (debtId: string) => { ok: boolean; error?: string };

  upsertReceivable: (input: UpsertReceivableInput) => Receivable;
  addOrUpdateReceivable: (input: UpsertReceivableInput) => Receivable;
  deleteReceivable: (receivableId: string) => void;
  toggleReceivableIncluded: (receivableId: string, included?: boolean) => void;
  markReceivableCollected: (
    receivableId: string,
    collected?: boolean,
    addToOperating?: boolean,
  ) => void;

  upsertRule: (input: UpsertRuleInput) => MovementRule;
  addOrUpdateRule: (input: UpsertRuleInput) => MovementRule;
  deleteRule: (ruleId: string) => void;
  toggleRuleActive: (ruleId: string, active?: boolean) => void;
  transferBetweenPockets: (input: TransferInput) => {
    ok: boolean;
    error?: string;
  };
  confirmPocketTransfer: (transferId: string) => { ok: boolean; error?: string };
  updateRemuneratedRateEA: (rateEA: number) => void;
  updateRemuneratedRate: (rateEA: number) => void;
}

const FinancialStoreContext = createContext<FinancialStoreContextValue | null>(
  null,
);

export interface FinancialStoreProviderProps {
  children: ReactNode;
  store?: SyncKeyValueStore;
  todayISO?: string;
}

export function FinancialStoreProvider({
  children,
  store: propStore,
  todayISO: propTodayISO,
}: FinancialStoreProviderProps) {
  const storeRef = useRef<SyncKeyValueStore | null>(null);
  if (storeRef.current === null) {
    storeRef.current = propStore ?? createMMKVStore(DEFAULT_MMKV_STORE_ID);
  }
  const getStore = (): SyncKeyValueStore => storeRef.current!;

  const [todayISO, setTodayISO] = useState<string>(() => propTodayISO ?? todayISODate());
  useEffect(() => {
    if (propTodayISO !== undefined) {
      setTodayISO(propTodayISO);
      return;
    }
    const refreshDate = () => setTodayISO(todayISODate());
    refreshDate();
    const timer = setInterval(refreshDate, 60_000);
    return () => clearInterval(timer);
  }, [propTodayISO]);

  const [state, setState] = useState<FinancialState>(() => {
    const loaded = loadFinancialState(getStore(), todayISO);
    const accrued = accruePastPocketYield(loaded, todayISO);
    if (accrued !== loaded) saveFinancialState(getStore(), accrued);
    return accrued;
  });
  const [preferences, setPreferences] = useState<AppPreferences>(() =>
    loadPreferences(getStore()),
  );
  const [profileName, setProfileNameState] = useState<string>(() =>
    loadProfileName(getStore()),
  );
  const [recoveryRawJson, setRecoveryRawJson] = useState<string | undefined>(() =>
    getStore().getString(RECOVERY_STATE_KEY),
  );
  const [numericError, setNumericError] = useState<string | undefined>();
  const [simulation, setSimulationState] = useState<SimulationPatch>(() => ({
    ...DEFAULT_SIMULATION,
  }));

  const stateRef = useRef<FinancialState>(state);
  const prefsRef = useRef<AppPreferences>(preferences);

  const commitState = useCallback(
    (updater: (prev: FinancialState) => FinancialState, allowFutureReplacement = false): FinancialState => {
      if (!allowFutureReplacement && futureFinancialDate(stateRef.current, todayISO)) {
        throw new RangeError('La fecha del dispositivo es anterior a la fecha del saldo guardado.');
      }
      try {
        const base = allowFutureReplacement ? stateRef.current : accruePastPocketYield(stateRef.current, todayISO);
        const next = updater(base);
        saveFinancialState(getStore(), next);
        stateRef.current = next;
        setState(next);
        return next;
      } catch (error) {
        if (error instanceof RangeError) setNumericError(error.message);
        throw error;
      }
    },
    [todayISO],
  );

  useEffect(() => {
    try {
      if (stateRef.current.cashAccruedThroughISO !== todayISO) {
        const accrued = accruePastPocketYield(stateRef.current, todayISO);
        if (accrued !== stateRef.current) {
          saveFinancialState(getStore(), accrued);
          stateRef.current = accrued;
          setState(accrued);
        }
      }
      setNumericError(undefined);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      setNumericError(error.message);
    }
  }, [todayISO]);

  const commitPreferences = useCallback(
    (updater: (prev: AppPreferences) => AppPreferences): AppPreferences => {
      const next = updater(prefsRef.current);
      prefsRef.current = next;
      savePreferences(getStore(), next);
      setPreferences(next);
      return next;
    },
    [],
  );

  const setSimulation = useCallback(
    (
      patch:
        | Partial<SimulationPatch>
        | ((prev: SimulationPatch) => SimulationPatch),
    ) => {
      setSimulationState((prev) =>
        typeof patch === 'function' ? patch(prev) : { ...prev, ...patch },
      );
    },
    [],
  );

  const resetSimulation = useCallback(() => {
    setSimulationState({ ...DEFAULT_SIMULATION });
  }, []);

  const setThemeMode = useCallback(
    (mode: ThemeMode) => {
      commitPreferences((prev) => ({
        ...prev,
        themeMode: mode,
      }));
    },
    [commitPreferences],
  );

  const setDefaultHorizonDays = useCallback(
    (days: 90 | 365) => {
      commitPreferences((prev) => ({
        ...prev,
        defaultHorizonDays: days,
      }));
    },
    [commitPreferences],
  );

  const setProfileName = useCallback((name: string) => {
    const saved = saveProfileName(getStore(), name);
    setProfileNameState(saved);
  }, []);

  const loadSampleData = useCallback(() => {
    const sample = createSampleFinancialState(todayISO);
    commitState(() => sample);
    setSimulationState({ ...DEFAULT_SIMULATION });
  }, [commitState, todayISO]);

  const exportBackup = useCallback(() => {
    return exportBackupJson(stateRef.current, prefsRef.current);
  }, []);

  const importBackup = useCallback(
    (rawJson: string): { ok: true } | { ok: false; error: string } => {
      const parsed = importBackupJson(rawJson);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }
      const futureDate = futureFinancialDate(parsed.state, todayISO);
      if (futureDate) {
        return { ok: false, error: `El respaldo contiene un saldo con fecha futura (${futureDate}). Revisa la fecha del dispositivo antes de restaurarlo.` };
      }
      let accrued: FinancialState;
      try {
        accrued = accruePastPocketYield(parsed.state, todayISO);
      } catch {
        return { ok: false, error: 'El rendimiento del respaldo supera el límite numérico seguro.' };
      }
      commitState(() => accrued, true);
      setNumericError(undefined);
      if (parsed.preferences) {
        commitPreferences(() => parsed.preferences!);
      }
      setSimulationState({ ...DEFAULT_SIMULATION });
      return { ok: true };
    },
    [commitPreferences, commitState, todayISO],
  );

  const resetAllData = useCallback(() => {
    const empty = resetRepository(getStore(), todayISO);
    stateRef.current = empty;
    setNumericError(undefined);
    setState(empty);

    const resetPrefs: AppPreferences = { ...DEFAULT_PREFERENCES };
    prefsRef.current = resetPrefs;
    setPreferences(resetPrefs);
    setProfileNameState('');
    setRecoveryRawJson(undefined);

    setSimulationState({ ...DEFAULT_SIMULATION });
  }, [todayISO]);

  const reconcileBalanceToday = useCallback(
    (input: ReconcileBalanceInput) => {
      commitState((prev) => reconcileRealBalanceToday(prev, input, todayISO));
    },
    [commitState, todayISO],
  );

  const updatePocketBalances = useCallback(
    (input: { operatingBalance?: number; remuneratedBalance?: number }) => {
      reconcileBalanceToday(input);
    },
    [reconcileBalanceToday],
  );

  const setLiquidityFloor = useCallback(
    (floor: number) => {
      if (!Number.isFinite(floor) || floor < 0) return;
      const safeFloor = Math.round(floor);
      commitState((prev) => ({
        ...prev,
        initialized: true,
        liquidityFloor: safeFloor,
      }));
    },
    [commitState],
  );

  const toggleOccurrencePaid = useCallback(
    (occurrenceKey: string, paid?: boolean, affectBalance = true) => {
      commitState((prev) => {
        const current = prev.paidOccurrenceKeys[occurrenceKey] === true;
        const nextPaid = paid !== undefined ? paid : !current;
        const event = nextPaid
          ? projectCashFlow(prev, { startDateISO: todayISO, horizonDays: daysInTwelveMonthHorizon(todayISO) })
              .timelineEvents.find((item) => item.source === 'rule' && item.key === occurrenceKey)
          : undefined;
        return setOccurrencePaid(prev, occurrenceKey, nextPaid, event, affectBalance);
      });
    },
    [commitState, todayISO],
  );

  const setOccurrenceException = useCallback(
    (exception: OccurrenceException) => {
      const result = updateOccurrenceException(stateRef.current, exception.key, exception);
      if (!result.ok) return result;
      commitState((prev) => {
        const update = updateOccurrenceException(prev, exception.key, exception);
        return update.ok ? update.state : prev;
      });
      return { ok: true } as const;
    },
    [commitState],
  );

  const removeOccurrenceException = useCallback(
    (key: string) => {
      const result = updateOccurrenceException(stateRef.current, key);
      if (!result.ok) return result;
      commitState((prev) => {
        const update = updateOccurrenceException(prev, key);
        return update.ok ? update.state : prev;
      });
      return { ok: true } as const;
    },
    [commitState],
  );

  const upsertDebt = useCallback(
    (input: UpsertDebtInput): Debt => {
      let savedDebt!: Debt;
      commitState((prev) => {
        const id = input.id?.trim() || generateEntityId('debt');
        const existing = prev.debts.find((d) => d.id === id);
        const termsChanged = existing !== undefined && (
          existing.balance !== Math.max(0, Math.round(input.balance)) ||
          existing.monthlyPayment !== Math.max(0, Math.round(input.monthlyPayment)) ||
          existing.annualRateEA !== Math.max(0, input.annualRateEA) ||
          existing.paymentDay !== Math.min(Math.max(Math.trunc(input.paymentDay), 1), 31)
        );
        savedDebt = {
          id,
          name: input.name,
          kind: input.kind,
          balance: Math.max(0, Math.round(input.balance)),
          monthlyPayment: Math.max(0, Math.round(input.monthlyPayment)),
          annualRateEA: Math.max(0, input.annualRateEA),
          cutoffDay: Math.min(Math.max(Math.trunc(input.cutoffDay), 1), 31),
          paymentDay: Math.min(Math.max(Math.trunc(input.paymentDay), 1), 31),
          extraPayments:
            input.extraPayments ?? existing?.extraPayments ?? [],
          active: input.active,
          scheduleStartDateISO: existing ? (existing.scheduleStartDateISO ?? prev.anchorDateISO) : todayISO,
          ...(existing?.payments !== undefined ? { payments: termsChanged ? blockPreviousDebtPaymentReversals(existing) : existing.payments } : {}),
        };
        const existsIdx = prev.debts.findIndex((d) => d.id === id);
        const nextDebts =
          existsIdx >= 0
            ? prev.debts.map((d, i) => (i === existsIdx ? savedDebt : d))
            : [...prev.debts, savedDebt];
        return {
          ...prev,
          initialized: true,
          debts: nextDebts,
        };
      });
      return savedDebt;
    },
    [commitState, todayISO],
  );

  const payDebtInstallment = useCallback((debtId: string, expectedDueDateISO?: string, deductFromOperating = true): { ok: boolean; error?: string } => {
    const result = recordDebtInstallment(accruePastPocketYield(stateRef.current, todayISO), debtId, todayISO, generateEntityId('pay'), expectedDueDateISO, deductFromOperating);
    if (!result.ok) return result;
    commitState(() => result.state);
    return { ok: true };
  }, [commitState, todayISO]);

  const undoDebtInstallment = useCallback((debtId: string): { ok: boolean; error?: string } => {
    const result = reverseDebtInstallment(accruePastPocketYield(stateRef.current, todayISO), debtId);
    if (!result.ok) return result;
    commitState(() => result.state);
    return { ok: true };
  }, [commitState, todayISO]);

  const deleteDebt = useCallback(
    (debtId: string) => {
      commitState((prev) => ({
        ...prev,
        debts: prev.debts.filter((d) => d.id !== debtId),
      }));
    },
    [commitState],
  );

  const recordExtraDebtPayment = useCallback(
    (
      debtId: string,
      amount: number,
      options?: { dateISO?: string; deductFromOperating?: boolean },
    ): ExtraPaymentRecord | null => {
      if (!Number.isFinite(amount) || amount <= 0) {
        return null;
      }
      if (options?.dateISO !== undefined && options.dateISO !== todayISO) {
        return null;
      }
      const targetDebt = stateRef.current.debts.find((d) => d.id === debtId);
      if (!targetDebt || targetDebt.balance <= 0) {
        return null;
      }
      if (hasOverdueDebtInstallment(targetDebt, targetDebt.scheduleStartDateISO ?? stateRef.current.anchorDateISO, todayISO)) {
        return null;
      }

      const cappedAmount = Math.max(
        0,
        Math.min(Math.round(amount), targetDebt.balance),
      );
      if (cappedAmount <= 0) {
        return null;
      }

      const deductFromOperating = options?.deductFromOperating !== false;
      const record: ExtraPaymentRecord = {
        id: generateEntityId('ep'),
        dateISO: options?.dateISO ?? todayISO,
        amount: cappedAmount,
        deductFromOperating,
      };

      commitState((prev) => {
        const nextDebts = prev.debts.map((debt) => {
          if (debt.id !== debtId) return debt;
          const nextBalance = Math.max(0, debt.balance - cappedAmount);
          return {
            ...debt,
            balance: nextBalance,
            extraPayments: [...debt.extraPayments, record],
            ...(debt.payments !== undefined ? { payments: blockPreviousDebtPaymentReversals(debt) } : {}),
          };
        });
        return {
          ...prev,
          initialized: true,
          pockets: deductFromOperating
            ? {
                ...prev.pockets,
                operatingBalance: prev.pockets.operatingBalance - cappedAmount,
              }
            : prev.pockets,
          debts: nextDebts,
        };
      });

      return record;
    },
    [commitState, todayISO],
  );

  const upsertReceivable = useCallback(
    (input: UpsertReceivableInput): Receivable => {
      let savedRec!: Receivable;
      commitState((prev) => {
        const id = input.id?.trim() || generateEntityId('rec');
        const existing = prev.receivables.find((r) => r.id === id);
        savedRec = {
          id,
          debtor: input.debtor,
          title: input.title,
          amount: Math.max(0, Math.round(input.amount)),
          expectedDateISO: input.expectedDateISO,
          includedInProjection: input.includedInProjection,
          collected: input.collected,
          ...(existing?.collectionCredit !== undefined
            ? { collectionCredit: existing.collectionCredit }
            : {}),
        };
        const existsIdx = prev.receivables.findIndex((r) => r.id === id);
        const nextReceivables =
          existsIdx >= 0
            ? prev.receivables.map((r, i) => (i === existsIdx ? savedRec : r))
            : [...prev.receivables, savedRec];
        return {
          ...prev,
          initialized: true,
          receivables: nextReceivables,
        };
      });
      return savedRec;
    },
    [commitState],
  );

  const deleteReceivable = useCallback(
    (receivableId: string) => {
      commitState((prev) => ({
        ...prev,
        receivables: prev.receivables.filter((r) => r.id !== receivableId),
      }));
    },
    [commitState],
  );

  const toggleReceivableIncluded = useCallback(
    (receivableId: string, included?: boolean) => {
      commitState((prev) => ({
        ...prev,
        receivables: prev.receivables.map((rec) =>
          rec.id === receivableId
            ? {
                ...rec,
                includedInProjection:
                  included !== undefined ? included : !rec.includedInProjection,
              }
            : rec,
        ),
      }));
    },
    [commitState],
  );

  const markReceivableCollected = useCallback(
    (receivableId: string, collected = true, addToOperating = true) => {
      commitState((prev) => setReceivableCollected(prev, receivableId, collected, addToOperating));
    },
    [commitState],
  );

  const upsertRule = useCallback(
    (input: UpsertRuleInput): MovementRule => {
      let savedRule!: MovementRule;
      commitState((prev) => {
        const id = input.id?.trim() || generateEntityId('rule');
        savedRule = {
          id,
          title: input.title,
          kind: input.kind,
          amount: Math.max(0, Math.round(input.amount)),
          frequency: input.frequency,
          startDateISO: input.startDateISO,
          pocketId: input.pocketId,
          category: input.category,
          active: input.active,
        };
        if (input.endDateISO !== undefined) {
          savedRule.endDateISO = input.endDateISO;
        }
        if (input.dayOfMonth !== undefined) {
          savedRule.dayOfMonth = Math.min(
            Math.max(Math.trunc(input.dayOfMonth), 1),
            31,
          );
        }
        if (input.semiannualMonths !== undefined) {
          savedRule.semiannualMonths = input.semiannualMonths;
        }

        const existsIdx = prev.rules.findIndex((r) => r.id === id);
        const nextRules =
          existsIdx >= 0
            ? prev.rules.map((r, i) => (i === existsIdx ? savedRule : r))
            : [...prev.rules, savedRule];

        return {
          ...prev,
          initialized: true,
          rules: nextRules,
        };
      });
      return savedRule;
    },
    [commitState],
  );

  const deleteRule = useCallback(
    (ruleId: string) => {
      commitState((prev) => {
        const prefix = `${ruleId}:`;
        const nextExceptions: Record<string, OccurrenceException> = {};
        for (const [k, v] of Object.entries(prev.exceptions)) {
          if (!k.startsWith(prefix) && v.ruleId !== ruleId) {
            nextExceptions[k] = v;
          }
        }
        const nextPaid: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(prev.paidOccurrenceKeys)) {
          if (!k.startsWith(prefix)) {
            nextPaid[k] = v;
          }
        }
        const nextAdjustments = Object.fromEntries(
          Object.entries(prev.paidOccurrenceAdjustments ?? {}).filter(([key]) => !key.startsWith(prefix)),
        );
        const nextSnapshots = Object.fromEntries(
          Object.entries(prev.paidOccurrenceSnapshots ?? {}).filter(([key]) => !key.startsWith(prefix)),
        );
        return {
          ...prev,
          rules: prev.rules.filter((r) => r.id !== ruleId),
          exceptions: nextExceptions,
          paidOccurrenceKeys: nextPaid,
          paidOccurrenceAdjustments: nextAdjustments,
          paidOccurrenceSnapshots: nextSnapshots,
        };
      });
    },
    [commitState],
  );

  const toggleRuleActive = useCallback(
    (ruleId: string, active?: boolean) => {
      commitState((prev) => ({
        ...prev,
        rules: prev.rules.map((r) =>
          r.id === ruleId
            ? { ...r, active: active !== undefined ? active : !r.active }
            : r,
        ),
      }));
    },
    [commitState],
  );

  const transferBetweenPockets = useCallback(
    (input: TransferInput): { ok: boolean; error?: string } => {
      if (input.from === input.to) {
        return {
          ok: false,
          error: 'El bolsillo de origen y destino deben ser distintos.',
        };
      }
      if (!Number.isFinite(input.amount) || input.amount <= 0) {
        return {
          ok: false,
          error: 'El monto de la transferencia debe ser mayor a $0.',
        };
      }

      const amount = Math.round(input.amount);
      const transferDateISO = input.dateISO ?? todayISO;

      if (transferDateISO <= todayISO) {
        const sourceBalance =
          input.from === 'operating'
            ? stateRef.current.pockets.operatingBalance
            : stateRef.current.pockets.remuneratedBalance;

        if (sourceBalance < amount) {
          return {
            ok: false,
            error: 'Saldo insuficiente en el bolsillo de origen.',
          };
        }

        commitState((prev) => {
          const operatingDelta =
            input.from === 'operating' ? -amount : amount;
          const remuneratedDelta =
            input.from === 'remunerated' ? -amount : amount;
          return {
            ...prev,
            initialized: true,
            pockets: {
              ...prev.pockets,
              operatingBalance: prev.pockets.operatingBalance + operatingDelta,
              remuneratedBalance:
                prev.pockets.remuneratedBalance + remuneratedDelta,
            },
          };
        });
        return { ok: true };
      }

      const transfer: PocketTransfer = {
        id: generateEntityId('tr'),
        from: input.from,
        to: input.to,
        amount,
        dateISO: transferDateISO,
      };
      if (input.note !== undefined && input.note.trim() !== '') {
        transfer.note = input.note.trim();
      }

      commitState((prev) => ({
        ...prev,
        initialized: true,
        transfers: [...prev.transfers, transfer],
      }));
      return { ok: true };
    },
    [commitState, todayISO],
  );

  const updateRemuneratedRateEA = useCallback(
    (rateEA: number) => {
      if (!Number.isFinite(rateEA) || rateEA < 0) return;
      commitState((prev) => ({
        ...prev,
        initialized: true,
        pockets: {
          ...prev.pockets,
          remuneratedRateEA: rateEA,
        },
      }));
    },
    [commitState],
  );

  const confirmPocketTransfer = useCallback((transferId: string): { ok: boolean; error?: string } => {
    const current = accruePastPocketYield(stateRef.current, todayISO);
    const transfer = current.transfers.find((item) => item.id === transferId && !item.completedAtISO);
    if (!transfer) return { ok: false, error: 'No hay una transferencia pendiente con ese identificador.' };
    const source = transfer.from === 'operating' ? current.pockets.operatingBalance : current.pockets.remuneratedBalance;
    if (source < transfer.amount) return { ok: false, error: 'Saldo insuficiente en el bolsillo de origen.' };
    commitState((prev) => ({
      ...prev,
      pockets: {
        ...prev.pockets,
        operatingBalance: prev.pockets.operatingBalance + (transfer.from === 'operating' ? -transfer.amount : transfer.amount),
        remuneratedBalance: prev.pockets.remuneratedBalance + (transfer.from === 'remunerated' ? -transfer.amount : transfer.amount),
      },
      transfers: prev.transfers.map((item) => item.id === transferId ? { ...item, completedAtISO: todayISO } : item),
    }));
    return { ok: true };
  }, [commitState, todayISO]);

  const horizonDays = preferences.defaultHorizonDays;
  const yearHorizonDays = daysInTwelveMonthHorizon(todayISO);
  const projectionHorizonDays = horizonDays === 365 ? yearHorizonDays : horizonDays;

  const projection = useMemo<ProjectionResult>(
    () =>
      projectCashFlow(state, {
        startDateISO: todayISO,
        horizonDays: projectionHorizonDays,
      }),
    [state, todayISO, projectionHorizonDays],
  );

  const fullYearProjection = useMemo<ProjectionResult>(
    () =>
      horizonDays === 365
        ? projection
        : projectCashFlow(state, {
            startDateISO: todayISO,
            horizonDays: yearHorizonDays,
          }),
    [horizonDays, projection, state, todayISO, yearHorizonDays],
  );

  const simulatedProjection = useMemo<ProjectionResult | null>(
    () =>
      simulation.enabled
        ? projectCashFlow(state, {
            startDateISO: todayISO,
            horizonDays: projectionHorizonDays,
            simulation,
          })
        : null,
    [state, todayISO, projectionHorizonDays, simulation],
  );

  const value = useMemo<FinancialStoreContextValue>(
    () => ({
      state,
      preferences,
      profileName,
      todayISO,
      horizonDays,
      projectionHorizonDays,
      projection,
      fullYearProjection,
      simulation,
      simulatedProjection,
      recoveryRawJson,
      futureStateDateISO: futureFinancialDate(state, todayISO),
      numericError,
      projectionError: projection.error ?? fullYearProjection.error,

      setSimulation,
      resetSimulation,

      setThemeMode,
      setDefaultHorizonDays,
      setProfileName,
      setHorizonDays: setDefaultHorizonDays,
      loadSampleData,
      exportBackup,
      exportToJson: exportBackup,
      importBackup,
      importFromJson: importBackup,
      resetAllData,

      reconcileBalanceToday,
      adjustRealBalanceToday: reconcileBalanceToday,
      updatePocketBalances,
      setLiquidityFloor,

      toggleOccurrencePaid,
      setOccurrenceException,
      removeOccurrenceException,
      clearOccurrenceException: removeOccurrenceException,

      upsertDebt,
      addOrUpdateDebt: upsertDebt,
      deleteDebt,
      recordExtraDebtPayment,
      payDebtInstallment,
      undoDebtInstallment,

      upsertReceivable,
      addOrUpdateReceivable: upsertReceivable,
      deleteReceivable,
      toggleReceivableIncluded,
      markReceivableCollected,

      upsertRule,
      addOrUpdateRule: upsertRule,
      deleteRule,
      toggleRuleActive,
      transferBetweenPockets,
      confirmPocketTransfer,
      updateRemuneratedRateEA,
      updateRemuneratedRate: updateRemuneratedRateEA,
    }),
    [
      state,
      preferences,
      profileName,
      todayISO,
      horizonDays,
      projectionHorizonDays,
      projection,
      fullYearProjection,
      simulation,
      simulatedProjection,
      recoveryRawJson,
      numericError,
      setSimulation,
      resetSimulation,
      setThemeMode,
      setDefaultHorizonDays,
      setProfileName,
      loadSampleData,
      exportBackup,
      importBackup,
      resetAllData,
      reconcileBalanceToday,
      updatePocketBalances,
      setLiquidityFloor,
      toggleOccurrencePaid,
      setOccurrenceException,
      removeOccurrenceException,
      upsertDebt,
      deleteDebt,
      recordExtraDebtPayment,
      payDebtInstallment,
      undoDebtInstallment,
      upsertReceivable,
      deleteReceivable,
      toggleReceivableIncluded,
      markReceivableCollected,
      upsertRule,
      deleteRule,
      toggleRuleActive,
      transferBetweenPockets,
      confirmPocketTransfer,
      updateRemuneratedRateEA,
    ],
  );

  return (
    <FinancialStoreContext.Provider value={value}>
      {children}
    </FinancialStoreContext.Provider>
  );
}

export function useFinancialStore(): FinancialStoreContextValue {
  const ctx = useContext(FinancialStoreContext);
  if (ctx === null) {
    throw new Error(
      'useFinancialStore debe utilizarse dentro de un FinancialStoreProvider.',
    );
  }
  return ctx;
}

export { DEFAULT_SIMULATION };
