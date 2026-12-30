import type { Commitment } from './commitments'
import { addDaysISO, clampDayOfMonth, daysBetweenISO, formatCOP, formatSpanishDate } from './format'
import { payCycleCopy, previousCycleLabel, type ResolvedPayCycle } from './payCycle'
import { nextRuleOccurrence, ruleOccurrenceDatesBetween } from './ruleSchedule'
import type { FinancialState, ProjectionResult } from './types'
import { isVehicleDocumentKind, VEHICLE_EXPENSE_KIND_LABELS } from './vehiclePresets'

export type ReminderKind = 'payday' | 'payment_due' | 'card_cutoff' | 'floor_breach' | 'closing'

export type ReminderDeepLink = 'hoy' | 'plan' | 'deudas' | 'business:payroll'

/**
 * Native delivery priority. Only today's and overdue payments are `high`:
 * they ride the urgent notification channel on Android. Anything else (or a
 * missing field in a plan persisted by an older build) stays `default`.
 */
export type ReminderUrgency = 'default' | 'high'

export interface ReminderAction {
  type: 'mark_paid'
  /** Stable occurrence identity: normally `ruleId:originalDateISO`. */
  occurrenceKey: string
  ruleId: string
  /** Due date used for display; the identity is `occurrenceKey`. */
  dateISO: string
  title: string
  amount: number
}

export interface Reminder {
  id: string
  kind: ReminderKind
  /** Day the reminder should fire. */
  dateISO: string
  title: string
  body: string
  deepLink: ReminderDeepLink
  amount?: number
  urgency?: ReminderUrgency
  /** Only for a payment_due reminder with one payable rule occurrence. */
  action?: ReminderAction
}

export interface ReminderPlanInput {
  state: FinancialState
  cycle: ResolvedPayCycle
  commitments: readonly Commitment[]
  projection: Pick<ProjectionResult, 'floorBreaches'>
  todayISO: string
  enabled: boolean
  hideAmounts: boolean
}

export function paymentActionFor(group: readonly Commitment[]): ReminderAction | undefined {
  if (group.length !== 1) return undefined
  const item = group[0]
  if (item === undefined || item.source !== 'rule' || item.ruleId === undefined) return undefined
  return {
    type: 'mark_paid',
    occurrenceKey: item.key,
    ruleId: item.ruleId,
    dateISO: item.scheduledDateISO,
    title: item.title,
    amount: item.amount,
  }
}

const KIND_ORDER: Record<ReminderKind, number> = {
  payday: 0,
  payment_due: 1,
  card_cutoff: 2,
  floor_breach: 3,
  closing: 4,
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + delta
  return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 }
}

function nextDayOfMonth(
  day: number,
  todayYear: number,
  todayMonth: number,
  todayISO: string,
): string {
  const thisMonth = clampDayOfMonth(todayYear, todayMonth, day)
  if (thisMonth >= todayISO) return thisMonth
  const next = shiftMonth(todayYear, todayMonth, 1)
  return clampDayOfMonth(next.year, next.month, day)
}

function amountLabel(amount: number, hideAmounts: boolean): string {
  return hideAmounts ? 'un pago' : formatCOP(amount)
}

function paymentTitle(titles: readonly string[], when: 'today' | 'tomorrow' | 'late'): string {
  if (when === 'late') return 'Tienes pagos atrasados'
  const label = titles.length === 1 ? titles[0] : `${titles[0]} y ${titles.length - 1} más`
  return when === 'today' ? `Hoy pagas ${label}` : `Mañana pagas ${label}`
}

/**
 * Builds the reminders the app would show for the next days. It only reads
 * existing decisions: payday, commitments, card cutoffs, floor breaches and the
 * closing. The native scheduler consumes this same list.
 */
