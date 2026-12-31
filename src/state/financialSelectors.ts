import { createContext, useContext } from 'react'
import type { PayrollPeriodDescriptor } from '../domain/businessPayroll/periods'
import type {
  BusinessPayrollSettings,
  Employee,
  PayrollNovelty,
  PayrollRunPayment,
} from '../domain/businessPayroll/types'
import type { CardPurchaseInput } from '../domain/cardPurchase'
import { buildClosingSummary, type ClosingSummary } from '../domain/closing'
import type { CollectionSplitInput, CollectionSplitResult } from '../domain/collectionSplit'
import { buildCommitments, type Commitment } from '../domain/commitments'
import { daysInTwelveMonthHorizon } from '../domain/format'
import { buildGoalProgress, type GoalProgress } from '../domain/goals'
import type { BankReceipt, BankRequest, BankResult } from '../domain/inbox/bankResolution'
import type { IncomeAllocationApplied, IncomeAllocationInput } from '../domain/incomeAllocation'
import type { OccurrencePartialPaymentInput } from '../domain/occurrencePayment'
import { type ResolvedPayCycle, resolvePayCycle } from '../domain/payCycle'
import type { RecordingEdit } from '../domain/recordedEdit'
import { buildReminderPlan, type Reminder } from '../domain/reminders'
import {
  computeSafeToSpend,
  pocketAvailability,
  type SafeToSpendResult,
} from '../domain/safeToSpend'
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
  LedgerEntry,
  MovementKind,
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
  TimelineEvent,
  Vehicle,
  VehicleDocumentFile,
  VehicleDocumentKind,
} from '../domain/types'
import type { VehiclePaymentChoice } from '../domain/vehicleGoalActions'
import { activeVehicle, buildVehicleSummary, type VehicleSummary } from '../domain/vehicles'
import type { ChatSettlementActions } from './chatSettlement'

export const EMPTY_LEDGER: readonly LedgerEntry[] = []

export type UpsertRuleInput = Omit<MovementRule, 'id' | 'active'> & { id?: string }
export type UpsertVehicleInput = Omit<Vehicle, 'id' | 'createdAtISO' | 'archived'> & {
  id?: string
}
export type UpsertDebtInput = Omit<Debt, 'id' | 'extraPayments' | 'active'> & {
  id?: string
  extraPayments?: ExtraPaymentRecord[]
}
export type UpsertReceivableInput = Omit<Receivable, 'id' | 'includedInProjection'> & {
  id?: string
  affectBalance?: boolean
}

export interface TransferInput {
  from: PocketId
  to: PocketId
  amount: number
  dateISO?: string
  note?: string
}

export type PocketActionResult = { ok: true } | { ok: false; error: string }
export type CreatePocketResult = { ok: true; pocket: Pocket } | { ok: false; error: string }

export interface CreateGoalInput {
  title: string
  targetAmount: number
  targetDateISO?: string
  /** Reuses an existing pocket instead of creating "Meta: <title>". */
  pocketId?: PocketId
}

export type GoalActionResult = { ok: true; goal: Goal } | { ok: false; error: string }
export type VehicleActionResult = { ok: true; vehicle: Vehicle } | { ok: false; error: string }

export type UpsertEmployeeInput = Omit<
  Employee,
  'id' | 'active' | 'createdAtISO' | 'updatedAtISO' | 'archivedAtISO'
> & {
  id?: string
}

export type AddPayrollNoveltyInput = Omit<PayrollNovelty, 'id' | 'createdAtISO'>

export type BusinessPayrollActionResult =
  | { ok: true; payment?: PayrollRunPayment; paidCount?: number }
  | { ok: false; error: string }

export interface OnboardingFixedItem {
  title: string
  amount: number
  category: string
  dayOfMonth: number
  kind?: MovementKind
}

export interface OnboardingDebtInput {
  name: string
  balance: number
  monthlyPayment: number
  annualRateEA?: number
  paymentDay?: number
}

export interface CompleteOnboardingInput {
  payCycleDays?: number[]
  openingBalance?: number
  salary?: { amount: number; days: number[] }
  fixed?: ReadonlyArray<OnboardingFixedItem>
  debts?: ReadonlyArray<OnboardingDebtInput>
  goal?: { title: string; targetAmount: number; targetDateISO?: string }
}

