import type { TimelineEvent, TimelineEventSource } from './types'

export type CommitmentDirection = 'in' | 'out' | 'move'
export type CommitmentStatus = 'pending' | 'overdue' | 'paid' | 'skipped'

/**
 * Decision-oriented view of a projection event. Hoy, the payday closing, the
 * assistant and reminders all read this shape instead of reinterpreting
 * TimelineEvent with slightly different rules.
 */
export interface Commitment {
  id: string
  key: string
  dateISO: string
  scheduledDateISO: string
  title: string
  category: string
  /** Absolute COP amount. The direction carries the sign. */
  amount: number
  direction: CommitmentDirection
  source: TimelineEventSource
  status: CommitmentStatus
  pocketId: string
  toPocketId?: string
  ruleId?: string
  debtId?: string
  cardPlanId?: string
  receivableId?: string
  transferId?: string
  installmentsTotal?: number
  /** Present on partially paid rule occurrences; amounts below are SIGNED (like TimelineEvent), unlike the absolute amount above. */
  expectedAmount?: number
  paidAmount?: number
  remainingAmount?: number
}

export interface BuildCommitmentsOptions {
  fromISO?: string
  toISO?: string
  includePaid?: boolean
  includeSkipped?: boolean
}

function directionFor(event: TimelineEvent): CommitmentDirection {
  if (event.kind === 'transfer') return 'move'
  if (event.kind === 'income') return 'in'
  return 'out'
}

function statusFor(event: TimelineEvent, todayISO: string): CommitmentStatus {
  if (event.paid) return 'paid'
  if (event.skipped) return 'skipped'
  if (event.scheduledDateISO < todayISO) return 'overdue'
  return 'pending'
}

const DIRECTION_ORDER: Record<CommitmentDirection, number> = { out: 0, move: 1, in: 2 }

function compareCommitments(a: Commitment, b: Commitment): number {
  if (a.dateISO !== b.dateISO) return a.dateISO < b.dateISO ? -1 : 1
  return DIRECTION_ORDER[a.direction] - DIRECTION_ORDER[b.direction]
}

/** Normalizes projection events into a sorted, decision-ready list. */
export function buildCommitments(
  events: readonly TimelineEvent[],
  todayISO: string,
  options: BuildCommitmentsOptions = {},
): Commitment[] {
  const { fromISO, toISO, includePaid = true, includeSkipped = false } = options
  const list: Commitment[] = []

  for (const event of events) {
    if (!includeSkipped && event.skipped) continue
    if (!includePaid && event.paid) continue
    if (fromISO !== undefined && event.dateISO < fromISO) continue
    if (toISO !== undefined && event.dateISO > toISO) continue

    const commitment: Commitment = {
      id: event.id,
      key: event.key,
      dateISO: event.dateISO,
      scheduledDateISO: event.scheduledDateISO,
      title: event.title,
      category: event.category,
      amount: Math.abs(event.amount),
      direction: directionFor(event),
      source: event.source,
      status: statusFor(event, todayISO),
      pocketId: event.pocketId,
    }
    if (event.toPocketId !== undefined) commitment.toPocketId = event.toPocketId
    if (event.ruleId !== undefined) commitment.ruleId = event.ruleId
    if (event.debtId !== undefined) commitment.debtId = event.debtId
    if (event.cardPlanId !== undefined) commitment.cardPlanId = event.cardPlanId
    if (event.receivableId !== undefined) commitment.receivableId = event.receivableId
    if (event.transferId !== undefined) commitment.transferId = event.transferId
    if (event.installmentsTotal !== undefined) {
      commitment.installmentsTotal = event.installmentsTotal
    }
    if (event.expectedAmount !== undefined) commitment.expectedAmount = event.expectedAmount
    if (event.paidAmount !== undefined) commitment.paidAmount = event.paidAmount
    if (event.remainingAmount !== undefined) commitment.remainingAmount = event.remainingAmount
    list.push(commitment)
  }

  return list.sort(compareCommitments)
}

/**
 * Outflows that consume spendable cash before the next payday. Card purchases
 * are excluded because the debt installment is the cash event; scenario events
 * and internal transfers do not touch the user's real balance.
 */
export function committedOutflows(
  commitments: readonly Commitment[],
  options: {
    todayISO: string
    untilISO: string
    excludedPocketIds?: ReadonlySet<string>
  },
): Commitment[] {
  const { todayISO, untilISO, excludedPocketIds } = options
  return commitments.filter((commitment) => {
    if (commitment.direction !== 'out') return false
    if (commitment.status !== 'pending' && commitment.status !== 'overdue') return false
    if (commitment.dateISO < todayISO || commitment.dateISO > untilISO) return false
    if (commitment.source === 'card_purchase') return false
    if (commitment.source === 'scenario') return false
    if (commitment.source === 'yield') return false
    if (excludedPocketIds?.has(commitment.pocketId) === true) return false
    return true
  })
}
