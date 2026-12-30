import type { BusinessPayrollState } from './businessPayroll/types'
import type { TransferEvidence } from './inbox/transferAccount'
import type { RecurrenceDocument } from './recurrence/types'

export const SCHEMA_VERSION = 4 as const

/** Pocket ids are dynamic. 'operating' is the protected system pocket. */
export type PocketId = string

export interface Pocket {
  id: PocketId
  name: string
  balance: number
  /** Effective annual rate. 0 disables daily yield. */
  rateEA: number
  /**
   * Full identifier others use to send money to the real account behind this
   * pocket: account number, Nequi/Daviplata number or Bre-B key. Normalized
   * (no whitespace) by `normalizePocketAccountRef`. Optional metadata only:
   * it never moves money by itself. Shown masked outside the pocket editor.
   */
  accountRef?: string
  /**
   * File name (never a path) of the receiving-QR image stored in the native
   * module's private pocket-QR directory. The image itself does not travel
   * in the JSON backup, so the name may dangle after an import elsewhere.
   */
  qrFileName?: string
  /** System pockets (operating) cannot be archived. */
  system?: boolean
  archived?: boolean
  createdAtISO: string
}

/** Signed change per pocket for one ledger entry. Zero deltas are omitted. */
export type PocketDeltas = Record<PocketId, number>

export type MovementFrequency =
  | 'once'
  | 'weekly'
  | 'biweekly'
  | 'semimonthly'
  | 'monthly'
  | 'semiannual'
  | 'annual'
  | 'monthly_buffer'

export type MovementKind = 'income' | 'expense'

export interface MovementRule {
  /** Explicitly created as a subscription, even before a payment history exists. */
  subscription?: true
  savingsLeadDays?: number
  id: string
  title: string
  kind: MovementKind
  amount: number
  frequency: MovementFrequency
  startDateISO: string
  endDateISO?: string
  dayOfMonth?: number
  /**
   * Two payment days for semimonthly rules (twice a month), e.g. [15, 30].
   * Days beyond the month length clamp to its last day, so 30 lands on the
   * 28th or 29th in February.
   */
  semimonthlyDays?: [number, number]
  semiannualMonths?: [number, number]
  pocketId: PocketId
  category: string
  active: boolean
  /** Vehicle this rule belongs to ('Mi moto'); absent for ordinary rules. */
  vehicleId?: string
  vehicleExpenseKind?: VehicleExpenseKind
  /** Optional foreign-currency amount converted via manual TRM (`exchangeRate`). */
  foreignAmount?: number
  foreignCurrency?: 'USD'
  /** Manual COP-per-USD exchange rate used when `foreignAmount` is set. */
  exchangeRate?: number
}

export type VehicleKind = 'moto' | 'carro'

/**
 * Document slots kept on the vehicle (Mi moto > Documentos). Deliberately
 * separate from VehicleExpenseKind: SOAT/tecno are also expenses, but the
 * property card and the driving licence are papers only, never payments.
 */
export type VehicleDocumentKind = 'soat' | 'tecno' | 'tarjeta_propiedad' | 'licencia'

/**
 * One stored document file. fileName is a bare file name (never a path) in
 * the native private image store shared with the moto photo and pocket QRs.
 * The bytes do not travel in the JSON backup (same caveat as photoFileName),
 * so the name may dangle after an import on another device.
 */
export interface VehicleDocumentFile {
  fileName: string
  /** ISO date the user saved/replaced it; missing on legacy/imported data. */
  addedAtISO?: string
}

/** What kind of motorcycle expense a rule/ledger entry pays for. */
export type VehicleExpenseKind =
  | 'soat'
  | 'tecno'
  | 'impuesto'
  | 'gasolina'
  | 'mantenimiento'
  | 'seguro'
  | 'parqueadero'
  | 'otro'

/**
 * A registered vehicle (today: the motorcycle). The vehicle itself never
 * moves money: it groups ordinary MovementRules and ledger entries so the
 * "Mi moto" space can show dues, spending and the monthly provision.
 */
