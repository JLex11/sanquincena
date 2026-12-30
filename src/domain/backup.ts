import { sanitizeBudgets } from './budgets'
import { normalizeBusinessPayrollState } from './businessPayroll/types'
import { isDebtCardPreset } from './debtCardPresets'
import { addDaysISO, daysBetweenISO, todayISODate } from './format'
import { normalizePayrollProfile } from './payroll/normalize'
import {
  createDefaultPockets,
  normalizePocketAccountRef,
  normalizePocketName,
  OPERATING_POCKET_ID,
  validatePocketAccountRef,
  validatePocketName,
  validatePocketQrFileName,
} from './pockets'
import { normalizeDebtorName } from './receivable'
import {
  RECURRENCE_SCHEMA_VERSION,
  type RecurrenceDecision,
  type RecurrenceDecisionKind,
  type RecurrenceDocument,
} from './recurrence/types'
import {
  type AppliedPlanInstallment,
  type AppPreferences,
  type BackupExtras,
  type BackupTransferMemoryRow,
  type Budget,
  type CardInstallmentPlan,
  type CardPaymentStrategy,
  type Debt,
  type DebtKind,
  type DebtStatementOverride,
  type ExtraPaymentRecord,
  type FinancialState,
  type Goal,
  type ImportBackupResult,
  type LedgerEntry,
  type LedgerEntryKind,
  type MovementFrequency,
  type MovementKind,
  type MovementRule,
  type OccurrenceException,
  type Pocket,
  type PocketDeltas,
  type PocketId,
  type PocketTransfer,
  type Receivable,
  type ReceivableCollectionRecord,
  SCHEMA_VERSION,
  type ThemeMode,
  type VehicleExpenseKind,
} from './types'
import { ISO_DATE_RE, isValidISODate } from './validation'
import { sanitizeVehicles } from './vehicles'

const VALID_KINDS: ReadonlySet<string> = new Set<MovementKind>(['income', 'expense'])
const VALID_FREQUENCIES: ReadonlySet<string> = new Set<MovementFrequency>([
  'once',
  'weekly',
  'biweekly',
  'semimonthly',
  'monthly',
  'semiannual',
  'annual',
  'monthly_buffer',
])
const VALID_VEHICLE_EXPENSE_KINDS: ReadonlySet<string> = new Set([
  'soat',
  'tecno',
  'impuesto',
  'gasolina',
  'mantenimiento',
  'seguro',
  'parqueadero',
  'otro',
])
const VALID_DEBT_KINDS: ReadonlySet<string> = new Set<DebtKind>(['credit_card', 'loan'])
const VALID_CARD_STRATEGIES: ReadonlySet<string> = new Set<CardPaymentStrategy>([
  'fixed',
  'minimum_estimated',
  'full_cycle',
])
const VALID_THEME_MODES: ReadonlySet<string> = new Set<ThemeMode>(['light', 'dark', 'auto'])
const FORBIDDEN_RECORD_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
])
const VALID_LEDGER_KINDS: ReadonlySet<string> = new Set<LedgerEntryKind>([
  'expense_refund',
  'expense_refund_reversal',
  'opening_balance',
  'rule_payment',
  'rule_payment_reversal',
  'card_purchase',
  'card_purchase_reversal',
  'debt_payment',
  'debt_payment_reversal',
  'receivable_disbursement',
  'receivable_disbursement_reversal',
  'receivable_collection',
  'receivable_collection_reversal',
  'pocket_transfer',
  'yield_accrual',
  'balance_adjustment',
])

/** v3 documents migrate to v4 by adding an empty goals list. Older versions do not. */
const OUTDATED_SCHEMA_ERROR = 'Respaldo de una versión anterior; solo se migra desde la versión 3.'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(obj, key)
}

function isFiniteNumber(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value) <= Number.MAX_SAFE_INTEGER
  )
}

function amountsAgree(actual: number, expected: number, ...operands: number[]): boolean {
  if (actual === expected) return true
  let allIntegers = Number.isInteger(actual) && Number.isInteger(expected)
  let scale = Math.max(1, Math.abs(actual), Math.abs(expected))
  for (const operand of operands) {
    if (!Number.isInteger(operand)) allIntegers = false
    const magnitude = Math.abs(operand)
    if (magnitude > scale) scale = magnitude
  }
  if (allIntegers) return false
  const tolerance = Math.min(0.01, Math.max(1e-9, Number.EPSILON * scale * 4))
  return Math.abs(actual - expected) <= tolerance
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function isFastISODate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE_RE.test(value)
}

function isFastPocket(value: unknown): value is Pocket {
  if (!isPlainObject(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim() !== '' &&
    typeof value.name === 'string' &&
    value.name.trim() !== '' &&
    isFiniteNumber(value.balance) &&
    isFiniteNumber(value.rateEA) &&
    value.rateEA >= 0 &&
    (value.system === undefined || typeof value.system === 'boolean') &&
    (value.archived === undefined || typeof value.archived === 'boolean') &&
    isFastISODate(value.createdAtISO)
  )
}

/** Per-pocket deltas must be a plain object with finite amounts for known pockets. */
function isFastPocketDeltas(value: unknown, pocketIds: ReadonlySet<string>): value is PocketDeltas {
  if (!isPlainObject(value)) return false
  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue
    if (FORBIDDEN_RECORD_KEYS.has(key) || !pocketIds.has(key)) return false
    if (!isFiniteNumber(value[key])) return false
  }
  return true
}

function hasSubscriptionFlag(value: Record<string, unknown>): boolean {
  return (
    hasOwn(value, 'subscription') &&
    value.subscription === true &&
    value.kind === 'expense' &&
    (value.frequency === 'monthly' || value.frequency === 'semiannual')
  )
}

