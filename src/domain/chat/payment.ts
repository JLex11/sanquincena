import { formatCOP } from '../format'
import { summarizeOccurrencePayments } from '../occurrencePayment'
import { OPERATING_POCKET_ID, paymentPocket, pocketDisplayLabel } from '../pockets'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'
import type { FinancialState } from '../types'
import { vehiclePaymentSource } from '../vehicleGoalActions'
import type { MovementDraft } from './types'

export interface ChatPaymentReview {
  key: string
  title: string
  message: string
}

export function overdraftReview(
  payment: ReturnType<typeof paymentPocket>,
  identity: string,
  title: string,
): ChatPaymentReview | undefined {
  const { pocket, impact } = payment
  if (!pocket || !impact?.overdrawn) return
  return {
    key: JSON.stringify([identity, pocket.id, impact.before, impact.after]),
    title: `${title} · ${formatCOP(impact.before - impact.after)}`,
    message: `${pocketDisplayLabel(pocket)} pasará de ${formatCOP(impact.before)} a ${formatCOP(impact.after)}.`,
  }
}

/** Resolve again on tap. A suggestion may predate a partial payment or an edit. */
export function planChatPayment(
  state: FinancialState,
  key: string,
  expected?: number,
  draft?: MovementDraft,
) {
  const event = ruleOccurrenceEventFor(state, key)
  if (
    !event ||
    event.skipped ||
    state.paidOccurrenceKeys[key] ||
    !state.rules.some((r) => r.id === event.ruleId && r.active)
  )
    return { ok: false as const, error: 'Este pago ya no está pendiente. Revisa su detalle.' }
  const snapshot = state.paidOccurrenceSnapshots?.[key]
  const summary = summarizeOccurrencePayments(state, key, snapshot?.expectedAmount ?? event.amount)
  const amount = Math.abs(summary.remainingAmount ?? event.amount)
  if (
    !amount ||
    (expected !== undefined && Math.abs(expected) !== amount) ||
    (draft && draft.kind !== event.kind)
  )
    return { ok: false as const, error: 'El pago cambió. Revisa el monto pendiente.' }
  const selected = draft?.pocketId
  const expense = event.kind === 'expense'
  const source = expense
    ? vehiclePaymentSource(state, key, amount, selected === OPERATING_POCKET_ID)
    : undefined
  const frozen = source?.pocketId ?? snapshot?.pocketId ?? (!expense ? event.pocketId : undefined)
  const payment = paymentPocket(state, amount, event.pocketId, selected, frozen)
  if (!payment.pocket || (selected && selected !== payment.pocket.id))
    return {
      ok: false as const,
      error: 'Revisa el bolsillo de este pago en el detalle del movimiento.',
    }
  const category = expense && draft?.provenance.category === 'explicit' ? draft.category : undefined
  const date = draft?.provenance.startDate === 'explicit' ? draft.startDateISO : undefined
  return {
    ok: true as const,
    event,
    amount,
    source,
    category,
    date,
    pocket: payment.pocket,
    paymentPocketId: payment.paymentPocketId,
    review: expense
      ? overdraftReview(payment, JSON.stringify([key, category, date]), event.title)
      : undefined,
  }
}