export interface Vehicle {
  id: string
  kind: VehicleKind
  /** Display name, e.g. "La Poderosa" or "Mi moto". */
  alias: string
  brand?: string
  model?: string
  year?: number
  /** Normalized plate (no spaces/dashes, uppercase), e.g. "ABC12D". */
  plate?: string
  /** File name (never a path) of the moto photo in the native image store. */
  photoFileName?: string
  /** Odometer reading in km, as last reported by the user. */
  currentKm?: number
  engineCc?: number
  color?: string
  purchaseDateISO?: string
  /** Driving-license expiry (A1/A2); informational only, it creates no rule. */
  licenseExpiryISO?: string
  /** Saved papers (SOAT, tecno, propiedad, licencia); one current file each. */
  documents?: Partial<Record<VehicleDocumentKind, VehicleDocumentFile>>
  archived?: boolean
  createdAtISO: string
}

export interface OccurrenceException {
  key: string
  ruleId: string
  originalDateISO: string
  skipped?: boolean
  overrideAmount?: number
  overrideDateISO?: string
  overrideTitle?: string
}

export interface PocketTransfer {
  id: string
  from: PocketId
  to: PocketId
  amount: number
  dateISO: string
  note?: string
  completedAtISO?: string
}

export type DebtKind = 'credit_card' | 'loan'

export type CardPaymentStrategy = 'fixed' | 'minimum_estimated' | 'full_cycle'

export interface CardInstallmentPlan {
  id: string
  title: string
  category: string
  purchaseDateISO: string
  /** First billing cycle payment date where this purchase starts being billed. */
  firstDueDateISO: string
  principalAmount: number
  remainingPrincipal: number
  installmentsTotal: number
  installmentsPaid: number
  interestFree?: boolean
  annualRateEA?: number
  reversed?: boolean
}

export interface DebtStatementOverride {
  dueDateISO: string
  amount: number
}

/** An explicit statement reconciliation, not a payment or cash movement. */
export interface DebtStatementSync {
  id: string
  dateISO: string
  previousBalance: number
  balance: number
  nextPaymentDateISO: string
}

export interface ExtraPaymentRecord {
  id: string
  dateISO: string
  amount: number
  deductFromOperating?: boolean
}

export interface AppliedPlanInstallment {
  planId: string
  principal: number
  interest: number
  installmentNumber: number
  /** Extra principal applied above the scheduled installment (e.g. full payoff). */
  extraPrincipal?: number
  /** Plan installmentsPaid before this payment ran, used for exact reversal. */
  previousInstallmentsPaid?: number
}

/** Visual preset of the wallet-style debt card. Purely cosmetic: never affects projection. */
export type DebtColorPreset = 'violeta' | 'azul_noche' | 'pino' | 'terracota' | 'grafito' | 'teal'

export interface Debt {
  id: string
  name: string
  /** Explicit person or institution, independent of the loan or card title. */
  creditor?: string
  kind: DebtKind
  balance: number
  monthlyPayment: number
  annualRateEA: number
  cutoffDay: number
  paymentDay: number
  extraPayments: ExtraPaymentRecord[]
  active: boolean
  scheduleStartDateISO?: string
  payments?: DebtPaymentRecord[]
  statementSyncs?: DebtStatementSync[]
  /** Strategy for credit card base/revolving balance. Defaults to 'fixed'. */
  paymentStrategy?: CardPaymentStrategy
  /** Term divisor in months used when paymentStrategy === 'minimum_estimated' (default 24). */
  minimumTermMonths?: number
  /** Optional last 4 digits to match bank notifications and receipts. */
  cardLast4?: string
  /** Active and settled purchases in installments linked to this credit card. */
  installmentPlans?: CardInstallmentPlan[]
  /** One-time statement amount override for the next billing cycle. */
  currentStatementOverride?: DebtStatementOverride
  /**
   * Wallet-card color preset (see `debtCardPresets`). Optional: legacy debts
   * without it resolve a preset by list index and only persist it on edit.
   */
  colorPreset?: DebtColorPreset
  /** Optional recurring monthly management fee (cuota de manejo) in COP. */
  monthlyManagementFee?: number
  /** Optional recurring monthly insurance fee (seguro de vida/deudores) in COP. */
  monthlyInsuranceFee?: number
}