function isFastRule(value: unknown, pocketIds: ReadonlySet<string>): value is MovementRule {
  if (!isPlainObject(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim() !== '' &&
    typeof value.title === 'string' &&
    typeof value.kind === 'string' &&
    VALID_KINDS.has(value.kind) &&
    isFiniteNumber(value.amount) &&
    typeof value.frequency === 'string' &&
    VALID_FREQUENCIES.has(value.frequency) &&
    (value.subscription === undefined || hasSubscriptionFlag(value)) &&
    isFastISODate(value.startDateISO) &&
    (value.endDateISO === undefined || isFastISODate(value.endDateISO)) &&
    (value.dayOfMonth === undefined || isIntInRange(value.dayOfMonth, 1, 31)) &&
    (value.savingsLeadDays === undefined || isIntInRange(value.savingsLeadDays, 1, 365)) &&
    (value.semimonthlyDays === undefined ||
      (Array.isArray(value.semimonthlyDays) &&
        value.semimonthlyDays.length === 2 &&
        isIntInRange(value.semimonthlyDays[0], 1, 31) &&
        isIntInRange(value.semimonthlyDays[1], 1, 31))) &&
    typeof value.pocketId === 'string' &&
    pocketIds.has(value.pocketId) &&
    typeof value.category === 'string' &&
    typeof value.active === 'boolean' &&
    (value.vehicleId === undefined ||
      (typeof value.vehicleId === 'string' && value.vehicleId.trim() !== '')) &&
    (value.vehicleExpenseKind === undefined ||
      (typeof value.vehicleExpenseKind === 'string' &&
        VALID_VEHICLE_EXPENSE_KINDS.has(value.vehicleExpenseKind))) &&
    (value.foreignAmount === undefined ||
      (isFiniteNumber(value.foreignAmount) && value.foreignAmount >= 0)) &&
    (value.foreignCurrency === undefined || value.foreignCurrency === 'USD') &&
    (value.exchangeRate === undefined ||
      (isFiniteNumber(value.exchangeRate) && value.exchangeRate >= 0))
  )
}

function isFastLedgerEntry(value: unknown, pocketIds: ReadonlySet<string>): value is LedgerEntry {
  if (!isPlainObject(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim() !== '' &&
    typeof value.kind === 'string' &&
    VALID_LEDGER_KINDS.has(value.kind) &&
    isFastISODate(value.effectiveDateISO) &&
    isFastISODate(value.recordedDateISO) &&
    isFiniteNumber(value.amount) &&
    isFastPocketDeltas(value.pocketDeltas, pocketIds) &&
    typeof value.cashAffected === 'boolean' &&
    typeof value.title === 'string' &&
    typeof value.category === 'string' &&
    (value.vehicleId === undefined ||
      (typeof value.vehicleId === 'string' && value.vehicleId.trim() !== '')) &&
    (value.vehicleExpenseKind === undefined ||
      (typeof value.vehicleExpenseKind === 'string' &&
        VALID_VEHICLE_EXPENSE_KINDS.has(value.vehicleExpenseKind)))
  )
}

function isDebtStatementSyncs(value: unknown): value is NonNullable<Debt['statementSyncs']> {
  if (!Array.isArray(value)) return false
  const ids = new Set<string>()
  for (const item of value) {
    if (
      !isPlainObject(item) ||
      typeof item.id !== 'string' ||
      item.id.trim() === '' ||
      ids.has(item.id) ||
      !isValidISODate(item.dateISO) ||
      !isValidISODate(item.nextPaymentDateISO) ||
      item.nextPaymentDateISO < item.dateISO ||
      !isFiniteNumber(item.previousBalance) ||
      item.previousBalance < 0 ||
      !isFiniteNumber(item.balance) ||
      !Number.isSafeInteger(item.balance) ||
      item.balance <= 0
    )
      return false
    ids.add(item.id)
  }
  return true
}

function isFastDebt(value: unknown): value is Debt {
  if (!isPlainObject(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    (value.creditor === undefined ||
      (typeof value.creditor === 'string' &&
        value.creditor === normalizeDebtorName(value.creditor) &&
        !!value.creditor)) &&
    typeof value.kind === 'string' &&
    VALID_DEBT_KINDS.has(value.kind) &&
    isFiniteNumber(value.balance) &&
    isFiniteNumber(value.monthlyPayment) &&
    isFiniteNumber(value.annualRateEA) &&
    isIntInRange(value.cutoffDay, 1, 31) &&
    isIntInRange(value.paymentDay, 1, 31) &&
    Array.isArray(value.extraPayments) &&
    typeof value.active === 'boolean' &&
    (value.scheduleStartDateISO === undefined || isFastISODate(value.scheduleStartDateISO)) &&
    (value.payments === undefined || Array.isArray(value.payments)) &&
    (value.statementSyncs === undefined || isDebtStatementSyncs(value.statementSyncs)) &&
    (value.paymentStrategy === undefined ||
      (typeof value.paymentStrategy === 'string' &&
        VALID_CARD_STRATEGIES.has(value.paymentStrategy))) &&
    (value.minimumTermMonths === undefined || isIntInRange(value.minimumTermMonths, 1, 120)) &&
    (value.cardLast4 === undefined || typeof value.cardLast4 === 'string') &&
    (value.installmentPlans === undefined || Array.isArray(value.installmentPlans)) &&
    (value.currentStatementOverride === undefined ||
      isPlainObject(value.currentStatementOverride)) &&
    // Cosmetic field: any string passes the fast path (unknown preset ids
    // resolve by index in the UI); a non-string is malformed data.
    (value.colorPreset === undefined || typeof value.colorPreset === 'string') &&
    (value.monthlyManagementFee === undefined ||
      (isFiniteNumber(value.monthlyManagementFee) && value.monthlyManagementFee >= 0)) &&
    (value.monthlyInsuranceFee === undefined ||
      (isFiniteNumber(value.monthlyInsuranceFee) && value.monthlyInsuranceFee >= 0))
  )
}

function isFastReceivable(value: unknown): value is Receivable {
  if (!isPlainObject(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.debtor === 'string' &&
    typeof value.title === 'string' &&
    isFiniteNumber(value.amount) &&
    isFastISODate(value.expectedDateISO) &&
    typeof value.includedInProjection === 'boolean' &&
    typeof value.collected === 'boolean' &&
    (value.contactPhone === undefined || typeof value.contactPhone === 'string')
  )
}

function isFastGoal(value: unknown, pocketIds: ReadonlySet<string>): value is Goal {
  if (!isPlainObject(value)) return false
  return (
    (value.vehicleRuleId === undefined ||
      (typeof value.vehicleRuleId === 'string' && value.vehicleRuleId.trim() !== '')) &&
    typeof value.id === 'string' &&
    value.id.trim() !== '' &&
    typeof value.title === 'string' &&
    value.title.trim() !== '' &&
    isFiniteNumber(value.targetAmount) &&
    value.targetAmount >= 0 &&
    (value.targetDateISO === undefined || isFastISODate(value.targetDateISO)) &&
    typeof value.pocketId === 'string' &&
    pocketIds.has(value.pocketId) &&
    isFastISODate(value.createdAtISO) &&
    (value.status === 'active' || value.status === 'done' || value.status === 'archived') &&
    (value.archivedAtISO === undefined || isFastISODate(value.archivedAtISO))
  )
}

function isFastTransfer(value: unknown, pocketIds: ReadonlySet<string>): value is PocketTransfer {
  if (!isPlainObject(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.from === 'string' &&
    pocketIds.has(value.from) &&
    typeof value.to === 'string' &&
    pocketIds.has(value.to) &&
    isFiniteNumber(value.amount) &&
    isFastISODate(value.dateISO) &&
    (value.note === undefined || typeof value.note === 'string') &&
    (value.completedAtISO === undefined || isFastISODate(value.completedAtISO))
  )
}

function isFastException(value: unknown): value is OccurrenceException {
  if (!isPlainObject(value)) return false
  return (
    typeof value.key === 'string' &&
    typeof value.ruleId === 'string' &&
    isFastISODate(value.originalDateISO) &&
    (value.skipped === undefined || typeof value.skipped === 'boolean') &&
    (value.overrideAmount === undefined || isFiniteNumber(value.overrideAmount)) &&
    (value.overrideDateISO === undefined || isFastISODate(value.overrideDateISO)) &&
    (value.overrideTitle === undefined || typeof value.overrideTitle === 'string')
  )
}

function isFastSnapshot(value: unknown, pocketIds: ReadonlySet<string>): boolean {
  if (!isPlainObject(value)) return false
  return (
    typeof value.title === 'string' &&
    typeof value.category === 'string' &&
    typeof value.kind === 'string' &&
    VALID_KINDS.has(value.kind) &&
    isFiniteNumber(value.amount) &&
    typeof value.pocketId === 'string' &&
    pocketIds.has(value.pocketId) &&
    isFastISODate(value.scheduledDateISO) &&
    (value.paidAtISO === undefined || isFastISODate(value.paidAtISO)) &&
    (value.paidDateEstimated === undefined || typeof value.paidDateEstimated === 'boolean') &&
    (value.expectedAmount === undefined || isFiniteNumber(value.expectedAmount)) &&
    (value.programmedAmount === undefined || isFiniteNumber(value.programmedAmount)) &&
    (value.remainingExpectedDateISO === undefined ||
      isFastISODate(value.remainingExpectedDateISO)) &&
    (value.vehicleId === undefined ||
      (typeof value.vehicleId === 'string' && value.vehicleId.trim() !== '')) &&
    (value.vehicleExpenseKind === undefined ||
      (typeof value.vehicleExpenseKind === 'string' &&
        VALID_VEHICLE_EXPENSE_KINDS.has(value.vehicleExpenseKind)))
  )
}

function isFastPartial(value: unknown, pocketIds: ReadonlySet<string>): boolean {
  if (!isPlainObject(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    isFiniteNumber(value.amount) &&
    value.amount > 0 &&
    typeof value.pocketId === 'string' &&
    pocketIds.has(value.pocketId) &&
    isFastISODate(value.dateISO) &&
    typeof value.cashAffected === 'boolean' &&
    (value.closedWithAmount === undefined || typeof value.closedWithAmount === 'boolean')
  )
}

function isFastAdjustment(value: unknown, pocketIds: ReadonlySet<string>): boolean {
  if (!isPlainObject(value)) return false
  return (
    typeof value.pocketId === 'string' &&
    pocketIds.has(value.pocketId) &&
    isFiniteNumber(value.amount)
  )
}

function hasOnlyBooleanValues(record: Record<string, unknown>): boolean {
  for (const key in record) {
    if (!Object.hasOwn(record, key)) continue
    if (typeof record[key] !== 'boolean') return false
  }
  return true
}

/**
 * Fast path for the local document this app writes itself. It keeps the
 * document identity (no rebuild) and validates the shape projection, actions
 * and persistence rely on. Backups still go through importBackupJson, which
 * validates every field.
 */
export function parseStoredFinancialState(rawJson: string): FinancialState | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    return undefined
  }
  if (!isPlainObject(parsed)) return undefined
  // Backup envelopes ({ state, preferences }) take the strict path.
  if (hasOwn(parsed, 'state')) return undefined
  if (parsed.schemaVersion !== SCHEMA_VERSION) return undefined
  if (typeof parsed.initialized !== 'boolean') return undefined
  if (!isValidISODate(parsed.anchorDateISO)) return undefined
  if (parsed.pendingSinceISO !== undefined && !isValidISODate(parsed.pendingSinceISO)) {
    return undefined
  }
  if (parsed.cashAccruedThroughISO !== undefined && !isValidISODate(parsed.cashAccruedThroughISO)) {
    return undefined
  }
  if (parsed.lastReconciledAt !== undefined && typeof parsed.lastReconciledAt !== 'string') {
    return undefined
  }
  if (!Array.isArray(parsed.pockets) || parsed.pockets.length === 0) return undefined
  const pocketIds = new Set<string>()
  let hasOperatingPocket = false
  for (const pocket of parsed.pockets) {
    if (!isFastPocket(pocket)) return undefined
    if (pocketIds.has(pocket.id)) return undefined
    pocketIds.add(pocket.id)
    if (pocket.id === OPERATING_POCKET_ID) {
      if (pocket.system !== true || pocket.archived === true || pocket.rateEA !== 0) {
        return undefined
      }
      hasOperatingPocket = true
    }
  }
  if (!hasOperatingPocket) return undefined
  if (!isFiniteNumber(parsed.liquidityFloor) || parsed.liquidityFloor < 0) return undefined
  if (!Array.isArray(parsed.rules)) return undefined
  for (const rule of parsed.rules) {
    if (!isFastRule(rule, pocketIds)) return undefined
  }
  if (!isPlainObject(parsed.exceptions)) return undefined
  for (const key in parsed.exceptions) {
    if (!Object.hasOwn(parsed.exceptions, key)) continue
    const exception = parsed.exceptions[key]
    if (!isFastException(exception)) return undefined
    if (exception.key !== key || key !== `${exception.ruleId}:${exception.originalDateISO}`) {
      return undefined
    }
  }
  if (!isPlainObject(parsed.paidOccurrenceKeys)) return undefined
  if (!hasOnlyBooleanValues(parsed.paidOccurrenceKeys)) return undefined
  if (parsed.paidOccurrenceAdjustments !== undefined) {
    if (!isPlainObject(parsed.paidOccurrenceAdjustments)) return undefined
    for (const key in parsed.paidOccurrenceAdjustments) {
      if (!Object.hasOwn(parsed.paidOccurrenceAdjustments, key)) continue
      if (!isFastAdjustment(parsed.paidOccurrenceAdjustments[key], pocketIds)) return undefined
    }
  }
  if (parsed.paidOccurrencePartials !== undefined) {
    if (!isPlainObject(parsed.paidOccurrencePartials)) return undefined
    for (const key in parsed.paidOccurrencePartials) {
      if (!Object.hasOwn(parsed.paidOccurrencePartials, key)) continue
      const partials = parsed.paidOccurrencePartials[key]
      if (!Array.isArray(partials) || partials.length === 0) return undefined
      for (const partial of partials) {
        if (!isFastPartial(partial, pocketIds)) return undefined
      }
    }
  }
  if (parsed.paidOccurrenceSnapshots !== undefined) {
    if (!isPlainObject(parsed.paidOccurrenceSnapshots)) return undefined
    for (const key in parsed.paidOccurrenceSnapshots) {
      if (!Object.hasOwn(parsed.paidOccurrenceSnapshots, key)) continue
      if (!isFastSnapshot(parsed.paidOccurrenceSnapshots[key], pocketIds)) return undefined
      const partialsForKey = parsed.paidOccurrencePartials?.[key]
      if (
        parsed.paidOccurrenceKeys[key] !== true &&
        !(Array.isArray(partialsForKey) && partialsForKey.length > 0)
      )
        return undefined
      // A snapshot backing partial payments must carry a usable frozen total;
      // without it the occurrence could never accept another installment.
      if (Array.isArray(partialsForKey) && partialsForKey.length > 0) {
        const snap = parsed.paidOccurrenceSnapshots[key] as Record<string, unknown>
        const expected = snap.expectedAmount
        if (
          !isFiniteNumber(expected) ||
          expected === 0 ||
          (snap.kind === 'income' && (expected as number) < 0) ||
          (snap.kind === 'expense' && (expected as number) > 0)
        )
          return undefined
      }
    }
  }
  if (!Array.isArray(parsed.ledger)) return undefined
  for (const entry of parsed.ledger) {
    if (!isFastLedgerEntry(entry, pocketIds)) return undefined
  }
  if (!Array.isArray(parsed.transfers)) return undefined
  for (const transfer of parsed.transfers) {
    if (!isFastTransfer(transfer, pocketIds)) return undefined
  }
  if (!Array.isArray(parsed.debts)) return undefined
  for (const debt of parsed.debts) {
    if (!isFastDebt(debt)) return undefined
  }
  if (!Array.isArray(parsed.receivables)) return undefined
  for (const receivable of parsed.receivables) {
    if (!isFastReceivable(receivable)) return undefined
  }
  if (parsed.vehicles !== undefined && !Array.isArray(parsed.vehicles)) return undefined
  if (parsed.vehicles !== undefined) parsed.vehicles = sanitizeVehicles(parsed.vehicles)
  if (parsed.businessPayroll !== undefined) {
    const normalizedBusinessPayroll = normalizeBusinessPayrollState(parsed.businessPayroll)
    if (normalizedBusinessPayroll !== undefined) {
      parsed.businessPayroll = normalizedBusinessPayroll
    } else {
      delete parsed.businessPayroll
    }
  }
  if (parsed.goals !== undefined) {
    if (!Array.isArray(parsed.goals)) return undefined
    const linked = new Set<string>()
    const occupied = new Set<string>()
    for (const goal of parsed.goals) {
      if (!isFastGoal(goal, pocketIds)) return undefined
      if (goal.status === 'active') {
        if (occupied.has(goal.pocketId)) return undefined
        occupied.add(goal.pocketId)
      }
      if (goal.vehicleRuleId !== undefined && goal.status !== 'archived') {
        if (
          linked.has(goal.vehicleRuleId) ||
          !parsed.rules.some((rule) => rule.id === goal.vehicleRuleId && rule.vehicleId) ||
          !parsed.pockets.some((p) => p.id === goal.pocketId && !p.system && !p.archived)
        )
          return undefined
        linked.add(goal.vehicleRuleId)
      }
    }
  }
  return parsed as unknown as FinancialState
}

export function createEmptyFinancialState(todayISO: string = todayISODate()): FinancialState {
  daysBetweenISO(todayISO, todayISO)
  return {
    schemaVersion: SCHEMA_VERSION,
    initialized: false,
    anchorDateISO: todayISO,
    pockets: createDefaultPockets(todayISO),
    liquidityFloor: 0,
    rules: [],
    exceptions: {},
    paidOccurrenceKeys: {},
    ledger: [],
    transfers: [],
    debts: [],
    receivables: [],
    goals: [],
    vehicles: [],
  }
}

export function createSampleFinancialState(todayISO: string = todayISODate()): FinancialState {
  daysBetweenISO(todayISO, todayISO)
  return {
    schemaVersion: SCHEMA_VERSION,
    initialized: true,
    anchorDateISO: todayISO,
    pockets: [
      {
        id: OPERATING_POCKET_ID,
        name: 'Cuenta operativa',
        balance: 1_850_000,
        rateEA: 0,
        system: true,
        createdAtISO: todayISO,
      },
      {
        id: 'remunerated',
        name: 'Bolsillo remunerado',
        balance: 4_200_000,
        rateEA: 0.11,
        createdAtISO: todayISO,
      },
    ],
    liquidityFloor: 1_200_000,
    ledger: [
      {
        id: 'le-1',
        kind: 'opening_balance',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: 6_050_000,
        pocketDeltas: { [OPERATING_POCKET_ID]: 1_850_000, remunerated: 4_200_000 },
        cashAffected: true,
        title: 'Saldo inicial',
        category: 'Apertura',
      },
      {
        // Historial de ejemplo ya incluido en el saldo inicial: permite ver
        // «cuánto rendí» y el filtro de rendimientos sin alterar los bolsillos.
        id: 'le-2',
        kind: 'yield_accrual',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: 12_345,
        pocketDeltas: {},
        cashAffected: false,
        title: 'Rendimiento abonado',
        category: 'Rendimientos',
      },
    ],
    rules: [
      {
        id: 'sample-sal-1',
        title: 'Salario quincena 1',
        kind: 'income',
        amount: 2_300_000,
        frequency: 'monthly',
        startDateISO: todayISO,
        dayOfMonth: 15,
        pocketId: 'operating',
        category: 'Ingresos',
        active: true,
      },
      {
        id: 'sample-sal-2',
        title: 'Salario quincena 2',
        kind: 'income',
        amount: 2_300_000,
        frequency: 'monthly',
        startDateISO: todayISO,
        dayOfMonth: 30,
        pocketId: 'operating',
        category: 'Ingresos',
        active: true,
      },
      {
        id: 'sample-prima',
        title: 'Prima legal de servicios',
        kind: 'income',
        amount: 2_300_000,
        frequency: 'semiannual',
        startDateISO: todayISO,
        dayOfMonth: 15,
        semiannualMonths: [6, 12],
        pocketId: 'operating',
        category: 'Prima',
        active: true,
      },
      {
        id: 'sample-arriendo',
        title: 'Arriendo vivienda',
        kind: 'expense',
        amount: 1_550_000,
        frequency: 'monthly',
        startDateISO: todayISO,
        dayOfMonth: 5,
        pocketId: 'operating',
        category: 'Vivienda',
        active: true,
      },
      {
        id: 'sample-servicios',
        title: 'Servicios e internet',
        kind: 'expense',
        amount: 380_000,
        frequency: 'monthly',
        startDateISO: todayISO,
        dayOfMonth: 12,
        pocketId: 'operating',
        category: 'Servicios',
        active: true,
      },
      {
        id: 'sample-colchon',
        title: 'Colchón de gastos variables',
        kind: 'expense',
        amount: 850_000,
        frequency: 'monthly_buffer',
        startDateISO: todayISO,
        dayOfMonth: 20,
        pocketId: 'operating',
        category: 'Variables',
        active: true,
      },
      {
        id: 'sample-once',
        title: 'SOAT y mantenimiento',
        kind: 'expense',
        amount: 620_000,
        frequency: 'once',
        startDateISO: addDaysISO(todayISO, 25),
        pocketId: 'operating',
        category: 'Transporte',
        active: true,
      },
    ],
    exceptions: {},
    paidOccurrenceKeys: {},
    transfers: [
      {
        id: 'sample-tr-1',
        from: 'operating',
        to: 'remunerated',
        amount: 500_000,
        dateISO: addDaysISO(todayISO, 10),
        note: 'Ahorro automático',
      },
    ],
    debts: [
      {
        id: 'sample-debt-1',
        name: 'Tarjeta de crédito',
        kind: 'credit_card',
        balance: 2_400_000,
        monthlyPayment: 450_000,
        annualRateEA: 0.28,
        cutoffDay: 20,
        paymentDay: 5,
        extraPayments: [],
        active: true,
      },
    ],
    receivables: [
      {
        id: 'sample-rec-1',
        debtor: 'Contacto de ejemplo',
        title: 'Reembolso compartido',
        amount: 350_000,
        expectedDateISO: addDaysISO(todayISO, 15),
        includedInProjection: true,
        collected: false,
      },
    ],
    goals: [],
  }
}

export function exportBackupJson(
  state: FinancialState,
  preferences?: AppPreferences,
  extras?: BackupExtras,
): string {
  const payload: {
    schemaVersion: typeof SCHEMA_VERSION
    exportedAt: string
    state: FinancialState
    preferences?: AppPreferences
    profileName?: string
    recurrence?: RecurrenceDocument
    transferMemory?: BackupTransferMemoryRow[]
  } = {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    state,
  }
  if (preferences !== undefined) {
    payload.preferences = preferences
  }
  if (extras?.profileName !== undefined) {
    const trimmed = extras.profileName.trim().slice(0, 48)
    if (trimmed !== '') payload.profileName = trimmed
  }
  if (extras?.recurrence !== undefined) {
    payload.recurrence = extras.recurrence
  }
  if (extras?.transferMemory !== undefined && extras.transferMemory.length > 0) {
    payload.transferMemory = extras.transferMemory
  }
  return JSON.stringify(payload, null, 2)
}

function validatePocket(
  raw: unknown,
  index: number,
): { ok: true; value: Pocket } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: `Bolsillo #${index + 1} inválido.` }
  }
  const id = hasOwn(raw, 'id') ? raw.id : undefined
  const name = hasOwn(raw, 'name') ? raw.name : undefined
  const balance = hasOwn(raw, 'balance') ? raw.balance : undefined
  const rateEA = hasOwn(raw, 'rateEA') ? raw.rateEA : undefined
  const system = hasOwn(raw, 'system') ? raw.system : undefined
  const archived = hasOwn(raw, 'archived') ? raw.archived : undefined
  const accountRefRaw = hasOwn(raw, 'accountRef') ? raw.accountRef : undefined
  const qrFileNameRaw = hasOwn(raw, 'qrFileName') ? raw.qrFileName : undefined
  const createdAtISO = hasOwn(raw, 'createdAtISO') ? raw.createdAtISO : undefined

  if (
    typeof id !== 'string' ||
    id.trim() === '' ||
    FORBIDDEN_RECORD_KEYS.has(id) ||
    id !== id.trim()
  ) {
    return { ok: false, error: `El bolsillo #${index + 1} no tiene identificador válido.` }
  }
  if (typeof name !== 'string') {
    return { ok: false, error: `El bolsillo "${id}" no tiene nombre válido.` }
  }
  const nameError = validatePocketName(name)
  if (nameError !== null) {
    return { ok: false, error: `Nombre inválido en bolsillo "${id}": ${nameError}` }
  }
  if (!isFiniteNumber(balance)) {
    return { ok: false, error: `Saldo inválido en bolsillo "${id}".` }
  }
  if (!isFiniteNumber(rateEA) || rateEA < 0) {
    return { ok: false, error: `Tasa E.A. inválida en bolsillo "${id}".` }
  }
  if (system !== undefined && typeof system !== 'boolean') {
    return { ok: false, error: `El campo "system" es inválido en bolsillo "${id}".` }
  }
  if (archived !== undefined && typeof archived !== 'boolean') {
    return { ok: false, error: `El campo "archived" es inválido en bolsillo "${id}".` }
  }
  if (!isValidISODate(createdAtISO)) {
    return { ok: false, error: `Fecha de creación inválida en bolsillo "${id}".` }
  }
  let accountRef: string | undefined
  if (accountRefRaw !== undefined) {
    if (typeof accountRefRaw !== 'string') {
      return { ok: false, error: `El número de cuenta del bolsillo "${id}" no es válido.` }
    }
    accountRef = normalizePocketAccountRef(accountRefRaw)
    if (accountRef === '') accountRef = undefined
  }
  if (accountRef !== undefined) {
    const accountRefError = validatePocketAccountRef(accountRef)
    if (accountRefError !== null) {
      return { ok: false, error: `El número de cuenta del bolsillo "${id}" no es válido.` }
    }
  }
  let qrFileName: string | undefined
  if (qrFileNameRaw !== undefined) {
    if (typeof qrFileNameRaw !== 'string') {
      return { ok: false, error: `El archivo QR del bolsillo "${id}" no es válido.` }
    }
    const trimmedQr = qrFileNameRaw.trim()
    if (trimmedQr !== '') {
      if (validatePocketQrFileName(trimmedQr) !== null) {
        return { ok: false, error: `El archivo QR del bolsillo "${id}" no es válido.` }
      }
      qrFileName = trimmedQr
    }
  }

  return {
    ok: true,
    value: {
      id,
      name: name.trim(),
      balance,
      rateEA,
      createdAtISO,
      ...(accountRef !== undefined ? { accountRef } : {}),
      ...(qrFileName !== undefined ? { qrFileName } : {}),
      ...(system !== undefined ? { system } : {}),
      ...(archived !== undefined ? { archived } : {}),
    },
  }
}

function validateRule(
  raw: unknown,
  index: number,
  pocketIds: ReadonlySet<string>,
  vehicleIds: ReadonlySet<string> = new Set(),
): { ok: true; value: MovementRule } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: `Regla #${index + 1} inválida.` }
  }
  const id = hasOwn(raw, 'id') ? raw.id : undefined
  const title = hasOwn(raw, 'title') ? raw.title : undefined
  const kind = hasOwn(raw, 'kind') ? raw.kind : undefined
  const amount = hasOwn(raw, 'amount') ? raw.amount : undefined
  const frequency = hasOwn(raw, 'frequency') ? raw.frequency : undefined
  const startDateISO = hasOwn(raw, 'startDateISO') ? raw.startDateISO : undefined
  const endDateISO = hasOwn(raw, 'endDateISO') ? raw.endDateISO : undefined
  const dayOfMonth = hasOwn(raw, 'dayOfMonth') ? raw.dayOfMonth : undefined
  const semimonthlyDays = hasOwn(raw, 'semimonthlyDays') ? raw.semimonthlyDays : undefined
  const semiannualMonths = hasOwn(raw, 'semiannualMonths') ? raw.semiannualMonths : undefined
  const pocketId = hasOwn(raw, 'pocketId') ? raw.pocketId : undefined
  const category = hasOwn(raw, 'category') ? raw.category : undefined
  const active = hasOwn(raw, 'active') ? raw.active : undefined
  const vehicleId = hasOwn(raw, 'vehicleId') ? raw.vehicleId : undefined
  const vehicleExpenseKind = hasOwn(raw, 'vehicleExpenseKind') ? raw.vehicleExpenseKind : undefined

  if (typeof id !== 'string' || id.trim() === '') {
    return { ok: false, error: `La regla #${index + 1} no tiene identificador válido.` }
  }
  if (typeof title !== 'string' || title.trim() === '') {
    return { ok: false, error: `La regla "${id}" requiere un título válido.` }
  }
  if (typeof kind !== 'string' || !VALID_KINDS.has(kind)) {
    return { ok: false, error: `Tipo de movimiento inválido en regla "${id}".` }
  }
  if (!isFiniteNumber(amount) || amount < 0) {
    return { ok: false, error: `El monto de la regla "${id}" debe ser un número no negativo.` }
  }
  if (typeof frequency !== 'string' || !VALID_FREQUENCIES.has(frequency)) {
    return { ok: false, error: `Frecuencia inválida en regla "${id}".` }
  }
  if (!isValidISODate(startDateISO)) {
    return { ok: false, error: `Fecha de inicio inválida en regla "${id}".` }
  }
  if (endDateISO !== undefined && !isValidISODate(endDateISO)) {
    return { ok: false, error: `Fecha de fin inválida en regla "${id}".` }
  }
  if (dayOfMonth !== undefined && !isIntInRange(dayOfMonth, 1, 31)) {
    return { ok: false, error: `Día del mes inválido en regla "${id}".` }
  }
  let validSemimonthly: [number, number] | undefined
  if (semimonthlyDays !== undefined) {
    if (
      !Array.isArray(semimonthlyDays) ||
      semimonthlyDays.length !== 2 ||
      !isIntInRange(semimonthlyDays[0], 1, 31) ||
      !isIntInRange(semimonthlyDays[1], 1, 31)
    ) {
      return { ok: false, error: `Días quincenales inválidos en regla "${id}".` }
    }
    validSemimonthly = [semimonthlyDays[0], semimonthlyDays[1]]
  }
  let validSemiannual: [number, number] | undefined
  if (semiannualMonths !== undefined) {
    if (
      !Array.isArray(semiannualMonths) ||
      semiannualMonths.length !== 2 ||
      !isIntInRange(semiannualMonths[0], 1, 12) ||
      !isIntInRange(semiannualMonths[1], 1, 12)
    ) {
      return { ok: false, error: `Meses semestrales inválidos en regla "${id}".` }
    }
    validSemiannual = [semiannualMonths[0], semiannualMonths[1]]
  }
  if (typeof pocketId !== 'string' || !pocketIds.has(pocketId)) {
    return { ok: false, error: `Bolsillo inválido en regla "${id}".` }
  }
  if (typeof category !== 'string') {
    return { ok: false, error: `Categoría inválida en regla "${id}".` }
  }
  if (typeof active !== 'boolean') {
    return { ok: false, error: `Estado activo inválido en regla "${id}".` }
  }

  const rule: MovementRule = {
    id,
    title,
    kind: kind as MovementKind,
    amount,
    frequency: frequency as MovementFrequency,
    startDateISO,
    pocketId: pocketId as PocketId,
    category,
    active,
  }
  if (hasSubscriptionFlag(raw)) rule.subscription = true
  if (endDateISO !== undefined) rule.endDateISO = endDateISO
  if (dayOfMonth !== undefined) rule.dayOfMonth = dayOfMonth
  if (validSemimonthly !== undefined) rule.semimonthlyDays = validSemimonthly
  if (validSemiannual !== undefined) rule.semiannualMonths = validSemiannual
  // A dangling vehicle link is dropped, never a reason to reject the rule.
  if (typeof vehicleId === 'string' && vehicleId.trim() !== '' && vehicleIds.has(vehicleId)) {
    rule.vehicleId = vehicleId
    if (isIntInRange(raw.savingsLeadDays, 1, 365)) rule.savingsLeadDays = raw.savingsLeadDays
    if (
      typeof vehicleExpenseKind === 'string' &&
      VALID_VEHICLE_EXPENSE_KINDS.has(vehicleExpenseKind)
    ) {
      rule.vehicleExpenseKind = vehicleExpenseKind as VehicleExpenseKind
    }
  }

  // Optional foreign currency (USD) with manual TRM; tolerate absent or drop invalid values.
  if (isFiniteNumber(raw.foreignAmount) && raw.foreignAmount > 0) {
    rule.foreignAmount = raw.foreignAmount
  }
  if (raw.foreignCurrency === 'USD') {
    rule.foreignCurrency = 'USD'
  }
  if (isFiniteNumber(raw.exchangeRate) && raw.exchangeRate > 0) {
    rule.exchangeRate = raw.exchangeRate
  }

  return { ok: true, value: rule }
}

