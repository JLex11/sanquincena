import type { GoalProgress } from '../../domain/goals'
import type { ResolvedPayCycle } from '../../domain/payCycle'

export function goalTimeline(item: GoalProgress, cycle: ResolvedPayCycle, today: string) {
  const { goal, remaining, paydaysRemaining, requiredPerPayday } = item
  const includeToday = !!goal.vehicleRuleId && (paydaysRemaining ?? 0) > 0 && !!requiredPerPayday
  const dates = cycle.upcomingPaydaysISO.filter(
    (day) => day > today || (day === today && includeToday),
  )
  const immediate = paydaysRemaining === 0
  if (immediate) dates.unshift(today)
  const target = goal.targetDateISO
  const dueCount = target ? dates.filter((day) => day <= target).length : null
  // Simulate equal deposits. A partially funded vehicle payment today may be
  // smaller than the following ones, so don't repeat its residual every payday.
  const suggested = Math.ceil(remaining / Math.max(1, dueCount ?? 6))
  // Keep the axis fixed while dragging, with room to compare later arrivals.
  const horizon = Math.min(dates.length, Math.max(8, Math.ceil((dueCount ?? 6) * 1.4)))
  const size = Math.min(24, horizon)
  const periods = Array.from({ length: size }, (_, i) => Math.round(((i + 1) * horizon) / size))
  // A group boundary must land exactly on the last eligible payday.
  if (dueCount && !periods.includes(dueCount)) {
    const nearest = Math.max(0, Math.min(size - 2, Math.round((dueCount * size) / horizon) - 1))
    periods[nearest] = dueCount
  }
  return {
    dates,
    periods,
    dueCount,
    suggested,
    maximum: Math.ceil(Math.min(remaining, suggested * 3)),
    immediate,
  }
}

export function projectGoal(
  item: GoalProgress,
  timeline: ReturnType<typeof goalTimeline>,
  amount: number,
) {
  const { dates, dueCount, periods } = timeline
  const { remaining, target } = item
  const count = amount > 0 ? Math.ceil(remaining / amount) : null
  const finish = count ? dates[count - 1] : undefined
  const points = periods.map((period, i) => {
    const previous = periods[i - 1] ?? 0
    return {
      date: dates[period - 1]!,
      saved: Math.max(0, target - Math.max(0, remaining - amount * period)),
      deadline: dueCount === period,
      reached: !!count && previous < count && period >= count,
    }
  })
  return { count, finish, points }
}