export interface PayrollSyncResult {
  created: number
  updated: number
  removed: number
  skippedPast: number
  skippedPaid: number
  skippedDeleted: number
  skippedPartial: number
}

/** Every mutation exposed by the financial store. Identity is stable per commit. */
export interface FinancialStoreActions extends ChatSettlementActions {
  /** Reads the committed version synchronously, including earlier writes in a batch. */
  currentFinancialState: () => FinancialState
  resolveBank: (request: BankRequest) => BankResult
  undoBank: (receipt: BankReceipt) => PocketActionResult
  setSimulation: (
    patch: Partial<SimulationPatch> | ((prev: SimulationPatch) => SimulationPatch),
  ) => void
  /** Replaces the active hypothesis instead of merging optional fields. */
  replaceSimulation: (patch: SimulationPatch) => void
  resetSimulation: () => void
  saveScenario: (name: string, patch: SimulationPatch) => SavedScenario
  deleteScenario: (id: string) => void
  setActiveScenarioName: (name: string | null) => void

  setThemeMode: (mode: ThemeMode) => void
  setProfileName: (name: string) => void
  setHorizonDays: (days: 90 | 365) => void
  setQuickAddOverlayEnabled: (enabled: boolean) => void
  setExperienceMode: (mode: ExperienceMode) => void
  setPayCycleDays: (days: number[]) => void
  setBudgets: (budgets: Budget[]) => void
  setReminderSettings: (settings: { enabled?: boolean; hideAmounts?: boolean }) => void
  setLiveActivitiesEnabled: (enabled: boolean) => void
  dismissOnboarding: () => void
  dismissClosing: (periodKey: string) => void
  /** Creates the salary, fixed payments, debts and goal in one commit. */
  completeOnboarding: (
    input: CompleteOnboardingInput,
  ) => { ok: true } | { ok: false; error: string }
  exportBackup: () => string
  importBackup: (rawJson: string) =>
    | {
        ok: true
        state: FinancialState
        profileName?: string
        recurrence?: import('../domain/recurrence/types').RecurrenceDocument
        transferMemory?: import('../domain/types').BackupTransferMemoryRow[]
      }
    | { ok: false; error: string }
  resetFinancialData: () => void
  /** Re-reads MMKV after another process (the quick-add overlay) wrote to it. */
  reloadFromStorage: () => void

  reconcileBalanceToday: (input: ReconcileBalanceInput) => void
  setLiquidityFloor: (floor: number) => void
  setPaidExpenseCategory: (occurrenceKey: string, category: string) => void
  editRecording: (key: string, edit: RecordingEdit) => PocketActionResult
  removeRecording: (key: string, offerRestore?: boolean) => PocketActionResult
  offerRecordingUndo: (key: string) => void

  toggleOccurrencePaid: (
    occurrenceKey: string,
    paid?: boolean,
    affectBalance?: boolean,
    effectiveDateISO?: string,
    choice?: VehiclePaymentChoice,
    category?: string,
    paymentPocketId?: string,
    offerRestore?: boolean,
  ) => PocketActionResult
  /** Creates a rule and settles its first occurrence in one financial write. */
  registerPaidRule: (
    input: Omit<MovementRule, 'id' | 'active'>,
    affectBalance: boolean,
  ) => { ok: true; rule: MovementRule; occurrenceKey: string } | { ok: false; error: string }
  /** Records one installment against an occurrence; completes it when the programmed total is reached. */
  registerOccurrencePartialPayment: (
    occurrenceKey: string,
    input: OccurrencePartialPaymentInput,
    choice?: VehiclePaymentChoice,
  ) => { ok: boolean; error?: string }
  /** Reverses only the most recent installment of an occurrence. */
  reverseLastOccurrencePartialPayment: (occurrenceKey: string) => { ok: boolean; error?: string }
  setOccurrenceException: (
    exception: OccurrenceException,
  ) => { ok: true } | { ok: false; error: string }
  removeOccurrenceException: (key: string) => { ok: true } | { ok: false; error: string }