function validateExtraPayment(
  raw: unknown,
  debtId: string,
  index: number,
): { ok: true; value: ExtraPaymentRecord } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: `Abono extra #${index + 1} inválido en deuda "${debtId}".` }
  }
  const id = hasOwn(raw, 'id') ? raw.id : undefined
  const dateISO = hasOwn(raw, 'dateISO') ? raw.dateISO : undefined
  const amount = hasOwn(raw, 'amount') ? raw.amount : undefined
  const deductFromOperating = hasOwn(raw, 'deductFromOperating')
    ? raw.deductFromOperating
    : undefined

  if (typeof id !== 'string' || id.trim() === '') {
    return { ok: false, error: `Abono extra sin identificador en deuda "${debtId}".` }
  }
  if (!isValidISODate(dateISO)) {
    return { ok: false, error: `Fecha inválida en abono extra "${id}".` }
  }
  if (!isFiniteNumber(amount) || amount < 0) {
    return { ok: false, error: `Monto inválido en abono extra "${id}".` }
  }
  if (deductFromOperating !== undefined && typeof deductFromOperating !== 'boolean') {
    return { ok: false, error: `Campo deductFromOperating inválido en abono "${id}".` }
  }

  const rec: ExtraPaymentRecord = { id, dateISO, amount }
  if (deductFromOperating !== undefined) {
    rec.deductFromOperating = deductFromOperating
  }
  return { ok: true, value: rec }
}

