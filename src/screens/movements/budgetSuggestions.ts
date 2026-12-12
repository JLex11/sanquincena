import type { Budget } from '../../domain/types'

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