  upsertDebt: (input: UpsertDebtInput) => Debt
  /** Reconciles a loan to a statement without recording a payment or moving cash. */
  syncDebtStatement: (
    debtId: string,
    input: { balance: number; nextPaymentDateISO: string; expectedDebt: Debt },
  ) => { ok: true } | { ok: false; error: string }
  deleteDebt: (debtId: string) => void
  recordExtraDebtPayment: (
    debtId: string,
    amount: number,
    options?: { dateISO?: string; deductFromOperating?: boolean },
  ) => ExtraPaymentRecord | null
  payDebtInstallment: (
    debtId: string,
    expectedDueDateISO?: string,
    deductFromOperating?: boolean,
    customAmount?: number,
    exactBankPayment?: boolean,
  ) => { ok: boolean; error?: string; paymentId?: string }
  undoDebtInstallment: (debtId: string, paymentId?: string) => { ok: boolean; error?: string }
  correctDebtSplit: (input: import('../domain/debtSplitCorrection').DebtSplitUpdate) => {
    ok: boolean
    error?: string
  }
  recordCardPurchase: (
    input: CardPurchaseInput,
  ) => { ok: true; plan: CardInstallmentPlan } | { ok: false; error: string }
  reverseCardPurchase: (debtId: string, planId: string) => { ok: boolean; error?: string }
  setDebtStatementOverride: (
    debtId: string,
    override: DebtStatementOverride | undefined,
  ) => { ok: boolean; error?: string }

  upsertReceivable: (input: UpsertReceivableInput) => Receivable
  deleteReceivable: (receivableId: string, options?: { reverseDisbursement?: boolean }) => void
  markReceivableCollected: (
    receivableId: string,
    collected?: boolean,
    addToOperating?: boolean,
  ) => void
  recordCollectionSplit: (input: CollectionSplitInput) => CollectionSplitResult
  recordReceivableCollection: (input: {
    receivableId: string
    amount: number
    pocketId?: PocketId
    dateISO?: string
    affectsCash?: boolean
  }) =>
    | {
        ok: true
        collectionId: string
        pocketId: PocketId
        appliedAmount: number
        remainingAfter: number
        settled: boolean
      }
    | { ok: false; error: string }
  reverseReceivableCollection: (
    receivableId: string,
    collectionId: string,
  ) => { ok: boolean; error?: string }

  upsertRule: (input: UpsertRuleInput) => MovementRule
  deleteRule: (ruleId: string) => void
  upsertVehicle: (input: UpsertVehicleInput) => VehicleActionResult
  setVehicleDocument: (
    vehicleId: string,
    kind: VehicleDocumentKind,
    file: VehicleDocumentFile | null,
  ) => { ok: boolean; error?: string }
  archiveVehicle: (vehicleId: string) => void
  createGoal: (input: CreateGoalInput) => GoalActionResult
  configureVehicleGoals: (
    vehicleId: string,
    items: { ruleId: string; goalId?: string; savingsLeadDays?: number }[],
  ) => { ok: boolean; error?: string }
  contributeToVehicleGoals: (items: { goalId: string; amount: number }[]) => {
    ok: boolean
    error?: string
  }
  updateGoal: (
    goalId: string,
    patch: Partial<Pick<Goal, 'title' | 'targetAmount' | 'targetDateISO' | 'status'>>,
  ) => GoalActionResult
  archiveGoal: (goalId: string) => void
  contributeToGoal: (goalId: string, amount: number) => { ok: boolean; error?: string }
  /** Lands an income and splits it between debt, goal and the operating pocket. */
  applyIncomeAllocation: (
    input: IncomeAllocationInput,
  ) => { ok: true; applied: IncomeAllocationApplied } | { ok: false; error: string }
  transferBetweenPockets: (input: TransferInput) => { ok: boolean; error?: string }
  confirmPocketTransfer: (transferId: string) => { ok: boolean; error?: string }

  createPocket: (input: {
    name: string
    rateEA?: number
    accountRef?: string
  }) => CreatePocketResult
  updatePocket: (
    pocketId: PocketId,
    input: { name?: string; rateEA?: number; accountRef?: string; qrFileName?: string },
  ) => PocketActionResult
  archivePocket: (
    pocketId: PocketId,
    options?: { transferBalanceTo?: PocketId; reassignRulesTo?: PocketId },
  ) => PocketActionResult
  restorePocket: (pocketId: PocketId) => PocketActionResult