function validateDebt(
  raw: unknown,
  index: number,
): { ok: true; value: Debt } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: `Deuda #${index + 1} inválida.` }
  }
  const id = hasOwn(raw, 'id') ? raw.id : undefined
  const name = hasOwn(raw, 'name') ? raw.name : undefined
  const kind = hasOwn(raw, 'kind') ? raw.kind : undefined
  const balance = hasOwn(raw, 'balance') ? raw.balance : undefined
  const monthlyPayment = hasOwn(raw, 'monthlyPayment') ? raw.monthlyPayment : undefined
  const annualRateEA = hasOwn(raw, 'annualRateEA') ? raw.annualRateEA : undefined
  const cutoffDay = hasOwn(raw, 'cutoffDay') ? raw.cutoffDay : undefined
  const paymentDay = hasOwn(raw, 'paymentDay') ? raw.paymentDay : undefined
  const extraPaymentsRaw = hasOwn(raw, 'extraPayments') ? raw.extraPayments : undefined
  const rawCreditor = hasOwn(raw, 'creditor') ? raw.creditor : undefined
  if (rawCreditor != null && typeof rawCreditor !== 'string') {
    return { ok: false, error: `Persona o entidad inválida en la deuda #${index + 1}.` }
  }
  const creditor = normalizeDebtorName(rawCreditor ?? '')
  const active = hasOwn(raw, 'active') ? raw.active : undefined
  const scheduleStartDateISO = hasOwn(raw, 'scheduleStartDateISO')
    ? raw.scheduleStartDateISO
    : undefined
  const paymentsRaw = hasOwn(raw, 'payments') ? raw.payments : undefined
  const statementSyncsRaw = hasOwn(raw, 'statementSyncs') ? raw.statementSyncs : undefined

  if (typeof id !== 'string' || id.trim() === '') {
    return { ok: false, error: `La deuda #${index + 1} requiere identificador.` }
  }
  if (typeof name !== 'string' || name.trim() === '') {
    return { ok: false, error: `La deuda "${id}" requiere un nombre válido.` }
  }
  if (typeof kind !== 'string' || !VALID_DEBT_KINDS.has(kind)) {
    return { ok: false, error: `Tipo de deuda inválido en "${id}".` }
  }
  if (!isFiniteNumber(balance) || balance < 0) {
    return { ok: false, error: `Saldo inválido en deuda "${id}".` }
  }
  if (!isFiniteNumber(monthlyPayment) || monthlyPayment < 0) {
    return { ok: false, error: `Cuota mensual inválida en deuda "${id}".` }
  }
  if (!isFiniteNumber(annualRateEA) || annualRateEA < 0) {
    return { ok: false, error: `Tasa E.A. inválida en deuda "${id}".` }
  }
  if (!isIntInRange(cutoffDay, 1, 31) || !isIntInRange(paymentDay, 1, 31)) {
    return { ok: false, error: `Días de corte o pago inválidos en deuda "${id}".` }
  }
  if (!Array.isArray(extraPaymentsRaw)) {
    return { ok: false, error: `Lista de abonos extra inválida en deuda "${id}".` }
  }
  if (typeof active !== 'boolean') {
    return { ok: false, error: `Estado activo inválido en deuda "${id}".` }
  }
  if (scheduleStartDateISO !== undefined && !isValidISODate(scheduleStartDateISO)) {
    return { ok: false, error: `Fecha inicial inválida en deuda "${id}".` }
  }
  if (paymentsRaw !== undefined && !Array.isArray(paymentsRaw)) {
    return { ok: false, error: `Historial de pagos inválido en deuda "${id}".` }
  }
  if (statementSyncsRaw !== undefined && !isDebtStatementSyncs(statementSyncsRaw)) {
    return { ok: false, error: `Historial de sincronizaciones inválido en deuda "${id}".` }
  }
  const payments: NonNullable<Debt['payments']> = []
  const paymentIds = new Set<string>()
  for (const item of paymentsRaw ?? []) {
    if (
      !isPlainObject(item) ||
      typeof item.id !== 'string' ||
      item.id.trim() === '' ||
      !isValidISODate(item.paidDateISO) ||
      !isValidISODate(item.dueDateISO) ||
      !isFiniteNumber(item.payment) ||
      item.payment < 0 ||
      !isFiniteNumber(item.interest) ||
      item.interest < 0 ||
      !isFiniteNumber(item.principal) ||
      !isFiniteNumber(item.startingBalance) ||
      item.startingBalance < 0 ||
      !isFiniteNumber(item.endingBalance) ||
      item.endingBalance < 0 ||
      typeof item.cashDebited !== 'boolean' ||
      (item.reversed !== undefined && typeof item.reversed !== 'boolean') ||
      (item.bankRevision != null &&
        (!item.bankGroupId || !isIntInRange(item.bankRevision, 1, Number.MAX_SAFE_INTEGER))) ||
      (item.reversalBlocked !== undefined && typeof item.reversalBlocked !== 'boolean')
    ) {
      return { ok: false, error: `Pago inválido en deuda "${id}".` }
    }
    if (paymentIds.has(item.id)) {
      return { ok: false, error: `Identificador de pago duplicado en deuda "${id}".` }
    }
    if (
      !amountsAgree(item.principal, item.payment - item.interest, item.payment, item.interest) ||
      !amountsAgree(
        item.endingBalance,
        item.startingBalance - item.principal,
        item.startingBalance,
        item.principal,
      )
    ) {
      return { ok: false, error: `Los importes del pago en deuda "${id}" no coinciden.` }
    }
    paymentIds.add(item.id)
    const coveredPurchasePrincipal = hasOwn(item, 'coveredPurchasePrincipal')
      ? item.coveredPurchasePrincipal
      : undefined
    if (
      coveredPurchasePrincipal !== undefined &&
      (!isFiniteNumber(coveredPurchasePrincipal) || coveredPurchasePrincipal < 0)
    ) {
      return { ok: false, error: `Capital cubierto inválido en deuda "${id}".` }
    }
    const appliedRaw = hasOwn(item, 'appliedPlanInstallments')
      ? item.appliedPlanInstallments
      : undefined
    let appliedPlanInstallments: AppliedPlanInstallment[] | undefined
    if (appliedRaw !== undefined) {
      if (!Array.isArray(appliedRaw)) {
        return { ok: false, error: `Cuotas aplicadas inválidas en deuda "${id}".` }
      }
      appliedPlanInstallments = []
      for (const app of appliedRaw) {
        if (
          !isPlainObject(app) ||
          typeof app.planId !== 'string' ||
          app.planId.trim() === '' ||
          !isFiniteNumber(app.principal) ||
          app.principal < 0 ||
          !isFiniteNumber(app.interest) ||
          app.interest < 0 ||
          !isIntInRange(app.installmentNumber, 1, 600) ||
          (app.extraPrincipal !== undefined &&
            (!isFiniteNumber(app.extraPrincipal) || app.extraPrincipal < 0)) ||
          (app.previousInstallmentsPaid !== undefined &&
            !isIntInRange(app.previousInstallmentsPaid, 0, 600))
        ) {
          return { ok: false, error: `Detalle de cuota aplicada inválido en deuda "${id}".` }
        }
        appliedPlanInstallments.push({
          planId: app.planId,
          principal: app.principal,
          interest: app.interest,
          installmentNumber: app.installmentNumber,
          ...(app.extraPrincipal !== undefined ? { extraPrincipal: app.extraPrincipal } : {}),
          ...(app.previousInstallmentsPaid !== undefined
            ? { previousInstallmentsPaid: app.previousInstallmentsPaid }
            : {}),
        })
      }
    }
    const clearedRaw = hasOwn(item, 'clearedStatementOverride')
      ? item.clearedStatementOverride
      : undefined
    let clearedStatementOverride: DebtStatementOverride | undefined
    if (clearedRaw !== undefined) {
      if (
        !isPlainObject(clearedRaw) ||
        !isValidISODate(clearedRaw.dueDateISO) ||
        !isFiniteNumber(clearedRaw.amount) ||
        clearedRaw.amount < 0
      ) {
        return { ok: false, error: `Extracto previo inválido en deuda "${id}".` }
      }
      clearedStatementOverride = {
        dueDateISO: clearedRaw.dueDateISO,
        amount: clearedRaw.amount,
      }
    }
    const pending = item.remainingInstallment
    let remainingInstallment: NonNullable<Debt['payments']>[number]['remainingInstallment']
    if (pending != null) {
      if (
        !isPlainObject(pending) ||
        !isFiniteNumber(pending.payment) ||
        pending.payment <= 0 ||
        !isFiniteNumber(pending.interest) ||
        pending.interest < 0 ||
        (pending.fees !== undefined && (!isFiniteNumber(pending.fees) || pending.fees < 0)) ||
        pending.payment > item.endingBalance + pending.interest
      )
        return { ok: false, error: `Cuota pendiente inválida en deuda "${id}".` }
      remainingInstallment = {
        payment: pending.payment,
        interest: pending.interest,
        ...(pending.fees !== undefined ? { fees: pending.fees } : {}),
      }
    }
    if (
      item.bankGroupId != null &&
      (typeof item.bankGroupId !== 'string' || !item.bankGroupId.trim())
    )
      return { ok: false, error: `Reparto inválido en deuda "${id}".` }
    payments.push({
      id: item.id,
      ...(remainingInstallment ? { remainingInstallment } : {}),
      ...(item.bankGroupId ? { bankGroupId: item.bankGroupId } : {}),
      ...(typeof item.bankRevision === 'number' ? { bankRevision: item.bankRevision } : {}),
      paidDateISO: item.paidDateISO,
      dueDateISO: item.dueDateISO,
      payment: item.payment,
      interest: item.interest,
      principal: item.principal,
      startingBalance: item.startingBalance,
      endingBalance: item.endingBalance,
      cashDebited: item.cashDebited,
      ...(item.reversed !== undefined ? { reversed: item.reversed } : {}),
      ...(item.reversalBlocked !== undefined ? { reversalBlocked: item.reversalBlocked } : {}),
      ...(coveredPurchasePrincipal !== undefined ? { coveredPurchasePrincipal } : {}),
      ...(appliedPlanInstallments !== undefined ? { appliedPlanInstallments } : {}),
      ...(clearedStatementOverride !== undefined ? { clearedStatementOverride } : {}),
    })
  }

  const paymentStrategy = hasOwn(raw, 'paymentStrategy') ? raw.paymentStrategy : undefined
  if (
    paymentStrategy !== undefined &&
    (typeof paymentStrategy !== 'string' || !VALID_CARD_STRATEGIES.has(paymentStrategy))
  ) {
    return { ok: false, error: `Estrategia de pago inválida en deuda "${id}".` }
  }
  const minimumTermMonths = hasOwn(raw, 'minimumTermMonths') ? raw.minimumTermMonths : undefined
  if (minimumTermMonths !== undefined && !isIntInRange(minimumTermMonths, 1, 120)) {
    return { ok: false, error: `Plazo de mínimo inválido en deuda "${id}".` }
  }
  const cardLast4 = hasOwn(raw, 'cardLast4') ? raw.cardLast4 : undefined
  if (cardLast4 !== undefined && (typeof cardLast4 !== 'string' || !/^\d{4}$/.test(cardLast4))) {
    return { ok: false, error: `Últimos 4 dígitos inválidos en deuda "${id}".` }
  }
  const plansRaw = hasOwn(raw, 'installmentPlans') ? raw.installmentPlans : undefined
  let installmentPlans: CardInstallmentPlan[] | undefined
  if (plansRaw !== undefined) {
    if (!Array.isArray(plansRaw)) {
      return { ok: false, error: `Compras en cuotas inválidas en deuda "${id}".` }
    }
    installmentPlans = []
    const planIds = new Set<string>()
    for (const plan of plansRaw) {
      if (
        !isPlainObject(plan) ||
        typeof plan.id !== 'string' ||
        plan.id.trim() === '' ||
        typeof plan.title !== 'string' ||
        plan.title.trim() === '' ||
        typeof plan.category !== 'string' ||
        !isValidISODate(plan.purchaseDateISO) ||
        !isValidISODate(plan.firstDueDateISO) ||
        !isFiniteNumber(plan.principalAmount) ||
        plan.principalAmount <= 0 ||
        !isFiniteNumber(plan.remainingPrincipal) ||
        plan.remainingPrincipal < 0 ||
        !isIntInRange(plan.installmentsTotal, 1, 120) ||
        !isIntInRange(plan.installmentsPaid, 0, plan.installmentsTotal) ||
        (plan.interestFree !== undefined && typeof plan.interestFree !== 'boolean') ||
        (plan.annualRateEA !== undefined &&
          (!isFiniteNumber(plan.annualRateEA) || plan.annualRateEA < 0)) ||
        (plan.reversed !== undefined && typeof plan.reversed !== 'boolean')
      ) {
        return { ok: false, error: `Compra en cuotas inválida en deuda "${id}".` }
      }
      if (planIds.has(plan.id)) {
        return { ok: false, error: `Identificador de compra duplicado en deuda "${id}".` }
      }
      planIds.add(plan.id)
      installmentPlans.push({
        id: plan.id,
        title: plan.title,
        category: plan.category,
        purchaseDateISO: plan.purchaseDateISO,
        firstDueDateISO: plan.firstDueDateISO,
        principalAmount: plan.principalAmount,
        remainingPrincipal: plan.remainingPrincipal,
        installmentsTotal: plan.installmentsTotal,
        installmentsPaid: plan.installmentsPaid,
        ...(plan.interestFree !== undefined ? { interestFree: plan.interestFree } : {}),
        ...(plan.annualRateEA !== undefined ? { annualRateEA: plan.annualRateEA } : {}),
        ...(plan.reversed !== undefined ? { reversed: plan.reversed } : {}),
      })
    }
  }
  const statementRaw = hasOwn(raw, 'currentStatementOverride')
    ? raw.currentStatementOverride
    : undefined
  let currentStatementOverride: DebtStatementOverride | undefined
  if (statementRaw !== undefined) {
    if (
      !isPlainObject(statementRaw) ||
      !isValidISODate(statementRaw.dueDateISO) ||
      !isFiniteNumber(statementRaw.amount) ||
      statementRaw.amount < 0
    ) {
      return { ok: false, error: `Extracto ajustado inválido en deuda "${id}".` }
    }
    currentStatementOverride = {
      dueDateISO: statementRaw.dueDateISO,
      amount: statementRaw.amount,
    }
  }

  // Cosmetic only: an unknown preset (e.g. from a newer backup) is dropped
  // instead of rejecting the whole document; resolution falls back by index.
  const colorPresetRaw = hasOwn(raw, 'colorPreset') ? raw.colorPreset : undefined
  const colorPreset = isDebtCardPreset(colorPresetRaw) ? colorPresetRaw : undefined
  const monthlyManagementFee =
    hasOwn(raw, 'monthlyManagementFee') &&
    isFiniteNumber(raw.monthlyManagementFee) &&
    raw.monthlyManagementFee >= 0
      ? raw.monthlyManagementFee
      : undefined
  const monthlyInsuranceFee =
    hasOwn(raw, 'monthlyInsuranceFee') &&
    isFiniteNumber(raw.monthlyInsuranceFee) &&
    raw.monthlyInsuranceFee >= 0
      ? raw.monthlyInsuranceFee
      : undefined

  const extraPayments: ExtraPaymentRecord[] = []
  for (let i = 0; i < extraPaymentsRaw.length; i++) {
    const ep = validateExtraPayment(extraPaymentsRaw[i], id, i)
    if (!ep.ok) return ep
    extraPayments.push(ep.value)
  }

  return {
    ok: true,
    value: {
      id,
      name,
      ...(creditor ? { creditor } : {}),
      kind: kind as DebtKind,
      balance,
      monthlyPayment,
      annualRateEA,
      cutoffDay,
      paymentDay,
      extraPayments,
      active,
      ...(scheduleStartDateISO !== undefined ? { scheduleStartDateISO } : {}),
      ...(paymentsRaw !== undefined ? { payments } : {}),
      ...(statementSyncsRaw !== undefined
        ? {
            statementSyncs: statementSyncsRaw.map((sync) => ({
              id: sync.id,
              dateISO: sync.dateISO,
              previousBalance: sync.previousBalance,
              balance: sync.balance,
              nextPaymentDateISO: sync.nextPaymentDateISO,
            })),
          }
        : {}),
      ...(paymentStrategy !== undefined
        ? { paymentStrategy: paymentStrategy as CardPaymentStrategy }
        : {}),
      ...(minimumTermMonths !== undefined ? { minimumTermMonths } : {}),
      ...(cardLast4 !== undefined ? { cardLast4 } : {}),
      ...(installmentPlans !== undefined ? { installmentPlans } : {}),
      ...(currentStatementOverride !== undefined ? { currentStatementOverride } : {}),
      ...(colorPreset !== undefined ? { colorPreset } : {}),
      ...(monthlyManagementFee !== undefined && monthlyManagementFee > 0
        ? { monthlyManagementFee }
        : {}),
      ...(monthlyInsuranceFee !== undefined && monthlyInsuranceFee > 0
        ? { monthlyInsuranceFee }
        : {}),
    },
  }
}

