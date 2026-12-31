import { FinancialWriteLock } from 'app-financialwritelock'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { accruePastPocketYield, futureFinancialDate } from '../domain/advanceDate'
import { exportBackupJson, importBackupJson } from '../domain/backup'
import { sanitizeBudgets } from '../domain/budgets'
import type { PayrollPeriodDescriptor } from '../domain/businessPayroll/periods'
import {
  canMutatePeriodNovelties,
  payEmployeePayrollInState,
  payPendingPayrollBatchInState,
  reverseEmployeePayrollInState,
} from '../domain/businessPayroll/run'
import {
  type BusinessPayrollSettings,
  EMPTY_BUSINESS_PAYROLL_STATE,
  type Employee,
  type PayrollNovelty,
} from '../domain/businessPayroll/types'
import {
  type CardPurchaseInput,
  recordCardPurchaseInState,
  reverseCardPurchaseInState,
} from '../domain/cardPurchase'
import type { CollectionSplitInput, CollectionSplitResult } from '../domain/collectionSplit'
import { debtCardPresetForIndex, isDebtCardPreset } from '../domain/debtCardPresets'
import { undoDebtPayment } from '../domain/debtGroup'
import {
  blockPreviousDebtPaymentReversals,
  recordDebtInstallment,
  recordExtraDebtPaymentInState,
  setDebtStatementOverrideInState,
} from '../domain/debtPayment'
import {
  correctDebtSplit as applyDebtSplit,
  type DebtSplitUpdate,
} from '../domain/debtSplitCorrection'
import { syncDebtStatementInState } from '../domain/debtStatementSync'
import { categorizePaidExpense, expenseCategory } from '../domain/expenseCategory'
import { daysBetweenISO, daysInTwelveMonthHorizon, formatCOP, todayISODate } from '../domain/format'
import { paymentScheduleForDays } from '../domain/frequency'
import {
  type BankReceipt,
  type BankRequest,
  type BankResult,
  resolveBankMatch,
  undoBankMatch,
} from '../domain/inbox/bankResolution'
import {
  applyIncomeAllocation as applyIncomeAllocationInState,
  type IncomeAllocationApplied,
  type IncomeAllocationInput,
} from '../domain/incomeAllocation'
import { appendLedgerEntry } from '../domain/ledger'
import { updateOccurrenceException } from '../domain/occurrenceException'
import {
  expensePaymentEvent,
  type OccurrencePartialPaymentInput,
  registerOccurrencePartialPayment as registerOccurrencePartial,
  reverseLastOccurrencePartialPayment as reverseLastOccurrencePartial,
  setOccurrencePaid,
  summarizeOccurrencePayments,
} from '../domain/occurrencePayment'
import { isPayrollRule, normalizePayrollProfile } from '../domain/payroll/normalize'
import { buildPayrollInputs } from '../domain/payroll/resolve'
import { salaryChangeAt, sanitizeSalaryChanges } from '../domain/payroll/salaryHistory'
import { buildPayrollSchedulePlan } from '../domain/payroll/schedule'
import {
  applyPocketDeltas,
  getPocket,
  isPocketNameTaken,
  isPocketQrFileNameTaken,
  nextPocketId,
  normalizePocketAccountRef,
  OPERATING_POCKET_ID,
  validatePocketAccountRef,
  validatePocketName,
  validatePocketQrFileName,
} from '../domain/pockets'
import {
  confirmPocketTransfer as confirmPocketTransferInState,
  createPocketTransfer,
  movePocketBalanceExact,
} from '../domain/pocketTransfer'
import { projectCashFlow } from '../domain/projection'
import { includeAllInProjection } from '../domain/projectionInclusion'
import {
  recordCollectionSplit as applyCollectionSplit,
  deleteReceivableFromState,
  normalizeDebtorName,
  recordReceivableCollectionInState,
  reverseReceivableCollectionInState,
  setReceivableCollected,
  upsertReceivableInState,
} from '../domain/receivable'
import { reconcileRealBalanceToday } from '../domain/reconciliation'
import {
  correctPayment,
  editablePayment,
  removeRecording as eraseRecording,
  type RecordingEdit,
  restorePayment,
} from '../domain/recordedEdit'
import { deleteRuleFromState } from '../domain/ruleLifecycle'
import { ruleOccurrenceEventFor } from '../domain/ruleOccurrence'
import type {
  AppPreferences,
  Budget,
  CardInstallmentPlan,
  Debt,
  DebtStatementOverride,
  ExperienceMode,
  ExtraPaymentRecord,
  FinancialState,
  Goal,
  MovementRule,
  OccurrenceException,
  PayrollProfile,
  PayrollSalaryChange,
  Pocket,
  PocketId,
  ProjectionResult,
  Receivable,
  ReconcileBalanceInput,
  SavedScenario,
  SimulationPatch,
  ThemeMode,
  Vehicle,
  VehicleDocumentFile,
  VehicleDocumentKind,
} from '../domain/types'
import {
  isVehicleDocumentKind,
  sanitizeVehicleDocumentFileName,
  sanitizeVehicleDocuments,
} from '../domain/vehicleDocuments'
import {
  configureVehicleGoals as configureGoals,
  contributeToVehicleGoals as contributeGoals,
  prepareVehiclePayment,
  syncVehicleGoals,
  type VehiclePaymentChoice,
} from '../domain/vehicleGoalActions'
import { activeVehicle, archiveVehicleFromState, normalizePlate } from '../domain/vehicles'
import { createFinancialSession, FinancialWriteConflict } from '../storage/financialSession'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  loadProfileName,
  PREFERENCES_KEY,
  PROFILE_NAME_KEY,
  RECOVERY_STATE_KEY,
  resetRepository,
  saveFinancialState,
  savePreferences,
  saveProfileName,
} from '../storage/repository'
import {
  clearScenarioLibrary,
  loadScenarioLibrary,
  MAX_SAVED_SCENARIOS,
  SCENARIOS_KEY as STORED_SCENARIOS_KEY,
  saveScenarioLibrary,
} from '../storage/scenarioRepository'
import { createChatSettlementActions } from './chatSettlement'
import {
  ActiveScenarioNameContext,
  type AddPayrollNoveltyInput,
  AnchorDateISOContext,
  type BusinessPayrollActionResult,
  type CompleteOnboardingInput,
  type CreateGoalInput,
  type CreatePocketResult,
  EMPTY_LEDGER,
  EMPTY_PROJECTION,
  FinancialActionsContext,
  FinancialStateContext,
  type FinancialStoreActions,
  type FinancialStoreFlags,
  FlagsContext,
  type GoalActionResult,
  HorizonDaysContext,
  LedgerContext,
  type PayrollSyncResult,
  type PocketActionResult,
  PreferencesContext,
  ProfileNameContext,
  ProjectionContext,
  ProjectionHorizonDaysContext,
  resolveProjectionHorizonDays,
  resolveYearHorizonDays,
  SavedScenariosContext,
  SimulatedProjectionContext,
  SimulationContext,
  StateRevisionContext,
  TodayISOContext,
  type TransferInput,
  type UpsertDebtInput,
  type UpsertEmployeeInput,
  type UpsertReceivableInput,
  type UpsertRuleInput,
  type UpsertVehicleInput,
  type VehicleActionResult,
  YearProjectionContext,
} from './financialSelectors'
import { registeredCollectionIds, removeRegisteredCollection } from './movementRegistry'
import { notifyProfileNameChanged } from './ProfileStore'
import { createRegisterPaidRule } from './registerPaidRule'
import { clearSheetDrafts } from './sheetDrafts'
import { forTransferMatching } from './transferAssociations'

const DEFAULT_MMKV_STORE_ID = 'sanquincena.main'

/** Keys whose last raw string is remembered so reloadFromStorage can skip no-op reloads. */
const RELOAD_TRACKED_KEYS = [
  PREFERENCES_KEY,
  PROFILE_NAME_KEY,
  RECOVERY_STATE_KEY,
  STORED_SCENARIOS_KEY,
] as const

const DEFAULT_SIMULATION: SimulationPatch = {
  enabled: false,
  extraMonthlyIncome: 0,
  extraMonthlyExpense: 0,
  oneTimeDeltaToday: 0,
  extraDebtMonthlyPayment: 0,
}