  /** Creates or updates the local employment profile. */
  savePayroll: (patch: Partial<PayrollProfile>) => PayrollProfile | null
  /** Replaces the dated salary history; mirrors the current stretch into manualMonthlySalary. */
  saveSalaryHistory: (entries: ReadonlyArray<PayrollSalaryChange>) => void
  /** Merges one schedule toggle against the latest profile (avoids stale closures). */
  patchPayrollSchedule: (patch: Partial<PayrollProfile['schedule']>) => void
  /** Creates, updates or removes the prima/intereses rules for the next months. */
  syncPayrollSchedule: () => PayrollSyncResult
  /** Removes the profile and its unpaid scheduled rules. */
  clearPayroll: () => void
  setPayrollCesantiaAcknowledged: (periodKey: string, acknowledged: boolean) => void
  setPayrollVacationTaken: (year: number, days: number) => void
  upsertEmployee: (
    input: UpsertEmployeeInput,
  ) => { ok: true; employee: Employee } | { ok: false; error: string }
  archiveEmployee: (employeeId: string) => void
  restoreEmployee: (employeeId: string) => void
  addPayrollNovelty: (input: AddPayrollNoveltyInput) => BusinessPayrollActionResult
  removePayrollNovelty: (noveltyId: string) => BusinessPayrollActionResult
  payEmployeePayroll: (input: {
    employeeId: string
    period: PayrollPeriodDescriptor
    pocketId?: PocketId
    actualDateISO?: string
  }) => BusinessPayrollActionResult
  payPendingPayrollBatch: (input: {
    period: PayrollPeriodDescriptor
    actualDateISO?: string
  }) => BusinessPayrollActionResult
  reverseEmployeePayroll: (paymentId: string) => BusinessPayrollActionResult
  updateBusinessPayrollSettings: (patch: Partial<BusinessPayrollSettings>) => void
}

export interface FinancialStoreFlags {
  recordingNotice?: { message: string; undo?: () => void }
  numericError?: string
  projectionError?: string
  /** Compat: reading it resolves the stored document on demand (provider getter). */
  recoveryRawJson?: string
  /** True when an unreadable stored document was preserved for recovery. */
  hasRecoveryDocument?: boolean
  futureStateDateISO?: string
}

/** Shared empty projection for providers that skip projection work (:quickadd). */
export const EMPTY_PROJECTION: ProjectionResult = {
  points: [],
  timelineEvents: [],
  floorBreaches: [],
  lowestPoint: null,
  projectedEndTotal: 0,
  projectedTotalInterestEarned: 0,
}

/**
 * Each context carries one slice so a consumer re-renders only when that slice
 * changes. Providers live in FinancialStore.tsx; hooks are the public surface.
 */
export const FinancialActionsContext = createContext<FinancialStoreActions | null>(null)
export const FinancialStateContext = createContext<FinancialState | null>(null)
export const StateRevisionContext = createContext<number | null>(null)
export const TodayISOContext = createContext<string | null>(null)
export const PreferencesContext = createContext<AppPreferences | null>(null)
export const ProfileNameContext = createContext<string | null>(null)
export const HorizonDaysContext = createContext<90 | 365 | null>(null)
export const ProjectionHorizonDaysContext = createContext<number | null>(null)
export const ProjectionContext = createContext<ProjectionResult | null>(null)
export const YearProjectionContext = createContext<ProjectionResult | null>(null)
export const SimulationContext = createContext<SimulationPatch | null>(null)
export const SavedScenariosContext = createContext<readonly SavedScenario[] | null>(null)
export const ActiveScenarioNameContext = createContext<string | null | undefined>(undefined)
export const SimulatedProjectionContext = createContext<ProjectionResult | null | undefined>(
  undefined,
)
export const FlagsContext = createContext<FinancialStoreFlags | null>(null)
export const AnchorDateISOContext = createContext<string | null>(null)
export const LedgerContext = createContext<readonly LedgerEntry[] | null>(null)

/** Default horizon: the user preference, clamped to the supported values. */
export function resolveProjectionHorizonDays(
  preferences: Pick<AppPreferences, 'defaultHorizonDays'>,
  todayISO: string,
): number {
  const horizonDays = preferences.defaultHorizonDays
  return horizonDays === 365 ? daysInTwelveMonthHorizon(todayISO) : horizonDays
}