function validateReceivable(
  raw: unknown,
  index: number,
): { ok: true; value: Receivable } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: `Cuenta por cobrar #${index + 1} inválida.` }
  }
  const id = hasOwn(raw, 'id') ? raw.id : undefined
  const debtor = hasOwn(raw, 'debtor') ? raw.debtor : undefined
  const title = hasOwn(raw, 'title') ? raw.title : undefined
  const amount = hasOwn(raw, 'amount') ? raw.amount : undefined
  const expectedDateISO = hasOwn(raw, 'expectedDateISO') ? raw.expectedDateISO : undefined
  const includedInProjection = hasOwn(raw, 'includedInProjection')
    ? raw.includedInProjection
    : undefined
  const collected = hasOwn(raw, 'collected') ? raw.collected : undefined
  const collectionCredit = hasOwn(raw, 'collectionCredit') ? raw.collectionCredit : undefined
  const collectedAtISO = hasOwn(raw, 'collectedAtISO') ? raw.collectedAtISO : undefined
  const collectedDateEstimated = hasOwn(raw, 'collectedDateEstimated')
    ? raw.collectedDateEstimated
    : undefined
  const disbursementDebit = hasOwn(raw, 'disbursementDebit') ? raw.disbursementDebit : undefined
  const disbursedAtISO = hasOwn(raw, 'disbursedAtISO') ? raw.disbursedAtISO : undefined
  const contactPhone = hasOwn(raw, 'contactPhone') ? raw.contactPhone : undefined
  const collectionsRaw = hasOwn(raw, 'collections') ? raw.collections : undefined

  if (typeof id !== 'string' || id.trim() === '') {
    return { ok: false, error: `Cuenta por cobrar #${index + 1} sin identificador.` }
  }
  if (typeof debtor !== 'string') {
    return { ok: false, error: `Nombre del deudor inválido en "${id}".` }
  }
  if (typeof title !== 'string' || title.trim() === '') {
    return { ok: false, error: `Concepto inválido en cuenta por cobrar "${id}".` }
  }
  if (!isFiniteNumber(amount) || amount < 0) {
    return { ok: false, error: `Monto inválido en cuenta por cobrar "${id}".` }
  }
  if (!isValidISODate(expectedDateISO)) {
    return { ok: false, error: `Fecha esperada inválida en cuenta por cobrar "${id}".` }
  }
  if (typeof includedInProjection !== 'boolean' || typeof collected !== 'boolean') {
    return { ok: false, error: `Banderas inválidas en cuenta por cobrar "${id}".` }
  }
  if (
    collectionCredit !== undefined &&
    (!isFiniteNumber(collectionCredit) || collectionCredit < 0)
  ) {
    return { ok: false, error: `Abono de cobro inválido en cuenta por cobrar "${id}".` }
  }
  if (collectedAtISO !== undefined && !isValidISODate(collectedAtISO)) {
    return { ok: false, error: `Fecha de cobro inválida en cuenta por cobrar "${id}".` }
  }
  if (collectedDateEstimated !== undefined && typeof collectedDateEstimated !== 'boolean') {
    return {
      ok: false,
      error: `Indicador de fecha estimada inválido en cuenta por cobrar "${id}".`,
    }
  }
  if (
    disbursementDebit !== undefined &&
    (!isFiniteNumber(disbursementDebit) || disbursementDebit < 0)
  ) {
    return { ok: false, error: `Descuento de desembolso inválido en cuenta por cobrar "${id}".` }
  }
  if (disbursedAtISO !== undefined && !isValidISODate(disbursedAtISO)) {
    return { ok: false, error: `Fecha de desembolso inválida en cuenta por cobrar "${id}".` }
  }
  if (contactPhone !== undefined && typeof contactPhone !== 'string') {
    return { ok: false, error: `Teléfono de contacto inválido en cuenta por cobrar "${id}".` }
  }

  let collections: ReceivableCollectionRecord[] | undefined
  if (collectionsRaw !== undefined) {
    if (!Array.isArray(collectionsRaw)) {
      return { ok: false, error: `Abonos inválidos en cuenta por cobrar "${id}".` }
    }
    collections = []
    for (let i = 0; i < collectionsRaw.length; i++) {
      const entry = collectionsRaw[i]
      if (!isPlainObject(entry)) {
        return { ok: false, error: `Abono #${i + 1} inválido en cuenta por cobrar "${id}".` }
      }
      const entryId = hasOwn(entry, 'id') ? entry.id : undefined
      const dateISO = hasOwn(entry, 'dateISO') ? entry.dateISO : undefined
      const entryAmount = hasOwn(entry, 'amount') ? entry.amount : undefined
      const pocketId = hasOwn(entry, 'pocketId') ? entry.pocketId : undefined
      const cashAffected = hasOwn(entry, 'cashAffected') ? entry.cashAffected : undefined
      const reversed = hasOwn(entry, 'reversed') ? entry.reversed : undefined
      if (
        typeof entryId !== 'string' ||
        entryId.trim() === '' ||
        !isValidISODate(dateISO) ||
        !isFiniteNumber(entryAmount) ||
        entryAmount <= 0 ||
        typeof pocketId !== 'string' ||
        pocketId.trim() === '' ||
        typeof cashAffected !== 'boolean' ||
        (reversed !== undefined && typeof reversed !== 'boolean')
      ) {
        return { ok: false, error: `Abono #${i + 1} inválido en cuenta por cobrar "${id}".` }
      }
      collections.push({
        id: entryId,
        dateISO,
        amount: Math.round(entryAmount),
        pocketId,
        cashAffected,
        ...(reversed !== undefined ? { reversed } : {}),
      })
    }
  }

  return {
    ok: true,
    value: {
      id,
      debtor,
      title,
      amount,
      expectedDateISO,
      includedInProjection,
      collected,
      ...(collectionCredit !== undefined ? { collectionCredit } : {}),
      ...(collectedAtISO !== undefined ? { collectedAtISO } : {}),
      ...(collectedDateEstimated !== undefined ? { collectedDateEstimated } : {}),
      ...(disbursementDebit !== undefined ? { disbursementDebit } : {}),
      ...(disbursedAtISO !== undefined ? { disbursedAtISO } : {}),
      ...(contactPhone !== undefined && contactPhone.trim() !== '' ? { contactPhone } : {}),
      ...(collections !== undefined ? { collections } : {}),
    },
  }
}

function validateTransfer(
  raw: unknown,
  index: number,
  pocketIds: ReadonlySet<string>,
): { ok: true; value: PocketTransfer } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: `Transferencia #${index + 1} inválida.` }
  }
  const id = hasOwn(raw, 'id') ? raw.id : undefined
  const from = hasOwn(raw, 'from') ? raw.from : undefined
  const to = hasOwn(raw, 'to') ? raw.to : undefined
  const amount = hasOwn(raw, 'amount') ? raw.amount : undefined
  const dateISO = hasOwn(raw, 'dateISO') ? raw.dateISO : undefined
  const note = hasOwn(raw, 'note') ? raw.note : undefined
  const completedAtISO = hasOwn(raw, 'completedAtISO') ? raw.completedAtISO : undefined

  if (typeof id !== 'string' || id.trim() === '') {
    return { ok: false, error: `Transferencia #${index + 1} sin identificador.` }
  }
  if (
    typeof from !== 'string' ||
    !pocketIds.has(from) ||
    typeof to !== 'string' ||
    !pocketIds.has(to)
  ) {
    return { ok: false, error: `Bolsillos inválidos en transferencia "${id}".` }
  }
  if (!isFiniteNumber(amount) || amount < 0) {
    return { ok: false, error: `Monto inválido en transferencia "${id}".` }
  }
  if (!isValidISODate(dateISO)) {
    return { ok: false, error: `Fecha inválida en transferencia "${id}".` }
  }
  if (note !== undefined && typeof note !== 'string') {
    return { ok: false, error: `Nota inválida en transferencia "${id}".` }
  }
  if (completedAtISO !== undefined && !isValidISODate(completedAtISO)) {
    return { ok: false, error: `Fecha de ejecución inválida en transferencia "${id}".` }
  }

  const tr: PocketTransfer = {
    id,
    from: from as PocketId,
    to: to as PocketId,
    amount,
    dateISO,
  }
  if (note !== undefined) tr.note = note
  if (completedAtISO !== undefined) tr.completedAtISO = completedAtISO
  return { ok: true, value: tr }
}