export interface DebtPaymentRecord {
  id: string
  paidDateISO: string
  dueDateISO: string
  payment: number
  interest: number
  principal: number
  startingBalance: number
  endingBalance: number
  cashDebited: boolean
  /** A partial payment leaves this much of the same installment outstanding. */
  remainingInstallment?: { payment: number; interest: number; fees?: number }
  /** An inbox split must be reversed as one transaction. */
  bankGroupId?: string
  bankRevision?: number
  reversed?: boolean
  reversalBlocked?: boolean
  /** Principal applied to tracked card purchases (already counted economically on purchase). */
  coveredPurchasePrincipal?: number
  /** Per-plan installment progress applied by this payment, used for exact reversal. */
  appliedPlanInstallments?: AppliedPlanInstallment[]
  /** Previous statement override cleared by this payment, restored on reversal. */
  clearedStatementOverride?: DebtStatementOverride
}

export interface ReceivableCollectionRecord {
  id: string
  dateISO: string
  amount: number
  pocketId: PocketId
  cashAffected: boolean
  reversed?: boolean
}

export interface Receivable {
  id: string
  debtor: string
  /** Phone captured from the system contact picker. Optional metadata. */
  contactPhone?: string
  title: string
  amount: number
  expectedDateISO: string
  includedInProjection: boolean
  collected: boolean
  /** Amount credited since the last balance reconciliation, if recorded by this app. */
  collectionCredit?: number
  /** Date the collection was recorded. Missing on legacy data. */
  collectedAtISO?: string
  /** True when collectedAtISO was reconstructed from the expected date. */
  collectedDateEstimated?: boolean
  /** Amount deducted from operating balance on creation, if not yet reconciled. */
  disbursementDebit?: number
  /** Date the disbursement outflow was recorded. */
  disbursedAtISO?: string
  /** Partial or full collection entries applied to this receivable. */
  collections?: ReceivableCollectionRecord[]
}

export type LedgerEntryKind =
  | 'expense_refund'
  | 'expense_refund_reversal'
  | 'opening_balance'
  | 'rule_payment'
  | 'rule_payment_reversal'
  | 'card_purchase'
  | 'card_purchase_reversal'
  | 'debt_payment'
  | 'debt_payment_reversal'
  | 'receivable_disbursement'
  | 'receivable_disbursement_reversal'
  | 'receivable_collection'
  | 'receivable_collection_reversal'
  | 'pocket_transfer'
  | 'yield_accrual'
  | 'balance_adjustment'

/**
 * Append-only record of money that actually moved. Plans (rules, debt schedules
 * and receivables) stay in their own structures; this ledger is the historical
 * source of truth for queries, auditing and future net-worth charts.
 *
 * Balances are still updated by the existing domain actions. An entry mirrors
 * the deltas those actions applied, so the ledger and the pockets must always
 * agree.
 */