/** The 12-month window always follows the calendar and ignores the preference. */
export function resolveYearHorizonDays(todayISO: string): number {
  return daysInTwelveMonthHorizon(todayISO)
}

/** The projection error surfaced to screens prefers the requested projection. */
export function resolveProjectionError(
  projection: Pick<ProjectionResult, 'error'>,
  fullYearProjection: Pick<ProjectionResult, 'error'>,
): string | undefined {
  return projection.error ?? fullYearProjection.error
}

export function ledgerFromState(state: FinancialState): readonly LedgerEntry[] {
  return state.ledger ?? EMPTY_LEDGER
}

function missingContext(name: string): never {
  throw new Error(`${name} debe utilizarse dentro de un FinancialStoreProvider.`)
}

export function useFinancialActions(): FinancialStoreActions {
  return useContext(FinancialActionsContext) ?? missingContext('useFinancialActions')
}

export function useFinancialState(): FinancialState {
  return useContext(FinancialStateContext) ?? missingContext('useFinancialState')
}

export function useStateRevision(): number {
  const value = useContext(StateRevisionContext)
  return value ?? missingContext('useStateRevision')
}

export function useTodayISO(): string {
  return useContext(TodayISOContext) ?? missingContext('useTodayISO')
}

export function useFinancialPreferences(): AppPreferences {
  return useContext(PreferencesContext) ?? missingContext('useFinancialPreferences')
}

export function useProfileName(): string {
  return useContext(ProfileNameContext) ?? missingContext('useProfileName')
}

export function useHorizonDays(): 90 | 365 {
  return useContext(HorizonDaysContext) ?? missingContext('useHorizonDays')
}

export function useProjectionHorizonDays(): number {
  return useContext(ProjectionHorizonDaysContext) ?? missingContext('useProjectionHorizonDays')
}

export function useFinancialSimulation(): SimulationPatch {
  return useContext(SimulationContext) ?? missingContext('useFinancialSimulation')
}

export function useSavedScenarios(): readonly SavedScenario[] {
  return useContext(SavedScenariosContext) ?? missingContext('useSavedScenarios')
}

export function useActiveScenarioName(): string | null {
  const value = useContext(ActiveScenarioNameContext)
  if (value === undefined) missingContext('useActiveScenarioName')
  return value
}

/**
 * Subscribes to exactly the requested horizon: most consumers only need the
 * preference projection and must not re-render (or retain) the 365-day one.
 * The horizon argument is a per-call-site constant in this app, and passing
 * the context itself keeps this a single unconditional hook call.
 */
export function useProjection(horizon: 'preference' | 'year' = 'preference'): ProjectionResult {
  const projection = useContext(horizon === 'year' ? YearProjectionContext : ProjectionContext)
  if (projection === null) missingContext('useProjection')
  return projection
}

export function useSimulatedProjection(): ProjectionResult | null {
  const value = useContext(SimulatedProjectionContext)
  if (value === undefined) missingContext('useSimulatedProjection')
  return value
}

export function useFinancialFlags(): FinancialStoreFlags {
  return useContext(FlagsContext) ?? missingContext('useFinancialFlags')
}

/** Anchor date only: receipt/inbox dedupe must not re-render on unrelated commits. */
export function useAnchorDateISO(): string {
  return useContext(AnchorDateISOContext) ?? missingContext('useAnchorDateISO')
}

/** The ledger array keeps its identity until a real movement appends to it. */
export function useLedger(): readonly LedgerEntry[] {
  return useContext(LedgerContext) ?? missingContext('useLedger')
}

/** Simple hides advanced controls; it never removes data. */
export function useExperience(): ExperienceMode {
  const preferences = useFinancialPreferences()
  return preferences.experience
}

/**
 * Shared one-entry derivation caches, keyed by input identity. Screens and
 * syncs render side by side in the same commit, so resolvePayCycle /
 * buildCommitments / computeSafeToSpend run once per commit instead of once
 * per call site. Identity keys are safe because state, events and cycles
 * are immutable snapshots: a new commit always brings new references.
 */
interface PayCycleCacheEntry {
  state: FinancialState
  payCycleDays: AppPreferences['payCycleDays']
  todayISO: string
  value: ResolvedPayCycle
}
let payCycleCache: PayCycleCacheEntry | undefined

