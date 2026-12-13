import { addDaysISO, daysBetweenISO } from './format'
import { type ResolvedPayCycle, resolvePayCycle } from './payCycle'
import { deleteRuleFromState } from './ruleLifecycle'
import type {
  FinancialState,
  LedgerEntry,
  MovementRule,
  Vehicle,
  VehicleExpenseKind,
  VehicleKind,
} from './types'
import { sanitizeVehicleDocuments } from './vehicleDocuments'
import { isVehicleDocumentKind, VEHICLE_EXPENSE_KIND_LABELS } from './vehiclePresets'
import { buildSavingsItems, isProgrammedExpense, vehicleDues } from './vehicleSavings'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** The single non-archived vehicle shown in "Mi moto" (v1 keeps one). */
export function activeVehicle(vehicles: readonly Vehicle[] | undefined): Vehicle | undefined {
  return vehicles?.find((vehicle) => vehicle.archived !== true)
}

/**
 * Archives a vehicle and stops its future expenses by removing its rules.
 * Deleting (not deactivating) is required: loading forces `active: true`
 * on every rule, so a paused rule would resurrect on the next launch.
 * Paid occurrences, snapshots and the ledger stay untouched.
 */
export function archiveVehicleFromState(state: FinancialState, vehicleId: string): FinancialState {
  let next: FinancialState = {
    ...state,
    vehicles: (state.vehicles ?? []).map((vehicle) =>
      vehicle.id === vehicleId ? { ...vehicle, archived: true } : vehicle,
    ),
  }
  for (const rule of state.rules.filter((item) => item.vehicleId === vehicleId)) {
    next = deleteRuleFromState(next, rule.id)
  }
  return next
}

export function vehicleRules(rules: readonly MovementRule[], vehicleId: string): MovementRule[] {
  return rules.filter((rule) => rule.vehicleId === vehicleId)
}

/** Colombian plates without spaces/dashes, uppercase: "abc-12d" -> "ABC12D". */
export function normalizePlate(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 8)
}

