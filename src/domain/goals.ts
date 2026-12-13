import { daysBetweenISO, formatCOP } from './format'
import type { ResolvedPayCycle } from './payCycle'
import type { Goal, LedgerEntry, Pocket } from './types'
import { savingsSchedule } from './vehicleSavings'

export interface GoalProgress {
  vehicleAdvice?: string
  goal: Goal
  pocket: Pocket | undefined
  saved: number
  target: number
  remaining: number
  /** 0..1, clamped. */
  progress: number
  /** Amount to set aside each payday to finish on time. Null without a date. */
  requiredPerPayday: number | null
  paydaysRemaining: number | null
  /** True when the current balance is at or ahead of the linear pace. */
  onTrack: boolean
}

/** Prioritize overdue shortfalls, then today's vehicle installments, then the next payday. */
export function goalContributionPlan(
  goals: GoalProgress[],
  cycle: ResolvedPayCycle,
  today: string,
) {
  const pending = goals.filter((g) => g.remaining > 0)
  const done = goals.filter((g) => !g.remaining)
  const urgent = pending.filter((g) => g.paydaysRemaining === 0)
  const undatedOnly = pending.length > 0 && pending.every((item) => item.paydaysRemaining === null)
  const due = pending.filter((g) => (g.requiredPerPayday ?? 0) > 0)
  const todayDue = due.filter(
    (g) => g.goal.vehicleRuleId && cycle.upcomingPaydaysISO.includes(today),
  )
  const selected = urgent.length ? urgent : todayDue.length ? todayDue : due
  const total = selected.reduce(
    (sum, g) => sum + Math.ceil(urgent.length ? g.remaining : (g.requiredPerPayday ?? 0)),
    0,
  )
  const date = todayDue.length
    ? today
    : (cycle.upcomingPaydaysISO.find((day) => day > today) ?? cycle.nextPaydayISO)
  return { pending, done, urgent, undatedOnly, due, todayDue, selected, total, date }
}

/**
 * Progress is the linked pocket balance, not a parallel counter: contributions
 * are normal transfers and deleting a goal never deletes the saved money.
 */
export function buildGoalProgress(
  goals: readonly Goal[],
  pockets: readonly Pocket[],
  cycle: ResolvedPayCycle,
  todayISO: string,
  ledger: readonly LedgerEntry[] = [],
): GoalProgress[] {
  const pocketById = new Map(pockets.map((pocket) => [pocket.id, pocket]))

  return goals
    .filter((goal) => goal.status === 'active')
    .map((goal) => {
      const pocket = pocketById.get(goal.pocketId)
      const balance = pocket?.archived === true ? 0 : (pocket?.balance ?? 0)
      const saved = goal.vehicleRuleId ? Math.max(0, Math.floor(balance)) : balance
      let vehicleAdvice: string | undefined
      const target = Math.max(0, goal.targetAmount)
      const remaining = Math.max(0, target - saved)
      const progress = target > 0 ? Math.min(1, Math.max(0, saved / target)) : 0

      let requiredPerPayday: number | null = null
      let paydaysRemaining: number | null = null
      let onTrack = remaining === 0

      if (goal.targetDateISO !== undefined) {
        const totalDays = daysBetweenISO(goal.createdAtISO, goal.targetDateISO)
        const elapsedDays = daysBetweenISO(goal.createdAtISO, todayISO)
        const expected =
          totalDays > 0 ? target * Math.min(1, Math.max(0, elapsedDays / totalDays)) : target
        onTrack = remaining === 0 || saved + 1 >= expected
        if (goal.vehicleRuleId) {
          const schedule = savingsSchedule(
            remaining,
            goal.targetDateISO,
            todayISO,
            cycle.upcomingPaydaysISO,
            ledger,
            pocket?.id,
          )
          paydaysRemaining = schedule.paydaysRemaining
          requiredPerPayday = schedule.nextContribution
          vehicleAdvice =
            remaining === 0
              ? 'Dinero listo'
              : schedule.immediate > 0
                ? `Faltan ${formatCOP(remaining)} hoy`
                : requiredPerPayday === 0
                  ? 'Aporte de hoy completo'
                  : `Próximo aporte · ${formatCOP(requiredPerPayday)}`
        } else {
          paydaysRemaining = cycle.upcomingPaydaysISO.filter(
            (dateISO) => dateISO > todayISO && dateISO <= goal.targetDateISO!,
          ).length
          requiredPerPayday = paydaysRemaining > 0 ? remaining / paydaysRemaining : remaining
        }
      }

      return {
        vehicleAdvice,
        goal,
        pocket,
        saved,
        target,
        remaining,
        progress,
        requiredPerPayday,
        paydaysRemaining,
        onTrack,
      }
    })
}