function getPayCycle(
  state: FinancialState,
  payCycleDays: AppPreferences['payCycleDays'],
  todayISO: string,
): ResolvedPayCycle {
  if (
    payCycleCache?.state === state &&
    payCycleCache.payCycleDays === payCycleDays &&
    payCycleCache.todayISO === todayISO
  ) {
    return payCycleCache.value
  }
  const value = resolvePayCycle(state, payCycleDays, todayISO)
  payCycleCache = { state, payCycleDays, todayISO, value }
  return value
}

interface CommitmentsCacheEntry {
  events: readonly TimelineEvent[]
  todayISO: string
  fromISO: string | undefined
  toISO: string | undefined
  value: Commitment[]
}
let commitmentsCache: CommitmentsCacheEntry | undefined

function getCommitments(
  events: readonly TimelineEvent[],
  todayISO: string,
  fromISO?: string,
  toISO?: string,
): Commitment[] {
  if (
    commitmentsCache?.events === events &&
    commitmentsCache.todayISO === todayISO &&
    commitmentsCache.fromISO === fromISO &&
    commitmentsCache.toISO === toISO
  ) {
    return commitmentsCache.value
  }
  const value = buildCommitments(events, todayISO, {
    ...(fromISO !== undefined ? { fromISO } : {}),
    ...(toISO !== undefined ? { toISO } : {}),
  })
  commitmentsCache = { events, todayISO, fromISO, toISO, value }
  return value
}

interface SafeToSpendCacheEntry {
  state: FinancialState
  events: readonly TimelineEvent[]
  commitments: Commitment[]
  cycle: ResolvedPayCycle
  todayISO: string
  value: SafeToSpendResult
}
let safeToSpendCache: SafeToSpendCacheEntry | undefined

function getSafeToSpend(
  state: FinancialState,
  events: readonly TimelineEvent[],
  cycle: ResolvedPayCycle,
  todayISO: string,
): SafeToSpendResult {
  const commitments = getCommitments(events, todayISO)
  if (
    safeToSpendCache?.state === state &&
    safeToSpendCache.events === events &&
    safeToSpendCache.commitments === commitments &&
    safeToSpendCache.cycle === cycle &&
    safeToSpendCache.todayISO === todayISO
  ) {
    return safeToSpendCache.value
  }
  const value = computeSafeToSpend({
    state,
    events,
    goals: state.goals ?? [],
    cycle,
    todayISO,
    commitments,
  })
  safeToSpendCache = { state, events, commitments, cycle, todayISO, value }
  return value
}

interface ClosingCacheEntry {
  state: FinancialState
  cycle: ResolvedPayCycle
  events: readonly TimelineEvent[]
  commitments: Commitment[]
  todayISO: string
  summary: ClosingSummary | null
  // The last view handed out, kept apart from the summary cache above:
  // dismissing a closing only flips `pending`, it must not drop the summary
  // (CierreQuincenaSheet would flash its empty state during the exit
  // animation while it is still mounted).
  viewClosingsSeen: AppPreferences['closingsSeen']
  value: ClosingView
}
let closingCache: ClosingCacheEntry | undefined

function getClosingView(
  state: FinancialState,
  cycle: ResolvedPayCycle,
  events: readonly TimelineEvent[],
  todayISO: string,
  closingsSeen: AppPreferences['closingsSeen'],
): ClosingView {
  const commitments = getCommitments(events, todayISO)
  if (
    closingCache?.state === state &&
    closingCache.cycle === cycle &&
    closingCache.events === events &&
    closingCache.commitments === commitments &&
    closingCache.todayISO === todayISO
  ) {
    if (closingCache.viewClosingsSeen === closingsSeen) return closingCache.value
    // Only the reviewed flag changed: reuse the cached summary and flip
    // pending instead of rebuilding (or dropping) it.
    const { summary } = closingCache
    const pending =
      summary?.hasActivity === true && !(closingsSeen ?? []).includes(summary.periodKey)
    const value: ClosingView = { summary, pending }
    closingCache.viewClosingsSeen = closingsSeen
    closingCache.value = value
    return value
  }
  // The summary is always built (the shared cache amortizes it): callers
  // such as CierreQuincenaSheet stay mounted for their exit animation after
  // `dismissClosing`, so a reviewed period must keep its summary and only
  // lose `pending`, never flash the empty state.
  const summary = buildClosingSummary(state, cycle, events, todayISO, commitments)
  const pending = summary?.hasActivity === true && !(closingsSeen ?? []).includes(summary.periodKey)
  const value: ClosingView = { summary, pending }
  closingCache = {
    state,
    cycle,
    events,
    commitments,
    todayISO,
    summary,
    viewClosingsSeen: closingsSeen,
    value,
  }
  return value
}

