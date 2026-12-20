import { clampDayOfMonth } from '../../domain/format'
import { inferCadence } from '../../domain/recurrence/cadence'
import type { Subscription } from '../../domain/recurrence/subscriptions'
import type { TimelineEvent } from '../../domain/types'
import { shiftCalendarMonth } from './calendarDates'

interface SubscriptionMonth {
  month: string
  total: number
  charges: { dateISO: string; pattern: Subscription; amount: number }[]
}

export function subscriptionCalendar(
  subscriptions: readonly Subscription[],
  todayISO: string,
  events: readonly TimelineEvent[],
): SubscriptionMonth[] {
  const months = Array.from(
    { length: 12 },
    (_, index): SubscriptionMonth => ({
      month: shiftCalendarMonth(todayISO, index),
      total: 0,
      charges: [],
    }),
  )
  const byMonth = new Map(months.map((month) => [month.month, month]))
  const covered = new Map<string, Subscription>()
  function add(dateISO: string, pattern: Subscription, amount: number) {
    const bucket = byMonth.get(dateISO.slice(0, 7))
    if (!bucket || dateISO < todayISO || amount <= 0) return
    bucket.charges.push({ dateISO, pattern, amount })
    bucket.total += amount
  }
  for (const subscription of subscriptions) {
    if (subscription.coveredByRuleId !== undefined) {
      covered.set(subscription.coveredByRuleId, subscription)
      continue
    }
    const { pattern, amount, cadence } = subscription
    const next = pattern.nextExpectedISO
    const interval = cadence === 'monthly' ? 1 : 6
    // A February date may be a clamped 31st. Recover the original anchor for later months.
    const anchor =
      inferCadence(pattern.occurrences.map((item) => item.dateISO))?.anchorDay ??
      Number(next.slice(8))
    add(next, subscription, amount)
    for (let offset = interval; offset < 12; offset += interval) {
      const month = shiftCalendarMonth(next, offset)
      if (!byMonth.has(month) || month === next.slice(0, 7)) break
      add(
        clampDayOfMonth(Number(month.slice(0, 4)), Number(month.slice(5)), anchor),
        subscription,
        amount,
      )
    }
  }
  // Covered series follow the projection, including overrides, partial payments and end dates.
  for (const event of events) {
    if (!event.ruleId || event.kind !== 'expense' || event.paid || event.skipped) continue
    const pattern = covered.get(event.ruleId)
    if (pattern) add(event.scheduledDateISO, pattern, -(event.remainingAmount ?? event.amount))
  }
  for (const month of months) {
    month.charges.sort(
      (a, b) =>
        a.dateISO.localeCompare(b.dateISO) || a.pattern.title.localeCompare(b.pattern.title),
    )
  }
  return months
}