export interface LedgerEntry {
  id: string
  kind: LedgerEntryKind
  /** Date the money moved. Can be estimated when backfilled from v1 data. */
  effectiveDateISO: string
  /** Date the app recorded the entry. */
  recordedDateISO: string
  /** Signed amount before separating recoverable principal from expenses and income. */
  amount: number
  /** Signed change per pocket. Pockets with no movement are omitted. */
  pocketDeltas: PocketDeltas
  /** False when the event was recorded but did not touch cash. */
  cashAffected: boolean
  title: string
  category: string
  /** Frozen at payment time so history survives archiving the vehicle. */
  vehicleId?: string
  vehicleExpenseKind?: VehicleExpenseKind
  /** Linked business employee and payroll period key, when applicable. */
  employeeId?: string
  payrollPeriodKey?: string
  sourceId?: string
  /** Payment id inside a debt's payment list, when applicable. */
  sourceRecordId?: string
  occurrenceKey?: string
  /** Entry this one reverses, when known. */
  reversesId?: string
  /** The effective date was reconstructed, not observed. */
  estimatedDate?: boolean
  interest?: number
  /** On grouped collections, the portion that repays the outstanding accounts. */
  principal?: number
  /** Linked credit card debt id for card_purchase / card_purchase_reversal. */
  cardDebtId?: string
  /** Number of installments chosen for a card purchase. */
  installmentsTotal?: number
  /** Principal paid toward tracked card purchases (excluded from duplicate expense totals). */
  coveredPurchasePrincipal?: number
  /** True when this payment settled a previously scheduled commitment rather than an immediate discretionary spend. */
  fromCommitment?: boolean
}

export interface ScenarioRuleAdjustment {
  /** Cancels future occurrences while keeping paid history visible. */
  active?: boolean
  amount?: number
  endDateISO?: string
}

export interface ScenarioNewDebt {
  name: string
  principal: number
  annualRateEA: number
  termMonths: number
  startDateISO: string
}

export interface ScenarioIncomeDelay {
  ruleId: string
  originalDateISO: string
  delayDays: number
}

/**
 * A temporary hypothesis layered on top of the real state. Every field is a
 * delta: applying a scenario never mutates the financial document.
 */
export interface SimulationPatch {
  enabled: boolean
  extraMonthlyIncome: number
  extraMonthlyExpense: number
  /** One-time amount. It is applied on `oneTimeDeltaDateISO` (today by default). */
  oneTimeDeltaToday: number
  extraDebtMonthlyPayment: number
  remuneratedRateOverrideEA?: number
  /** Date of the one-time delta. Missing means the first projected day. */
  oneTimeDeltaDateISO?: string
  /** First month for the recurring overlay. Missing keeps the legacy overlay day. */
  extraMonthlyStartISO?: string
  /** Last date for the recurring overlay. Missing means the end of the horizon. */
  extraMonthlyEndISO?: string
  /** One-time principal payment applied to a debt at the start of the scenario. */
  extraDebtOneTimePayment?: number
  /** Restricts the extra debt pool to one debt. Missing/auto spreads by rate. */
  extraDebtTargetId?: string
  ruleAdjustments?: Record<string, ScenarioRuleAdjustment>
  newDebt?: ScenarioNewDebt
  incomeDelay?: ScenarioIncomeDelay
}

export interface SavedScenario {
  id: string
  name: string
  patch: SimulationPatch
  createdAtISO: string
  updatedAtISO: string
}

export interface ScenarioLibrary {
  version: 1
  active: SimulationPatch | null
  /** Display name of the active scenario, kept separately from its patch. */
  activeName?: string
  saved: SavedScenario[]
}

export interface ScenarioDebtOutcome {
  debtId: string
  name: string
  /** Payoff date when the debt reaches zero inside the projection horizon. */
  payoffDateISO: string | null
  totalInterest: number
  totalPrincipal: number
}

/** A savings goal. Its progress is always the linked pocket balance. */
export interface Goal {
  vehicleRuleId?: string
  id: string
  title: string
  targetAmount: number
  /** Missing when the user has no deadline yet. */
  targetDateISO?: string
  /** Pocket that holds the saved money; deleting a goal keeps the pocket. */
  pocketId: PocketId
  createdAtISO: string
  status: 'active' | 'done' | 'archived'
  archivedAtISO?: string
}

