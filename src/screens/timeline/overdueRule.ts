import { isValidISODate } from '../../domain/recurrence/cadence'
import { ruleOccurrenceEventFor } from '../../domain/ruleOccurrence'
import type { FinancialState, OccurrenceException, TimelineEvent } from '../../domain/types'

// Projection intentionally drops past skipped occurrences. Keep the open detail reversible.
export function skippedRuleDetail(state: FinancialState, key: string): TimelineEvent | undefined {
  const exception = state.exceptions[key]
  if (
    !exception?.skipped ||
    state.paidOccurrenceKeys[key] ||
    state.paidOccurrencePartials?.[key]?.length
  )
    return
  const event = ruleOccurrenceEventFor(state, key)
  if (!event?.skipped || !state.rules.some((rule) => rule.id === exception.ruleId && rule.active))
    return
  return { ...event, ruleId: exception.ruleId, amount: 0, dateISO: event.scheduledDateISO }
}

export function overdueExpense(event: TimelineEvent, today: string) {
  return (
    event.source === 'rule' &&
    event.ruleId !== undefined &&
    event.kind === 'expense' &&
    !event.paid &&
    !event.skipped &&
    event.scheduledDateISO < today
  )
}

export function postponeExpense(
  event: TimelineEvent,
  existing: OccurrenceException | undefined,
  today: string,
  date: string,
): OccurrenceException | undefined {
  if (
    !overdueExpense(event, today) ||
    !event.ruleId ||
    event.paidAmount !== undefined ||
    date < today ||
    !isValidISODate(date)
  )
    return
  return {
    ...existing,
    key: `${event.ruleId}:${event.originalDateISO}`,
    ruleId: event.ruleId,
    originalDateISO: event.originalDateISO,
    overrideDateISO: date,
  }
}
