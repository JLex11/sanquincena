import { isRuleOccurrence } from './ruleSchedule'
import type { FinancialState, MovementRule, TimelineEvent } from './types'

/**
 * Rebuilds an occurrence from its stable key when the forward projection skips
 * it (for example a past pending occurrence before the projection start).
 */
export function ruleOccurrenceEventFor(state: FinancialState, key: string): TimelineEvent | null {
  if (key.length < 12 || key[key.length - 11] !== ':') return null
  const ruleId = key.slice(0, -11)
  const dateISO = key.slice(-10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return null
  const rule = state.rules.find((item) => item.id === ruleId)
  if (!rule) return null
  const base = buildRuleOccurrenceEvent(rule, dateISO)
  if (!base) return null

  const exception = state.exceptions[key]
  if (!exception) return base
  const amount =
    exception.overrideAmount !== undefined && Number.isFinite(exception.overrideAmount)
      ? exception.overrideAmount
      : rule.amount
  return {
    ...base,
    scheduledDateISO: exception.overrideDateISO ?? base.scheduledDateISO,
    title: exception.overrideTitle ?? base.title,
    amount: rule.kind === 'income' ? amount : -amount,
    isException: true,
    ...(exception.skipped ? { skipped: true } : {}),
  }
}

/**
 * Builds the occurrence event for a rule without running a projection. Used
 * when a draft is registered and paid in the same step, including past dates
 * that the forward projection may skip.
 */
export function buildRuleOccurrenceEvent(
  rule: MovementRule,
  dateISO: string,
): TimelineEvent | null {
  if (!isRuleOccurrence(rule, dateISO)) return null
  const key = `${rule.id}:${dateISO}`
  return {
    id: key,
    key,
    dateISO,
    scheduledDateISO: dateISO,
    originalDateISO: dateISO,
    source: 'rule',
    ruleId: rule.id,
    kind: rule.kind,
    title: rule.title,
    category: rule.category,
    amount: rule.kind === 'income' ? rule.amount : -rule.amount,
    pocketId: rule.pocketId,
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 0,
  }
}
