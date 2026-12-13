import { addDaysISO, daysBetweenISO } from './format'
import { occurrenceTerms } from './occurrenceTerms'
import { type ResolvedPayCycle, resolvePayCycle } from './payCycle'
import { isRuleOccurrence, nextRuleOccurrence, ruleOccurrenceDatesBetween } from './ruleSchedule'
import type { FinancialState, LedgerEntry, MovementRule } from './types'
import { isVehicleDocumentKind } from './vehiclePresets'
import type { VehicleDue, VehicleSavingsItem, VehicleSummaryInput } from './vehicles'

export function isProgrammedExpense(rule: MovementRule) {
  return (
    rule.kind === 'expense' &&
    rule.frequency !== 'monthly_buffer' &&
    (isVehicleDocumentKind(rule.vehicleExpenseKind) ||
      rule.frequency === 'once' ||
      rule.frequency === 'annual' ||
      rule.frequency === 'semiannual')
  )
}

/** Include moved occurrences outside the calendar window and the first live renewal beyond it. */
export function vehicleDues(input: VehicleSummaryInput, rule: MovementRule): VehicleDue[] {
  const { todayISO } = input
  const end = addDaysISO(todayISO, 366)
  const dates = new Set(ruleOccurrenceDatesBetween(rule, todayISO, end))
  const past = ruleOccurrenceDatesBetween(rule, rule.startDateISO, addDaysISO(todayISO, -1)).at(-1)
  if (past) dates.add(past)
  for (const exc of Object.values(input.exceptions ?? {})) {
    if (
      exc.ruleId === rule.id &&
      exc.overrideDateISO &&
      exc.overrideDateISO >= todayISO &&
      isRuleOccurrence(rule, exc.originalDateISO)
    )
      dates.add(exc.originalDateISO)
  }
  for (const key of Object.keys(input.paidOccurrencePartials ?? {})) {
    const date = key.slice(-10)
    if (key === `${rule.id}:${date}` && isRuleOccurrence(rule, date)) dates.add(date)
  }
  const dues: VehicleDue[] = []
  function append(date: string) {
    const key = `${rule.id}:${date}`
    const exc = input.exceptions?.[key]
    if (exc?.skipped || input.paidOccurrenceKeys?.[key]) return
    const partials = input.paidOccurrencePartials?.[key] ?? []
    const snapshot = partials.length ? input.paidOccurrenceSnapshots?.[key] : undefined
    const { scheduledDateISO, effectiveAmount } = occurrenceTerms(
      date,
      rule.amount,
      exc,
      snapshot,
      partials.length > 0,
    )
    const amount = effectiveAmount - partials.reduce((sum, p) => sum + p.amount, 0)
    if (amount <= 0) return
    dues.push({
      ruleId: rule.id,
      occurrenceDateISO: date,
      title: exc?.overrideTitle ?? rule.title,
      expenseKind: rule.vehicleExpenseKind,
      amount,
      dueDateISO: scheduledDateISO,
      daysUntil: daysBetweenISO(todayISO, scheduledDateISO),
      overdue: scheduledDateISO < todayISO,
    })
  }
  for (const date of dates) append(date)
  let cursor = addDaysISO(end, 1)
  // Zero-value historical rules cannot yield a funded renewal by advancing the calendar.
  while (rule.amount > 0 && !dues.some((d) => d.dueDateISO <= cursor)) {
    const next = nextRuleOccurrence(rule, cursor)
    if (!next || next < cursor) break
    if (!dates.has(next)) append(next)
    cursor = addDaysISO(next, 1)
  }
  return dues.sort((a, b) => a.dueDateISO.localeCompare(b.dueDateISO))
}

export function savingsSchedule(
  remaining: number,
  target: string,
  today: string,
  paydays: readonly string[],
  ledger: readonly LedgerEntry[],
  pocketId?: string,
) {
  const dates = paydays.filter((date) => date >= today && date <= target)
  const count = dates.length
  const immediate = count === 0 ? remaining : 0
  // Reconstruct today's quota before transfers. A withdrawal undoes the corresponding credit.
  let credited = 0
  if (dates[0] === today && pocketId) {
    for (const entry of ledger) {
      if (!entry.cashAffected || entry.effectiveDateISO !== today) continue
      // A top-up already spent on the previous renewal cannot cover the new cycle.
      if (entry.kind === 'pocket_transfer' || entry.kind === 'rule_payment') {
        credited = Math.max(0, credited + (entry.pocketDeltas[pocketId] ?? 0))
      }
    }
  }
  const nextContribution =
    count === 0
      ? 0
      : Math.min(remaining, Math.max(0, Math.ceil((remaining + credited) / count) - credited))
  let monthRemaining = immediate
  let rest = remaining
  for (const [index, date] of dates.entries()) {
    if (date.slice(0, 7) !== today.slice(0, 7)) break
    const amount =
      index === 0 ? nextContribution : Math.min(rest, Math.ceil(rest / (count - index)))
    monthRemaining += amount
    rest -= amount
  }
  return { paydaysRemaining: count, nextContribution, immediate, monthRemaining }
}

export function buildSavingsItems(
  input: VehicleSummaryInput,
  dues: VehicleDue[],
  cycle: ResolvedPayCycle,
): VehicleSavingsItem[] {
  return dues
    .map((due) => {
      const rule = input.rules.find((r) => r.id === due.ruleId)!
      const goal = input.goals?.find((g) => g.vehicleRuleId === rule.id && g.status === 'active')
      const pocket = goal && input.pockets?.find((p) => !p.archived && p.id === goal.pocketId)
      const saved = Math.max(0, Math.floor(pocket?.balance ?? 0))
      const remaining = Math.max(0, due.amount - saved)
      const targetDateISO = addDaysISO(due.dueDateISO, -(rule.savingsLeadDays ?? 1))
      return {
        ...due,
        goalId: pocket ? goal?.id : undefined,
        saved,
        remaining,
        targetDateISO,
        ...savingsSchedule(
          remaining,
          targetDateISO,
          input.todayISO,
          cycle.upcomingPaydaysISO,
          input.ledger ?? [],
          pocket?.id,
        ),
      }
    })
    .sort(
      (a, b) =>
        Number(b.overdue) - Number(a.overdue) ||
        Number(b.immediate > 0) - Number(a.immediate > 0) ||
        a.targetDateISO.localeCompare(b.targetDateISO),
    )
}

export function vehicleSavingsItems(
  state: FinancialState,
  todayISO: string,
  cycle?: ResolvedPayCycle,
): VehicleSavingsItem[] {
  const vehicle = state.vehicles?.find((v) => !v.archived)
  if (!vehicle) return []
  const input = { ...state, vehicle, todayISO }
  const dues = state.rules
    .filter((r) => r.vehicleId === vehicle.id && r.active && isProgrammedExpense(r))
    .flatMap((r) => vehicleDues(input, r).slice(0, 1))
  return buildSavingsItems(input, dues, cycle ?? resolvePayCycle(state, undefined, todayISO))
}