/** One money movement recorded against a rule occurrence before it is fully paid. */
export interface OccurrencePartialPayment {
  id: string
  /** Unsigned COP amount; the sign comes from the occurrence kind. */
  amount: number
  pocketId: PocketId
  dateISO: string
  /** False when the cash was already in the reconciled balance (or absorbed by a later reconciliation); undoing this payment must not touch the pocket. */
  cashAffected: boolean
  /** True when this installment closed the occurrence with a total different from the programmed one. */
  closedWithAmount?: boolean
}

export interface FinancialState {
  schemaVersion: typeof SCHEMA_VERSION
  initialized: boolean
  anchorDateISO: string
  pendingSinceISO?: string
  lastReconciledAt?: string
  /** Date through which past daily yield has been incorporated in the pocket balance. */
  cashAccruedThroughISO?: string
  /** Ordered pockets; 'operating' is always present and cannot be archived. */
  pockets: Pocket[]
  liquidityFloor: number
  rules: MovementRule[]
  exceptions: Record<string, OccurrenceException>
  paidOccurrenceKeys: Record<string, boolean>
  paidOccurrenceAdjustments?: Record<string, { pocketId: PocketId; amount: number }>
  paidOccurrenceSnapshots?: Record<
    string,
    {
      title: string
      category: string
      kind: MovementKind
      amount: number
      pocketId: PocketId
      scheduledDateISO: string
      /** Date the payment was recorded. Missing on legacy data. */
      paidAtISO?: string
      /** True when paidAtISO was reconstructed from scheduledDateISO. */
      paidDateEstimated?: boolean
      /** Signed programmed total frozen at the first partial payment. Legacy snapshots omit it and imply expectedAmount === amount. */
      expectedAmount?: number
      /** Original programmed total frozen at the first partial, preserved even when a later closeWithAmount changes expectedAmount. */
      programmedAmount?: number
      /** Promised date for the remaining balance while the occurrence is partially paid. */
      remainingExpectedDateISO?: string
      vehicleId?: string
      vehicleExpenseKind?: VehicleExpenseKind
    }
  >
  /** Partial payments per occurrence key. Present only while/after an occurrence receives money in installments; full payments keep using the snapshot/adjustment pair above. */
  paidOccurrencePartials?: Record<string, OccurrencePartialPayment[]>
  /** Actual cash movements. Optional so older in-memory fixtures keep working. */
  ledger?: LedgerEntry[]
  transfers: PocketTransfer[]
  debts: Debt[]
  receivables: Receivable[]
  /** Savings goals. Optional so v3 documents normalize without a rebuild. */
  goals?: Goal[]
  /** Registered vehicles. Optional so older documents load unchanged. */
  vehicles?: Vehicle[]
  /** Optional employment profile for Colombian social benefits. */
  payroll?: PayrollProfile
  /** Optional employer payroll state used in the business profile. */
  businessPayroll?: BusinessPayrollState
}

export type ThemeMode = 'light' | 'dark' | 'auto'

/** Simple hides scenarios, rates, occurrences and legal payroll details. */
export type ExperienceMode = 'simple' | 'advanced'

/** Monthly envelope for one expense category. */
export interface Budget {
  category: string
  monthlyLimit: number
}

export interface AppPreferences {
  themeMode: ThemeMode
  defaultHorizonDays: 90 | 365
  /** Android-only. Keeps the quick-add bubble above other apps. */
  quickAddOverlayEnabled: boolean
  /** Copy and surface density. New installs start simple. */
  experience: ExperienceMode
  /** False until the first load decides simple vs advanced for this install. */
  experienceChosen: boolean
  /** Paydays chosen when no salary rule exists yet, e.g. [15, 30]. */
  payCycleDays?: number[]
  /** Set after the onboarding flow or when the user skips it. */
  onboardingDismissed: boolean
  /** Closing period keys the user already reviewed, newest last. */
  closingsSeen?: string[]
  /** Monthly expense envelopes. Optional so old preferences keep loading. */
  budgets?: Budget[]
  /** Whether scheduled reminder notifications are enabled. */
  remindersEnabled?: boolean
  /** Hide COP amounts from reminder bodies. */
  hideAmountsInNotifications?: boolean
  /** Opt-in pinned/promoted live surfaces (Android Live Updates, iOS Live Activities). */
  liveActivitiesEnabled?: boolean
}