function isValidISODateField(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false
  try {
    daysBetweenISO(value, value)
    return true
  } catch {
    return false
  }
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/**
 * Tolerant vehicle cleanup for stored/imported documents: invalid entries
 * are dropped (never the whole document), unknown fields are ignored and
 * ids are deduplicated keeping the first.
 */
export function sanitizeVehicles(raw: unknown): Vehicle[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const vehicles: Vehicle[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    const id = optionalString(record.id)
    if (id === undefined || seen.has(id)) continue
    const kind: VehicleKind = record.kind === 'carro' ? 'carro' : 'moto'
    const year =
      typeof record.year === 'number' &&
      Number.isInteger(record.year) &&
      record.year >= 1980 &&
      record.year <= 2100
        ? record.year
        : undefined
    const engineCc =
      typeof record.engineCc === 'number' &&
      Number.isFinite(record.engineCc) &&
      record.engineCc > 0 &&
      record.engineCc <= 10000
        ? Math.round(record.engineCc)
        : undefined
    const plate =
      typeof record.plate === 'string' ? normalizePlate(record.plate) || undefined : undefined
    const photoFileName =
      typeof record.photoFileName === 'string' && record.photoFileName.trim() !== ''
        ? record.photoFileName.trim().split(/[\\/]/).pop()?.slice(0, 80)
        : undefined
    const documents = sanitizeVehicleDocuments(record.documents)
    const currentKm =
      typeof record.currentKm === 'number' &&
      Number.isFinite(record.currentKm) &&
      record.currentKm >= 0 &&
      record.currentKm <= 2_000_000
        ? Math.round(record.currentKm)
        : undefined
    const vehicle: Vehicle = {
      id,
      kind,
      alias: (optionalString(record.alias) ?? 'Mi moto').slice(0, 40),
      ...(optionalString(record.brand) !== undefined
        ? { brand: optionalString(record.brand) }
        : {}),
      ...(optionalString(record.model) !== undefined
        ? { model: optionalString(record.model) }
        : {}),
      ...(year !== undefined ? { year } : {}),
      ...(plate !== undefined ? { plate } : {}),
      ...(photoFileName !== undefined && photoFileName !== '' ? { photoFileName } : {}),
      ...(documents !== undefined ? { documents } : {}),
      ...(currentKm !== undefined ? { currentKm } : {}),
      ...(engineCc !== undefined ? { engineCc } : {}),
      ...(optionalString(record.color) !== undefined
        ? { color: optionalString(record.color) }
        : {}),
      ...(isValidISODateField(record.purchaseDateISO)
        ? { purchaseDateISO: record.purchaseDateISO }
        : {}),
      ...(isValidISODateField(record.licenseExpiryISO)
        ? { licenseExpiryISO: record.licenseExpiryISO }
        : {}),
      ...(record.archived === true ? { archived: true } : {}),
      createdAtISO: isValidISODateField(record.createdAtISO) ? record.createdAtISO : '1970-01-01',
    }
    seen.add(id)
    vehicles.push(vehicle)
  }
  // The app keeps a single active vehicle: archive every extra one instead
  // of leaving orphaned rules invisible behind the first found.
  let activeSeen = false
  for (const vehicle of vehicles) {
    if (vehicle.archived === true) continue
    if (activeSeen) vehicle.archived = true
    else activeSeen = true
  }
  return vehicles
}

export interface VehicleDue {
  ruleId: string
  /** Original scheduled occurrence date (before any exception override). */
  occurrenceDateISO: string
  title: string
  expenseKind: VehicleExpenseKind | undefined
  amount: number
  dueDateISO: string
  /** Negative when overdue. */
  daysUntil: number
  overdue: boolean
}

export interface VehicleYearHit {
  ruleId: string
  occurrenceDateISO: string
  expenseKind: VehicleExpenseKind
  label: string
  amount: number
  dateISO: string
  day: number
}

export interface VehicleYearMonth {
  monthISO: string
  label: string
  total: number
  hits: VehicleYearHit[]
}

const MONTH_LABELS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const

export interface VehicleSavingsItem extends VehicleDue {
  goalId?: string
  targetDateISO: string
  saved: number
  remaining: number
  paydaysRemaining: number
  nextContribution: number
  immediate: number
  monthRemaining: number
}

export interface VehicleSavingsPlan {
  items: VehicleSavingsItem[]
  nextPaydayISO: string
  estimated: boolean
  nextContribution: number
  immediate: number
  monthRemaining: number
  monthlyBudget: number
  budgetItems: { ruleId: string; title: string; amount: number }[]
  paydays: string[]
}

export interface VehicleSummary {
  savingsPlan: VehicleSavingsPlan
  vehicle: Vehicle
  /** Unpaid document obligations (SOAT, tecno, impuesto), soonest first. */
  documentDues: VehicleDue[]
  /** Scheduled payments grouped by effective month, including one-off service. */
  yearStrip: VehicleYearMonth[]
  /** Average recurring ownership cost, independent of outstanding savings. */
  monthlyProvision: number
  spentThisMonth: number
  spentLast12Months: number
  rules: MovementRule[]
}

function monthlyFactor(frequency: MovementRule['frequency']): number {
  switch (frequency) {
    case 'annual':
      return 1 / 12
    case 'semiannual':
      return 1 / 6
    case 'monthly':
    case 'monthly_buffer':
      return 1
    case 'semimonthly':
      return 2
    case 'weekly':
      return 52 / 12
    case 'biweekly':
      return 26 / 12
    case 'once':
      return 0
  }
}

export interface VehicleSummaryInput {
  cycle?: ResolvedPayCycle
  pockets?: FinancialState['pockets']
  goals?: FinancialState['goals']
  paidOccurrenceSnapshots?: FinancialState['paidOccurrenceSnapshots']
  vehicle: Vehicle
  rules: readonly MovementRule[]
  ledger?: readonly LedgerEntry[]
  paidOccurrenceKeys?: Readonly<Record<string, boolean>>
  paidOccurrencePartials?: FinancialState['paidOccurrencePartials']
  exceptions?: FinancialState['exceptions']
  todayISO: string
}

export function vehicleNetSpent(
  ledger: readonly LedgerEntry[],
  vehicleId: string,
  fromISO: string,
  toISO: string,
): number {
  const net = ledger.reduce(
    (total, entry) =>
      entry.vehicleId === vehicleId &&
      entry.effectiveDateISO >= fromISO &&
      entry.effectiveDateISO <= toISO
        ? total - entry.amount
        : total,
    0,
  )
  return Math.max(0, Math.round(net))
}

export function buildVehicleSummary(input: VehicleSummaryInput): VehicleSummary {
  const { vehicle, todayISO } = input
  const rules = vehicleRules(input.rules, vehicle.id).filter((rule) => rule.active)
  const cycle = input.cycle ?? resolvePayCycle(input, undefined, todayISO)
  const groups = rules.filter(isProgrammedExpense).map((rule) => vehicleDues(input, rule))
  const upcoming = groups.flatMap((group) => group.slice(0, 1))
  const documentDues = upcoming
    .filter((d) => isVehicleDocumentKind(d.expenseKind))
    .sort((a, b) => a.daysUntil - b.daysUntil)
  const items = buildSavingsItems(input, upcoming, cycle)
  const budgetItems = rules
    .filter((r) => !isProgrammedExpense(r))
    .map((rule) => ({
      ruleId: rule.id,
      title: rule.title,
      amount: Math.round(rule.amount * monthlyFactor(rule.frequency)),
    }))
  const savingsPlan: VehicleSavingsPlan = {
    items,
    budgetItems,
    paydays: cycle.upcomingPaydaysISO,
    nextPaydayISO: cycle.nextPaydayISO,
    estimated: cycle.source === 'estimated',
    monthlyBudget: budgetItems.reduce((sum, r) => sum + r.amount, 0),
    nextContribution: items.reduce((sum, r) => sum + r.nextContribution, 0),
    immediate: items.reduce((sum, r) => sum + r.immediate, 0),
    monthRemaining: items.reduce((sum, r) => sum + r.monthRemaining, 0),
  }

  // Year strip: the next twelve months bucketed by document due month.
  const stripMonths: Array<{ year: number; month: number }> = []
  {
    let year = Number(todayISO.slice(0, 4))
    let month = Number(todayISO.slice(5, 7))
    for (let i = 0; i < 12; i += 1) {
      stripMonths.push({ year, month })
      month += 1
      if (month > 12) {
        month = 1
        year += 1
      }
    }
  }
  const hitsByMonth = new Map<string, VehicleYearHit[]>()
  for (const due of groups.flat()) {
    if (due.overdue) continue
    const kind = due.expenseKind ?? 'otro'
    const monthISO = due.dueDateISO.slice(0, 7)
    const hit: VehicleYearHit = {
      ruleId: due.ruleId,
      occurrenceDateISO: due.occurrenceDateISO,
      expenseKind: kind,
      label: isVehicleDocumentKind(kind) ? VEHICLE_EXPENSE_KIND_LABELS[kind] : due.title,
      amount: due.amount,
      dateISO: due.dueDateISO,
      day: Number(due.dueDateISO.slice(8, 10)),
    }
    const bucket = hitsByMonth.get(monthISO)
    if (bucket) bucket.push(hit)
    else hitsByMonth.set(monthISO, [hit])
  }
  const yearStrip: VehicleYearMonth[] = stripMonths.map(({ year, month }) => {
    const monthISO = `${year}-${String(month).padStart(2, '0')}`
    const hits = (hitsByMonth.get(monthISO) ?? []).sort((a, b) => (a.dateISO < b.dateISO ? -1 : 1))
    return {
      monthISO,
      label: MONTH_LABELS[month - 1]!,
      total: hits.reduce((sum, hit) => sum + hit.amount, 0),
      hits,
    }
  })

  const monthlyProvision = Math.round(
    rules.reduce((sum, rule) => sum + rule.amount * monthlyFactor(rule.frequency), 0),
  )

  const monthStartISO = `${todayISO.slice(0, 7)}-01`

  return {
    vehicle,
    savingsPlan,
    documentDues,
    yearStrip,
    monthlyProvision,
    spentThisMonth: vehicleNetSpent(input.ledger ?? [], vehicle.id, monthStartISO, todayISO),
    spentLast12Months: vehicleNetSpent(
      input.ledger ?? [],
      vehicle.id,
      addDaysISO(todayISO, -365),
      todayISO,
    ),
    rules,
  }
}