function validateLedgerEntry(
  raw: unknown,
  index: number,
  pocketIds: ReadonlySet<string>,
): { ok: true; value: LedgerEntry } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: `Asiento de historial #${index + 1} inválido.` }
  }
  const id = hasOwn(raw, 'id') ? raw.id : undefined
  const kind = hasOwn(raw, 'kind') ? raw.kind : undefined
  const effectiveDateISO = hasOwn(raw, 'effectiveDateISO') ? raw.effectiveDateISO : undefined
  const recordedDateISO = hasOwn(raw, 'recordedDateISO') ? raw.recordedDateISO : undefined
  const amount = hasOwn(raw, 'amount') ? raw.amount : undefined
  const pocketDeltasRaw = hasOwn(raw, 'pocketDeltas') ? raw.pocketDeltas : undefined
  const cashAffected = hasOwn(raw, 'cashAffected') ? raw.cashAffected : undefined
  const title = hasOwn(raw, 'title') ? raw.title : undefined
  const category = hasOwn(raw, 'category') ? raw.category : undefined
  const sourceId = hasOwn(raw, 'sourceId') ? raw.sourceId : undefined
  const sourceRecordId = hasOwn(raw, 'sourceRecordId') ? raw.sourceRecordId : undefined
  const occurrenceKey = hasOwn(raw, 'occurrenceKey') ? raw.occurrenceKey : undefined
  const reversesId = hasOwn(raw, 'reversesId') ? raw.reversesId : undefined
  const estimatedDate = hasOwn(raw, 'estimatedDate') ? raw.estimatedDate : undefined
  const interest = hasOwn(raw, 'interest') ? raw.interest : undefined
  const principal = hasOwn(raw, 'principal') ? raw.principal : undefined
  const cardDebtId = hasOwn(raw, 'cardDebtId') ? raw.cardDebtId : undefined
  const installmentsTotal = hasOwn(raw, 'installmentsTotal') ? raw.installmentsTotal : undefined
  const coveredPurchasePrincipal = hasOwn(raw, 'coveredPurchasePrincipal')
    ? raw.coveredPurchasePrincipal
    : undefined
  const fromCommitment = hasOwn(raw, 'fromCommitment') ? raw.fromCommitment : undefined
  const ledgerVehicleId = hasOwn(raw, 'vehicleId') ? raw.vehicleId : undefined
  const ledgerVehicleExpenseKind = hasOwn(raw, 'vehicleExpenseKind')
    ? raw.vehicleExpenseKind
    : undefined
  const ledgerEmployeeId = hasOwn(raw, 'employeeId') ? raw.employeeId : undefined
  const ledgerPayrollPeriodKey = hasOwn(raw, 'payrollPeriodKey') ? raw.payrollPeriodKey : undefined

  if (typeof id !== 'string' || id.trim() === '') {
    return { ok: false, error: `Asiento de historial #${index + 1} sin identificador.` }
  }
  if (typeof kind !== 'string' || !VALID_LEDGER_KINDS.has(kind)) {
    return { ok: false, error: `Tipo de asiento inválido en "${id}".` }
  }
  if (!isValidISODate(effectiveDateISO) || !isValidISODate(recordedDateISO)) {
    return { ok: false, error: `Fechas inválidas en asiento "${id}".` }
  }
  if (!isFiniteNumber(amount)) {
    return { ok: false, error: `Montos inválidos en asiento "${id}".` }
  }
  if (!isPlainObject(pocketDeltasRaw)) {
    return { ok: false, error: `Deltas por bolsillo inválidos en asiento "${id}".` }
  }
  const pocketDeltas: PocketDeltas = {}
  let pocketDeltaTotal = 0
  for (const pocketId in pocketDeltasRaw) {
    if (!Object.hasOwn(pocketDeltasRaw, pocketId)) continue
    if (FORBIDDEN_RECORD_KEYS.has(pocketId) || !pocketIds.has(pocketId)) {
      return { ok: false, error: `Bolsillo inválido en los deltas del asiento "${id}".` }
    }
    const delta = pocketDeltasRaw[pocketId]
    if (!isFiniteNumber(delta)) {
      return { ok: false, error: `Monto por bolsillo inválido en asiento "${id}".` }
    }
    pocketDeltas[pocketId] = delta
    pocketDeltaTotal += delta
  }
  if (typeof cashAffected !== 'boolean') {
    return { ok: false, error: `Indicador de caja inválido en asiento "${id}".` }
  }
  if (typeof title !== 'string' || title.trim() === '' || typeof category !== 'string') {
    return { ok: false, error: `Texto inválido en asiento "${id}".` }
  }
  if (sourceId !== undefined && (typeof sourceId !== 'string' || sourceId.trim() === '')) {
    return { ok: false, error: `Origen inválido en asiento "${id}".` }
  }
  if (
    sourceRecordId !== undefined &&
    (typeof sourceRecordId !== 'string' || sourceRecordId.trim() === '')
  ) {
    return { ok: false, error: `Registro de origen inválido en asiento "${id}".` }
  }
  if (
    occurrenceKey !== undefined &&
    (typeof occurrenceKey !== 'string' || occurrenceKey.trim() === '')
  ) {
    return { ok: false, error: `Ocurrencia inválida en asiento "${id}".` }
  }
  if (reversesId !== undefined && (typeof reversesId !== 'string' || reversesId.trim() === '')) {
    return { ok: false, error: `Reverso inválido en asiento "${id}".` }
  }
  if (estimatedDate !== undefined && typeof estimatedDate !== 'boolean') {
    return { ok: false, error: `Indicador de fecha estimada inválido en asiento "${id}".` }
  }
  if (interest !== undefined && !isFiniteNumber(interest)) {
    return { ok: false, error: `Interés inválido en asiento "${id}".` }
  }
  if (principal !== undefined && !isFiniteNumber(principal)) {
    return { ok: false, error: `Capital inválido en asiento "${id}".` }
  }
  if (cardDebtId !== undefined && (typeof cardDebtId !== 'string' || cardDebtId.trim() === '')) {
    return { ok: false, error: `Tarjeta inválida en asiento "${id}".` }
  }
  if (installmentsTotal !== undefined && !isIntInRange(installmentsTotal, 1, 120)) {
    return { ok: false, error: `Cuotas inválidas en asiento "${id}".` }
  }
  if (
    coveredPurchasePrincipal !== undefined &&
    (!isFiniteNumber(coveredPurchasePrincipal) || coveredPurchasePrincipal < 0)
  ) {
    return { ok: false, error: `Capital cubierto inválido en asiento "${id}".` }
  }
  if (fromCommitment !== undefined && typeof fromCommitment !== 'boolean') {
    return { ok: false, error: `Indicador de compromiso inválido en asiento "${id}".` }
  }
  // Invalid vehicle attribution is dropped (cosmetic field): it must never
  // reject an otherwise restorable ledger entry.
  if (kind === 'pocket_transfer' && (Math.abs(pocketDeltaTotal) > 0.000001 || amount !== 0)) {
    return {
      ok: false,
      error: `La transferencia "${id}" no puede cambiar el total entre bolsillos.`,
    }
  }

  const entry: LedgerEntry = {
    id,
    kind: kind as LedgerEntryKind,
    effectiveDateISO,
    recordedDateISO,
    amount,
    pocketDeltas,
    cashAffected,
    title,
    category,
  }
  if (sourceId !== undefined) entry.sourceId = sourceId
  if (sourceRecordId !== undefined) entry.sourceRecordId = sourceRecordId
  if (occurrenceKey !== undefined) entry.occurrenceKey = occurrenceKey
  if (reversesId !== undefined) entry.reversesId = reversesId
  if (estimatedDate !== undefined) entry.estimatedDate = estimatedDate
  if (interest !== undefined) entry.interest = interest
  if (principal !== undefined) entry.principal = principal
  if (cardDebtId !== undefined) entry.cardDebtId = cardDebtId
  if (installmentsTotal !== undefined) entry.installmentsTotal = installmentsTotal
  if (coveredPurchasePrincipal !== undefined) {
    entry.coveredPurchasePrincipal = coveredPurchasePrincipal
  }
  if (fromCommitment === true) entry.fromCommitment = true
  if (typeof ledgerVehicleId === 'string' && ledgerVehicleId.trim() !== '') {
    entry.vehicleId = ledgerVehicleId
  }
  if (
    typeof ledgerVehicleExpenseKind === 'string' &&
    VALID_VEHICLE_EXPENSE_KINDS.has(ledgerVehicleExpenseKind)
  ) {
    entry.vehicleExpenseKind = ledgerVehicleExpenseKind as VehicleExpenseKind
  }
  if (typeof ledgerEmployeeId === 'string' && ledgerEmployeeId.trim() !== '') {
    entry.employeeId = ledgerEmployeeId
  }
  if (typeof ledgerPayrollPeriodKey === 'string' && ledgerPayrollPeriodKey.trim() !== '') {
    entry.payrollPeriodKey = ledgerPayrollPeriodKey
  }
  return { ok: true, value: entry }
}

function validateGoal(
  raw: unknown,
  index: number,
  pocketIds: ReadonlySet<string>,
): { ok: true; value: Goal } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: `Meta #${index + 1} inválida.` }
  }
  const id = hasOwn(raw, 'id') ? raw.id : undefined
  const title = hasOwn(raw, 'title') ? raw.title : undefined
  const targetAmount = hasOwn(raw, 'targetAmount') ? raw.targetAmount : undefined
  const targetDateISO = hasOwn(raw, 'targetDateISO') ? raw.targetDateISO : undefined
  const pocketId = hasOwn(raw, 'pocketId') ? raw.pocketId : undefined
  const createdAtISO = hasOwn(raw, 'createdAtISO') ? raw.createdAtISO : undefined
  const status = hasOwn(raw, 'status') ? raw.status : undefined
  const archivedAtISO = hasOwn(raw, 'archivedAtISO') ? raw.archivedAtISO : undefined

  if (typeof id !== 'string' || id.trim() === '') {
    return { ok: false, error: `La meta #${index + 1} requiere identificador.` }
  }
  if (typeof title !== 'string' || title.trim() === '') {
    return { ok: false, error: `Título inválido en meta "${id}".` }
  }
  if (!isFiniteNumber(targetAmount) || targetAmount < 0) {
    return { ok: false, error: `Monto objetivo inválido en meta "${id}".` }
  }
  if (targetDateISO !== undefined && !isValidISODate(targetDateISO)) {
    return { ok: false, error: `Fecha objetivo inválida en meta "${id}".` }
  }
  if (typeof pocketId !== 'string' || !pocketIds.has(pocketId)) {
    return { ok: false, error: `Bolsillo inválido en meta "${id}".` }
  }
  if (!isValidISODate(createdAtISO)) {
    return { ok: false, error: `Fecha de creación inválida en meta "${id}".` }
  }
  if (status !== 'active' && status !== 'done' && status !== 'archived') {
    return { ok: false, error: `Estado inválido en meta "${id}".` }
  }
  if (archivedAtISO !== undefined && !isValidISODate(archivedAtISO)) {
    return { ok: false, error: `Fecha de archivo inválida en meta "${id}".` }
  }

  return {
    ok: true,
    value: {
      id,
      title: title.trim(),
      targetAmount,
      ...(typeof raw.vehicleRuleId === 'string' && raw.vehicleRuleId.trim()
        ? { vehicleRuleId: raw.vehicleRuleId }
        : {}),
      pocketId,
      createdAtISO,
      status,
      ...(targetDateISO !== undefined ? { targetDateISO } : {}),
      ...(archivedAtISO !== undefined ? { archivedAtISO } : {}),
    },
  }
}