const EMPTY_REMINDERS: Reminder[] = []
const DISABLED_REMINDER_PLAN: ReminderPlanView = {
  reminders: EMPTY_REMINDERS,
  enabled: false,
  hideAmounts: false,
}
const DISABLED_REMINDER_PLAN_HIDDEN: ReminderPlanView = {
  reminders: EMPTY_REMINDERS,
  enabled: false,
  hideAmounts: true,
}

interface ReminderPlanCacheEntry {
  state: FinancialState
  cycle: ResolvedPayCycle
  commitments: Commitment[]
  projection: ProjectionResult
  todayISO: string
  hideAmounts: boolean
  value: ReminderPlanView
}
let reminderPlanCache: ReminderPlanCacheEntry | undefined

/** Resolves the pay cycle from a salary rule, onboarding days or the fallback. */
export function usePayCycle(): ResolvedPayCycle {
  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const todayISO = useTodayISO()
  return getPayCycle(state, preferences.payCycleDays, todayISO)
}

// Share derivations across mounted screens without keeping old profiles alive.
// A frozen tab can still read its own snapshot without evicting the live one.
export function memoizeFinancialSelector<Args extends unknown[], Result>(
  derive: (state: FinancialState, ...args: Args) => Result,
) {
  const entries = new WeakMap<FinancialState, { args: Args; value: Result }>()
  return (state: FinancialState, ...args: Args): Result => {
    const cached = entries.get(state)
    if (
      cached &&
      cached.args.length === args.length &&
      args.every((arg, index) => Object.is(arg, cached.args[index]))
    ) {
      return cached.value
    }
    const value = derive(state, ...args)
    entries.set(state, { args, value })
    return value
  }
}

const getPocketAvailability = memoizeFinancialSelector(pocketAvailability)

export function usePocketAvailability() {
  const state = useFinancialState()
  const today = useTodayISO()
  const commitments = useCommitments()
  const until = usePayCycle().nextPaydayISO
  return getPocketAvailability(state, commitments, today, until)
}

/** One number for Hoy, the assistant and notifications. */
export function useSafeToSpend(): SafeToSpendResult {
  const state = useFinancialState()
  const projection = useProjection()
  const preferences = useFinancialPreferences()
  const todayISO = useTodayISO()
  const cycle = getPayCycle(state, preferences.payCycleDays, todayISO)
  return getSafeToSpend(state, projection.timelineEvents, cycle, todayISO)
}

/** Sorted, decision-ready commitments inside a date range. */
export function useCommitments(fromISO?: string, toISO?: string): Commitment[] {
  const projection = useProjection()
  const todayISO = useTodayISO()
  return getCommitments(projection.timelineEvents, todayISO, fromISO, toISO)
}

const EMPTY_GOALS: readonly Goal[] = []
const EMPTY_BUDGETS: readonly Budget[] = []

export function useBudgets(): readonly Budget[] {
  const preferences = useFinancialPreferences()
  return preferences.budgets ?? EMPTY_BUDGETS
}

export function useGoals(): readonly Goal[] {
  const state = useFinancialState()
  return state.goals ?? EMPTY_GOALS
}

const EMPTY_VEHICLES: readonly Vehicle[] = []

export function useVehicles(): readonly Vehicle[] {
  const state = useFinancialState()
  return state.vehicles ?? EMPTY_VEHICLES
}

/** The single registered motorcycle shown in "Mi moto" (v1). */
export function useActiveVehicle(): Vehicle | undefined {
  return activeVehicle(useVehicles())
}

