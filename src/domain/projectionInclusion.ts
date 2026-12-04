import type { FinancialState } from './types'

/**
 * Movements, debts, and receivables are always reflected in the projection.
 * The UI no longer exposes a way to exclude them, so older documents are
 * normalized when loaded or imported.
 */
export function includeAllInProjection(state: FinancialState): FinancialState {
  let changed = false

  const rules = state.rules.map((rule) => {
    if (rule.active) return rule
    changed = true
    return { ...rule, active: true }
  })

  const debts = state.debts.map((debt) => {
    if (debt.active) return debt
    changed = true
    return { ...debt, active: true }
  })

  const receivables = state.receivables.map((receivable) => {
    if (receivable.includedInProjection) return receivable
    changed = true
    return { ...receivable, includedInProjection: true }
  })

  return changed ? { ...state, rules, debts, receivables } : state
}
