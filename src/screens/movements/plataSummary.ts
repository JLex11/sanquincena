import type { BudgetOverview } from '../../domain/budgets'
import { formatCOP } from '../../domain/format'
import type { MovementRule } from '../../domain/types'

export function canFilterMovements(rules: readonly Pick<MovementRule, 'kind'>[]) {
  return rules.some((rule) => rule.kind !== rules[0].kind)
}

export function spendingLimitSummary(
  overview: Pick<BudgetOverview, 'totalLimit' | 'totalSpent' | 'overCount'> | null,
) {
  if (!overview?.totalLimit) return undefined
  if (overview.overCount > 0) {
    return overview.overCount === 1
      ? 'Superaste el límite de una categoría'
      : `Superaste el límite de ${overview.overCount} categorías`
  }
  return `${formatCOP(overview.totalSpent)} de ${formatCOP(overview.totalLimit)} este mes`
}
