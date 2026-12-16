import type { Commitment } from './commitments'
import { formatCOP } from './format'
import { paymentActionFor, type ReminderAction, type ReminderDeepLink } from './reminders'

export const LIVE_STATE_SCHEMA_VERSION = 1 as const

export type LiveKind = 'due_today' | 'closing'

export interface LiveProgress {
  done: number
  total: number
}

/**
 * Display-only payload for pinned/live surfaces (Android promoted ongoing
 * notifications, iOS Live Activities). Amounts arrive preformatted so the
 * native side never recomputes COP values.
 */
export interface LiveStateV1 {
  schemaVersion: typeof LIVE_STATE_SCHEMA_VERSION
  kind: LiveKind
  title: string
  body: string
  /** Short chip/status text. */
  shortText: string
  /** Day the live surface expires (today); native renders end-of-day. */
  endsAtISO: string
  deepLink: ReminderDeepLink
  progress?: LiveProgress
  action?: ReminderAction
}

export interface DueTodayLiveInput {
  commitments: readonly Commitment[]
  todayISO: string
  hideAmounts: boolean
}

/**
 * The pinned surface for payments due today or already overdue. Uses
 * scheduledDateISO (overdue commitments keep a past scheduled date), the same
 * exclusions as the reminder plan's due groups.
 */
export function buildDueTodayLiveState(input: DueTodayLiveInput): LiveStateV1 | null {
  const { todayISO, hideAmounts } = input
  const due = input.commitments
    .filter(
      (commitment) =>
        commitment.direction === 'out' &&
        commitment.source !== 'card_purchase' &&
        commitment.source !== 'scenario' &&
        (commitment.status === 'pending' || commitment.status === 'overdue') &&
        commitment.scheduledDateISO <= todayISO,
    )
    .sort((a, b) => {
      if (a.scheduledDateISO !== b.scheduledDateISO) {
        return a.scheduledDateISO < b.scheduledDateISO ? -1 : 1
      }
      return a.title.localeCompare(b.title)
    })
  if (due.length === 0) return null

  const late = due.some((item) => item.status === 'overdue')
  const total = due.reduce((sum, item) => sum + item.amount, 0)
  const first = due[0] as Commitment
  const action = paymentActionFor(due)
  return {
    schemaVersion: LIVE_STATE_SCHEMA_VERSION,
    kind: 'due_today',
    title: late
      ? 'Tienes pagos atrasados'
      : due.length === 1
        ? `Hoy pagas ${first.title}`
        : `Hoy pagas ${first.title} y ${due.length - 1} más`,
    body: hideAmounts
      ? 'Revisa el total en tu plan.'
      : `Total ${formatCOP(total)}. Revisa tu plan.`,
    shortText: late ? 'Atrasado' : 'Vence hoy',
    endsAtISO: todayISO,
    deepLink: 'plan',
    ...(action !== undefined ? { action } : {}),
  }
}

export interface ClosingLiveInput {
  todayISO: string
  inboxPending: number
  receiptsOpen: number
  closingPending: number
  /** Pending total captured when the closing sheet opened. */
  totalAtMount: number
}

/**
 * Progress surface while the user works through the pay-cycle closing: the
 * inbox, receipts and closing pending counts draining from totalAtMount.
 */
export function buildClosingLiveState(input: ClosingLiveInput): LiveStateV1 | null {
  const { totalAtMount } = input
  if (totalAtMount <= 0) return null
  const remaining = Math.max(0, input.inboxPending + input.receiptsOpen + input.closingPending)
  const done = Math.min(totalAtMount, Math.max(0, totalAtMount - remaining))
  return {
    schemaVersion: LIVE_STATE_SCHEMA_VERSION,
    kind: 'closing',
    title: 'Cierre del ciclo anterior',
    body:
      remaining > 0
        ? `Quedan ${remaining} por revisar para cerrar.`
        : 'Sin pendientes por revisar.',
    shortText: `${remaining} pendientes`,
    endsAtISO: input.todayISO,
    deepLink: 'hoy',
    progress: { done, total: totalAtMount },
  }
}