function generateEntityId(prefix: string): string {
  const ts = Date.now().toString(36)
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}-${ts}-${rand}`
}

export type {
  FinancialStoreActions,
  TransferInput,
  UpsertDebtInput,
  UpsertReceivableInput,
  UpsertRuleInput,
} from './financialSelectors'

export interface FinancialStoreContextValue extends FinancialStoreActions {
  state: FinancialState
  /** Increments on every committed state change; used to mark stale answers. */
  stateRevision: number
  preferences: AppPreferences
  profileName: string
  todayISO: string
  horizonDays: 90 | 365
  projectionHorizonDays: number
  projection: ProjectionResult
  fullYearProjection: ProjectionResult
  simulation: SimulationPatch
  savedScenarios: SavedScenario[]
  activeScenarioName: string | null
  simulatedProjection: ProjectionResult | null
  recoveryRawJson: string | undefined
  futureStateDateISO: string | undefined
  numericError: string | undefined
  projectionError: string | undefined
}

const FinancialStoreContext = createContext<FinancialStoreContextValue | null>(null)

export interface FinancialStoreProviderProps {
  children: ReactNode
  store?: SyncKeyValueStore
  todayISO?: string
  /**
   * False in the :quickadd overlay process: skip both projectCashFlow runs
   * (forms there work from state only) and serve an empty projection.
   */
  computeProjections?: boolean
}

export function FinancialStoreProvider({
  children,
  store: propStore,
  todayISO: propTodayISO,
  computeProjections = true,
}: FinancialStoreProviderProps) {
  const lastRawRef = useRef<Map<string, string | undefined>>(new Map())
  const storeRef = useRef<ReturnType<typeof createFinancialSession> | null>(null)
  if (storeRef.current === null) {
    const baseStore = propStore ?? createMMKVStore(DEFAULT_MMKV_STORE_ID)
    const knownRaw = lastRawRef.current
    // Wrap the store so every write through this provider updates the
    // remembered raw string; writes from :quickadd bypass it and therefore
    // look "changed" to reloadFromStorage, as they should.
    const trackedStore: SyncKeyValueStore = {
      getString: (key) => baseStore.getString(key),
      set: (key, value) => {
        baseStore.set(key, value)
        if (knownRaw.has(key)) knownRaw.set(key, value)
      },
      remove: (key) => {
        baseStore.remove(key)
        if (knownRaw.has(key)) knownRaw.set(key, undefined)
      },
      clearAll: () => {
        baseStore.clearAll()
        knownRaw.clear()
        for (const key of RELOAD_TRACKED_KEYS) knownRaw.set(key, undefined)
      },
    }
    for (const key of RELOAD_TRACKED_KEYS) knownRaw.set(key, baseStore.getString(key))
    storeRef.current = createFinancialSession(trackedStore, new FinancialWriteLock())
  }
  const getStore = useCallback((): SyncKeyValueStore => storeRef.current!.store, [])
  const readRecoveryRawJson = useCallback(
    (): string | undefined => getStore().getString(RECOVERY_STATE_KEY),
    [getStore],
  )

  const [todayISO, setTodayISO] = useState<string>(() => propTodayISO ?? todayISODate())
  useEffect(() => {
    if (propTodayISO !== undefined) {
      setTodayISO(propTodayISO)
      return
    }
    const refreshDate = () => setTodayISO(todayISODate())
    refreshDate()
    const timer = setInterval(refreshDate, 60_000)
    return () => clearInterval(timer)
  }, [propTodayISO])

  const [state, setState] = useState<FinancialState>(() => storeRef.current!.load(todayISO))
  const [preferences, setPreferences] = useState<AppPreferences>(() => loadPreferences(getStore()))
  const [profileName, setProfileNameState] = useState<string>(() => loadProfileName(getStore()))
  const [hasRecoveryDocument, setHasRecoveryDocument] = useState<boolean>(
    () => getStore().getString(RECOVERY_STATE_KEY) !== undefined,
  )
  const [numericError, setNumericError] = useState<string | undefined>()
  const [initialScenarioLibrary] = useState(() => loadScenarioLibrary(getStore()))
  const [simulation, setSimulationState] = useState<SimulationPatch>(() => ({
    ...DEFAULT_SIMULATION,
    ...(initialScenarioLibrary.active ?? {}),
    enabled: initialScenarioLibrary.active?.enabled ?? false,
  }))
  const [savedScenarios, setSavedScenarios] = useState<SavedScenario[]>(
    () => initialScenarioLibrary.saved,
  )
  const [activeScenarioName, setActiveScenarioNameState] = useState<string | null>(
    initialScenarioLibrary.activeName ?? null,
  )
  const simulationRef = useRef<SimulationPatch>(simulation)
  const savedScenariosRef = useRef<SavedScenario[]>(savedScenarios)
  const activeScenarioNameRef = useRef<string | null>(activeScenarioName)
  const [stateRevision, setStateRevision] = useState(0)

  simulationRef.current = simulation
  savedScenariosRef.current = savedScenarios
  activeScenarioNameRef.current = activeScenarioName
  const stateRef = useRef<FinancialState>(state)
  const prefsRef = useRef<AppPreferences>(preferences)
  const [notice, setNotice] = useState<{
    base: FinancialState
    message: string
    undo?: () => void
  }>()
  const refreshFinancialState = useCallback(() => {
    const synced = storeRef.current!.load(todayISO)
    stateRef.current = synced
    setState(synced)
    setStateRevision((value) => value + 1)
    setNumericError(undefined)
    return synced
  }, [todayISO])

  const commitState = useCallback(
    (
      updater: (prev: FinancialState) => FinancialState,
      allowFutureReplacement = false,
      alreadyAccrued = false,
    ): FinancialState => {
      if (!allowFutureReplacement && futureFinancialDate(stateRef.current, todayISO)) {
        throw new RangeError('La fecha del dispositivo es anterior a la fecha del saldo guardado.')
      }
      try {
        const base =
          allowFutureReplacement || alreadyAccrued
            ? stateRef.current
            : accruePastPocketYield(stateRef.current, todayISO)
        const updated = updater(base)
        const next =
          updated.rules !== base.rules ||
          updated.goals !== base.goals ||
          updated.paidOccurrenceKeys !== base.paidOccurrenceKeys ||
          updated.paidOccurrencePartials !== base.paidOccurrencePartials ||
          updated.exceptions !== base.exceptions ||
          updated.vehicles !== base.vehicles ||
          updated.pockets !== base.pockets
            ? syncVehicleGoals(updated, todayISO)
            : updated
        saveFinancialState(getStore(), next)
        stateRef.current = next
        setState(next)
        setStateRevision((value) => value + 1)
        return next
      } catch (error) {
        if (error instanceof FinancialWriteConflict) {
          setNotice({ base: refreshFinancialState(), message: error.message })
        }
        if (error instanceof RangeError) setNumericError(error.message)
        throw error
      }
    },
    [getStore, refreshFinancialState, todayISO],
  )

  /**
   * Commits a state the caller already built from an accrued base, so the
   * yield accrual runs once instead of being discarded and re-run here.
   */
  const commitAccruedAction = useCallback(
    (next: FinancialState): FinancialState => commitState(() => next, false, true),
    [commitState],
  )

  const settlements = useMemo(
    () =>
      createChatSettlementActions(
        () => stateRef.current,
        commitAccruedAction,
        todayISO,
        () => generateEntityId('settlement'),
      ),
    [commitAccruedAction, todayISO],
  )

  const reloadFromStorage = useCallback(() => {
    try {
      const store = getStore()
      const knownRaw = lastRawRef.current
      const rawChanged = (key: string, raw: string | undefined): boolean =>
        !knownRaw.has(key) || knownRaw.get(key) !== raw
      const financialChanged = storeRef.current!.changed()
      const preferencesChanged = rawChanged(PREFERENCES_KEY, store.getString(PREFERENCES_KEY))
      const profileNameChanged = rawChanged(PROFILE_NAME_KEY, store.getString(PROFILE_NAME_KEY))
      const scenariosChanged = rawChanged(
        STORED_SCENARIOS_KEY,
        store.getString(STORED_SCENARIOS_KEY),
      )
      if (
        !financialChanged &&
        !preferencesChanged &&
        !profileNameChanged &&
        !scenariosChanged &&
        knownRaw.get(RECOVERY_STATE_KEY) === store.getString(RECOVERY_STATE_KEY)
      ) {
        // Nothing changed in MMKV (e.g. :quickadd opened and closed without
        // saving): skip JSON.parse, setState and the revision bump entirely.
        return
      }
      if (financialChanged) refreshFinancialState()
      if (preferencesChanged) {
        const nextPreferences = loadPreferences(store)
        prefsRef.current = nextPreferences
        setPreferences(nextPreferences)
      }
      if (profileNameChanged) {
        setProfileNameState(loadProfileName(store))
      }
      if (scenariosChanged) {
        const library = loadScenarioLibrary(store)
        const nextSimulation = {
          ...DEFAULT_SIMULATION,
          ...(library.active ?? {}),
          enabled: library.active?.enabled ?? false,
        }
        simulationRef.current = nextSimulation
        setSimulationState(nextSimulation)
        activeScenarioNameRef.current = library.activeName ?? null
        setActiveScenarioNameState(library.activeName ?? null)
        savedScenariosRef.current = library.saved
        setSavedScenarios(library.saved)
      }
      // A financial load may have preserved a recovery document; read it fresh.
      setHasRecoveryDocument(store.getString(RECOVERY_STATE_KEY) !== undefined)
      for (const key of RELOAD_TRACKED_KEYS) knownRaw.set(key, store.getString(key))
    } catch (error) {
      if (error instanceof RangeError) setNumericError(error.message)
      else throw error
    }
  }, [getStore, refreshFinancialState])

  useEffect(() => {
    try {
      if (stateRef.current.cashAccruedThroughISO !== todayISO) {
        const accrued = syncVehicleGoals(
          accruePastPocketYield(stateRef.current, todayISO),
          todayISO,
        )
        if (accrued !== stateRef.current) {
          saveFinancialState(getStore(), accrued)
          stateRef.current = accrued
          setState(accrued)
          setStateRevision((value) => value + 1)
        }
      }
      setNumericError(undefined)
    } catch (error) {
      if (error instanceof FinancialWriteConflict) {
        refreshFinancialState()
        return
      }
      if (!(error instanceof RangeError)) throw error
      setNumericError(error.message)
    }
  }, [getStore, refreshFinancialState, todayISO])

  const commitPreferences = useCallback(
    (updater: (prev: AppPreferences) => AppPreferences): AppPreferences => {
      const next = updater(prefsRef.current)
      prefsRef.current = next
      savePreferences(getStore(), next)
      setPreferences(next)
      return next
    },
    [getStore],
  )

  // Existing installs keep the advanced surface they already know; new
  // installs start simple. This runs once and persists the choice.
  useEffect(() => {
    if (prefsRef.current.experienceChosen) return
    commitPreferences((prev) => ({
      ...prev,
      experience: stateRef.current.initialized ? 'advanced' : 'simple',
      experienceChosen: true,
    }))
  }, [commitPreferences])

  const setQuickAddOverlayEnabled = useCallback(
    (enabled: boolean) => {
      commitPreferences((prev) => ({ ...prev, quickAddOverlayEnabled: enabled }))
    },
    [commitPreferences],
  )

  const setExperienceMode = useCallback(
    (mode: ExperienceMode) => {
      commitPreferences((prev) => ({ ...prev, experience: mode, experienceChosen: true }))
    },
    [commitPreferences],
  )

  const setPayCycleDays = useCallback(
    (days: number[]) => {
      const safe = Array.from(
        new Set(
          days
            .filter((day) => Number.isInteger(day) && day >= 1 && day <= 31)
            .map((day) => Math.trunc(day)),
        ),
      ).sort((a, b) => a - b)
      commitPreferences((prev) => {
        if (safe.length === 0) {
          const { payCycleDays: _omitted, ...rest } = prev
          return rest
        }
        return { ...prev, payCycleDays: safe.slice(0, 4) }
      })
    },
    [commitPreferences],
  )

  const setBudgets = useCallback(
    (budgets: Budget[]) => {
      const sanitized = sanitizeBudgets(budgets) ?? []
      commitPreferences((prev) => ({ ...prev, budgets: sanitized }))
    },
    [commitPreferences],
  )

  const setReminderSettings = useCallback(
    (settings: { enabled?: boolean; hideAmounts?: boolean }) => {
      commitPreferences((prev) => ({
        ...prev,
        ...(settings.enabled !== undefined ? { remindersEnabled: settings.enabled } : {}),
        ...(settings.hideAmounts !== undefined
          ? { hideAmountsInNotifications: settings.hideAmounts }
          : {}),
      }))
    },
    [commitPreferences],
  )

  const setLiveActivitiesEnabled = useCallback(
    (enabled: boolean) => {
      commitPreferences((prev) => ({ ...prev, liveActivitiesEnabled: enabled }))
    },
    [commitPreferences],
  )

  const dismissOnboarding = useCallback(() => {
    commitPreferences((prev) => ({ ...prev, onboardingDismissed: true }))
  }, [commitPreferences])

  const dismissClosing = useCallback(
    (periodKey: string) => {
      const key = periodKey.trim()
      if (key.length === 0) return
      commitPreferences((prev) => {
        const seen = Array.from(new Set([...(prev.closingsSeen ?? []), key])).slice(-12)
        return { ...prev, closingsSeen: seen }
      })
    },
    [commitPreferences],
  )

  const persistScenarios = useCallback(
    (active: SimulationPatch, saved: SavedScenario[], name: string | null) => {
      saveScenarioLibrary(getStore(), {
        version: 1,
        active: active.enabled ? active : null,
        ...(name !== null ? { activeName: name } : {}),
        saved,
      })
    },
    [getStore],
  )

  const setSimulation = useCallback(
    (patch: Partial<SimulationPatch> | ((prev: SimulationPatch) => SimulationPatch)) => {
      const previous = simulationRef.current
      const next = typeof patch === 'function' ? patch(previous) : { ...previous, ...patch }
      simulationRef.current = next
      setSimulationState(next)
      persistScenarios(next, savedScenariosRef.current, activeScenarioNameRef.current)
    },
    [persistScenarios],
  )

  const replaceSimulation = useCallback(
    (patch: SimulationPatch) => {
      const next = { ...patch, enabled: true }
      simulationRef.current = next
      setSimulationState(next)
      persistScenarios(next, savedScenariosRef.current, activeScenarioNameRef.current)
    },
    [persistScenarios],
  )

  const resetSimulation = useCallback(() => {
    const next = { ...DEFAULT_SIMULATION }
    simulationRef.current = next
    activeScenarioNameRef.current = null
    setSimulationState(next)
    setActiveScenarioNameState(null)
    persistScenarios(next, savedScenariosRef.current, null)
  }, [persistScenarios])

  const setActiveScenarioName = useCallback(
    (name: string | null) => {
      const next = name !== null && name.trim().length > 0 ? name.trim() : null
      activeScenarioNameRef.current = next
      setActiveScenarioNameState(next)
      persistScenarios(simulationRef.current, savedScenariosRef.current, next)
    },
    [persistScenarios],
  )

  const resetScenarios = useCallback(() => {
    const next = { ...DEFAULT_SIMULATION }
    simulationRef.current = next
    setSimulationState(next)
    activeScenarioNameRef.current = null
    setActiveScenarioNameState(null)
    savedScenariosRef.current = []
    setSavedScenarios([])
    clearScenarioLibrary(getStore())
  }, [getStore])

  const saveScenario = useCallback(
    (name: string, patch: SimulationPatch): SavedScenario => {
      const now = todayISODate()
      const saved: SavedScenario = {
        id: generateEntityId('scenario'),
        name: name.trim().length > 0 ? name.trim() : 'Escenario',
        patch: { ...patch, enabled: true },
        createdAtISO: now,
        updatedAtISO: now,
      }
      // Saving the same name replaces the previous hypothesis instead of
      // creating a duplicate entry.
      const next = [
        saved,
        ...savedScenariosRef.current.filter((item) => item.name !== saved.name),
      ].slice(0, MAX_SAVED_SCENARIOS)
      savedScenariosRef.current = next
      setSavedScenarios(next)
      persistScenarios(simulationRef.current, next, activeScenarioNameRef.current)
      return saved
    },
    [persistScenarios],
  )

  const deleteScenario = useCallback(
    (id: string) => {
      const next = savedScenariosRef.current.filter((scenario) => scenario.id !== id)
      savedScenariosRef.current = next
      setSavedScenarios(next)
      persistScenarios(simulationRef.current, next, activeScenarioNameRef.current)
    },
    [persistScenarios],
  )

  const setThemeMode = useCallback(
    (mode: ThemeMode) => {
      commitPreferences((prev) => ({
        ...prev,
        themeMode: mode,
      }))
    },
    [commitPreferences],
  )

  const setHorizonDays = useCallback(
    (days: 90 | 365) => {
      commitPreferences((prev) => ({
        ...prev,
        defaultHorizonDays: days,
      }))
    },
    [commitPreferences],
  )

  const setProfileName = useCallback(
    (name: string) => {
      const saved = saveProfileName(getStore(), name)
      setProfileNameState(saved)
      notifyProfileNameChanged()
    },
    [getStore],
  )

  const exportBackup = useCallback(() => {
    const savedName = loadProfileName(getStore())
    return exportBackupJson(
      stateRef.current,
      prefsRef.current,
      savedName !== '' ? { profileName: savedName } : undefined,
    )
  }, [getStore])

  const importBackup = useCallback(
    (
      rawJson: string,
    ):
      | {
          ok: true
          state: FinancialState
          profileName?: string
          recurrence?: import('../domain/recurrence/types').RecurrenceDocument
          transferMemory?: import('../domain/types').BackupTransferMemoryRow[]
        }
      | { ok: false; error: string } => {
      const parsed = importBackupJson(rawJson)
      if (!parsed.ok) {
        return { ok: false, error: parsed.error }
      }
      const futureDate = futureFinancialDate(parsed.state, todayISO)
      if (futureDate) {
        return {
          ok: false,
          error: `El respaldo contiene un saldo con fecha futura (${futureDate}). Revisa la fecha del dispositivo antes de restaurarlo.`,
        }
      }
      let accrued: FinancialState
      try {
        accrued = accruePastPocketYield(parsed.state, todayISO)
      } catch {
        return { ok: false, error: 'El rendimiento del respaldo supera el límite numérico seguro.' }
      }
      const included = includeAllInProjection(accrued)
      try {
        commitState(() => included, true)
      } catch (error) {
        if (error instanceof FinancialWriteConflict) return { ok: false, error: error.message }
        throw error
      }
      clearSheetDrafts()
      setNumericError(undefined)
      if (parsed.preferences) {
        commitPreferences(() => parsed.preferences!)
      }
      if (parsed.profileName !== undefined) {
        const saved = saveProfileName(getStore(), parsed.profileName)
        setProfileNameState(saved)
      }
      resetScenarios()
      return {
        ok: true,
        state: included,
        ...(parsed.profileName !== undefined ? { profileName: parsed.profileName } : {}),
        ...(parsed.recurrence !== undefined ? { recurrence: parsed.recurrence } : {}),
        ...(parsed.transferMemory !== undefined ? { transferMemory: parsed.transferMemory } : {}),
      }
    },
    [commitPreferences, commitState, getStore, resetScenarios, todayISO],
  )

  const resetFinancialData = useCallback(() => {
    let empty: FinancialState
    try {
      empty = resetRepository(getStore(), todayISO)
    } catch (error) {
      if (error instanceof FinancialWriteConflict) refreshFinancialState()
      throw error
    }
    clearSheetDrafts()
    stateRef.current = empty
    setNumericError(undefined)
    setState(empty)
    setStateRevision((value) => value + 1)

    const resetPrefs: AppPreferences = { ...DEFAULT_PREFERENCES }
    prefsRef.current = resetPrefs
    setPreferences(resetPrefs)
    setProfileNameState('')
    setHasRecoveryDocument(false)

    resetScenarios()
  }, [getStore, refreshFinancialState, resetScenarios, todayISO])

  const reconcileBalanceToday = useCallback(
    (input: ReconcileBalanceInput) => {
      commitState((prev) => reconcileRealBalanceToday(prev, input, todayISO))
    },
    [commitState, todayISO],
  )

  const setLiquidityFloor = useCallback(
    (floor: number) => {
      if (!Number.isFinite(floor) || floor < 0) return
      const safeFloor = Math.round(floor)
      commitState((prev) => ({
        ...prev,
        initialized: true,
        liquidityFloor: safeFloor,
      }))
    },
    [commitState],
  )

  useEffect(() => {
    if (!notice) return
    if (notice.base !== state) {
      setNotice(undefined)
      return
    }
    const timeout = setTimeout(() => setNotice(undefined), notice.undo ? 8000 : 3500)
    return () => clearTimeout(timeout)
  }, [notice, state])

  const offerUndo = useCallback(
    (message: string, undo: (state: FinancialState) => FinancialState) => {
      const base = stateRef.current
      setNotice({
        base,
        message,
        undo: () => {
          if (stateRef.current !== base) return
          try {
            const next = commitState(undo)
            setNotice(next === base ? { base, message: 'No se pudo deshacer' } : undefined)
          } catch {
            setNotice({ base, message: 'No se pudo deshacer' })
          }
        },
      })
    },
    [commitState],
  )

  const offerRecordingUndo = useCallback(
    (key: string, previous?: RecordingEdit) => {
      const rule = editablePayment(stateRef.current, key)
      if (!rule || (!previous && rule.frequency !== 'once')) return
      const message = previous
        ? 'Cambios guardados'
        : rule.kind === 'expense'
          ? `Gasto registrado · ${formatCOP(rule.amount)}`
          : `Ingreso registrado · ${formatCOP(rule.amount)}`
      offerUndo(message, (prev) =>
        previous
          ? correctPayment(prev, key, previous, todayISO)
          : eraseRecording(prev, key, todayISO),
      )
    },
    [offerUndo, todayISO],
  )

  const editRecording = useCallback(
    (key: string, edit: RecordingEdit): PocketActionResult => {
      const before = editablePayment(stateRef.current, key)
      if (!before) return { ok: false, error: 'Este movimiento ya no se puede editar.' }
      if (
        before.amount === edit.amount &&
        before.title === edit.title &&
        before.category === edit.category &&
        before.pocketId === edit.pocketId
      )
        return { ok: true }
      try {
        let changed = false
        commitState((prev) => {
          const next = correctPayment(prev, key, edit, todayISO)
          changed = prev !== next
          return next
        })
        if (!changed) return { ok: false, error: 'Revisa el monto y el bolsillo seleccionado.' }
        offerRecordingUndo(key, before)
        return { ok: true }
      } catch {
        return { ok: false, error: 'No se pudieron guardar los cambios.' }
      }
    },
    [commitState, offerRecordingUndo, todayISO],
  )

  const removeRecording = useCallback(
    (key: string, offerRestore = true): PocketActionResult => {
      try {
        const before = stateRef.current
        let changed = false
        commitState((prev) => {
          const next = eraseRecording(prev, key, todayISO)
          changed = prev !== next
          return next
        })
        if (changed) {
          if (offerRestore)
            offerUndo('Movimiento eliminado', (state) =>
              restorePayment(state, before, key, todayISO),
            )
          return { ok: true }
        }
      } catch {}
      return { ok: false, error: 'No se pudo eliminar el movimiento.' }
    },
    [commitState, offerUndo, todayISO],
  )

  const setPaidExpenseCategory = useCallback(
    (key: string, category: string) => {
      commitState((prev) => categorizePaidExpense(prev, key, category))
    },
    [commitState],
  )

  const toggleOccurrencePaid = useCallback(
    (
      occurrenceKey: string,
      paid?: boolean,
      affectBalance = true,
      effectiveDateISO?: string,
      choice?: VehiclePaymentChoice,
      category?: string,
      paymentPocketId?: PocketId,
      offerRestore = true,
    ): PocketActionResult => {
      let failure: string | undefined
      const before = stateRef.current
      commitState((prev) => {
        if (occurrenceKey.startsWith('bpayroll:') || occurrenceKey.startsWith('bpila:')) {
          failure = 'Paga la nómina desde Plan → Nómina y equipo.'
          return prev
        }
        const current = prev.paidOccurrenceKeys[occurrenceKey] === true
        const nextPaid = paid !== undefined ? paid : !current
        if (current === nextPaid) return prev
        const projectionStartISO =
          effectiveDateISO !== undefined && effectiveDateISO < todayISO
            ? effectiveDateISO
            : todayISO
        const event = nextPaid
          ? (ruleOccurrenceEventFor(prev, occurrenceKey) ??
            projectCashFlow(prev, {
              startDateISO: projectionStartISO,
              horizonDays: daysInTwelveMonthHorizon(projectionStartISO),
              includePoints: false,
            }).timelineEvents.find(
              (item) => item.source === 'rule' && item.key === occurrenceKey,
            ) ??
            undefined)
          : undefined
        const amount = Math.abs(
          summarizeOccurrencePayments(prev, occurrenceKey).remainingAmount ?? event?.amount ?? 0,
        )
        const source =
          event && affectBalance && event.kind === 'expense'
            ? prepareVehiclePayment(prev, event, amount, choice, todayISO, generateEntityId)
            : undefined
        if (source && !source.ok) {
          failure = source.error
          return prev
        }
        const paymentEvent =
          event && affectBalance && paymentPocketId !== undefined
            ? expensePaymentEvent(prev, event, paymentPocketId)
            : (source?.event ?? event)
        if (nextPaid && !paymentEvent) {
          failure = 'Revisa el movimiento y el bolsillo de este pago.'
          return prev
        }
        const next = setOccurrencePaid(
          source?.state ?? prev,
          occurrenceKey,
          nextPaid,
          paymentEvent,
          affectBalance,
          effectiveDateISO ?? todayISO,
          todayISO,
          nextPaid,
        )
        if ((next.paidOccurrenceKeys[occurrenceKey] === true) !== nextPaid) {
          failure = 'No se pudo actualizar este pago.'
          return prev
        }
        return nextPaid && category ? categorizePaidExpense(next, occurrenceKey, category) : next
      })
      if (
        offerRestore &&
        !failure &&
        before.paidOccurrenceKeys[occurrenceKey] &&
        !stateRef.current.paidOccurrenceKeys[occurrenceKey] &&
        editablePayment(before, occurrenceKey)
      ) {
        offerUndo('Ahora pendiente', (state) =>
          restorePayment(state, before, occurrenceKey, todayISO),
        )
      }
      return failure ? { ok: false, error: failure } : { ok: true }
    },
    [commitState, offerUndo, todayISO],
  )

  const registerPaidRule = useMemo(
    () =>
      createRegisterPaidRule(
        () => stateRef.current,
        commitAccruedAction,
        todayISO,
        () => generateEntityId('rule'),
      ),
    [commitAccruedAction, todayISO],
  )

  const registerOccurrencePartialPayment = useCallback(
    (
      occurrenceKey: string,
      input: OccurrencePartialPaymentInput,
      choice?: VehiclePaymentChoice,
    ): { ok: boolean; error?: string } => {
      let failure: string | undefined
      commitState((prev) => {
        // With prior installments the projected event carries the frozen
        // snapshot totals; resolve it first. First installments prefer the
        // cheap rule rebuild (same values, no projection).
        const hasPartials = (prev.paidOccurrencePartials?.[occurrenceKey]?.length ?? 0) > 0
        const projectedEvent = () =>
          projectCashFlow(prev, {
            startDateISO: todayISO,
            horizonDays: daysInTwelveMonthHorizon(todayISO),
            includePoints: false,
          }).timelineEvents.find((item) => item.source === 'rule' && item.key === occurrenceKey)
        const event = hasPartials
          ? (projectedEvent() ?? ruleOccurrenceEventFor(prev, occurrenceKey) ?? undefined)
          : (ruleOccurrenceEventFor(prev, occurrenceKey) ?? projectedEvent() ?? undefined)
        if (!event) {
          failure = 'No se encontró el movimiento sobre el que registrar el pago parcial.'
          return prev
        }
        const source =
          input.affectBalance !== false && event.kind === 'expense'
            ? prepareVehiclePayment(prev, event, input.amount, choice, todayISO, generateEntityId)
            : undefined
        if (source && !source.ok) {
          failure = source.error
          return prev
        }
        const result = registerOccurrencePartial(
          source?.state ?? prev,
          occurrenceKey,
          source?.event ?? event,
          input.fromCommitment === undefined ? { ...input, fromCommitment: true } : input,
          todayISO,
        )
        if (!result.ok) {
          failure = result.error
          return prev
        }
        return result.state
      })
      return failure ? { ok: false, error: failure } : { ok: true }
    },
    [commitState, todayISO],
  )

  const reverseLastOccurrencePartialPayment = useCallback(
    (occurrenceKey: string): { ok: boolean; error?: string } => {
      let failure: string | undefined
      commitState((prev) => {
        const result = reverseLastOccurrencePartial(prev, occurrenceKey, todayISO)
        if (!result.ok) {
          failure = result.error
          return prev
        }
        return result.state
      })
      return failure ? { ok: false, error: failure } : { ok: true }
    },
    [commitState, todayISO],
  )

  const setOccurrenceException = useCallback(
    (exception: OccurrenceException) => {
      const result = updateOccurrenceException(stateRef.current, exception.key, exception)
      if (!result.ok) return result
      commitState((prev) => {
        const update = updateOccurrenceException(prev, exception.key, exception)
        return update.ok ? update.state : prev
      })
      return { ok: true } as const
    },
    [commitState],
  )

  const removeOccurrenceException = useCallback(
    (key: string) => {
      const result = updateOccurrenceException(stateRef.current, key)
      if (!result.ok) return result
      commitState((prev) => {
        const update = updateOccurrenceException(prev, key)
        return update.ok ? update.state : prev
      })
      return { ok: true } as const
    },
    [commitState],
  )

  const upsertDebt = useCallback(
    (input: UpsertDebtInput): Debt => {
      let savedDebt!: Debt
      commitState((prev) => {
        const id = input.id?.trim() || generateEntityId('debt')
        const existing = prev.debts.find((d) => d.id === id)
        const existingIndex = existing ? prev.debts.findIndex((d) => d.id === id) : -1
        // Color is cosmetic only: it never counts as a terms change (no
        // reversal blocking). Legacy debts resolve by list index and the
        // resolved preset is persisted from the first edit onwards.
        const nextColorPreset = isDebtCardPreset(input.colorPreset)
          ? input.colorPreset
          : existing && isDebtCardPreset(existing.colorPreset)
            ? existing.colorPreset
            : debtCardPresetForIndex(existing ? existingIndex : prev.debts.length).id
        const normalizedLast4 =
          input.cardLast4 !== undefined && /^\d{4}$/.test(input.cardLast4.trim())
            ? input.cardLast4.trim()
            : undefined
        const nextStrategy =
          input.kind === 'credit_card'
            ? (input.paymentStrategy ?? existing?.paymentStrategy)
            : undefined
        const nextMinTerm =
          input.kind === 'credit_card'
            ? (input.minimumTermMonths ?? existing?.minimumTermMonths)
            : undefined
        const termsChanged =
          existing !== undefined &&
          (existing.balance !== Math.max(0, Math.round(input.balance)) ||
            existing.monthlyPayment !== Math.max(0, Math.round(input.monthlyPayment)) ||
            existing.annualRateEA !== Math.max(0, input.annualRateEA) ||
            existing.paymentDay !== Math.min(Math.max(Math.trunc(input.paymentDay), 1), 31) ||
            existing.paymentStrategy !== nextStrategy)
        const creditor = normalizeDebtorName(input.creditor ?? existing?.creditor ?? '')
        const nextManagementFee =
          input.monthlyManagementFee !== undefined &&
          Number.isFinite(input.monthlyManagementFee) &&
          input.monthlyManagementFee > 0
            ? Math.round(input.monthlyManagementFee)
            : undefined
        const nextInsuranceFee =
          input.monthlyInsuranceFee !== undefined &&
          Number.isFinite(input.monthlyInsuranceFee) &&
          input.monthlyInsuranceFee > 0
            ? Math.round(input.monthlyInsuranceFee)
            : undefined
        savedDebt = {
          id,
          name: input.name,
          ...(creditor ? { creditor } : {}),
          kind: input.kind,
          balance: Math.max(0, Math.round(input.balance)),
          monthlyPayment: Math.max(0, Math.round(input.monthlyPayment)),
          annualRateEA: Math.max(0, input.annualRateEA),
          cutoffDay: Math.min(Math.max(Math.trunc(input.cutoffDay), 1), 31),
          paymentDay: Math.min(Math.max(Math.trunc(input.paymentDay), 1), 31),
          extraPayments: input.extraPayments ?? existing?.extraPayments ?? [],
          active: true,
          scheduleStartDateISO: existing
            ? (existing.scheduleStartDateISO ?? prev.anchorDateISO)
            : todayISO,
          ...(nextStrategy !== undefined ? { paymentStrategy: nextStrategy } : {}),
          ...(nextMinTerm !== undefined ? { minimumTermMonths: nextMinTerm } : {}),
          colorPreset: nextColorPreset,
          ...(nextManagementFee !== undefined ? { monthlyManagementFee: nextManagementFee } : {}),
          ...(nextInsuranceFee !== undefined ? { monthlyInsuranceFee: nextInsuranceFee } : {}),
          ...(input.kind === 'credit_card' && normalizedLast4 !== undefined
            ? { cardLast4: normalizedLast4 }
            : {}),
          ...(input.kind === 'credit_card' && existing?.installmentPlans !== undefined
            ? { installmentPlans: existing.installmentPlans }
            : {}),
          ...(input.kind === 'credit_card' && existing?.currentStatementOverride !== undefined
            ? { currentStatementOverride: existing.currentStatementOverride }
            : {}),
          ...(existing?.payments !== undefined
            ? {
                payments: termsChanged
                  ? blockPreviousDebtPaymentReversals(existing)
                  : existing.payments,
              }
            : {}),
          ...(existing?.statementSyncs !== undefined
            ? { statementSyncs: existing.statementSyncs }
            : {}),
        }
        const existsIdx = prev.debts.findIndex((d) => d.id === id)
        const nextDebts =
          existsIdx >= 0
            ? prev.debts.map((d, i) => (i === existsIdx ? savedDebt : d))
            : [...prev.debts, savedDebt]
        return {
          ...prev,
          initialized: true,
          debts: nextDebts,
        }
      })
      return savedDebt
    },
    [commitState, todayISO],
  )

  const syncDebtStatement = useCallback<FinancialStoreActions['syncDebtStatement']>(
    (debtId, input) => {
      if (futureFinancialDate(stateRef.current, todayISO)) {
        return {
          ok: false,
          error: 'La fecha del dispositivo es anterior a la fecha del saldo guardado.',
        }
      }
      const result = syncDebtStatementInState(
        stateRef.current,
        debtId,
        input,
        todayISO,
        generateEntityId('dsync'),
      )
      if (!result.ok) return result
      commitState(() => result.state, false, true)
      return { ok: true }
    },
    [commitState, todayISO],
  )

  const payDebtInstallment = useCallback(
    (
      debtId: string,
      expectedDueDateISO?: string,
      deductFromOperating = true,
      customAmount?: number,
      exactBankPayment = false,
    ): { ok: boolean; error?: string; paymentId?: string } => {
      const paymentId = generateEntityId('pay')
      const result = recordDebtInstallment(
        accruePastPocketYield(stateRef.current, todayISO),
        debtId,
        todayISO,
        paymentId,
        expectedDueDateISO,
        deductFromOperating,
        customAmount,
      )
      if (!result.ok) return result
      if (exactBankPayment && result.state.ledger?.at(-1)?.amount !== -(customAmount ?? 0))
        return { ok: false, error: 'El monto supera el saldo de la tarjeta. Revisa el pago.' }
      commitAccruedAction(result.state)
      return { ok: true, paymentId }
    },
    [commitAccruedAction, todayISO],
  )

  const undoDebtInstallment = useCallback(
    (debtId: string, paymentId?: string): { ok: boolean; error?: string } => {
      const result = undoDebtPayment(
        accruePastPocketYield(stateRef.current, todayISO),
        debtId,
        todayISO,
        paymentId,
      )
      if (!result.ok) return result
      commitAccruedAction(result.state)
      return { ok: true }
    },
    [commitAccruedAction, todayISO],
  )

  const correctDebtSplit = useCallback(
    (input: DebtSplitUpdate) => {
      const result = applyDebtSplit(
        accruePastPocketYield(stateRef.current, todayISO),
        input,
        todayISO,
      )
      if (!result.ok) return result
      commitAccruedAction(result.state)
      return { ok: true }
    },
    [commitAccruedAction, todayISO],
  )

  const recordCardPurchase = useCallback(
    (
      input: CardPurchaseInput,
    ): { ok: true; plan: CardInstallmentPlan } | { ok: false; error: string } => {
      const result = recordCardPurchaseInState(
        accruePastPocketYield(stateRef.current, todayISO),
        input,
        generateEntityId('cp'),
        todayISO,
      )
      if (!result.ok) return result
      commitAccruedAction(result.state)
      return { ok: true, plan: result.plan }
    },
    [commitAccruedAction, todayISO],
  )

  const reverseCardPurchase = useCallback(
    (debtId: string, planId: string): { ok: boolean; error?: string } => {
      const result = reverseCardPurchaseInState(
        accruePastPocketYield(stateRef.current, todayISO),
        debtId,
        planId,
        todayISO,
      )
      if (!result.ok) return result
      commitAccruedAction(result.state)
      return { ok: true }
    },
    [commitAccruedAction, todayISO],
  )

  const setDebtStatementOverride = useCallback(
    (
      debtId: string,
      override: DebtStatementOverride | undefined,
    ): { ok: boolean; error?: string } => {
      const result = setDebtStatementOverrideInState(stateRef.current, debtId, override)
      if (!result.ok) return result
      commitState(() => result.state)
      return { ok: true }
    },
    [commitState],
  )

  const deleteDebt = useCallback(
    (debtId: string) => {
      commitState((prev) => ({
        ...prev,
        debts: prev.debts.filter((d) => d.id !== debtId),
      }))
    },
    [commitState],
  )

  const recordExtraDebtPayment = useCallback(
    (
      debtId: string,
      amount: number,
      options?: { dateISO?: string; deductFromOperating?: boolean },
    ): ExtraPaymentRecord | null => {
      if (options?.dateISO !== undefined && options.dateISO !== todayISO) {
        return null
      }
      const result = recordExtraDebtPaymentInState(
        stateRef.current,
        debtId,
        amount,
        options?.dateISO ?? todayISO,
        generateEntityId('ep'),
        options?.deductFromOperating !== false,
      )
      if (result.ok === false) return null
      commitState(() => result.state)
      return result.record
    },
    [commitState, todayISO],
  )

  const upsertReceivable = useCallback(
    (input: UpsertReceivableInput): Receivable => {
      let savedRec!: Receivable
      commitState((prev) => {
        const id = input.id?.trim() || generateEntityId('rec')
        const result = upsertReceivableInState(prev, id, input, {
          deductFromOperating: input.affectBalance,
          todayISO,
        })
        savedRec = result.receivable
        return result.state
      })
      return savedRec
    },
    [commitState, todayISO],
  )

  const deleteReceivable = useCallback(
    (receivableId: string, options?: { reverseDisbursement?: boolean }) => {
      commitState((prev) =>
        deleteReceivableFromState(prev, receivableId, {
          reverseDisbursement: options?.reverseDisbursement,
          todayISO,
        }),
      )
    },
    [commitState, todayISO],
  )

  const markReceivableCollected = useCallback(
    (receivableId: string, collected = true, addToOperating = true) => {
      commitState((prev) =>
        setReceivableCollected(prev, receivableId, collected, addToOperating, todayISO),
      )
    },
    [commitState, todayISO],
  )

  const resolveBank = useCallback(
    (request: BankRequest): BankResult => {
      let outcome: BankResult = { ok: false, error: 'No se pudo vincular.' }
      commitState((prev) => {
        outcome = resolveBankMatch(
          prev,
          { ...request, observation: forTransferMatching(prev, request.observation) },
          todayISO,
          generateEntityId('tr'),
          registeredCollectionIds(),
        )
        return outcome.ok ? outcome.state : prev
      })
      return outcome
    },
    [commitState, todayISO],
  )
  const undoBank = useCallback(
    (receipt: BankReceipt): PocketActionResult => {
      let outcome: PocketActionResult = { ok: false, error: 'No se pudo deshacer.' }
      commitState((prev) => {
        const result = undoBankMatch(prev, receipt, todayISO)
        outcome = result.ok ? { ok: true } : result
        return result.ok ? result.state : prev
      })
      return outcome
    },
    [commitState, todayISO],
  )

  const recordCollectionSplit = useCallback(
    (input: CollectionSplitInput): CollectionSplitResult => {
      let outcome: CollectionSplitResult = { ok: false, error: 'No se pudo registrar el cobro.' }
      commitState((prev) => {
        const { state, ...result } = applyCollectionSplit(
          prev,
          input,
          `split:${generateEntityId('rcol')}`,
        )
        outcome = result
        return state
      })
      return outcome
    },
    [commitState],
  )

  const recordReceivableCollection = useCallback(
    (input: {
      receivableId: string
      amount: number
      pocketId?: PocketId
      dateISO?: string
      affectsCash?: boolean
    }):
      | {
          ok: true
          collectionId: string
          pocketId: PocketId
          appliedAmount: number
          remainingAfter: number
          settled: boolean
        }
      | { ok: false; error: string } => {
      let outcome:
        | {
            ok: true
            collectionId: string
            pocketId: PocketId
            appliedAmount: number
            remainingAfter: number
            settled: boolean
          }
        | { ok: false; error: string } = {
        ok: false,
        error: 'No se pudo registrar el abono.',
      }
      commitState((prev) => {
        const result = recordReceivableCollectionInState(prev, {
          receivableId: input.receivableId,
          amount: input.amount,
          dateISO: input.dateISO ?? todayISO,
          recordId: generateEntityId('rcol'),
          ...(input.pocketId !== undefined ? { pocketId: input.pocketId } : {}),
          ...(input.affectsCash !== undefined ? { affectsCash: input.affectsCash } : {}),
        })
        if (!result.ok) {
          outcome = result
          return prev
        }
        outcome = {
          ok: true,
          collectionId: result.record.id,
          pocketId: result.record.pocketId,
          appliedAmount: result.appliedAmount,
          remainingAfter: result.remainingAfter,
          settled: result.settled,
        }
        return result.state
      })
      return outcome
    },
    [commitState, todayISO],
  )

  const reverseReceivableCollection = useCallback(
    (receivableId: string, collectionId: string): { ok: boolean; error?: string } => {
      let outcome: { ok: boolean; error?: string } = { ok: false }
      commitState((prev) => {
        const result = reverseReceivableCollectionInState(
          prev,
          receivableId,
          collectionId,
          todayISO,
        )
        if (!result.ok) {
          outcome = result
          return prev
        }
        outcome = { ok: true }
        return result.state
      })
      if (outcome.ok) removeRegisteredCollection(collectionId)
      return outcome
    },
    [commitState, todayISO],
  )

  const upsertRule = useCallback(
    (input: UpsertRuleInput): MovementRule => {
      let savedRule!: MovementRule
      commitState((prev) => {
        const id = input.id?.trim() || generateEntityId('rule')
        const pocketId = prev.pockets.some(
          (pocket) => pocket.id === input.pocketId && pocket.archived !== true,
        )
          ? input.pocketId
          : OPERATING_POCKET_ID
        // Occurrence keys are ruleId+date: moving the start date of a rule
        // with partial installments would orphan them under the old key.
        // Freeze the identity date while partials exist (amount/title/pocket
        // stay editable; the snapshot protects the frozen total).
        const existingRule = prev.rules.find((r) => r.id === id)
        const ruleHasPartials =
          existingRule !== undefined &&
          Object.entries(prev.paidOccurrencePartials ?? {}).some(
            ([key, partials]) => key.startsWith(`${id}:`) && partials.length > 0,
          )
        savedRule = {
          id,
          title: input.title,
          kind: input.kind,
          amount: Math.max(0, Math.round(input.amount)),
          frequency: input.frequency,
          startDateISO: ruleHasPartials ? existingRule.startDateISO : input.startDateISO,
          pocketId,
          category: input.kind === 'expense' ? expenseCategory(input.category) : input.category,
          active: true,
        }
        if (
          (existingRule?.subscription || input.subscription) &&
          savedRule.kind === 'expense' &&
          (savedRule.frequency === 'monthly' || savedRule.frequency === 'semiannual')
        ) {
          savedRule.subscription = true
        }
        if (input.endDateISO !== undefined) {
          savedRule.endDateISO = input.endDateISO
        }
        if (input.dayOfMonth !== undefined) {
          savedRule.dayOfMonth = Math.min(Math.max(Math.trunc(input.dayOfMonth), 1), 31)
        }
        if (input.semimonthlyDays !== undefined) {
          savedRule.semimonthlyDays = [
            Math.min(Math.max(Math.trunc(input.semimonthlyDays[0]), 1), 31),
            Math.min(Math.max(Math.trunc(input.semimonthlyDays[1]), 1), 31),
          ]
        }
        if (input.semiannualMonths !== undefined) {
          savedRule.semiannualMonths = input.semiannualMonths
        }
        if (
          input.foreignAmount !== undefined &&
          Number.isFinite(input.foreignAmount) &&
          input.foreignAmount > 0 &&
          input.exchangeRate !== undefined &&
          Number.isFinite(input.exchangeRate) &&
          input.exchangeRate > 0
        ) {
          savedRule.foreignAmount = input.foreignAmount
          savedRule.foreignCurrency = input.foreignCurrency ?? 'USD'
          savedRule.exchangeRate = input.exchangeRate
        }
        if (
          input.vehicleId !== undefined &&
          (prev.vehicles ?? []).some((vehicle) => vehicle.id === input.vehicleId)
        ) {
          savedRule.vehicleId = input.vehicleId
          if (input.vehicleExpenseKind !== undefined) {
            savedRule.vehicleExpenseKind = input.vehicleExpenseKind
          }
        } else if (
          // Editors that do not know about vehicles (generic movement form)
          // must not silently unlink a motorcycle rule when editing it.
          existingRule?.vehicleId !== undefined &&
          (prev.vehicles ?? []).some((vehicle) => vehicle.id === existingRule.vehicleId)
        ) {
          savedRule.vehicleId = existingRule.vehicleId
          if (existingRule.vehicleExpenseKind !== undefined) {
            savedRule.vehicleExpenseKind = existingRule.vehicleExpenseKind
          }
        }

        const lead = input.savingsLeadDays ?? existingRule?.savingsLeadDays
        if (
          savedRule.vehicleId &&
          lead !== undefined &&
          Number.isInteger(lead) &&
          lead >= 1 &&
          lead <= 365
        )
          savedRule.savingsLeadDays = lead
        const existsIdx = prev.rules.findIndex((r) => r.id === id)
        const nextRules =
          existsIdx >= 0
            ? prev.rules.map((r, i) => (i === existsIdx ? savedRule : r))
            : [...prev.rules, savedRule]

        const updated = {
          ...prev,
          initialized: true,
          rules: nextRules,
        }
        if (
          existingRule?.frequency === 'once' &&
          savedRule.frequency === 'once' &&
          savedRule.kind === 'expense' &&
          existingRule.startDateISO === savedRule.startDateISO &&
          existingRule.category !== savedRule.category
        )
          return categorizePaidExpense(
            updated,
            `${id}:${savedRule.startDateISO}`,
            savedRule.category,
          )
        return updated
      })
      return savedRule
    },
    [commitState],
  )

  const deleteRule = useCallback(
    (ruleId: string) => {
      commitState((prev) => {
        // Refuse to delete while an installment is still missing: the
        // remainder would lose its rule (the projection keeps orphaned
        // partials visible, but completing them needs the rule).
        const hasIncompletePartial = Object.entries(prev.paidOccurrencePartials ?? {}).some(
          ([key, partials]) =>
            key.startsWith(`${ruleId}:`) &&
            partials.length > 0 &&
            prev.paidOccurrenceKeys[key] !== true,
        )
        return hasIncompletePartial ? prev : deleteRuleFromState(prev, ruleId)
      })
    },
    [commitState],
  )

  const upsertVehicle = useCallback(
    (input: UpsertVehicleInput): VehicleActionResult => {
      const alias = input.alias.trim() || 'Mi moto'
      if (alias.length > 40) {
        return { ok: false, error: 'El nombre de la moto es muy largo.' }
      }
      if (
        input.year !== undefined &&
        (!Number.isInteger(input.year) || input.year < 1980 || input.year > 2100)
      ) {
        return { ok: false, error: 'El año debe estar entre 1980 y 2100.' }
      }
      if (
        input.engineCc !== undefined &&
        (!Number.isFinite(input.engineCc) || input.engineCc <= 0 || input.engineCc > 10000)
      ) {
        return { ok: false, error: 'El cilindraje no es válido.' }
      }
      if (
        input.currentKm !== undefined &&
        (!Number.isFinite(input.currentKm) || input.currentKm < 0 || input.currentKm > 2_000_000)
      ) {
        return { ok: false, error: 'El kilometraje no es válido.' }
      }
      for (const dateISO of [input.purchaseDateISO, input.licenseExpiryISO]) {
        if (dateISO !== undefined) {
          try {
            daysBetweenISO(dateISO, dateISO)
          } catch {
            return { ok: false, error: 'Una de las fechas no es válida.' }
          }
        }
      }

      let result: VehicleActionResult = { ok: false, error: 'No se pudo guardar la moto.' }
      commitState((prev) => {
        const vehicles = prev.vehicles ?? []
        const existing =
          input.id !== undefined ? vehicles.find((item) => item.id === input.id) : undefined
        if (input.id !== undefined && existing === undefined) {
          result = { ok: false, error: 'No encontramos esa moto.' }
          return prev
        }
        // v1 keeps a single active vehicle; archiving frees the slot.
        if (existing === undefined && activeVehicle(vehicles) !== undefined) {
          result = {
            ok: false,
            error: 'Ya tienes una moto registrada. Archiva la actual para registrar otra.',
          }
          return prev
        }
        const plate = input.plate !== undefined ? normalizePlate(input.plate) : ''
        const photoFileName =
          input.photoFileName !== undefined
            ? (input.photoFileName.trim().split(/[\\/]/).pop()?.slice(0, 80) ?? '')
            : ''
        // The ficha form never edits documents: preserve the saved ones.
        const documents = sanitizeVehicleDocuments(input.documents) ?? existing?.documents
        const clean = (value: string | undefined) => (value?.trim() ? { value: value.trim() } : {})
        const vehicle: Vehicle = {
          id: existing?.id ?? generateEntityId('veh'),
          kind: input.kind,
          alias,
          ...(clean(input.brand).value !== undefined ? { brand: clean(input.brand).value } : {}),
          ...(clean(input.model).value !== undefined ? { model: clean(input.model).value } : {}),
          ...(input.year !== undefined ? { year: input.year } : {}),
          ...(plate !== '' ? { plate } : {}),
          ...(photoFileName !== '' ? { photoFileName } : {}),
          ...(documents !== undefined ? { documents } : {}),
          ...(input.currentKm !== undefined ? { currentKm: Math.round(input.currentKm) } : {}),
          ...(input.engineCc !== undefined ? { engineCc: Math.round(input.engineCc) } : {}),
          ...(clean(input.color).value !== undefined ? { color: clean(input.color).value } : {}),
          ...(input.purchaseDateISO !== undefined
            ? { purchaseDateISO: input.purchaseDateISO }
            : {}),
          ...(input.licenseExpiryISO !== undefined
            ? { licenseExpiryISO: input.licenseExpiryISO }
            : {}),
          ...(existing?.archived === true ? { archived: true } : {}),
          createdAtISO: existing?.createdAtISO ?? todayISO,
        }
        result = { ok: true, vehicle }
        return {
          ...prev,
          initialized: true,
          vehicles:
            existing !== undefined
              ? vehicles.map((item) => (item.id === vehicle.id ? vehicle : item))
              : [...vehicles, vehicle],
        }
      })
      return result
    },
    [commitState, todayISO],
  )

  const archiveVehicle = useCallback(
    (vehicleId: string) => {
      // Removes the vehicle's future rules (paid history stays in the
      // ledger); merely deactivating would be undone on load, which forces
      // every rule active again.
      commitState((prev) => archiveVehicleFromState(prev, vehicleId))
    },
    [commitState],
  )

  const setVehicleDocument = useCallback(
    (
      vehicleId: string,
      kind: VehicleDocumentKind,
      file: VehicleDocumentFile | null,
    ): { ok: boolean; error?: string } => {
      if (!isVehicleDocumentKind(kind)) {
        return { ok: false, error: 'Ese documento no es válido.' }
      }
      let result: { ok: boolean; error?: string } = {
        ok: false,
        error: 'No se pudo guardar el documento.',
      }
      commitState((prev) => {
        const vehicles = prev.vehicles ?? []
        const vehicle = vehicles.find((item) => item.id === vehicleId)
        if (vehicle === undefined) {
          result = { ok: false, error: 'No encontramos esa moto.' }
          return prev
        }
        const documents = { ...(vehicle.documents ?? {}) }
        if (file === null) {
          delete documents[kind]
        } else {
          const fileName = sanitizeVehicleDocumentFileName(file.fileName)
          if (fileName === undefined) {
            result = { ok: false, error: 'El archivo del documento no es válido.' }
            return prev
          }
          let addedAtISO = todayISO
          if (file.addedAtISO !== undefined) {
            try {
              daysBetweenISO(file.addedAtISO, file.addedAtISO)
              addedAtISO = file.addedAtISO
            } catch {
              // Keep todayISO: an unparseable stamp never blocks saving.
            }
          }
          documents[kind] = { fileName, addedAtISO }
        }
        const nextVehicle: Vehicle = { ...vehicle }
        if (Object.keys(documents).length > 0) nextVehicle.documents = documents
        else delete nextVehicle.documents
        result = { ok: true }
        return {
          ...prev,
          vehicles: vehicles.map((item) => (item.id === vehicleId ? nextVehicle : item)),
        }
      })
      return result
    },
    [commitState, todayISO],
  )
  const configureVehicleGoals = useCallback<FinancialStoreActions['configureVehicleGoals']>(
    (vehicleId, items) => {
      let failure: string | undefined
      commitState((prev) => {
        const result = configureGoals(prev, vehicleId, items, todayISO, generateEntityId)
        if (result.ok) return result.state
        failure = result.error
        return prev
      })
      return failure ? { ok: false, error: failure } : { ok: true }
    },
    [commitState, todayISO],
  )

  const contributeToVehicleGoals = useCallback<FinancialStoreActions['contributeToVehicleGoals']>(
    (items) => {
      let failure: string | undefined
      commitState((prev) => {
        const result = contributeGoals(prev, items, todayISO, generateEntityId)
        if (result.ok) return result.state
        failure = result.error
        return prev
      })
      return failure ? { ok: false, error: failure } : { ok: true }
    },
    [commitState, todayISO],
  )

  const createGoal = useCallback(
    (input: CreateGoalInput): GoalActionResult => {
      const title = input.title.trim()
      if (title.length === 0) {
        return { ok: false, error: 'Ponle un nombre a la meta.' }
      }
      if (!Number.isFinite(input.targetAmount) || input.targetAmount <= 0) {
        return { ok: false, error: 'El monto objetivo debe ser mayor a $0.' }
      }
      if (input.targetDateISO !== undefined) {
        try {
          daysBetweenISO(input.targetDateISO, input.targetDateISO)
        } catch {
          return { ok: false, error: 'La fecha objetivo no es válida.' }
        }
      }

      let created: Goal | undefined
      let failure: string | undefined
      commitState((prev) => {
        const goals = prev.goals ?? []
        let pockets = prev.pockets
        let pocketId = input.pocketId

        if (pocketId !== undefined) {
          const pocket = prev.pockets.find((item) => item.id === pocketId && item.archived !== true)
          if (!pocket) {
            failure = 'El bolsillo elegido no está disponible.'
            return prev
          }
          if (goals.some((goal) => goal.status === 'active' && goal.pocketId === pocketId)) {
            failure = 'Ese bolsillo ya está reservado para otra meta.'
            return prev
          }
        } else {
          const baseName = `Meta: ${title}`
          let name = baseName.slice(0, 32)
          let suffix = 2
          while (isPocketNameTaken(pockets, name)) {
            name = `${baseName} ${suffix}`.slice(0, 32)
            suffix += 1
            if (suffix > 99) {
              failure = 'No se pudo crear un bolsillo para la meta.'
              return prev
            }
          }
          const nameError = validatePocketName(name)
          if (nameError !== null) {
            failure = nameError
            return prev
          }
          pocketId = nextPocketId(prev.pockets)
          pockets = [
            ...prev.pockets,
            {
              id: pocketId,
              name,
              balance: 0,
              rateEA: 0,
              createdAtISO: todayISO,
            },
          ]
        }

        created = {
          id: generateEntityId('goal'),
          title,
          targetAmount: Math.round(input.targetAmount),
          pocketId: pocketId!,
          createdAtISO: todayISO,
          status: 'active',
          ...(input.targetDateISO !== undefined ? { targetDateISO: input.targetDateISO } : {}),
        }
        return {
          ...prev,
          initialized: true,
          pockets,
          goals: [...goals, created],
        }
      })

      if (failure !== undefined) return { ok: false, error: failure }
      if (created === undefined) return { ok: false, error: 'No se pudo crear la meta.' }
      return { ok: true, goal: created }
    },
    [commitState, todayISO],
  )

  const updateGoal = useCallback(
    (
      goalId: string,
      patch: Partial<Pick<Goal, 'title' | 'targetAmount' | 'targetDateISO' | 'status'>>,
    ): GoalActionResult => {
      const current = (stateRef.current.goals ?? []).find((goal) => goal.id === goalId)
      if (current === undefined) {
        return { ok: false, error: 'La meta no existe.' }
      }
      if (
        current.vehicleRuleId &&
        ((patch.targetAmount !== undefined && patch.targetAmount !== current.targetAmount) ||
          (Object.hasOwn(patch, 'targetDateISO') &&
            patch.targetDateISO !== current.targetDateISO) ||
          (patch.status && patch.status !== current.status && patch.status !== 'archived'))
      ) {
        return { ok: false, error: 'Edita el monto y la fecha desde el gasto de tu moto.' }
      }
      const title = patch.title !== undefined ? patch.title.trim() : current.title
      if (title.length === 0) {
        return { ok: false, error: 'Ponle un nombre a la meta.' }
      }
      const targetAmount =
        patch.targetAmount !== undefined ? Math.round(patch.targetAmount) : current.targetAmount
      if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
        return { ok: false, error: 'El monto objetivo debe ser mayor a $0.' }
      }
      if (patch.targetDateISO !== undefined) {
        try {
          daysBetweenISO(patch.targetDateISO, patch.targetDateISO)
        } catch {
          return { ok: false, error: 'La fecha objetivo no es válida.' }
        }
      }

      let updated: Goal | undefined
      commitState((prev) => {
        const goals = prev.goals ?? []
        const next = goals.map((goal) => {
          if (goal.id !== goalId) return goal
          const nextGoal: Goal = {
            ...goal,
            title,
            targetAmount,
          }
          if (patch.targetDateISO !== undefined) nextGoal.targetDateISO = patch.targetDateISO
          else if (Object.hasOwn(patch, 'targetDateISO')) delete nextGoal.targetDateISO
          if (patch.status !== undefined) {
            nextGoal.status = patch.status
            if (patch.status === 'archived') nextGoal.archivedAtISO = todayISO
          }
          updated = nextGoal
          return nextGoal
        })
        return { ...prev, goals: next }
      })
      if (updated === undefined) return { ok: false, error: 'No se pudo actualizar la meta.' }
      return { ok: true, goal: updated }
    },
    [commitState, todayISO],
  )

  const archiveGoal = useCallback(
    (goalId: string) => {
      commitState((prev) => ({
        ...prev,
        goals: (prev.goals ?? []).map((goal) =>
          goal.id === goalId
            ? { ...goal, status: 'archived' as const, archivedAtISO: todayISO }
            : goal,
        ),
      }))
    },
    [commitState, todayISO],
  )

  const contributeToGoal = useCallback(
    (goalId: string, amount: number): { ok: boolean; error?: string } => {
      const goal = (stateRef.current.goals ?? []).find(
        (item) => item.id === goalId && item.status === 'active',
      )
      if (goal === undefined) {
        return { ok: false, error: 'La meta no está activa.' }
      }
      const result = createPocketTransfer(
        stateRef.current,
        {
          from: OPERATING_POCKET_ID,
          to: goal.pocketId,
          amount,
          dateISO: todayISO,
          note: `Meta: ${goal.title}`,
        },
        generateEntityId('tr'),
        todayISO,
      )
      if (result.ok === false) return { ok: false, error: result.error }
      commitState(() => result.state)
      return { ok: true }
    },
    [commitState, todayISO],
  )

  const completeOnboarding = useCallback(
    (input: CompleteOnboardingInput): { ok: true } | { ok: false; error: string } => {
      if (
        input.openingBalance !== undefined &&
        (!Number.isFinite(input.openingBalance) || input.openingBalance < 0)
      ) {
        return { ok: false, error: 'El saldo inicial no es válido.' }
      }
      if (
        input.salary !== undefined &&
        (!Number.isFinite(input.salary.amount) || input.salary.amount <= 0)
      ) {
        return { ok: false, error: 'El salario debe ser mayor a $0.' }
      }
      if (
        input.goal !== undefined &&
        (!Number.isFinite(input.goal.targetAmount) || input.goal.targetAmount <= 0)
      ) {
        return { ok: false, error: 'El monto de la meta debe ser mayor a $0.' }
      }

      commitState((prev) => {
        let next: FinancialState = {
          ...prev,
          initialized: true,
          anchorDateISO: todayISO,
          goals: prev.goals ?? [],
        }

        if (input.openingBalance !== undefined) {
          const current =
            next.pockets.find((pocket) => pocket.id === OPERATING_POCKET_ID)?.balance ?? 0
          const delta = Math.round(input.openingBalance) - current
          if (delta !== 0) {
            next = {
              ...next,
              pockets: applyPocketDeltas(next.pockets, { [OPERATING_POCKET_ID]: delta }),
            }
            next = appendLedgerEntry(next, {
              kind: 'opening_balance',
              effectiveDateISO: todayISO,
              recordedDateISO: todayISO,
              amount: delta,
              pocketDeltas: { [OPERATING_POCKET_ID]: delta },
              cashAffected: true,
              title: 'Saldo inicial',
              category: 'Apertura',
            })
          }
        }

        const rules = [...next.rules]
        if (input.salary !== undefined) {
          const amount = Math.round(input.salary.amount)
          const salaryDays = Array.from(
            new Set(
              input.salary.days
                .filter((day) => Number.isInteger(day) && day >= 1 && day <= 31)
                .map((day) => Math.trunc(day)),
            ),
          ).sort((a, b) => a - b)
          const schedule = paymentScheduleForDays(salaryDays)
          if (Number.isFinite(amount) && amount > 0 && schedule !== undefined) {
            rules.push({
              id: generateEntityId('rule'),
              title: 'Salario',
              kind: 'income',
              amount,
              startDateISO: todayISO,
              pocketId: OPERATING_POCKET_ID,
              category: 'Ingresos',
              active: true,
              ...schedule,
            })
          }
        }
        for (const item of input.fixed ?? []) {
          const amount = Math.round(item.amount)
          if (!Number.isFinite(amount) || amount <= 0) continue
          rules.push({
            id: generateEntityId('rule'),
            title: item.title.trim() || 'Gasto',
            kind: item.kind ?? 'expense',
            amount,
            frequency: 'monthly',
            startDateISO: todayISO,
            dayOfMonth: Math.min(Math.max(Math.trunc(item.dayOfMonth), 1), 31),
            pocketId: OPERATING_POCKET_ID,
            category: item.category,
            active: true,
          })
        }

        const debts = [...next.debts]
        for (const debt of input.debts ?? []) {
          if (!Number.isFinite(debt.balance) || debt.balance <= 0) continue
          const paymentDay = Math.min(Math.max(Math.trunc(debt.paymentDay ?? 1), 1), 31)
          debts.push({
            id: generateEntityId('debt'),
            name: debt.name.trim() || 'Deuda',
            kind: 'loan',
            balance: Math.round(debt.balance),
            monthlyPayment: Math.max(0, Math.round(debt.monthlyPayment)),
            annualRateEA: Math.max(0, debt.annualRateEA ?? 0),
            cutoffDay: paymentDay,
            paymentDay,
            extraPayments: [],
            active: true,
            scheduleStartDateISO: todayISO,
            colorPreset: debtCardPresetForIndex(debts.length).id,
          })
        }

        let pockets = next.pockets
        let goals = next.goals ?? []
        if (input.goal !== undefined) {
          const title = input.goal.title.trim()
          const target = Math.round(input.goal.targetAmount)
          if (title.length > 0 && Number.isFinite(target) && target > 0) {
            const baseName = `Meta: ${title}`
            let name = baseName.slice(0, 32)
            let suffix = 2
            while (isPocketNameTaken(pockets, name)) {
              name = `${baseName} ${suffix}`.slice(0, 32)
              suffix += 1
            }
            if (validatePocketName(name) === null) {
              const pocketId = nextPocketId(pockets)
              pockets = [
                ...pockets,
                { id: pocketId, name, balance: 0, rateEA: 0, createdAtISO: todayISO },
              ]
              goals = [
                ...goals,
                {
                  id: generateEntityId('goal'),
                  title,
                  targetAmount: target,
                  pocketId,
                  createdAtISO: todayISO,
                  status: 'active',
                  ...(input.goal.targetDateISO !== undefined
                    ? { targetDateISO: input.goal.targetDateISO }
                    : {}),
                },
              ]
            }
          }
        }

        return { ...next, rules, debts, pockets, goals }
      })

      const payCycleDays = input.payCycleDays
        ?.filter((day) => Number.isInteger(day) && day >= 1 && day <= 31)
        .map((day) => Math.trunc(day))
      commitPreferences(({ payCycleDays: _previousDays, ...prev }) => ({
        ...prev,
        onboardingDismissed: true,
        ...(payCycleDays?.length
          ? {
              payCycleDays: Array.from(new Set(payCycleDays))
                .sort((a, b) => a - b)
                .slice(0, 4),
            }
          : {}),
      }))
      return { ok: true }
    },
    [commitPreferences, commitState, todayISO],
  )

  const applyIncomeAllocation = useCallback(
    (
      input: IncomeAllocationInput,
    ): { ok: true; applied: IncomeAllocationApplied } | { ok: false; error: string } => {
      try {
        const result = applyIncomeAllocationInState(
          accruePastPocketYield(stateRef.current, todayISO),
          input,
          {
            debtRecordId: generateEntityId('ep'),
            transferId: generateEntityId('tr'),
          },
        )
        if (result.ok === false) return result
        commitAccruedAction(result.state)
        return { ok: true, applied: result.applied }
      } catch (error) {
        if (error instanceof FinancialWriteConflict || error instanceof RangeError)
          return { ok: false, error: error.message }
        return { ok: false, error: 'No se pudo guardar el reparto.' }
      }
    },
    [commitAccruedAction, todayISO],
  )

  const transferBetweenPockets = useCallback(
    (input: TransferInput): { ok: boolean; error?: string } => {
      const result = createPocketTransfer(stateRef.current, input, generateEntityId('tr'), todayISO)
      if (!result.ok) return { ok: false, error: result.error }
      commitState(() => result.state)
      return { ok: true }
    },
    [commitState, todayISO],
  )

  const createPocket = useCallback(
    (input: { name: string; rateEA?: number; accountRef?: string }): CreatePocketResult => {
      const name = input.name.trim()
      const nameError = validatePocketName(name)
      if (nameError !== null) return { ok: false, error: nameError }
      if (isPocketNameTaken(stateRef.current.pockets, name)) {
        return { ok: false, error: 'Ya existe un bolsillo con ese nombre.' }
      }
      const rateEA = input.rateEA ?? 0
      if (!Number.isFinite(rateEA) || rateEA < 0 || rateEA > 10) {
        return { ok: false, error: 'La tasa debe estar entre 0 % y 1.000 % E.A.' }
      }
      const accountRef =
        input.accountRef !== undefined ? normalizePocketAccountRef(input.accountRef) : undefined
      if (accountRef !== undefined && accountRef !== '') {
        const accountRefError = validatePocketAccountRef(accountRef)
        if (accountRefError !== null) return { ok: false, error: accountRefError }
      }
      const pocket: Pocket = {
        id: nextPocketId(stateRef.current.pockets),
        name,
        balance: 0,
        rateEA,
        ...(accountRef !== undefined && accountRef !== '' ? { accountRef } : {}),
        createdAtISO: todayISO,
      }
      commitState((prev) => ({
        ...prev,
        initialized: true,
        pockets: [...prev.pockets, pocket],
      }))
      return { ok: true, pocket }
    },
    [commitState, todayISO],
  )

  const updatePocket = useCallback(
    (
      pocketId: PocketId,
      input: { name?: string; rateEA?: number; accountRef?: string; qrFileName?: string },
    ): PocketActionResult => {
      const pocket = getPocket(stateRef.current, pocketId)
      if (!pocket) return { ok: false, error: 'El bolsillo no existe.' }

      const name = input.name?.trim()
      if (name !== undefined) {
        const nameError = validatePocketName(name)
        if (nameError !== null) return { ok: false, error: nameError }
        if (isPocketNameTaken(stateRef.current.pockets, name, pocketId)) {
          return { ok: false, error: 'Ya existe un bolsillo con ese nombre.' }
        }
      }

      if (input.rateEA !== undefined) {
        if (!Number.isFinite(input.rateEA) || input.rateEA < 0 || input.rateEA > 10) {
          return { ok: false, error: 'La tasa debe estar entre 0 % y 1.000 % E.A.' }
        }
        if (pocket.system && input.rateEA !== 0) {
          return { ok: false, error: 'La cuenta operativa no genera rendimiento.' }
        }
      }

      const nextAccountRef =
        input.accountRef !== undefined ? normalizePocketAccountRef(input.accountRef) : undefined
      if (nextAccountRef !== undefined && nextAccountRef !== '') {
        const accountRefError = validatePocketAccountRef(nextAccountRef)
        if (accountRefError !== null) return { ok: false, error: accountRefError }
      }
      const nextQrFileName = input.qrFileName?.trim()
      if (nextQrFileName !== undefined && nextQrFileName !== '') {
        const qrError = validatePocketQrFileName(nextQrFileName)
        if (qrError !== null) return { ok: false, error: qrError }
        if (isPocketQrFileNameTaken(stateRef.current.pockets, nextQrFileName, pocketId)) {
          return { ok: false, error: 'Ese QR ya está guardado en otro bolsillo.' }
        }
      }

      commitState((prev) => ({
        ...prev,
        initialized: true,
        pockets: prev.pockets.map((item) => {
          if (item.id !== pocketId) return item
          const next: Pocket = {
            ...item,
            ...(name !== undefined ? { name } : {}),
            ...(input.rateEA !== undefined ? { rateEA: input.rateEA } : {}),
          }
          if (nextAccountRef !== undefined) {
            if (nextAccountRef === '') delete next.accountRef
            else next.accountRef = nextAccountRef
          }
          if (nextQrFileName !== undefined) {
            if (nextQrFileName === '') delete next.qrFileName
            else next.qrFileName = nextQrFileName
          }
          return next
        }),
      }))
      return { ok: true }
    },
    [commitState],
  )

  const archivePocket = useCallback(
    (
      pocketId: PocketId,
      options?: { transferBalanceTo?: PocketId; reassignRulesTo?: PocketId },
    ): PocketActionResult => {
      const current = accruePastPocketYield(stateRef.current, todayISO)
      const pocket = getPocket(current, pocketId)
      if (!pocket) return { ok: false, error: 'El bolsillo no existe.' }
      if (pocket.system) {
        return { ok: false, error: 'La cuenta operativa no se puede archivar.' }
      }
      if (pocket.archived === true) {
        return { ok: false, error: 'El bolsillo ya está archivado.' }
      }
      if (
        current.goals?.some(
          (g) => g.vehicleRuleId && g.status === 'active' && g.pocketId === pocketId,
        )
      ) {
        return { ok: false, error: 'Archiva primero la meta de tu moto vinculada a este bolsillo.' }
      }
      const pendingTransfers = current.transfers.filter(
        (transfer) =>
          !transfer.completedAtISO && (transfer.from === pocketId || transfer.to === pocketId),
      )
      if (pendingTransfers.length > 0) {
        return {
          ok: false,
          error: 'Completa las transferencias programadas de este bolsillo antes de archivarlo.',
        }
      }

      let next = current
      if (pocket.balance !== 0) {
        const targetId = options?.transferBalanceTo
        if (targetId === undefined) {
          return { ok: false, error: 'Mueve el saldo a otro bolsillo antes de archivarlo.' }
        }
        if (targetId === pocketId) {
          return { ok: false, error: 'Elige otro bolsillo para recibir el saldo.' }
        }
        const targetPocket = getPocket(current, targetId)
        if (!targetPocket || targetPocket.archived === true) {
          return { ok: false, error: 'El bolsillo de destino no está disponible.' }
        }
        const amount = Math.abs(pocket.balance)
        const from = pocket.balance > 0 ? pocketId : targetId
        const to = pocket.balance > 0 ? targetId : pocketId
        const transfer = movePocketBalanceExact(
          next,
          { from, to, amount },
          generateEntityId('tr'),
          todayISO,
        )
        if (transfer.ok === false) return { ok: false, error: transfer.error }
        next = transfer.state
      }

      const activeRules = next.rules.filter((rule) => rule.active && rule.pocketId === pocketId)
      if (activeRules.length > 0) {
        const targetId = options?.reassignRulesTo
        if (targetId === undefined) {
          return {
            ok: false,
            error: 'Reasigna las reglas activas a otro bolsillo antes de archivarlo.',
          }
        }
        const rulesTarget = getPocket(next, targetId)
        if (!rulesTarget || rulesTarget.archived === true) {
          return { ok: false, error: 'El bolsillo de destino de las reglas no está disponible.' }
        }
        next = {
          ...next,
          rules: next.rules.map((rule) =>
            rule.active && rule.pocketId === pocketId ? { ...rule, pocketId: targetId } : rule,
          ),
        }
      }

      commitAccruedAction({
        ...next,
        initialized: true,
        pockets: next.pockets.map((item) =>
          item.id === pocketId ? { ...item, archived: true } : item,
        ),
      })
      return { ok: true }
    },
    [commitAccruedAction, todayISO],
  )

  const restorePocket = useCallback(
    (pocketId: PocketId): PocketActionResult => {
      const pocket = getPocket(stateRef.current, pocketId)
      if (!pocket) return { ok: false, error: 'El bolsillo no existe.' }
      commitState((prev) => ({
        ...prev,
        pockets: prev.pockets.map((item) =>
          item.id === pocketId ? { ...item, archived: false } : item,
        ),
      }))
      return { ok: true }
    },
    [commitState],
  )

  const savePayroll = useCallback(
    (patch: Partial<PayrollProfile>): PayrollProfile | null => {
      let saved: PayrollProfile | null = null
      commitState((prev) => {
        const base: PayrollProfile = prev.payroll ?? {
          version: 1,
          enabled: true,
          salaryMode: 'manual',
          salaryRuleIds: [],
          salaryInputMode: 'gross',
          salaryHistory: [],
          employmentStartISO: todayISO,
          employmentStartSource: 'manual',
          variableMonthlyPay: 0,
          transportAllowanceMode: 'auto',
          vacationTakenByYear: {},
          vacationCarryoverDays: 0,
          parametersOverrides: {},
          cesantiasAcknowledged: {},
          dismissedPeriodKeys: [],
          schedule: {
            prima: true,
            intereses: true,
            cesantiasReminder: true,
            pocketId: OPERATING_POCKET_ID,
          },
          scheduled: [],
          createdAtISO: todayISO,
          updatedAtISO: todayISO,
        }
        const merged = normalizePayrollProfile(
          { ...base, ...patch, updatedAtISO: todayISO },
          todayISO,
        )
        if (!merged) return prev
        saved = merged
        return { ...prev, initialized: true, payroll: merged }
      })
      return saved
    },
    [commitState, todayISO],
  )

  /**
   * Replaces the dated salary history against the latest profile. The manual
   * salary mirror follows the stretch in force today so legacy readers (chat
   * fallback, older backups) keep seeing the current salary.
   */
  const saveSalaryHistory = useCallback(
    (entries: ReadonlyArray<PayrollSalaryChange>): void => {
      commitState((prev) => {
        if (!prev.payroll) return prev
        const clean = sanitizeSalaryChanges([...entries])
        const current = salaryChangeAt(clean, todayISO) ?? clean[0]
        const merged = normalizePayrollProfile(
          {
            ...prev.payroll,
            salaryHistory: clean.length > 0 ? clean : [],
            manualMonthlySalary: current?.monthlyAmount ?? prev.payroll.manualMonthlySalary,
            updatedAtISO: todayISO,
          },
          todayISO,
        )
        if (!merged) return prev
        return { ...prev, payroll: merged }
      })
    },
    [commitState, todayISO],
  )

  const patchPayrollSchedule = useCallback(
    (patch: Partial<PayrollProfile['schedule']>) => {
      commitState((prev) => {
        if (!prev.payroll) return prev
        return {
          ...prev,
          payroll: {
            ...prev.payroll,
            schedule: { ...prev.payroll.schedule, ...patch },
            updatedAtISO: todayISO,
          },
        }
      })
    },
    [commitState, todayISO],
  )

  const syncPayrollSchedule = useCallback((): PayrollSyncResult => {
    const result: PayrollSyncResult = {
      created: 0,
      updated: 0,
      removed: 0,
      skippedPast: 0,
      skippedPaid: 0,
      skippedDeleted: 0,
      skippedPartial: 0,
    }
    commitState((prev) => {
      const profile = prev.payroll
      if (!profile) return prev
      const pocketAvailable = prev.pockets.some(
        (pocket) => pocket.id === profile.schedule.pocketId && pocket.archived !== true,
      )
      const safeProfile: PayrollProfile = pocketAvailable
        ? profile
        : {
            ...profile,
            schedule: { ...profile.schedule, pocketId: OPERATING_POCKET_ID },
          }
      const { inputs } = buildPayrollInputs({
        profile: safeProfile,
        rules: prev.rules,
        todayISO,
      })
      const plan = buildPayrollSchedulePlan({
        profile: safeProfile,
        rules: prev.rules,
        paidOccurrenceKeys: prev.paidOccurrenceKeys,
        paidOccurrencePartials: prev.paidOccurrencePartials,
        todayISO,
        inputs,
      })
      const existingIds = new Set(prev.rules.map((rule) => rule.id))
      let rules = [...prev.rules]
      for (const rule of plan.upserts) {
        if (existingIds.has(rule.id)) {
          rules = rules.map((item) => (item.id === rule.id ? rule : item))
          result.updated += 1
        } else {
          rules.push(rule)
          existingIds.add(rule.id)
          result.created += 1
        }
      }
      let next: FinancialState = { ...prev, rules }
      for (const ruleId of plan.deleteRuleIds) {
        if (next.rules.some((rule) => rule.id === ruleId)) result.removed += 1
        next = deleteRuleFromState(next, ruleId)
      }
      result.skippedPast = plan.skippedPast
      result.skippedPaid = plan.skippedPaid
      result.skippedDeleted = plan.skippedDeleted
      result.skippedPartial = plan.skippedPartial
      return {
        ...next,
        initialized: true,
        payroll: {
          ...safeProfile,
          scheduled: plan.scheduled,
          dismissedPeriodKeys: plan.dismissedPeriodKeys,
          updatedAtISO: todayISO,
        },
      }
    })
    return result
  }, [commitState, todayISO])

  const clearPayroll = useCallback(() => {
    commitState((prev) => {
      const profile = prev.payroll
      if (!profile) return prev
      let next = prev
      for (const entry of profile.scheduled) {
        const rule = next.rules.find((item) => item.id === entry.ruleId)
        if (!rule || !isPayrollRule(rule)) continue
        if (prev.paidOccurrenceKeys[`${rule.id}:${rule.startDateISO}`] === true) continue
        if ((prev.paidOccurrencePartials?.[`${rule.id}:${rule.startDateISO}`]?.length ?? 0) > 0) {
          continue
        }
        next = deleteRuleFromState(next, rule.id)
      }
      const { payroll: _payroll, ...rest } = next
      return { ...rest, initialized: true }
    })
  }, [commitState])

  const setPayrollCesantiaAcknowledged = useCallback(
    (periodKey: string, acknowledged: boolean) => {
      commitState((prev) => {
        if (!prev.payroll) return prev
        const map = { ...prev.payroll.cesantiasAcknowledged }
        if (acknowledged) map[periodKey] = todayISO
        else delete map[periodKey]
        return {
          ...prev,
          payroll: {
            ...prev.payroll,
            cesantiasAcknowledged: map,
            updatedAtISO: todayISO,
          },
        }
      })
    },
    [commitState, todayISO],
  )

  const setPayrollVacationTaken = useCallback(
    (year: number, days: number) => {
      commitState((prev) => {
        if (!prev.payroll) return prev
        const key = String(year)
        const map = {
          ...prev.payroll.vacationTakenByYear,
          [key]: Math.max(0, Math.round(days)),
        }
        return {
          ...prev,
          payroll: {
            ...prev.payroll,
            vacationTakenByYear: map,
            updatedAtISO: todayISO,
          },
        }
      })
    },
    [commitState, todayISO],
  )

  const upsertEmployee = useCallback(
    (
      input: UpsertEmployeeInput,
    ): { ok: true; employee: Employee } | { ok: false; error: string } => {
      const name = input.name.trim()
      if (!name) return { ok: false, error: 'Escribe el nombre de la persona.' }
      if (!Number.isFinite(input.monthlySalary) || input.monthlySalary <= 0) {
        return { ok: false, error: 'Ingresa un salario u honorario mayor a $0.' }
      }
      const pocket = getPocket(stateRef.current, input.pocketId)
      if (!pocket || pocket.archived === true) {
        return { ok: false, error: 'La cuenta de pago seleccionada no está disponible.' }
      }
      let savedEmployee: Employee | undefined
      commitState((prev) => {
        const payroll = prev.businessPayroll ?? {
          ...EMPTY_BUSINESS_PAYROLL_STATE,
          settings: { ...EMPTY_BUSINESS_PAYROLL_STATE.settings },
        }
        const existing = input.id
          ? payroll.employees.find((item) => item.id === input.id)
          : undefined
        const employee: Employee = {
          ...input,
          id: existing?.id ?? generateEntityId('emp'),
          name,
          monthlySalary: Math.round(input.monthlySalary),
          ...(input.role?.trim() ? { role: input.role.trim() } : { role: undefined }),
          active: existing ? existing.active : true,
          ...(existing?.archivedAtISO ? { archivedAtISO: existing.archivedAtISO } : {}),
          createdAtISO: existing?.createdAtISO ?? todayISO,
          updatedAtISO: todayISO,
        }
        savedEmployee = employee
        const employees = existing
          ? payroll.employees.map((item) => (item.id === employee.id ? employee : item))
          : [...payroll.employees, employee]
        return {
          ...prev,
          businessPayroll: { ...payroll, employees },
        }
      })
      return { ok: true, employee: savedEmployee! }
    },
    [commitState, todayISO],
  )

  const archiveEmployee = useCallback(
    (employeeId: string) => {
      commitState((prev) => {
        if (!prev.businessPayroll) return prev
        return {
          ...prev,
          businessPayroll: {
            ...prev.businessPayroll,
            employees: prev.businessPayroll.employees.map((emp) =>
              emp.id === employeeId
                ? { ...emp, active: false, archivedAtISO: todayISO, updatedAtISO: todayISO }
                : emp,
            ),
          },
        }
      })
    },
    [commitState, todayISO],
  )

  const restoreEmployee = useCallback(
    (employeeId: string) => {
      commitState((prev) => {
        if (!prev.businessPayroll) return prev
        return {
          ...prev,
          businessPayroll: {
            ...prev.businessPayroll,
            employees: prev.businessPayroll.employees.map((emp) =>
              emp.id === employeeId
                ? { ...emp, active: true, archivedAtISO: undefined, updatedAtISO: todayISO }
                : emp,
            ),
          },
        }
      })
    },
    [commitState, todayISO],
  )

  const addPayrollNovelty = useCallback(
    (input: AddPayrollNoveltyInput): BusinessPayrollActionResult => {
      if (!Number.isFinite(input.amount) || input.amount <= 0) {
        return { ok: false, error: 'Ingresa un monto mayor a $0.' }
      }
      if (!input.periodKey.trim()) {
        return { ok: false, error: 'Falta el periodo de nómina.' }
      }
      const employee = stateRef.current.businessPayroll?.employees.find(
        (item) => item.id === input.employeeId && item.active,
      )
      if (!employee) {
        return { ok: false, error: 'No se encontró una persona activa para esta novedad.' }
      }
      if (!canMutatePeriodNovelties(stateRef.current, input.employeeId, input.periodKey)) {
        return {
          ok: false,
          error: 'Deshaz el pago de este periodo antes de agregar novedades.',
        }
      }
      commitState((prev) => {
        const payroll = prev.businessPayroll ?? {
          ...EMPTY_BUSINESS_PAYROLL_STATE,
          settings: { ...EMPTY_BUSINESS_PAYROLL_STATE.settings },
        }
        const novelty: PayrollNovelty = {
          ...input,
          id: generateEntityId('nov'),
          amount: Math.round(input.amount),
          ...(input.note?.trim() ? { note: input.note.trim() } : { note: undefined }),
          createdAtISO: todayISO,
        }
        return {
          ...prev,
          businessPayroll: { ...payroll, novelties: [...payroll.novelties, novelty] },
        }
      })
      return { ok: true }
    },
    [commitState, todayISO],
  )

  const removePayrollNovelty = useCallback(
    (noveltyId: string): BusinessPayrollActionResult => {
      const target = stateRef.current.businessPayroll?.novelties.find((n) => n.id === noveltyId)
      if (!target) return { ok: false, error: 'No se encontró la novedad.' }
      if (!canMutatePeriodNovelties(stateRef.current, target.employeeId, target.periodKey)) {
        return {
          ok: false,
          error: 'Deshaz el pago de este periodo antes de eliminar novedades.',
        }
      }
      commitState((prev) => {
        if (!prev.businessPayroll) return prev
        return {
          ...prev,
          businessPayroll: {
            ...prev.businessPayroll,
            novelties: prev.businessPayroll.novelties.filter((n) => n.id !== noveltyId),
          },
        }
      })
      return { ok: true }
    },
    [commitState],
  )

  const payEmployeePayroll = useCallback(
    (input: {
      employeeId: string
      period: PayrollPeriodDescriptor
      pocketId?: PocketId
      actualDateISO?: string
    }): BusinessPayrollActionResult => {
      const current = accruePastPocketYield(stateRef.current, todayISO)
      const result = payEmployeePayrollInState(current, {
        employeeId: input.employeeId,
        period: input.period,
        pocketId: input.pocketId,
        actualDateISO: input.actualDateISO ?? todayISO,
        idGenerator: generateEntityId,
      })
      if (!result.ok) return result
      commitAccruedAction(result.state)
      return { ok: true, payment: result.payment }
    },
    [commitAccruedAction, todayISO],
  )

  const payPendingPayrollBatch = useCallback(
    (input: {
      period: PayrollPeriodDescriptor
      actualDateISO?: string
    }): BusinessPayrollActionResult => {
      const current = accruePastPocketYield(stateRef.current, todayISO)
      const result = payPendingPayrollBatchInState(current, {
        period: input.period,
        actualDateISO: input.actualDateISO ?? todayISO,
        idGenerator: generateEntityId,
      })
      if (!result.ok) return result
      commitAccruedAction(result.state)
      return { ok: true, paidCount: result.paidCount }
    },
    [commitAccruedAction, todayISO],
  )

  const reverseEmployeePayroll = useCallback(
    (paymentId: string): BusinessPayrollActionResult => {
      const current = accruePastPocketYield(stateRef.current, todayISO)
      const result = reverseEmployeePayrollInState(current, paymentId, todayISO, generateEntityId)
      if (!result.ok) return result
      commitAccruedAction(result.state)
      return { ok: true, payment: result.payment }
    },
    [commitAccruedAction, todayISO],
  )

  const updateBusinessPayrollSettings = useCallback(
    (patch: Partial<BusinessPayrollSettings>) => {
      commitState((prev) => {
        const payroll = prev.businessPayroll ?? {
          ...EMPTY_BUSINESS_PAYROLL_STATE,
          settings: { ...EMPTY_BUSINESS_PAYROLL_STATE.settings },
        }
        return {
          ...prev,
          businessPayroll: {
            ...payroll,
            settings: { ...payroll.settings, ...patch },
          },
        }
      })
    },
    [commitState],
  )
  const confirmPocketTransfer = useCallback(
    (transferId: string): { ok: boolean; error?: string } => {
      const current = accruePastPocketYield(stateRef.current, todayISO)
      const result = confirmPocketTransferInState(current, transferId, todayISO)
      if (!result.ok) return { ok: false, error: result.error }
      commitAccruedAction(result.state)
      return { ok: true }
    },
    [commitAccruedAction, todayISO],
  )

  const horizonDays = preferences.defaultHorizonDays
  const yearHorizonDays = resolveYearHorizonDays(todayISO)
  const projectionHorizonDays = resolveProjectionHorizonDays(preferences, todayISO)

  const projection = useMemo<ProjectionResult>(
    () =>
      computeProjections
        ? projectCashFlow(state, {
            startDateISO: todayISO,
            horizonDays: projectionHorizonDays,
          })
        : EMPTY_PROJECTION,
    [computeProjections, state, todayISO, projectionHorizonDays],
  )

  const yearProjectionCacheRef = useRef<{
    state: FinancialState
    todayISO: string
    yearHorizonDays: number
    value: ProjectionResult
  } | null>(null)
  const resolveFullYearProjection = (): ProjectionResult => {
    if (!computeProjections || horizonDays === 365) return projection
    const cache = yearProjectionCacheRef.current
    if (
      cache?.state === state &&
      cache.todayISO === todayISO &&
      cache.yearHorizonDays === yearHorizonDays
    ) {
      return cache.value
    }
    const value = projectCashFlow(state, {
      startDateISO: todayISO,
      horizonDays: yearHorizonDays,
    })
    yearProjectionCacheRef.current = { state, todayISO, yearHorizonDays, value }
    return value
  }
  // The 365-day projection is lazy: its facade only runs projectCashFlow the
  // first time a field is read (LineaTemporal, assistant, legacy consumers),
  // instead of on every commit for the whole session.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resolveFullYearProjection intentionally captures this render's inputs
  const fullYearProjection = useMemo<ProjectionResult>(() => {
    if (!computeProjections || horizonDays === 365) return projection
    const lazy = {} as ProjectionResult
    const fields = [
      'error',
      'points',
      'timelineEvents',
      'floorBreaches',
      'lowestPoint',
      'projectedEndTotal',
      'projectedTotalInterestEarned',
      'debtOutcomes',
    ] as const
    for (const field of fields) {
      Object.defineProperty(lazy, field, {
        enumerable: true,
        get: () => resolveFullYearProjection()[field],
      })
    }
    return lazy
  }, [computeProjections, horizonDays, projection, state, todayISO, yearHorizonDays])

  const simulatedProjection = useMemo<ProjectionResult | null>(
    () =>
      computeProjections && simulation.enabled
        ? projectCashFlow(state, {
            startDateISO: todayISO,
            horizonDays: projectionHorizonDays,
            simulation,
          })
        : null,
    [computeProjections, simulation.enabled, state, todayISO, projectionHorizonDays, simulation],
  )

  // Actions never depend on the committed state object, so their identity stays
  // stable across commits and action-only consumers do not re-render.
  const actions = useMemo<FinancialStoreActions>(
    () => ({
      ...settlements,
      currentFinancialState: () => stateRef.current,
      setSimulation,
      replaceSimulation,
      resetSimulation,
      saveScenario,
      deleteScenario,
      setActiveScenarioName,

      setThemeMode,
      setProfileName,
      setHorizonDays,
      setQuickAddOverlayEnabled,
      setExperienceMode,
      setPayCycleDays,
      setBudgets,
      setReminderSettings,
      setLiveActivitiesEnabled,
      dismissOnboarding,
      dismissClosing,
      completeOnboarding,
      exportBackup,
      importBackup,
      resetFinancialData,
      reloadFromStorage,

      reconcileBalanceToday,
      setLiquidityFloor,

      editRecording,
      removeRecording,
      offerRecordingUndo,
      setPaidExpenseCategory,
      toggleOccurrencePaid,
      registerPaidRule,
      registerOccurrencePartialPayment,
      reverseLastOccurrencePartialPayment,
      setOccurrenceException,
      removeOccurrenceException,

      upsertDebt,
      syncDebtStatement,
      deleteDebt,
      recordExtraDebtPayment,
      payDebtInstallment,
      undoDebtInstallment,
      correctDebtSplit,
      recordCardPurchase,
      reverseCardPurchase,
      setDebtStatementOverride,

      upsertReceivable,
      deleteReceivable,
      markReceivableCollected,
      resolveBank,
      undoBank,
      recordCollectionSplit,
      recordReceivableCollection,
      reverseReceivableCollection,

      upsertRule,
      deleteRule,
      upsertVehicle,
      setVehicleDocument,
      archiveVehicle,
      createGoal,
      configureVehicleGoals,
      contributeToVehicleGoals,
      updateGoal,
      archiveGoal,
      contributeToGoal,
      applyIncomeAllocation,
      transferBetweenPockets,
      confirmPocketTransfer,
      createPocket,
      updatePocket,
      archivePocket,
      restorePocket,
      savePayroll,
      saveSalaryHistory,
      patchPayrollSchedule,
      syncPayrollSchedule,
      clearPayroll,
      setPayrollCesantiaAcknowledged,
      setPayrollVacationTaken,
      upsertEmployee,
      archiveEmployee,
      restoreEmployee,
      addPayrollNovelty,
      removePayrollNovelty,
      payEmployeePayroll,
      payPendingPayrollBatch,
      reverseEmployeePayroll,
      updateBusinessPayrollSettings,
    }),
    [
      settlements,
      setSimulation,
      replaceSimulation,
      resetSimulation,
      saveScenario,
      deleteScenario,
      setActiveScenarioName,
      setThemeMode,
      setProfileName,
      setHorizonDays,
      setQuickAddOverlayEnabled,
      setExperienceMode,
      setPayCycleDays,
      setBudgets,
      setReminderSettings,
      setLiveActivitiesEnabled,
      dismissOnboarding,
      dismissClosing,
      completeOnboarding,
      exportBackup,
      importBackup,
      resetFinancialData,
      reloadFromStorage,
      reconcileBalanceToday,
      setLiquidityFloor,
      editRecording,
      removeRecording,
      offerRecordingUndo,
      setPaidExpenseCategory,
      toggleOccurrencePaid,
      registerPaidRule,
      registerOccurrencePartialPayment,
      reverseLastOccurrencePartialPayment,
      setOccurrenceException,
      removeOccurrenceException,
      upsertDebt,
      syncDebtStatement,
      deleteDebt,
      recordExtraDebtPayment,
      payDebtInstallment,
      undoDebtInstallment,
      correctDebtSplit,
      recordCardPurchase,
      reverseCardPurchase,
      setDebtStatementOverride,
      upsertReceivable,
      deleteReceivable,
      markReceivableCollected,
      resolveBank,
      undoBank,
      recordCollectionSplit,
      recordReceivableCollection,
      reverseReceivableCollection,
      upsertRule,
      deleteRule,
      upsertVehicle,
      setVehicleDocument,
      archiveVehicle,
      createGoal,
      configureVehicleGoals,
      contributeToVehicleGoals,
      updateGoal,
      archiveGoal,
      contributeToGoal,
      applyIncomeAllocation,
      transferBetweenPockets,
      confirmPocketTransfer,
      createPocket,
      updatePocket,
      archivePocket,
      restorePocket,
      savePayroll,
      saveSalaryHistory,
      patchPayrollSchedule,
      syncPayrollSchedule,
      clearPayroll,
      setPayrollCesantiaAcknowledged,
      setPayrollVacationTaken,
      upsertEmployee,
      archiveEmployee,
      restoreEmployee,
      addPayrollNovelty,
      removePayrollNovelty,
      payEmployeePayroll,
      payPendingPayrollBatch,
      reverseEmployeePayroll,
      updateBusinessPayrollSettings,
    ],
  )

  const futureStateDateISO = useMemo(() => futureFinancialDate(state, todayISO), [state, todayISO])
  const projectionError = useMemo(() => {
    if (projection.error !== undefined) return projection.error
    if (horizonDays === 365) return undefined
    const cache = yearProjectionCacheRef.current
    if (
      cache?.state === state &&
      cache.todayISO === todayISO &&
      cache.yearHorizonDays === yearHorizonDays
    ) {
      return cache.value.error
    }
    return undefined
  }, [horizonDays, projection, state, todayISO, yearHorizonDays])
  const flags = useMemo<FinancialStoreFlags>(
    () => ({
      recordingNotice: notice,
      numericError,
      projectionError,
      hasRecoveryDocument,
      get recoveryRawJson() {
        return readRecoveryRawJson()
      },
      futureStateDateISO,
    }),
    [
      notice,
      numericError,
      projectionError,
      hasRecoveryDocument,
      futureStateDateISO,
      readRecoveryRawJson,
    ],
  )
  const anchorDateISO = state.anchorDateISO
  const stateLedger = state.ledger
  const ledger = useMemo(() => stateLedger ?? EMPTY_LEDGER, [stateLedger])

  // Compatibility value for the existing useFinancialStore() consumers.
  // New code should consume the granular contexts directly.
  // biome-ignore lint/correctness/useExhaustiveDependencies: hasRecoveryDocument is the identity trigger for the recoveryRawJson getter
  const value = useMemo<FinancialStoreContextValue>(
    () => ({
      state,
      stateRevision,
      preferences,
      profileName,
      todayISO,
      horizonDays,
      projectionHorizonDays,
      projection,
      fullYearProjection,
      simulation,
      savedScenarios,
      activeScenarioName,
      simulatedProjection,
      get recoveryRawJson() {
        return readRecoveryRawJson()
      },
      futureStateDateISO,
      numericError,
      projectionError,
      ...actions,
    }),
    [
      state,
      stateRevision,
      preferences,
      profileName,
      todayISO,
      horizonDays,
      projectionHorizonDays,
      projection,
      fullYearProjection,
      simulation,
      savedScenarios,
      activeScenarioName,
      simulatedProjection,
      hasRecoveryDocument,
      futureStateDateISO,
      numericError,
      projectionError,
      actions,
      readRecoveryRawJson,
    ],
  )

  return (
    <FinancialActionsContext.Provider value={actions}>
      <FinancialStateContext.Provider value={state}>
        <StateRevisionContext.Provider value={stateRevision}>
          <TodayISOContext.Provider value={todayISO}>
            <PreferencesContext.Provider value={preferences}>
              <ProfileNameContext.Provider value={profileName}>
                <HorizonDaysContext.Provider value={horizonDays}>
                  <ProjectionHorizonDaysContext.Provider value={projectionHorizonDays}>
                    <ProjectionContext.Provider value={projection}>
                      <YearProjectionContext.Provider value={fullYearProjection}>
                        <SimulationContext.Provider value={simulation}>
                          <SavedScenariosContext.Provider value={savedScenarios}>
                            <ActiveScenarioNameContext.Provider value={activeScenarioName}>
                              <SimulatedProjectionContext.Provider value={simulatedProjection}>
                                <FlagsContext.Provider value={flags}>
                                  <AnchorDateISOContext.Provider value={anchorDateISO}>
                                    <LedgerContext.Provider value={ledger}>
                                      <FinancialStoreContext.Provider value={value}>
                                        {children}
                                      </FinancialStoreContext.Provider>
                                    </LedgerContext.Provider>
                                  </AnchorDateISOContext.Provider>
                                </FlagsContext.Provider>
                              </SimulatedProjectionContext.Provider>
                            </ActiveScenarioNameContext.Provider>
                          </SavedScenariosContext.Provider>
                        </SimulationContext.Provider>
                      </YearProjectionContext.Provider>
                    </ProjectionContext.Provider>
                  </ProjectionHorizonDaysContext.Provider>
                </HorizonDaysContext.Provider>
              </ProfileNameContext.Provider>
            </PreferencesContext.Provider>
          </TodayISOContext.Provider>
        </StateRevisionContext.Provider>
      </FinancialStateContext.Provider>
    </FinancialActionsContext.Provider>
  )
}

export function useFinancialStore(): FinancialStoreContextValue {
  const ctx = useContext(FinancialStoreContext)
  if (ctx === null) {
    throw new Error('useFinancialStore debe utilizarse dentro de un FinancialStoreProvider.')
  }
  return ctx
}

export { DEFAULT_SIMULATION }
