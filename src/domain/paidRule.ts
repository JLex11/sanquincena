import { expenseCategory } from './expenseCategory'
import { addDaysISO, daysInTwelveMonthHorizon } from './format'
import { setOccurrencePaid } from './occurrencePayment'
import { buildRuleOccurrenceEvent } from './ruleOccurrence'
import { ruleOccurrenceDatesBetween } from './ruleSchedule'
import type { FinancialState, MovementRule } from './types'

export function firstOccurrenceKeyForRule(
  rule: MovementRule,
  todayISO: string,
): string | undefined {
  if (!rule.active) return undefined
  const endISO = addDaysISO(todayISO, daysInTwelveMonthHorizon(todayISO) - 1)
  const firstDate = ruleOccurrenceDatesBetween(rule, todayISO, endISO)[0]
  return firstDate !== undefined ? `${rule.id}:${firstDate}` : undefined
}

/** Only the fully paid state can leave this function. A schedule alone is
 * not a successful recording, even if the movement is history-only. */
export function preparePaidRule(
  state: FinancialState,
  input: Omit<MovementRule, 'id' | 'active'>,
  id: string,
  affectBalance: boolean,
  todayISO: string,
):
  | { ok: true; state: FinancialState; rule: MovementRule; occurrenceKey: string }
  | { ok: false; error: string } {
  if (!state.pockets.some((pocket) => pocket.id === input.pocketId && !pocket.archived)) {
    return { ok: false, error: 'Revisa el bolsillo del movimiento.' }
  }
  const rule: MovementRule = {
    ...input,
    id,
    active: true,
    amount: Math.round(input.amount),
    category: input.kind === 'expense' ? expenseCategory(input.category) : input.category,
  }
  if (!Number.isSafeInteger(rule.amount) || rule.amount <= 0) {
    return { ok: false, error: 'Revisa el monto del movimiento.' }
  }
  const date =
    rule.frequency === 'once'
      ? rule.startDateISO
      : (firstOccurrenceKeyForRule(rule, todayISO)?.slice(-10) ?? rule.startDateISO)
  const event = buildRuleOccurrenceEvent(rule, date)
  if (!event)
    return { ok: false, error: 'La fecha no corresponde a una ocurrencia del movimiento.' }
  const occurrenceKey = event.key
  if (
    state.rules.some((existing) => existing.id === id) ||
    state.paidOccurrenceKeys[occurrenceKey]
  ) {
    return { ok: false, error: 'El movimiento ya existe. Revisa el historial.' }
  }
  const next = setOccurrencePaid(
    { ...state, initialized: true, rules: [...state.rules, rule] },
    occurrenceKey,
    true,
    event,
    affectBalance,
    rule.startDateISO,
  )
  if (!next.paidOccurrenceKeys[occurrenceKey]) {
    return { ok: false, error: 'No se pudo marcar el pago del movimiento.' }
  }
  return { ok: true, state: next, rule, occurrenceKey }
}
