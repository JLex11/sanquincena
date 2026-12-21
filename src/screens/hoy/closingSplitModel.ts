import type { ClosingCategory } from '../../domain/closing'

export type ClosingSplitId = 'ingresos' | 'gastos' | 'diferencia' | 'deficit'

export interface ClosingSplitSegment {
  id: ClosingSplitId
  amount: number
}

/**
 * Splits the closed cycle's income into what was spent and what is left over.
 * When spending exceeded income the roles invert: the income covers part of
 * the spending and the deficit is what left the pockets.
 */
export function closingIncomeSplit({
  income,
  expenses,
  net,
}: {
  income: number
  expenses: number
  net: number
}): ClosingSplitSegment[] | null {
  if (income <= 0 && expenses <= 0) return null
  return net >= 0
    ? [
        { id: 'gastos', amount: expenses },
        { id: 'diferencia', amount: net },
      ]
    : [
        { id: 'ingresos', amount: income },
        { id: 'deficit', amount: -net },
      ]
}

export interface ClosingCategorySegment {
  id: string
  amount: number
  /** Present only on the remainder segment that groups the smaller categories. */
  label?: string
}

/**
 * Expense distribution for the closing period: the top categories plus a
 * remainder segment when they do not cover the whole spending.
 */
export function closingCategorySegments(
  topCategories: readonly ClosingCategory[],
  expenses: number,
): ClosingCategorySegment[] {
  if (expenses <= 0) return []
  const segments: ClosingCategorySegment[] = topCategories
    .filter((item) => item.amount > 0)
    .map((item) => ({ id: item.category, amount: item.amount }))
  const covered = segments.reduce((sum, segment) => sum + segment.amount, 0)
  const rest = expenses - covered
  if (rest > 0) segments.push({ id: 'resto', amount: rest, label: 'Resto de categorías' })
  return segments
}