const getVehicleSummary = memoizeFinancialSelector(
  (state, todayISO: string, cycle: ResolvedPayCycle) => {
    const vehicle = activeVehicle(state.vehicles)
    if (vehicle === undefined) return null
    return buildVehicleSummary({
      cycle,
      goals: state.goals,
      pockets: state.pockets,
      paidOccurrenceSnapshots: state.paidOccurrenceSnapshots,
      vehicle,
      rules: state.rules,
      ledger: state.ledger,
      paidOccurrenceKeys: state.paidOccurrenceKeys,
      paidOccurrencePartials: state.paidOccurrencePartials,
      exceptions: state.exceptions,
      todayISO,
    })
  },
)

export function useVehicleSummary(): VehicleSummary | null {
  const cycle = usePayCycle()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  return getVehicleSummary(state, todayISO, cycle)
}

export interface ClosingView {
  summary: ClosingSummary | null
  /** True when the period has activity and was not reviewed yet. */
  pending: boolean
}

export function useLiveActivitiesEnabled(): boolean {
  return useFinancialPreferences().liveActivitiesEnabled ?? false
}

/** The in-app reminder plan; the native scheduler will consume the same list. */
export interface ReminderPlanView {
  reminders: Reminder[]
  enabled: boolean
  hideAmounts: boolean
}

/** The in-app reminder plan; the native scheduler will consume the same list. */
export function useReminderPlan(): ReminderPlanView {
  const state = useFinancialState()
  const projection = useProjection()
  const todayISO = useTodayISO()
  const preferences = useFinancialPreferences()
  const enabled = preferences.remindersEnabled ?? false
  const hideAmounts = preferences.hideAmountsInNotifications ?? false
  if (!enabled) {
    // Nothing to plan: return the shared empty singleton without resolving
    // the pay cycle or building commitments at all.
    return hideAmounts ? DISABLED_REMINDER_PLAN_HIDDEN : DISABLED_REMINDER_PLAN
  }
  const cycle = getPayCycle(state, preferences.payCycleDays, todayISO)
  const commitments = getCommitments(projection.timelineEvents, todayISO)
  if (
    reminderPlanCache?.state === state &&
    reminderPlanCache.cycle === cycle &&
    reminderPlanCache.commitments === commitments &&
    reminderPlanCache.projection === projection &&
    reminderPlanCache.todayISO === todayISO &&
    reminderPlanCache.hideAmounts === hideAmounts
  ) {
    return reminderPlanCache.value
  }
  const value: ReminderPlanView = {
    reminders: buildReminderPlan({
      state,
      cycle,
      commitments,
      projection,
      todayISO,
      enabled,
      hideAmounts,
    }),
    enabled,
    hideAmounts,
  }
  reminderPlanCache = { state, cycle, commitments, projection, todayISO, hideAmounts, value }
  return value
}

export function useClosingSummary(): ClosingView {
  const state = useFinancialState()
  const projection = useProjection()
  const todayISO = useTodayISO()
  const preferences = useFinancialPreferences()
  const cycle = getPayCycle(state, preferences.payCycleDays, todayISO)
  return getClosingView(state, cycle, projection.timelineEvents, todayISO, preferences.closingsSeen)
}

interface GoalProgressCacheEntry {
  ledger: FinancialState['ledger']
  goals: FinancialState['goals']
  pockets: FinancialState['pockets']
  cycle: ResolvedPayCycle
  todayISO: string
  value: GoalProgress[]
}
let goalProgressCache: GoalProgressCacheEntry | undefined

export function useGoalProgress(): GoalProgress[] {
  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const todayISO = useTodayISO()
  const cycle = getPayCycle(state, preferences.payCycleDays, todayISO)
  const cachedGoalProgress = goalProgressCache
  if (
    cachedGoalProgress !== undefined &&
    cachedGoalProgress.ledger === state.ledger &&
    cachedGoalProgress.goals === state.goals &&
    cachedGoalProgress.pockets === state.pockets &&
    cachedGoalProgress.cycle === cycle &&
    cachedGoalProgress.todayISO === todayISO
  ) {
    return cachedGoalProgress.value
  }
  const value = buildGoalProgress(state.goals ?? [], state.pockets, cycle, todayISO, state.ledger)
  goalProgressCache = {
    ledger: state.ledger,
    goals: state.goals,
    pockets: state.pockets,
    cycle,
    todayISO,
    value,
  }
  return value
}