/** Legal parameters a user can override for one calendar year. */
export interface PayrollParametersOverride {
  smmlv?: number
  transportAllowance?: number
  uvt?: number
}

/**
 * A payroll payment this app scheduled as a normal income rule. The amount the
 * module last wrote is kept next to the rule so a manual edit is respected on
 * the next sync.
 */
export interface PayrollScheduledRule {
  periodKey: string
  concept: 'prima_junio' | 'prima_diciembre' | 'intereses'
  ruleId: string
  amount: number
  dateISO: string
  /** Last amount written by the payroll module. */
  syncedAmount: number
  /** The user changed the rule and the sync must not overwrite it. */
  manualOverride?: boolean
}

export interface PayrollScheduleSettings {
  prima: boolean
  intereses: boolean
  cesantiasReminder: boolean
  pocketId: PocketId
}

/**
 * Local employment profile used to estimate Colombian social benefits. It is
 * optional so documents written before this feature keep loading unchanged.
 * The salary is always resolved to a gross monthly amount before calculating.
 */
/**
 * One stretch of the salary history: from `effectiveFromISO` (inclusive) the
 * monthly salary is `monthlyAmount`, expressed in the profile's
 * `salaryInputMode` units (gross or net) like `manualMonthlySalary`.
 */
export interface PayrollSalaryChange {
  effectiveFromISO: string
  monthlyAmount: number
}

export interface PayrollProfile {
  version: 1
  enabled: boolean
  /** Whether the salary comes from detected income rules or a manual value. */
  salaryMode: 'detected' | 'manual'
  /** Rules selected as salary sources when `salaryMode === 'detected'`. */
  salaryRuleIds: string[]
  /** Value typed by the user in `salaryInputMode` units. */
  manualMonthlySalary?: number
  /** Whether the typed or detected salary is gross or net (take-home). */
  salaryInputMode: 'gross' | 'net'
  /**
   * Dated salary stretches, ascending by `effectiveFromISO`. When present
   * (and non-empty) this is the source of truth for benefits calculations and
   * each accrual period is prorated across the stretches it spans. Absent or
   * empty keeps the legacy single-salary behaviour.
   */
  salaryHistory?: PayrollSalaryChange[]
  employmentStartISO: string
  employmentStartSource: 'salary' | 'manual'
  /** Average commissions, overtime or habitual bonuses included in the base. */
  variableMonthlyPay: number
  transportAllowanceMode: 'auto' | 'manual' | 'none'
  manualTransportAllowance?: number
  /** Optional monthly withholding; the app never estimates it automatically. */
  monthlyWithholding?: number
  /** Business days already taken, keyed by year (YYYY). */
  vacationTakenByYear: Record<string, number>
  /** Business days carried over from previous years. */
  vacationCarryoverDays: number
  /** Per-year legal parameter overrides, keyed by year (YYYY). */
  parametersOverrides: Record<string, PayrollParametersOverride>
  /** Cesantías periods the user marked as deposited (periodKey → ISO date). */
  cesantiasAcknowledged: Record<string, string>
  /** Periods the user deleted on purpose; the sync must not recreate them. */
  dismissedPeriodKeys: string[]
  schedule: PayrollScheduleSettings
  scheduled: PayrollScheduledRule[]
  createdAtISO: string
  updatedAtISO: string
}

export interface DailyProjectionPoint {
  dateISO: string
  /** Balance of the protected operating pocket. Compatibility field. */
  operatingBalance: number
  /** Total balance outside the operating pocket. Compatibility field. */
  remuneratedBalance: number
  /** Per-pocket balances at the end of the day. */
  pocketBalances: Record<PocketId, number>
  total: number
  belowFloor: boolean
}

