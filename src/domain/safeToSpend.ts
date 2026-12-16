import { buildCommitments, type Commitment, committedOutflows } from './commitments'
import type { ResolvedPayCycle } from './payCycle'
import { totalPocketBalance } from './pockets'
import type { FinancialState, Goal, TimelineEvent } from './types'

export type SafeToSpendStatus = 'ok' | 'tight' | 'short'

export interface SafeToSpendResult {
  /** Every active pocket, including money set aside for goals. */
  totalBalance: number
  /** Balances of pockets linked to active goals. */
  goalReserved: number
  /** User's liquidity floor. */
  floor: number
  /** Pending outflows until the next payday (absolute COP). */
  committed: number
  /** totalBalance - goalReserved - floor - committed. Can be negative. */
  available: number
  /** Spendable whole pesos per day, or the signed daily deficit. */
  perDay: number
  daysUntilNextPayday: number
  nextPaydayISO: string
  source: ResolvedPayCycle['source']
  status: SafeToSpendStatus
  /** The largest outflows, already sorted by date. */
  topCommitments: Commitment[]
}

export const TIGHT_AVAILABLE_COP = 50_000

/** Canonical status bands for an available amount; Hoy, the widget and future days share this. */
export function statusForAvailable(available: number): SafeToSpendStatus {
  return available < 0 ? 'short' : available < TIGHT_AVAILABLE_COP ? 'tight' : 'ok'
}

export interface SafeToSpendInput {
  state: FinancialState
  events: readonly TimelineEvent[]
  goals: readonly Goal[]
  cycle: ResolvedPayCycle
  todayISO: string
  /** Overrides state.liquidityFloor when the caller already resolved it. */
  floor?: number
  /**
   * Commitments already built from `events` (same `buildCommitments` output
   * the caller used for other derivations). When provided, they are used
   * as-is instead of rebuilding them from `events`.
   */
  commitments?: readonly Commitment[]
}

/**
 * The single "how much can I spend?" calculation. It never mutates state and it
 * is the only source for Hoy, the assistant and notifications.
 */
export function computeSafeToSpend(input: SafeToSpendInput): SafeToSpendResult {
  const { state, events, goals, cycle, todayISO } = input
  const activeGoals = goals.filter((goal) => goal.status === 'active')
  const goalPocketIds = new Set(activeGoals.map((goal) => goal.pocketId))
  const totalBalance = totalPocketBalance(state)
  let goalReserved = 0
  for (const pocket of state.pockets) {
    if (pocket.archived === true) continue
    if (goalPocketIds.has(pocket.id)) goalReserved += pocket.balance
  }

  const floor = input.floor ?? state.liquidityFloor
  const commitments = input.commitments ?? buildCommitments(events, todayISO)
  const outflows = committedOutflows(commitments, {
    todayISO,
    untilISO: cycle.nextPaydayISO,
    excludedPocketIds: goalPocketIds,
  })
  const committed = outflows.reduce((sum, item) => sum + item.amount, 0)
  const available = totalBalance - goalReserved - floor - committed
  const perDay = dailyAllowance(available, cycle.daysUntilNextPayday)
  const status = statusForAvailable(available)

  return {
    totalBalance,
    goalReserved,
    floor,
    committed,
    available,
    perDay,
    daysUntilNextPayday: cycle.daysUntilNextPayday,
    nextPaydayISO: cycle.nextPaydayISO,
    source: cycle.source,
    status,
    topCommitments: [...outflows].sort((a, b) => b.amount - a.amount).slice(0, 3),
  }
}

export function dailyAllowance(available: number, days: number) {
  const daily = available / Math.max(1, days)
  return daily > 0 ? Math.floor(daily) : daily
}
