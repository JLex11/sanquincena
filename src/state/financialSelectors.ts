import { createContext, useContext } from 'react'
import type { CardPurchaseInput } from '../domain/cardPurchase'
import { daysInTwelveMonthHorizon } from '../domain/format'
import type {
  AppPreferences,
  CardInstallmentPlan,
  Debt,
  DebtStatementOverride,
  ExtraPaymentRecord,
  FinancialState,
  LedgerEntry,
  MovementRule,
  OccurrenceException,
  PayrollProfile,
  Pocket,
  PocketId,
  ProjectionResult,
  Receivable,
  ReconcileBalanceInput,
  SavedScenario,
  SimulationPatch,
  ThemeMode,
} from '../domain/types'

export const EMPTY_LEDGER: readonly LedgerEntry[] = []

export type UpsertRuleInput = Omit<MovementRule, 'id' | 'active'> & { id?: string }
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

export interface PayrollSyncResult {
  created: number
  updated: number
  removed: number
  skippedPast: number
  skippedPaid: number
  skippedDeleted: number
}

/** Every mutation exposed by the financial store. Identity is stable per commit. */
export interface FinancialStoreActions {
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
  loadSampleData: () => void
  exportBackup: () => string
  importBackup: (rawJson: string) => { ok: true } | { ok: false; error: string }
  resetAllData: () => void
  /** Re-reads MMKV after another process (the quick-add overlay) wrote to it. */
  reloadFromStorage: () => void

  reconcileBalanceToday: (input: ReconcileBalanceInput) => void
  setLiquidityFloor: (floor: number) => void

  toggleOccurrencePaid: (
    occurrenceKey: string,
    paid?: boolean,
    affectBalance?: boolean,
    effectiveDateISO?: string,
  ) => void
  /** Pays a rule occurrence by id and date without relying on the forward projection. */
  payRuleOccurrence: (
    ruleId: string,
    dateISO: string,
    effectiveDateISO?: string,
  ) => { ok: boolean; error?: string }
  setOccurrenceException: (
    exception: OccurrenceException,
  ) => { ok: true } | { ok: false; error: string }
  removeOccurrenceException: (key: string) => { ok: true } | { ok: false; error: string }

  upsertDebt: (input: UpsertDebtInput) => Debt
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
  ) => { ok: boolean; error?: string }
  undoDebtInstallment: (debtId: string) => { ok: boolean; error?: string }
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

  upsertRule: (input: UpsertRuleInput) => MovementRule
  deleteRule: (ruleId: string) => void
  transferBetweenPockets: (input: TransferInput) => { ok: boolean; error?: string }
  confirmPocketTransfer: (transferId: string) => { ok: boolean; error?: string }

  createPocket: (input: { name: string; rateEA?: number }) => CreatePocketResult
  updatePocket: (
    pocketId: PocketId,
    input: { name?: string; rateEA?: number },
  ) => PocketActionResult
  archivePocket: (
    pocketId: PocketId,
    options?: { transferBalanceTo?: PocketId; reassignRulesTo?: PocketId },
  ) => PocketActionResult
  restorePocket: (pocketId: PocketId) => PocketActionResult

  /** Creates or updates the local employment profile. */
  savePayroll: (patch: Partial<PayrollProfile>) => PayrollProfile | null
  /** Merges one schedule toggle against the latest profile (avoids stale closures). */
  patchPayrollSchedule: (patch: Partial<PayrollProfile['schedule']>) => void
  /** Creates, updates or removes the prima/intereses rules for the next months. */
  syncPayrollSchedule: () => PayrollSyncResult
  /** Removes the profile and its unpaid scheduled rules. */
  clearPayroll: () => void
  setPayrollCesantiaAcknowledged: (periodKey: string, acknowledged: boolean) => void
  setPayrollVacationTaken: (year: number, days: number) => void
}

export interface FinancialStoreFlags {
  numericError?: string
  projectionError?: string
  recoveryRawJson?: string
  futureStateDateISO?: string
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

export function useProjection(horizon: 'preference' | 'year' = 'preference'): ProjectionResult {
  const preferenceProjection = useContext(ProjectionContext)
  const yearProjection = useContext(YearProjectionContext)
  if (preferenceProjection === null || yearProjection === null) missingContext('useProjection')
  return horizon === 'year' ? yearProjection : preferenceProjection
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
