import type { FinancialState, OccurrenceException } from './types'

/**
 * Removes a plan without erasing what already happened. Paid occurrences,
 * their snapshots and the cash ledger stay in state so history and queries
 * survive; projection renders them as orphan paid events.
 */
export function deleteRuleFromState(state: FinancialState, ruleId: string): FinancialState {
  const prefix = `${ruleId}:`
  const exceptions: Record<string, OccurrenceException> = {}
  for (const [key, value] of Object.entries(state.exceptions)) {
    if (!key.startsWith(prefix) && value.ruleId !== ruleId) {
      exceptions[key] = value
    }
  }

  return {
    ...state,
    rules: state.rules.filter((rule) => rule.id !== ruleId),
    exceptions,
  }
}