export type TimelineEventSource =
  | 'rule'
  | 'card_purchase'
  | 'debt'
  | 'receivable'
  | 'transfer'
  | 'yield'
  | 'scenario'

export interface TimelineEvent {
  id: string
  key: string
  /** Date at which the event is included in the projection. */
  dateISO: string
  /** Actual due or scheduled date, including an occurrence override. */
  scheduledDateISO: string
  originalDateISO: string
  source: TimelineEventSource
  kind: 'income' | 'expense' | 'transfer'
  title: string
  category: string
  amount: number
  pocketId: PocketId
  toPocketId?: PocketId
  ruleId?: string
  debtId?: string
  cardPlanId?: string
  installmentsTotal?: number
  receivableId?: string
  transferId?: string
  paid: boolean
  skipped: boolean
  isException: boolean
  /** Signed programmed total. Present on partially paid occurrences. */
  expectedAmount?: number
  /** Signed amount already received/recorded against this occurrence. Present on partially paid occurrences. */
  paidAmount?: number
  /** Signed amount still missing (expectedAmount - paidAmount). Present on partially paid occurrences. */
  remainingAmount?: number
  historicalAmountUnknown?: boolean
  historicalDetailsUnknown?: boolean
  interestAmount?: number
  principalAmount?: number
  /** Extra principal contributed by the active scenario inside a debt payment. */
  scenarioExtraAmount?: number
  /** Running projection including pending events, even for a paid row. */
  balanceAfter: number
}

export interface FloorBreachAlert {
  dateISO: string
  projectedTotal: number
  liquidityFloor: number
  deficit: number
}

export interface ProjectionOptions {
  startDateISO: string
  horizonDays: number
  simulation?: SimulationPatch
  /** Defaults to true. When false, points is empty but every summary is still computed. */
  includePoints?: boolean
  /** Defaults to true. When false, timelineEvents is empty and balances are unaffected. */
  includeTimelineEvents?: boolean
}

export interface ProjectionResult {
  /** The requested projection exceeded the range in which COP amounts are exact. */
  error?: string
  points: DailyProjectionPoint[]
  timelineEvents: TimelineEvent[]
  floorBreaches: FloorBreachAlert[]
  lowestPoint: DailyProjectionPoint | null
  projectedEndTotal: number
  projectedTotalInterestEarned: number
  /** Per-debt payoff and interest inside the horizon. */
  debtOutcomes?: ScenarioDebtOutcome[]
}

export interface DebtScheduleRow {
  monthIndex: number
  dateISO: string
  startingBalance: number
  payment: number
  interest: number
  principal: number
  endingBalance: number
}

export interface DebtScheduleResult {
  rows: DebtScheduleRow[]
  payoffMonths: number | null
  totalInterest: number
  negativeAmortization: boolean
}

export interface ExtraPaymentSimulation {
  /** Null means the debt does not reach zero within the simulation horizon. */
  baselineMonths: number | null
  simulatedMonths: number | null
  monthsSaved: number | null
  baselineInterest: number | null
  simulatedInterest: number | null
  interestSaved: number | null
  horizonMonths: number
  cappedExtraAmount: number
}

export interface ReconcileBalanceInput {
  /** Target balances by pocket id. Omitted pockets keep their current balance. */
  pocketBalances?: Record<PocketId, number>
  /** Total cash across all pockets. Adjusts the operating pocket to match. */
  totalBalance?: number
}

export type BackupTransferMemoryRow = TransferEvidence | { account: string; name: string }

export interface BackupExtras {
  profileName?: string
  recurrence?: RecurrenceDocument
  transferMemory?: BackupTransferMemoryRow[]
}

export type ImportBackupResult =
  | {
      ok: true
      state: FinancialState
      preferences?: AppPreferences
      profileName?: string
      recurrence?: RecurrenceDocument
      transferMemory?: BackupTransferMemoryRow[]
    }
  | { ok: false; error: string }