function validateFinancialStateObject(
  raw: Record<string, unknown>,
): { ok: true; value: FinancialState } | { ok: false; error: string } {
  // v3 → v4: goals are the only new field, so an empty list is a lossless migration.
  if (raw.schemaVersion === 3) {
    raw = { ...raw, schemaVersion: SCHEMA_VERSION, goals: [] }
  }
  const schemaVersion = hasOwn(raw, 'schemaVersion') ? raw.schemaVersion : undefined
  if (schemaVersion !== SCHEMA_VERSION) {
    if (typeof schemaVersion === 'number' && schemaVersion < SCHEMA_VERSION) {
      return { ok: false, error: OUTDATED_SCHEMA_ERROR }
    }
    return {
      ok: false,
      error: `Versión de esquema no soportada (${String(schemaVersion)}). Se esperaba ${SCHEMA_VERSION}.`,
    }
  }

  const initialized = hasOwn(raw, 'initialized') ? raw.initialized : undefined
  const anchorDateISO = hasOwn(raw, 'anchorDateISO') ? raw.anchorDateISO : undefined
  const pendingSinceISO = hasOwn(raw, 'pendingSinceISO') ? raw.pendingSinceISO : undefined
  const lastReconciledAt = hasOwn(raw, 'lastReconciledAt') ? raw.lastReconciledAt : undefined
  const cashAccruedThroughISO = hasOwn(raw, 'cashAccruedThroughISO')
    ? raw.cashAccruedThroughISO
    : undefined
  const pocketsRaw = hasOwn(raw, 'pockets') ? raw.pockets : undefined
  const liquidityFloor = hasOwn(raw, 'liquidityFloor') ? raw.liquidityFloor : undefined
  const rulesRaw = hasOwn(raw, 'rules') ? raw.rules : undefined
  const exceptionsRaw = hasOwn(raw, 'exceptions') ? raw.exceptions : undefined
  const paidRaw = hasOwn(raw, 'paidOccurrenceKeys') ? raw.paidOccurrenceKeys : undefined
  const adjustmentsRaw = hasOwn(raw, 'paidOccurrenceAdjustments')
    ? raw.paidOccurrenceAdjustments
    : undefined
  const snapshotsRaw = hasOwn(raw, 'paidOccurrenceSnapshots')
    ? raw.paidOccurrenceSnapshots
    : undefined
  const partialsRaw = hasOwn(raw, 'paidOccurrencePartials') ? raw.paidOccurrencePartials : undefined
  const ledgerRaw = hasOwn(raw, 'ledger') ? raw.ledger : undefined
  const transfersRaw = hasOwn(raw, 'transfers') ? raw.transfers : undefined
  const debtsRaw = hasOwn(raw, 'debts') ? raw.debts : undefined
  const receivablesRaw = hasOwn(raw, 'receivables') ? raw.receivables : undefined
  const goalsRaw = hasOwn(raw, 'goals') ? raw.goals : []

  if (typeof initialized !== 'boolean') {
    return { ok: false, error: 'El campo "initialized" debe ser booleano.' }
  }
  if (!isValidISODate(anchorDateISO)) {
    return { ok: false, error: 'La fecha base "anchorDateISO" no es una fecha ISO válida.' }
  }
  if (pendingSinceISO !== undefined && !isValidISODate(pendingSinceISO)) {
    return { ok: false, error: 'La fecha inicial de pendientes no es válida.' }
  }
  if (lastReconciledAt !== undefined && typeof lastReconciledAt !== 'string') {
    return { ok: false, error: 'El campo "lastReconciledAt" debe ser texto.' }
  }
  if (cashAccruedThroughISO !== undefined && !isValidISODate(cashAccruedThroughISO)) {
    return { ok: false, error: 'La fecha de acumulación del bolsillo no es válida.' }
  }
  if (!Array.isArray(pocketsRaw) || pocketsRaw.length === 0) {
    return { ok: false, error: 'Falta la lista obligatoria de bolsillos ("pockets").' }
  }

  const pockets: Pocket[] = []
  const pocketIds = new Set<string>()
  const pocketNameKeys = new Set<string>()
  const pocketQrFileNames = new Set<string>()
  for (let i = 0; i < pocketsRaw.length; i++) {
    const parsedPocket = validatePocket(pocketsRaw[i], i)
    if (!parsedPocket.ok) return parsedPocket
    const pocket = parsedPocket.value
    if (pocketIds.has(pocket.id)) {
      return { ok: false, error: `Identificador de bolsillo duplicado: "${pocket.id}".` }
    }
    const nameKey = normalizePocketName(pocket.name)
    if (pocketNameKeys.has(nameKey)) {
      return { ok: false, error: `Nombre de bolsillo duplicado: "${pocket.name}".` }
    }
    if (pocket.qrFileName !== undefined && pocketQrFileNames.has(pocket.qrFileName)) {
      return {
        ok: false,
        error: `Archivo QR duplicado entre bolsillos: "${pocket.qrFileName}".`,
      }
    }
    if (pocket.archived === true && pocket.balance !== 0) {
      return {
        ok: false,
        error: `El bolsillo archivado "${pocket.name}" debe tener saldo cero.`,
      }
    }
    if (pocket.id !== OPERATING_POCKET_ID && pocket.system === true) {
      return { ok: false, error: 'Solo la cuenta operativa puede ser un bolsillo del sistema.' }
    }
    pocketIds.add(pocket.id)
    pocketNameKeys.add(nameKey)
    if (pocket.qrFileName !== undefined) pocketQrFileNames.add(pocket.qrFileName)
    pockets.push(pocket)
  }

  const operatingPocket = pockets.find((pocket) => pocket.id === OPERATING_POCKET_ID)
  if (operatingPocket === undefined) {
    return { ok: false, error: 'El respaldo no contiene la cuenta operativa obligatoria.' }
  }
  if (operatingPocket.system !== true) {
    return { ok: false, error: 'La cuenta operativa debe estar marcada como bolsillo del sistema.' }
  }
  if (operatingPocket.archived === true) {
    return { ok: false, error: 'La cuenta operativa no puede estar archivada.' }
  }
  if (operatingPocket.rateEA !== 0) {
    return { ok: false, error: 'La cuenta operativa no puede generar rendimiento.' }
  }

  if (!isFiniteNumber(liquidityFloor) || liquidityFloor < 0) {
    return { ok: false, error: 'El piso mínimo de liquidez debe ser un número no negativo.' }
  }

  if (!Array.isArray(rulesRaw)) {
    return { ok: false, error: 'Falta la lista de reglas de movimientos.' }
  }
  // Vehicles are auxiliary like payroll: corrupt entries are dropped by
  // sanitizeVehicles instead of blocking the restore.
  const vehicles = sanitizeVehicles(hasOwn(raw, 'vehicles') ? raw.vehicles : undefined)
  const vehicleIds = new Set(vehicles.map((vehicle) => vehicle.id))
  const rules: MovementRule[] = []
  const ruleIds = new Set<string>()
  for (let i = 0; i < rulesRaw.length; i++) {
    const r = validateRule(rulesRaw[i], i, pocketIds, vehicleIds)
    if (!r.ok) return r
    if (ruleIds.has(r.value.id))
      return { ok: false, error: `Identificador de movimiento duplicado: "${r.value.id}".` }
    ruleIds.add(r.value.id)
    rules.push(r.value)
  }

  if (!isPlainObject(exceptionsRaw)) {
    return { ok: false, error: 'El mapa de excepciones puntuales es inválido.' }
  }
  const exceptions: Record<string, OccurrenceException> = {}
  for (const key in exceptionsRaw) {
    if (!Object.hasOwn(exceptionsRaw, key)) continue
    if (FORBIDDEN_RECORD_KEYS.has(key)) continue
    const item = exceptionsRaw[key]
    if (!isPlainObject(item)) {
      return { ok: false, error: `Excepción "${key}" inválida.` }
    }
    const excKey = hasOwn(item, 'key') ? item.key : undefined
    const ruleId = hasOwn(item, 'ruleId') ? item.ruleId : undefined
    const originalDateISO = hasOwn(item, 'originalDateISO') ? item.originalDateISO : undefined
    const skipped = hasOwn(item, 'skipped') ? item.skipped : undefined
    const overrideAmount = hasOwn(item, 'overrideAmount') ? item.overrideAmount : undefined
    const overrideDateISO = hasOwn(item, 'overrideDateISO') ? item.overrideDateISO : undefined
    const overrideTitle = hasOwn(item, 'overrideTitle') ? item.overrideTitle : undefined

    if (
      typeof excKey !== 'string' ||
      typeof ruleId !== 'string' ||
      !isValidISODate(originalDateISO)
    ) {
      return { ok: false, error: `Datos obligatorios inválidos en excepción "${key}".` }
    }
    if (key !== excKey || key !== `${ruleId}:${originalDateISO}`) {
      return {
        ok: false,
        error: `La identidad de la excepción "${key}" no coincide con su regla y fecha original.`,
      }
    }
    if (skipped !== undefined && typeof skipped !== 'boolean') {
      return { ok: false, error: `Valor "skipped" inválido en excepción "${key}".` }
    }
    if (overrideAmount !== undefined && (!isFiniteNumber(overrideAmount) || overrideAmount < 0)) {
      return { ok: false, error: `Monto sobrescrito inválido en excepción "${key}".` }
    }
    if (overrideDateISO !== undefined && !isValidISODate(overrideDateISO)) {
      return { ok: false, error: `Fecha sobrescrita inválida en excepción "${key}".` }
    }
    if (overrideTitle !== undefined && typeof overrideTitle !== 'string') {
      return { ok: false, error: `Título sobrescrito inválido en excepción "${key}".` }
    }

    const cleanExc: OccurrenceException = {
      key: excKey,
      ruleId,
      originalDateISO,
    }
    if (skipped !== undefined) cleanExc.skipped = skipped
    if (overrideAmount !== undefined) cleanExc.overrideAmount = overrideAmount
    if (overrideDateISO !== undefined) cleanExc.overrideDateISO = overrideDateISO
    if (overrideTitle !== undefined) cleanExc.overrideTitle = overrideTitle
    exceptions[key] = cleanExc
  }

  if (!isPlainObject(paidRaw)) {
    return { ok: false, error: 'El registro de ocurrencias pagadas es inválido.' }
  }
  const paidOccurrenceKeys: Record<string, boolean> = {}
  for (const key in paidRaw) {
    if (!Object.hasOwn(paidRaw, key)) continue
    if (FORBIDDEN_RECORD_KEYS.has(key)) continue
    const val = paidRaw[key]
    if (typeof val !== 'boolean') {
      return { ok: false, error: `Estado de pago inválido para "${key}".` }
    }
    paidOccurrenceKeys[key] = val
  }

  const paidOccurrenceAdjustments: NonNullable<FinancialState['paidOccurrenceAdjustments']> = {}
  if (adjustmentsRaw !== undefined) {
    if (!isPlainObject(adjustmentsRaw))
      return { ok: false, error: 'El registro de ajustes de pagos es inválido.' }
    for (const key in adjustmentsRaw) {
      if (!Object.hasOwn(adjustmentsRaw, key)) continue
      if (FORBIDDEN_RECORD_KEYS.has(key)) continue
      const value = adjustmentsRaw[key]
      if (
        !isPlainObject(value) ||
        typeof value.pocketId !== 'string' ||
        !pocketIds.has(value.pocketId) ||
        !isFiniteNumber(value.amount)
      ) {
        return { ok: false, error: `Ajuste de pago inválido para "${key}".` }
      }
      paidOccurrenceAdjustments[key] = {
        pocketId: value.pocketId as PocketId,
        amount: value.amount,
      }
    }
  }

  const paidOccurrencePartials: NonNullable<FinancialState['paidOccurrencePartials']> = {}
  if (partialsRaw !== undefined) {
    if (!isPlainObject(partialsRaw))
      return { ok: false, error: 'El registro de pagos parciales es inválido.' }
    for (const key in partialsRaw) {
      if (!Object.hasOwn(partialsRaw, key)) continue
      if (FORBIDDEN_RECORD_KEYS.has(key)) continue
      const value = partialsRaw[key]
      if (!Array.isArray(value) || value.length === 0) {
        return { ok: false, error: `Pago parcial inválido para "${key}".` }
      }
      const partials = []
      for (const entry of value) {
        if (
          !isPlainObject(entry) ||
          typeof entry.id !== 'string' ||
          entry.id.length === 0 ||
          !isFiniteNumber(entry.amount) ||
          entry.amount <= 0 ||
          typeof entry.pocketId !== 'string' ||
          !pocketIds.has(entry.pocketId) ||
          !isValidISODate(entry.dateISO) ||
          typeof entry.cashAffected !== 'boolean' ||
          (entry.closedWithAmount !== undefined && typeof entry.closedWithAmount !== 'boolean')
        ) {
          return { ok: false, error: `Pago parcial inválido para "${key}".` }
        }
        partials.push({
          id: entry.id,
          amount: entry.amount,
          pocketId: entry.pocketId as PocketId,
          dateISO: entry.dateISO,
          cashAffected: entry.cashAffected,
          ...(entry.closedWithAmount !== undefined
            ? { closedWithAmount: entry.closedWithAmount }
            : {}),
        })
      }
      paidOccurrencePartials[key] = partials
    }
  }

  const paidOccurrenceSnapshots: NonNullable<FinancialState['paidOccurrenceSnapshots']> = {}
  if (snapshotsRaw !== undefined) {
    if (!isPlainObject(snapshotsRaw))
      return { ok: false, error: 'El historial de pagos es inválido.' }
    for (const key in snapshotsRaw) {
      if (!Object.hasOwn(snapshotsRaw, key)) continue
      if (FORBIDDEN_RECORD_KEYS.has(key)) continue
      const value = snapshotsRaw[key]
      if (!isPlainObject(value)) {
        return { ok: false, error: `Historial de pago inválido para "${key}".` }
      }
      const paidAtISO = hasOwn(value, 'paidAtISO') ? value.paidAtISO : undefined
      const paidDateEstimated = hasOwn(value, 'paidDateEstimated')
        ? value.paidDateEstimated
        : undefined
      const expectedAmount = hasOwn(value, 'expectedAmount') ? value.expectedAmount : undefined
      const programmedAmount = hasOwn(value, 'programmedAmount')
        ? value.programmedAmount
        : undefined
      const remainingExpectedDateISO = hasOwn(value, 'remainingExpectedDateISO')
        ? value.remainingExpectedDateISO
        : undefined
      const snapVehicleId = hasOwn(value, 'vehicleId') ? value.vehicleId : undefined
      const snapVehicleExpenseKind = hasOwn(value, 'vehicleExpenseKind')
        ? value.vehicleExpenseKind
        : undefined
      if (
        (paidOccurrenceKeys[key] !== true && (paidOccurrencePartials[key]?.length ?? 0) === 0) ||
        typeof value.title !== 'string' ||
        typeof value.category !== 'string' ||
        (value.kind !== 'income' && value.kind !== 'expense') ||
        !isFiniteNumber(value.amount) ||
        (value.kind === 'income' && value.amount < 0) ||
        (value.kind === 'expense' && value.amount > 0) ||
        typeof value.pocketId !== 'string' ||
        !pocketIds.has(value.pocketId) ||
        !isValidISODate(value.scheduledDateISO) ||
        (paidAtISO !== undefined && !isValidISODate(paidAtISO)) ||
        (paidDateEstimated !== undefined && typeof paidDateEstimated !== 'boolean') ||
        (expectedAmount !== undefined &&
          (!isFiniteNumber(expectedAmount) ||
            expectedAmount === 0 ||
            (value.kind === 'income' && expectedAmount < 0) ||
            (value.kind === 'expense' && expectedAmount > 0))) ||
        ((paidOccurrencePartials[key]?.length ?? 0) > 0 && expectedAmount === undefined) ||
        (programmedAmount !== undefined &&
          (!isFiniteNumber(programmedAmount) ||
            programmedAmount === 0 ||
            (value.kind === 'income' && programmedAmount < 0) ||
            (value.kind === 'expense' && programmedAmount > 0))) ||
        (remainingExpectedDateISO !== undefined && !isValidISODate(remainingExpectedDateISO))
      ) {
        return { ok: false, error: `Historial de pago inválido para "${key}".` }
      }
      paidOccurrenceSnapshots[key] = {
        title: value.title,
        category: value.category,
        kind: value.kind,
        amount: value.amount,
        pocketId: value.pocketId as PocketId,
        scheduledDateISO: value.scheduledDateISO,
        ...(paidAtISO !== undefined ? { paidAtISO } : {}),
        ...(paidDateEstimated !== undefined ? { paidDateEstimated } : {}),
        ...(expectedAmount !== undefined ? { expectedAmount } : {}),
        ...(programmedAmount !== undefined ? { programmedAmount } : {}),
        ...(remainingExpectedDateISO !== undefined ? { remainingExpectedDateISO } : {}),
        ...(typeof snapVehicleId === 'string' && snapVehicleId.trim() !== ''
          ? { vehicleId: snapVehicleId }
          : {}),
        ...(typeof snapVehicleExpenseKind === 'string' &&
        VALID_VEHICLE_EXPENSE_KINDS.has(snapVehicleExpenseKind)
          ? { vehicleExpenseKind: snapVehicleExpenseKind as VehicleExpenseKind }
          : {}),
      }
    }
  }

  if (!Array.isArray(transfersRaw)) {
    return { ok: false, error: 'La lista de transferencias entre bolsillos es inválida.' }
  }
  const transfers: PocketTransfer[] = []
  const transferIds = new Set<string>()
  for (let i = 0; i < transfersRaw.length; i++) {
    const tr = validateTransfer(transfersRaw[i], i, pocketIds)
    if (!tr.ok) return tr
    if (transferIds.has(tr.value.id))
      return { ok: false, error: `Identificador de transferencia duplicado: "${tr.value.id}".` }
    transferIds.add(tr.value.id)
    transfers.push(tr.value)
  }

  if (!Array.isArray(debtsRaw)) {
    return { ok: false, error: 'La lista de deudas es inválida.' }
  }
  const debts: Debt[] = []
  const debtIds = new Set<string>()
  for (let i = 0; i < debtsRaw.length; i++) {
    const d = validateDebt(debtsRaw[i], i)
    if (!d.ok) return d
    if (debtIds.has(d.value.id))
      return { ok: false, error: `Identificador de deuda duplicado: "${d.value.id}".` }
    debtIds.add(d.value.id)
    debts.push(d.value)
  }

  if (!Array.isArray(receivablesRaw)) {
    return { ok: false, error: 'La lista de cuentas por cobrar ("Me deben") es inválida.' }
  }
  const receivables: Receivable[] = []
  const receivableIds = new Set<string>()
  for (let i = 0; i < receivablesRaw.length; i++) {
    const rec = validateReceivable(receivablesRaw[i], i)
    if (!rec.ok) return rec
    if (receivableIds.has(rec.value.id))
      return {
        ok: false,
        error: `Identificador de cuenta por cobrar duplicado: "${rec.value.id}".`,
      }
    receivableIds.add(rec.value.id)
    receivables.push(rec.value)
  }

  let ledger: LedgerEntry[] | undefined
  if (ledgerRaw !== undefined) {
    if (!Array.isArray(ledgerRaw)) {
      return { ok: false, error: 'El historial de movimientos reales es inválido.' }
    }
    ledger = []
    const ledgerIds = new Set<string>()
    for (let i = 0; i < ledgerRaw.length; i++) {
      const entry = validateLedgerEntry(ledgerRaw[i], i, pocketIds)
      if (!entry.ok) return entry
      if (ledgerIds.has(entry.value.id)) {
        return {
          ok: false,
          error: `Identificador de asiento duplicado: "${entry.value.id}".`,
        }
      }
      ledgerIds.add(entry.value.id)
      ledger.push(entry.value)
    }
  }

  if (!Array.isArray(goalsRaw)) {
    return { ok: false, error: 'La lista de metas es inválida.' }
  }
  const goals: Goal[] = []
  const goalIds = new Set<string>()
  const goalPocketIds = new Set<string>()
  const linkedRules = new Set<string>()
  for (let i = 0; i < goalsRaw.length; i++) {
    const parsedGoal = validateGoal(goalsRaw[i], i, pocketIds)
    if (!parsedGoal.ok) return parsedGoal
    if (goalIds.has(parsedGoal.value.id)) {
      return { ok: false, error: `Identificador de meta duplicado: "${parsedGoal.value.id}".` }
    }
    if (parsedGoal.value.status === 'active') {
      if (goalPocketIds.has(parsedGoal.value.pocketId)) {
        return { ok: false, error: 'Dos metas activas no pueden compartir el mismo bolsillo.' }
      }
      goalPocketIds.add(parsedGoal.value.pocketId)
    }
    goalIds.add(parsedGoal.value.id)
    const goal = parsedGoal.value
    const linked = goal.vehicleRuleId
    if (linked !== undefined) {
      if (
        goal.status === 'archived' ||
        linkedRules.has(linked) ||
        !rules.some((rule) => rule.id === linked && rule.vehicleId) ||
        !pockets.some(
          (p) => p.id === goal.pocketId && !p.archived && !p.system && p.id !== 'operating',
        )
      )
        delete goal.vehicleRuleId
      else linkedRules.add(linked)
    }
    goals.push(parsedGoal.value)
  }

  const state: FinancialState = {
    schemaVersion: SCHEMA_VERSION,
    initialized,
    anchorDateISO,
    ...(pendingSinceISO !== undefined ? { pendingSinceISO } : {}),
    pockets,
    liquidityFloor,
    rules,
    exceptions,
    paidOccurrenceKeys,
    ...(adjustmentsRaw !== undefined ? { paidOccurrenceAdjustments } : {}),
    ...(snapshotsRaw !== undefined ? { paidOccurrenceSnapshots } : {}),
    ...(partialsRaw !== undefined ? { paidOccurrencePartials } : {}),
    ...(ledger !== undefined ? { ledger } : {}),
    transfers,
    debts,
    receivables,
    goals,
    ...(hasOwn(raw, 'vehicles') ? { vehicles } : {}),
  }
  if (lastReconciledAt !== undefined) {
    state.lastReconciledAt = lastReconciledAt
  }
  if (cashAccruedThroughISO !== undefined) state.cashAccruedThroughISO = cashAccruedThroughISO
  if (hasOwn(raw, 'payroll')) {
    const payroll = normalizePayrollProfile(raw.payroll)
    // Payroll is auxiliary: a corrupt profile must not block restoring the
    // financial data, so it is dropped instead of rejecting the whole backup.
    if (payroll !== undefined) state.payroll = payroll
  }
  if (hasOwn(raw, 'businessPayroll')) {
    const businessPayroll = normalizeBusinessPayrollState(raw.businessPayroll)
    if (businessPayroll !== undefined) state.businessPayroll = businessPayroll
  }

  return { ok: true, value: state }
}

