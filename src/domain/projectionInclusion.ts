import type { FinancialState } from './types'

/**
 * Movements, debts, and receivables are always reflected in the projection.
 * The UI no longer exposes a way to exclude them, so older documents are
 * normalized when loaded or imported.
 */
export function includeAllInProjection(state: FinancialState): FinancialState {
  const rulesChanged = state.rules.some((rule) => !rule.active)
  const debtsChanged = state.debts.some((debt) => !debt.active)
  const receivablesChanged = state.receivables.some(
    (receivable) => !receivable.includedInProjection,
  )

  if (!rulesChanged && !debtsChanged && !receivablesChanged) return state

  return {
    ...state,
    rules: rulesChanged
      ? state.rules.map((rule) => (rule.active ? rule : { ...rule, active: true }))
      : state.rules,
    debts: debtsChanged
      ? state.debts.map((debt) => (debt.active ? debt : { ...debt, active: true }))
      : state.debts,
    receivables: receivablesChanged
      ? state.receivables.map((receivable) =>
          receivable.includedInProjection
            ? receivable
            : { ...receivable, includedInProjection: true },
        )
      : state.receivables,
  }
}
