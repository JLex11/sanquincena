import { EXPENSE_CATEGORIES, expenseCategory } from '../../domain/expenseCategory'
import type { Budget, MovementRule } from '../../domain/types'

export function availableBudgetCategories(
  rows: readonly Budget[],
  spent: Record<string, number>,
  suggested: readonly Budget[],
  rules: readonly Pick<MovementRule, 'active' | 'kind' | 'category'>[],
) {
  const choices = new Set(
    [
      ...Object.keys(spent).sort((a, b) => spent[b]! - spent[a]!),
      ...suggested.map((item) => item.category),
      ...EXPENSE_CATEGORIES,
      ...rules
        .filter((rule) => rule.active && rule.kind === 'expense' && rule.category?.trim())
        .map((rule) => rule.category),
    ].map(expenseCategory),
  )
  for (const row of rows) choices.delete(expenseCategory(row.category))
  return [...choices]
}

/** Keep manual amounts and removed rows intact so Undo still restores the original value. */
export function mergeBudgetSuggestions(
  rows: Budget[],
  removed: readonly string[],
  suggestions: readonly Budget[],
): Budget[] {
  const next = rows.slice()
  let count = rows.filter((row) => !removed.includes(row.category)).length
  for (const suggestion of suggestions) {
    if (suggestion.monthlyLimit <= 0 || removed.includes(suggestion.category)) continue
    const index = next.findIndex((row) => row.category === suggestion.category)
    if (index >= 0) {
      if (next[index]?.monthlyLimit === 0) next[index] = suggestion
    } else if (count < 20) {
      next.push(suggestion)
      count++
    }
  }
  return next.some((row, index) => row !== rows[index]) ? next : rows
}
