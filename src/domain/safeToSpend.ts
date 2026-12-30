import { buildCommitments, type Commitment, committedOutflows } from './commitments'
import { refundTotals, reversedLedgerIds } from './ledger'
import type { ResolvedPayCycle } from './payCycle'
import { totalPocketBalance } from './pockets'
import type { FinancialState, Goal, TimelineEvent } from './types'

export type SafeToSpendStatus = 'ok' | 'tight' | 'short'

export interface SafeToSpendResult {
  /** Every active pocket, including money set aside for goals. */
  totalBalance: number
  /** Positive savings left after funding the listed commitments. */
  goalReserved: number
  /** User's liquidity floor. */
  floor: number
  /** Pending outflows until the next payday (absolute COP). */
  committed: number
  /** totalBalance - goalReserved - floor - committed. Can be negative. */
  available: number
  /** Stable daily spending allowance for today before today's discretionary cash expenses. */
  dailyBase: number
  /** Discretionary cash spent today that reduced `available` (>= 0). */
  spentToday: number
  /** Remaining allowance for today (`dailyBase - spentToday`), or `available` when short. */
  remainingToday: number
  /** Daily pace for the remaining days after today. */
  futurePerDay: number
  /** Kept equal to `dailyBase` (or signed daily deficit when `available < 0`). */
  perDay: number
  daysUntilNextPayday: number
  nextPaydayISO: string
  source: ResolvedPayCycle['source']
  status: SafeToSpendStatus
  /** Largest pending outflows at face value. */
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

export function activeGoalBalances(
  state: FinancialState,
  goals: readonly Goal[] = state.goals ?? [],
) {
  const ids = new Set(goals.filter((goal) => goal.status === 'active').map((goal) => goal.pocketId))
  const balances = new Map<string, number>()
  for (const pocket of state.pockets) {
    if (!pocket.archived && ids.has(pocket.id)) balances.set(pocket.id, pocket.balance)
  }
  return balances
}

export interface PocketAvailability {
  balance: number
  committed: number
  goalReserved: number
  /** Signed remainder after bills and savings. The liquidity floor is global. */
  remaining: number
  outflows: Commitment[]
}

export function pocketAvailability(
  state: FinancialState,
  commitments: readonly Commitment[],
  todayISO: string,
  untilISO: string,
) {
  const { outflows, reservedByPocket } = allocateOutflows(commitments, {
    todayISO,
    untilISO,
    goalBalances: activeGoalBalances(state),
  })
  const result = new Map<string, PocketAvailability>()
  for (const pocket of state.pockets) {
    if (pocket.archived) continue
    result.set(pocket.id, {
      balance: pocket.balance,
      committed: 0,
      goalReserved: 0,
      remaining: pocket.balance,
      outflows: [],
    })
  }
  for (const item of outflows) {
    const row = result.get(item.pocketId)
    if (!row) continue
    row.committed += item.amount
    row.outflows.push(item)
  }
  for (const [id, row] of result) {
    row.goalReserved = reservedByPocket.get(id) ?? 0
    row.remaining = row.balance - row.committed - row.goalReserved
  }
  return result
}

/** Keep each bill at face value and reserve only savings it won't use in its own pocket. */
function allocateOutflows(
  commitments: readonly Commitment[],
  options: {
    todayISO: string
    untilISO: string
    goalBalances: ReadonlyMap<string, number>
  },
) {
  const outflows = committedOutflows(commitments, options)
  const remaining = new Map(options.goalBalances)
  let committed = 0
  for (const item of outflows) {
    committed += item.amount
    const balance = remaining.get(item.pocketId)
    if (balance !== undefined) remaining.set(item.pocketId, balance - item.amount)
  }
  let goalReserved = 0
  for (const [id, balance] of remaining) {
    const reserved = Math.max(0, balance)
    remaining.set(id, reserved)
    goalReserved += reserved
  }
  return { outflows, committed, goalReserved, reservedByPocket: remaining }
}

export function allocateCommitments(
  commitments: readonly Commitment[],
  options: {
    todayISO: string
    untilISO: string
    goalBalances: ReadonlyMap<string, number>
    totalBalance: number
    floor: number
  },
) {
  const { outflows, committed, goalReserved } = allocateOutflows(commitments, options)
  const available = options.totalBalance - goalReserved - options.floor - committed
  return { outflows, committed, goalReserved, available }
}

/**
 * Discretionary cash expenses registered today that reduced `available`
 * (immediate `once` rule payments outside goal pockets, net of refunds,
 * excluding reversals and previously scheduled commitments).
 */
export function spentFreeToday(
  state: FinancialState,
  todayISO: string,
  goalPocketIds: ReadonlySet<string>,
): number {
  const entries = state.ledger ?? []
  if (entries.length === 0) return 0
  const reversed = reversedLedgerIds(state)
  const refunds = refundTotals(state)
  const rulesById = new Map(state.rules.map((rule) => [rule.id, rule]))
  let total = 0
  for (const entry of entries) {
    if (
      reversed.has(entry.id) ||
      entry.effectiveDateISO !== todayISO ||
      entry.kind !== 'rule_payment' ||
      entry.cashAffected !== true ||
      entry.amount >= 0 ||
      entry.fromCommitment === true
    ) {
      continue
    }
    const ruleId =
      entry.sourceId ??
      (entry.occurrenceKey &&
      entry.occurrenceKey.length >= 12 &&
      entry.occurrenceKey[entry.occurrenceKey.length - 11] === ':'
        ? entry.occurrenceKey.slice(0, -11)
        : undefined)
    const rule = ruleId !== undefined ? rulesById.get(ruleId) : undefined
    if (rule?.frequency !== 'once') continue
    const deltaEntries = Object.entries(entry.pocketDeltas ?? {})
    let outflow = 0
    if (deltaEntries.length > 0) {
      for (const [pocketId, delta] of deltaEntries) {
        if (delta < 0 && !goalPocketIds.has(pocketId)) outflow += -delta
      }
    } else {
      outflow = Math.abs(entry.amount)
    }
    total += Math.max(0, outflow - (refunds.get(entry.id) ?? 0))
  }
  return total
}

/**
 * The single "how much can I spend?" calculation. It never mutates state and it
 * is the only source for Hoy, the assistant and notifications.
 */
export function computeSafeToSpend(input: SafeToSpendInput): SafeToSpendResult {
  const { state, events, goals, cycle, todayISO } = input
  const totalBalance = totalPocketBalance(state)

  const floor = input.floor ?? state.liquidityFloor
  const commitments = input.commitments ?? buildCommitments(events, todayISO)
  const goalBalances = activeGoalBalances(state, goals)
  const { outflows, committed, goalReserved, available } = allocateCommitments(commitments, {
    totalBalance,
    floor,
    todayISO,
    untilISO: cycle.nextPaydayISO,
    goalBalances,
  })
  const days = cycle.daysUntilNextPayday
  const spentToday = spentFreeToday(state, todayISO, new Set(goalBalances.keys()))
  const dailyBase =
    available < 0 ? dailyAllowance(available, days) : dailyAllowance(available + spentToday, days)
  const remainingToday = available < 0 ? available : dailyBase - spentToday
  const futurePerDay =
    days > 1 ? dailyAllowance(available, days - 1) : available < 0 ? available : 0
  const perDay = dailyBase
  const status = statusForAvailable(available)

  return {
    totalBalance,
    goalReserved,
    floor,
    committed,
    available,
    dailyBase,
    spentToday,
    remainingToday,
    futurePerDay,
    perDay,
    daysUntilNextPayday: days,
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
