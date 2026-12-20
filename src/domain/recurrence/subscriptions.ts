import type { MovementRule } from '../types'
import type { RecurrencePattern } from './types'

export type Subscription = {
  key: string
  title: string
  amount: number
  cadence: 'monthly' | 'semiannual'
  confirmed: boolean
} & (
  | { coveredByRuleId: string; pattern?: RecurrencePattern }
  | { coveredByRuleId?: undefined; pattern: RecurrencePattern }
)

export function subscriptionPatterns(
  patterns: readonly RecurrencePattern[],
  suggestions: readonly RecurrencePattern[],
  rules: readonly MovementRule[] = [],
  todayISO?: string,
): Subscription[] {
  const covered = new Map<string, RecurrencePattern>()
  const subscriptions: Subscription[] = []
  for (const pattern of patterns) {
    if (
      pattern.kind !== 'expense' ||
      (pattern.cadence !== 'monthly' && pattern.cadence !== 'semiannual')
    )
      continue
    const id = pattern.coveredByRuleId
    // Detection sorts by confidence. Keep the strongest match for a shared rule.
    if (id && !covered.has(id)) covered.set(id, pattern)
  }
  for (const rule of rules) {
    const pattern = covered.get(rule.id)
    if (
      !rule.active ||
      rule.kind !== 'expense' ||
      (!rule.subscription && !pattern) ||
      (rule.frequency !== 'monthly' && rule.frequency !== 'semiannual') ||
      (todayISO && rule.endDateISO && rule.endDateISO < todayISO)
    )
      continue
    subscriptions.push({
      key: `rule-${rule.id}`,
      title: rule.title,
      amount: rule.amount,
      cadence: rule.frequency,
      confirmed: rule.subscription === true,
      coveredByRuleId: rule.id,
      pattern,
    })
  }
  for (const pattern of suggestions) {
    const { key, title, amount, cadence, kind, coveredByRuleId } = pattern
    if (
      !coveredByRuleId &&
      kind === 'expense' &&
      (cadence === 'monthly' || cadence === 'semiannual')
    )
      subscriptions.push({ key, title, amount, cadence, pattern, confirmed: false })
  }
  return subscriptions
}

export function subscriptionImpact(pattern: Subscription): number {
  return pattern.amount * (pattern.cadence === 'monthly' ? 12 : 2)
}