export function buildReminderPlan(input: ReminderPlanInput): Reminder[] {
  if (!input.enabled) return []
  const { state, cycle, commitments, projection, todayISO, hideAmounts } = input
  const reminders: Reminder[] = []
  const cycleCopy = payCycleCopy(cycle)
  // Hoisted out of the loops below: these depend only on todayISO.
  const windowEndISO = addDaysISO(todayISO, 7)
  const breachEndISO = addDaysISO(todayISO, 30)
  const [todayYear, todayMonth] = todayISO.split('-').map(Number)

  const nextPayday = cycle.nextPaydayISO
  const daysToPayday = daysBetweenISO(todayISO, nextPayday)
  if (cycle.source !== 'estimated' && daysToPayday >= 0 && daysToPayday <= 2) {
    const paydayIncomes = commitments
      .filter(
        (commitment) =>
          commitment.direction === 'in' &&
          commitment.source === 'rule' &&
          commitment.status !== 'paid' &&
          commitment.dateISO === nextPayday,
      )
      .reduce((sum, commitment) => sum + commitment.amount, 0)
    const dayBeforePayday = addDaysISO(nextPayday, -1)
    // biome-ignore lint/complexity/useMathMinMax: ISO dates compare as strings; Math.max would coerce them to NaN
    const dateISO = dayBeforePayday >= todayISO ? dayBeforePayday : todayISO
    reminders.push({
      id: `payday:${nextPayday}`,
      kind: 'payday',
      dateISO,
      title: daysToPayday === 0 ? 'Hoy te pagan' : 'Mañana te pagan',
      body:
        paydayIncomes > 0
          ? `Te llegan ${amountLabel(paydayIncomes, hideAmounts)}. Revisa tu plan.`
          : `Revisa tu plan para ${cycleCopy.demonstrative}.`,
      deepLink: 'hoy',
      ...(paydayIncomes > 0 ? { amount: paydayIncomes } : {}),
    })
  }

  const dueGroups = new Map<string, Commitment[]>()
  for (const commitment of commitments) {
    if (commitment.direction !== 'out') continue
    if (commitment.source === 'card_purchase' || commitment.source === 'scenario') continue
    if (commitment.status !== 'pending' && commitment.status !== 'overdue') continue
    if (commitment.dateISO < todayISO || commitment.dateISO > windowEndISO) continue
    const group = dueGroups.get(commitment.dateISO) ?? []
    group.push(commitment)
    dueGroups.set(commitment.dateISO, group)
  }
  for (const [dateISO, group] of [...dueGroups.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const total = group.reduce((sum, item) => sum + item.amount, 0)
    const late = group.some((item) => item.status === 'overdue')
    const when: 'today' | 'tomorrow' | 'late' = late
      ? 'late'
      : dateISO === todayISO
        ? 'today'
        : 'tomorrow'
    // biome-ignore lint/complexity/useMathMinMax: ISO dates compare as strings; Math.max would coerce them to NaN
    const reminderDate = addDaysISO(dateISO, -1) >= todayISO ? addDaysISO(dateISO, -1) : todayISO
    const action = paymentActionFor(group)
    reminders.push({
      id: `payment_due:${dateISO}`,
      kind: 'payment_due',
      dateISO: reminderDate,
      title: paymentTitle(
        group.map((item) => item.title),
        when,
      ),
      body: hideAmounts
        ? 'Revisa el total en tu plan.'
        : `Total ${formatCOP(total)}. Revisa tu plan.`,
      deepLink: 'plan',
      amount: total,
      ...(when === 'late' || when === 'today' ? { urgency: 'high' as const } : {}),
      ...(action !== undefined ? { action } : {}),
    })
  }

  // Motorcycle documents (SOAT, tecno, impuesto) must be paid BEFORE they
  // expire, so they get an advance warning 30 days ahead on top of the
  // day-of payment reminder above.
  const archivedVehicleIds = new Set(
    (state.vehicles ?? []).filter((vehicle) => vehicle.archived === true).map((v) => v.id),
  )
  for (const rule of state.rules) {
    if (!rule.active || rule.vehicleId === undefined) continue
    if (archivedVehicleIds.has(rule.vehicleId)) continue
    if (!isVehicleDocumentKind(rule.vehicleExpenseKind)) continue
    const keyFor = (dateISO: string) => `${rule.id}:${dateISO}`
    const remainingFor = (dateISO: string) =>
      Math.max(
        0,
        rule.amount -
          (state.paidOccurrencePartials?.[keyFor(dateISO)] ?? []).reduce(
            (sum, partial) => sum + partial.amount,
            0,
          ),
      )
    // Resolve the nearest unpaid occurrence (same exception rules as the
    // projection): a skipped one never warns, a moved one warns on its new
    // date, and an already-expired one warns today instead of going silent
    // until next year's occurrence.
    let resolved: { effectiveDateISO: string; remaining: number } | undefined
    const pastDates = ruleOccurrenceDatesBetween(rule, rule.startDateISO, addDaysISO(todayISO, -1))
    const lastPast = pastDates[pastDates.length - 1]
    if (lastPast !== undefined) {
      const exception = state.exceptions[keyFor(lastPast)]
      const remaining = remainingFor(lastPast)
      if (
        exception?.skipped !== true &&
        state.paidOccurrenceKeys[keyFor(lastPast)] !== true &&
        remaining > 0
      ) {
        resolved = { effectiveDateISO: exception?.overrideDateISO ?? lastPast, remaining }
      }
    }
    let cursorISO = todayISO
    for (let attempt = 0; attempt < 24 && resolved === undefined; attempt += 1) {
      const next = nextRuleOccurrence(rule, cursorISO)
      if (next === undefined) break
      const exception = state.exceptions[keyFor(next)]
      if (exception?.skipped === true || state.paidOccurrenceKeys[keyFor(next)] === true) {
        cursorISO = addDaysISO(next, 1)
        continue
      }
      const remaining = remainingFor(next)
      if (remaining <= 0) {
        cursorISO = addDaysISO(next, 1)
        continue
      }
      resolved = { effectiveDateISO: exception?.overrideDateISO ?? next, remaining }
    }
    if (resolved === undefined) continue
    const { effectiveDateISO, remaining } = resolved
    const daysUntilDue = daysBetweenISO(todayISO, effectiveDateISO)
    if (daysUntilDue > 45) continue
    const overdue = daysUntilDue < 0
    const warnDateISO = addDaysISO(effectiveDateISO, -30)
    reminders.push({
      id: `vehicle_due:${rule.id}:${effectiveDateISO}`,
      kind: 'payment_due',
      dateISO: overdue || warnDateISO < todayISO ? todayISO : warnDateISO,
      title: overdue ? `Documento vencido: ${rule.title}` : `Vence pronto: ${rule.title}`,
      body: overdue
        ? `${VEHICLE_EXPENSE_KIND_LABELS[rule.vehicleExpenseKind]} de tu moto venció el ${formatSpanishDate(effectiveDateISO, 'medium')}. Págalo cuanto antes para poder circular.`
        : `${VEHICLE_EXPENSE_KIND_LABELS[rule.vehicleExpenseKind]} de tu moto vence el ${formatSpanishDate(effectiveDateISO, 'medium')}. Págala antes para circular tranquilo.`,
      deepLink: 'plan',
      ...(hideAmounts ? {} : { amount: remaining }),
    })
  }

  for (const debt of state.debts) {
    if (!debt.active || debt.kind !== 'credit_card' || debt.balance <= 0) continue
    const cutoffISO = nextDayOfMonth(debt.cutoffDay, todayYear!, todayMonth!, todayISO)
    const reminderISO = addDaysISO(cutoffISO, -3)
    if (reminderISO < todayISO) continue
    if (daysBetweenISO(todayISO, cutoffISO) > 14) continue
    reminders.push({
      id: `card_cutoff:${debt.id}:${cutoffISO}`,
      kind: 'card_cutoff',
      dateISO: reminderISO,
      title: 'Corte de tarjeta',
      body: `El corte de ${debt.name} es el ${formatSpanishDate(cutoffISO, 'medium')}.`,
      deepLink: 'deudas',
    })
  }

  const breach = projection.floorBreaches.find(
    (item) => item.dateISO >= todayISO && item.dateISO <= breachEndISO,
  )
  if (breach !== undefined) {
    const reminderISO = addDaysISO(breach.dateISO, -2)
    reminders.push({
      id: `floor_breach:${breach.dateISO}`,
      kind: 'floor_breach',
      // biome-ignore lint/complexity/useMathMinMax: ISO dates compare as strings; Math.max would coerce them to NaN
      dateISO: reminderISO >= todayISO ? reminderISO : todayISO,
      title: 'Cuidado con tu colchón',
      body: hideAmounts
        ? `El ${formatSpanishDate(breach.dateISO, 'medium')} tu saldo podría caer bajo el colchón.`
        : `El ${formatSpanishDate(breach.dateISO, 'medium')} te faltarían ${formatCOP(breach.deficit)} para mantener tu colchón.`,
      deepLink: 'plan',
      amount: breach.deficit,
    })
  }

  const boundary = cycle.calendarPaydaysISO?.[0] ?? nextPayday
  const daysToClose = daysBetweenISO(todayISO, boundary)
  if (
    cycle.source !== 'estimated' &&
    cycle.previousPaydaysISO.some((date) => date < boundary) &&
    daysToClose >= 0 &&
    daysToClose <= 1
  ) {
    reminders.push({
      id: `closing:${boundary}`,
      kind: 'closing',
      dateISO: boundary,
      title: `Revisa ${previousCycleLabel(cycle)}`,
      body: 'Mira en qué se fue la plata.',
      deepLink: 'hoy',
    })
  }

  return reminders
    .sort((a, b) => {
      if (a.dateISO !== b.dateISO) return a.dateISO < b.dateISO ? -1 : 1
      return KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
    })
    .slice(0, 20)
}

/** Merges personal and business reminders, deduplicated by id, sorted and capped at 20. */
export function mergeReminderPlans(
  personal: readonly Reminder[],
  business: readonly Reminder[],
): Reminder[] {
  const byId = new Map<string, Reminder>()
  for (const item of personal) byId.set(item.id, item)
  for (const item of business) byId.set(item.id, item)
  return [...byId.values()]
    .sort((a, b) => {
      if (a.dateISO !== b.dateISO) return a.dateISO < b.dateISO ? -1 : 1
      return KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
    })
    .slice(0, 20)
}
