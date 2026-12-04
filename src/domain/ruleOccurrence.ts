import { isRuleOccurrence } from './projection'
import type { MovementRule, TimelineEvent } from './types'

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