function validatePreferences(
  raw: unknown,
): { ok: true; value: AppPreferences } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Las preferencias del respaldo son inválidas.' }
  }
  const themeMode = hasOwn(raw, 'themeMode') ? raw.themeMode : undefined
  const defaultHorizonDays = hasOwn(raw, 'defaultHorizonDays') ? raw.defaultHorizonDays : undefined
  const quickAddOverlayEnabled = hasOwn(raw, 'quickAddOverlayEnabled')
    ? raw.quickAddOverlayEnabled
    : false
  const experience = hasOwn(raw, 'experience') ? raw.experience : 'simple'
  const experienceChosen = hasOwn(raw, 'experienceChosen') ? raw.experienceChosen : false
  const onboardingDismissed = hasOwn(raw, 'onboardingDismissed') ? raw.onboardingDismissed : false
  const payCycleDaysRaw = hasOwn(raw, 'payCycleDays') ? raw.payCycleDays : undefined
  const closingsSeenRaw = hasOwn(raw, 'closingsSeen') ? raw.closingsSeen : undefined
  const budgetsRaw = hasOwn(raw, 'budgets') ? raw.budgets : undefined
  const remindersEnabledRaw = hasOwn(raw, 'remindersEnabled') ? raw.remindersEnabled : false
  const hideAmountsRaw = hasOwn(raw, 'hideAmountsInNotifications')
    ? raw.hideAmountsInNotifications
    : false
  const liveActivitiesRaw = hasOwn(raw, 'liveActivitiesEnabled') ? raw.liveActivitiesEnabled : false

  if (typeof themeMode !== 'string' || !VALID_THEME_MODES.has(themeMode)) {
    return { ok: false, error: 'El modo de tema en preferencias es inválido.' }
  }
  if (defaultHorizonDays !== 90 && defaultHorizonDays !== 365) {
    return { ok: false, error: 'El horizonte predeterminado en preferencias es inválido.' }
  }
  if (typeof quickAddOverlayEnabled !== 'boolean') {
    return { ok: false, error: 'La preferencia del botón flotante es inválida.' }
  }
  if (experience !== 'simple' && experience !== 'advanced') {
    return { ok: false, error: 'El modo de experiencia es inválido.' }
  }
  if (typeof experienceChosen !== 'boolean' || typeof onboardingDismissed !== 'boolean') {
    return { ok: false, error: 'Las banderas de onboarding son inválidas.' }
  }
  if (typeof remindersEnabledRaw !== 'boolean' || typeof hideAmountsRaw !== 'boolean') {
    return { ok: false, error: 'Las preferencias de recordatorios son inválidas.' }
  }
  if (typeof liveActivitiesRaw !== 'boolean') {
    return { ok: false, error: 'La preferencia de avisos fijados es inválida.' }
  }
  let budgets: Budget[] | undefined
  if (budgetsRaw !== undefined) {
    if (!Array.isArray(budgetsRaw) || budgetsRaw.length > 20) {
      return { ok: false, error: 'Los sobres del respaldo son inválidos.' }
    }
    const byCategory = new Map<string, Budget>()
    for (const item of budgetsRaw) {
      if (!isPlainObject(item)) {
        return { ok: false, error: 'Un sobre del respaldo es inválido.' }
      }
      const category = hasOwn(item, 'category') ? item.category : undefined
      const monthlyLimit = hasOwn(item, 'monthlyLimit') ? item.monthlyLimit : undefined
      if (typeof category !== 'string' || category.trim() === '') {
        return { ok: false, error: 'Un sobre del respaldo no tiene categoría.' }
      }
      if (!isFiniteNumber(monthlyLimit) || monthlyLimit < 0) {
        return { ok: false, error: `Límite inválido en el sobre "${category}".` }
      }
      if (byCategory.has(category.trim())) {
        return { ok: false, error: `Sobre duplicado: "${category}".` }
      }
      byCategory.set(category.trim(), { category: category.trim(), monthlyLimit })
    }
    budgets = sanitizeBudgets([...byCategory.values()])
  }
  let closingsSeen: string[] | undefined
  if (closingsSeenRaw !== undefined) {
    if (!Array.isArray(closingsSeenRaw) || closingsSeenRaw.length > 12) {
      return { ok: false, error: 'Los cierres vistos son inválidos.' }
    }
    let closingsValid = true
    for (const key of closingsSeenRaw) {
      if (typeof key !== 'string' || key.trim().length === 0) {
        closingsValid = false
        break
      }
    }
    if (!closingsValid) {
      return { ok: false, error: 'Los cierres vistos son inválidos.' }
    }
    closingsSeen = Array.from(new Set(closingsSeenRaw))
  }
  let payCycleDays: number[] | undefined
  if (payCycleDaysRaw !== undefined) {
    if (
      !Array.isArray(payCycleDaysRaw) ||
      payCycleDaysRaw.length === 0 ||
      payCycleDaysRaw.length > 4
    ) {
      return { ok: false, error: 'Los días de pago son inválidos.' }
    }
    let payCycleDaysValid = true
    for (const day of payCycleDaysRaw) {
      if (!isIntInRange(day, 1, 31)) {
        payCycleDaysValid = false
        break
      }
    }
    if (!payCycleDaysValid) {
      return { ok: false, error: 'Los días de pago son inválidos.' }
    }
    payCycleDays = Array.from(new Set(payCycleDaysRaw)).sort((a, b) => a - b)
  }

  return {
    ok: true,
    value: {
      themeMode: themeMode as ThemeMode,
      defaultHorizonDays,
      quickAddOverlayEnabled,
      experience,
      experienceChosen,
      onboardingDismissed,
      ...(payCycleDays !== undefined ? { payCycleDays } : {}),
      ...(closingsSeen !== undefined ? { closingsSeen } : {}),
      ...(budgets !== undefined ? { budgets } : {}),
      remindersEnabled: remindersEnabledRaw,
      hideAmountsInNotifications: hideAmountsRaw,
      liveActivitiesEnabled: liveActivitiesRaw,
    },
  }
}

export function importBackupJson(rawJson: string): ImportBackupResult {
  if (typeof rawJson !== 'string' || rawJson.trim() === '') {
    return {
      ok: false,
      error: 'El archivo de respaldo está vacío o no contiene texto JSON válido.',
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    return {
      ok: false,
      error:
        'El respaldo no tiene formato JSON válido. Verifica el contenido e inténtalo de nuevo.',
    }
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      error: 'El respaldo debe ser un objeto JSON válido.',
    }
  }

  const hasWrappedState = hasOwn(parsed, 'state')
  let rawStateObj: unknown
  let rawPrefs: unknown

  if (hasWrappedState) {
    const outerVersion = hasOwn(parsed, 'schemaVersion') ? parsed.schemaVersion : undefined
    if (outerVersion !== SCHEMA_VERSION && outerVersion !== 3) {
      if (typeof outerVersion === 'number' && outerVersion < 3) {
        return { ok: false, error: OUTDATED_SCHEMA_ERROR }
      }
      return {
        ok: false,
        error: `Versión de respaldo incompatible (${String(outerVersion)}). Se esperaba la versión ${SCHEMA_VERSION}.`,
      }
    }
    rawStateObj = parsed.state
    rawPrefs = hasOwn(parsed, 'preferences') ? parsed.preferences : undefined
  } else {
    rawStateObj = parsed
  }

  if (!isPlainObject(rawStateObj)) {
    return {
      ok: false,
      error: 'El respaldo no contiene un estado financiero válido.',
    }
  }

  const validatedState = validateFinancialStateObject(rawStateObj)
  if (!validatedState.ok) {
    return validatedState
  }

  if (rawPrefs !== undefined) {
    const validatedPrefs = validatePreferences(rawPrefs)
    if (!validatedPrefs.ok) {
      return validatedPrefs
    }
    return {
      ok: true,
      state: validatedState.value,
      preferences: validatedPrefs.value,
      ...parseBackupExtras(parsed, hasWrappedState),
    }
  }

  return {
    ok: true,
    state: validatedState.value,
    ...parseBackupExtras(parsed, hasWrappedState),
  }
}

const VALID_RECURRENCE_KINDS: ReadonlySet<string> = new Set<RecurrenceDecisionKind>([
  'snooze',
  'dismiss',
  'accept',
])
const TRANSFER_ACCOUNT_RE = /^[a-z_]+:\d{8,18}$/
const MAX_BACKUP_TRANSFER_MEMORY = 300

function normalizeBackupRecurrence(raw: unknown): RecurrenceDocument | undefined {
  if (!isPlainObject(raw)) return undefined
  if (raw.schemaVersion !== RECURRENCE_SCHEMA_VERSION) return undefined
  if (!isPlainObject(raw.decisions)) return undefined
  const decisions: Record<string, RecurrenceDecision> = {}
  for (const [key, value] of Object.entries(raw.decisions)) {
    if (!isPlainObject(value)) continue
    if (typeof value.kind !== 'string' || !VALID_RECURRENCE_KINDS.has(value.kind)) continue
    if (!isValidISODate(value.atISO)) continue
    const decision: RecurrenceDecision = {
      kind: value.kind as RecurrenceDecisionKind,
      atISO: value.atISO,
    }
    if (isValidISODate(value.untilISO)) decision.untilISO = value.untilISO
    if (typeof value.ruleId === 'string' && value.ruleId !== '') decision.ruleId = value.ruleId
    decisions[key] = decision
  }
  return { schemaVersion: RECURRENCE_SCHEMA_VERSION, decisions }
}

function isBackupTransferMemoryRow(row: unknown): row is BackupTransferMemoryRow {
  if (!isPlainObject(row)) return false
  if (typeof row.account !== 'string' || !TRANSFER_ACCOUNT_RE.test(row.account)) return false
  if (hasOwn(row, 'name')) {
    return typeof row.name === 'string' && row.name.trim() !== '' && !hasOwn(row, 'sourceId')
  }
  return (
    typeof row.sourceId === 'string' &&
    row.sourceId.trim() !== '' &&
    Array.isArray(row.links) &&
    row.links.length > 0 &&
    row.links.every((id) => typeof id === 'string' && id.trim() !== '')
  )
}

function parseBackupExtras(
  envelope: Record<string, unknown>,
  hasWrappedState: boolean,
): BackupExtras {
  if (!hasWrappedState) return {}
  const extras: BackupExtras = {}
  if (hasOwn(envelope, 'profileName') && typeof envelope.profileName === 'string') {
    extras.profileName = envelope.profileName.trim().slice(0, 48)
  }
  if (hasOwn(envelope, 'recurrence')) {
    const recurrence = normalizeBackupRecurrence(envelope.recurrence)
    if (recurrence !== undefined) extras.recurrence = recurrence
  }
  if (hasOwn(envelope, 'transferMemory') && Array.isArray(envelope.transferMemory)) {
    const rows = envelope.transferMemory
      .slice(0, MAX_BACKUP_TRANSFER_MEMORY)
      .filter(isBackupTransferMemoryRow)
    extras.transferMemory = rows
  }
  return extras
}
