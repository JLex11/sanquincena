import { useMemo } from 'react'
import { toRuleInput, validateDraft } from '../domain/chat/draft'
import { type ChatPaymentReview, overdraftReview, planChatPayment } from '../domain/chat/payment'
import type { ChatReceipt, ChatUndo } from '../domain/chat/receipt'
import { isMovementReceiptCurrent, movementReceiptVersion } from '../domain/chat/receiptVersion'
import {
  type ChatCandidate,
  type ChatSlot,
  EXECUTION_SCORE_THRESHOLD,
  type MovementDraft,
} from '../domain/chat/types'
import { addDaysISO, daysInTwelveMonthHorizon, formatSpanishDate } from '../domain/format'
import { alreadyRecorded } from '../domain/paymentDuplicates'
import { paymentPocket, pocketDisplayLabel } from '../domain/pockets'
import { editableRecording } from '../domain/recordedEdit'
import { ruleOccurrenceDatesBetween } from '../domain/ruleSchedule'
import type { FinancialState, MovementRule, PocketId } from '../domain/types'
import { type FinancialStoreActions, useFinancialActions, useTodayISO } from './financialSelectors'

export type { ChatReceipt, ChatUndo } from '../domain/chat/receipt'

export interface ChatUndoHandlers {
  undoChatSettlement?: FinancialStoreActions['undoChatSettlement']
  deleteRule: (ruleId: string) => void
  toggleOccurrencePaid: (occurrenceKey: string, paid?: boolean) => UndoResult
  /** Reverses only the newest installment; undo uses it so pre-existing manual partials survive. Optional for legacy/test handlers. */
  reverseLastOccurrencePartialPayment?: (occurrenceKey: string) => { ok: boolean; error?: string }
  markReceivableCollected: (
    receivableId: string,
    collected: boolean,
    addToOperating: boolean,
  ) => void
  undoDebtInstallment: (debtId: string) => UndoResult
  transferBetweenPockets: (input: { from: PocketId; to: PocketId; amount: number }) => {
    ok: boolean
    error?: string
  }
}

export interface ChatExecuteResult {
  review?: ChatPaymentReview
  manual?: {
    occurrenceKey: string
    fallbackTitle: string
    fallbackAmount: number
    fallbackDateISO: string
  }
  pocketLabel?: string
  ok: boolean
  error?: string
  receipt?: ChatReceipt
}

const SLOT_LABELS: Record<ChatSlot, string> = {
  kind: 'el tipo de movimiento',
  title: 'un nombre',
  amount: 'el monto',
  frequency: 'la frecuencia',
  startDate: 'la fecha',
  category: 'la categoría',
  pocket: 'el bolsillo',
}

type UndoResult = { ok: boolean; error?: string }

/** Only a successful reversal may remove the schedule. A failed partial
 * reversal must never fall back to clearing all earlier installments. */
export function applyChatUndo(undo: ChatUndo, handlers: ChatUndoHandlers): UndoResult {
  if (undo.kind === 'undo_settlement')
    return (
      handlers.undoChatSettlement?.(undo.id) ?? {
        ok: false,
        error: 'Este abono ya no se puede deshacer.',
      }
    )
  if (undo.kind === 'reverse_transfer')
    return handlers.transferBetweenPockets({ from: undo.to, to: undo.from, amount: undo.amount })
  if (undo.kind === 'undo_debt_installment') return handlers.undoDebtInstallment(undo.debtId)
  if (undo.kind === 'uncollect_receivable')
    handlers.markReceivableCollected(undo.receivableId, false, false)
  if ('occurrenceKey' in undo) {
    const key = undo.occurrenceKey
    const result = handlers.reverseLastOccurrencePartialPayment
      ? handlers.reverseLastOccurrencePartialPayment(key)
      : handlers.toggleOccurrencePaid(key, false)
    if (!result.ok) return result
  }
  if ('ruleId' in undo) handlers.deleteRule(undo.ruleId)
  return { ok: true }
}

/**
 * Key of the first occurrence the projection emits for a rule. The store's
 * `toggleOccurrencePaid` resolves the payment event from the same projection,
 * so a recurring draft must pay this key instead of assuming the start date is
 * an occurrence.
 */
function firstOccurrenceKeyForRule(rule: MovementRule, todayISO: string): string | undefined {
  if (!rule.active) return undefined
  const endISO = addDaysISO(todayISO, daysInTwelveMonthHorizon(todayISO) - 1)
  const firstDate = ruleOccurrenceDatesBetween(rule, todayISO, endISO)[0]
  return firstDate !== undefined ? `${rule.id}:${firstDate}` : undefined
}

export function firstProjectedOccurrenceKey(
  state: FinancialState,
  ruleId: string,
  todayISO: string,
): string | undefined {
  const rule = state.rules.find((item) => item.id === ruleId)
  return rule !== undefined ? firstOccurrenceKeyForRule(rule, todayISO) : undefined
}

/**
 * A one-time rule pays its own start date. A recurring rule pays the first
 * occurrence projected from today (which may be later than the start date when
 * the chosen day of month has already passed).
 */
export function registrationOccurrenceKey(
  rule: MovementRule,
  draft: MovementDraft,
  projectedKey: string | undefined,
): string {
  if (draft.frequency === 'once') {
    return `${rule.id}:${draft.startDateISO ?? rule.startDateISO}`
  }
  if (projectedKey?.startsWith(`${rule.id}:`)) {
    return projectedKey
  }
  return `${rule.id}:${rule.startDateISO}`
}

export function useChatActions() {
  const todayISO = useTodayISO()
  const actions = useFinancialActions()
  return useMemo(() => createChatActions(actions, todayISO), [actions, todayISO])
}

export function createChatActions(
  actions: Pick<
    FinancialStoreActions,
    | 'currentFinancialState'
    | 'upsertRule'
    | 'deleteRule'
    | 'toggleOccurrencePaid'
    | 'payRuleOccurrence'
    | 'removeRecording'
    | 'reverseLastOccurrencePartialPayment'
    | 'markReceivableCollected'
    | 'undoDebtInstallment'
    | 'transferBetweenPockets'
  > &
    Pick<ChatUndoHandlers, 'undoChatSettlement'>,
  todayISO: string,
) {
  const {
    currentFinancialState: current,
    upsertRule,
    deleteRule,
    toggleOccurrencePaid,
    payRuleOccurrence,
  } = actions

  function stamp(receipt: ChatReceipt): ChatReceipt {
    return { ...receipt, movementVersion: movementReceiptVersion(current(), receipt) }
  }

  function pay(
    key: string,
    expected?: number,
    draft?: MovementDraft,
    confirmed?: string,
  ): ChatExecuteResult {
    const plan = planChatPayment(current(), key, expected, draft)
    if (!plan.ok) return plan
    const { event, amount, source, review } = plan
    if (source?.topUp)
      return {
        ok: false,
        manual: {
          occurrenceKey: key,
          fallbackTitle: event.title,
          fallbackAmount: amount,
          fallbackDateISO: event.scheduledDateISO,
        },
      }
    if (review && review.key !== confirmed) return { ok: false, review }
    try {
      const result = toggleOccurrencePaid(
        key,
        true,
        true,
        plan.date,
        source,
        plan.category,
        plan.paymentPocketId,
      )
      if (!result.ok) return result
      if (!current().paidOccurrenceKeys[key])
        return { ok: false, error: 'No se pudo confirmar el pago.' }
      return {
        ok: true,
        pocketLabel: pocketDisplayLabel(plan.pocket),
        receipt: stamp({
          summary: `${event.kind === 'income' ? 'Recibido' : 'Pagado'} · ${event.title} · ${formatSpanishDate(event.scheduledDateISO, 'short')}`,
          undo: { kind: 'unpay_occurrence', occurrenceKey: key },
          ruleId: event.ruleId,
        }),
      }
    } catch {
      return { ok: false, error: 'No se pudo guardar el pago.' }
    }
  }

  function execute(
    candidate: ChatCandidate,
    confirmed?: string,
    origin: 'chat' | 'inbox' = 'chat',
  ): ChatExecuteResult {
    if (candidate.score < EXECUTION_SCORE_THRESHOLD || candidate.missing.includes('pocket')) {
      return {
        ok: false,
        error: 'No estoy seguro de esta interpretación. Ajusta el texto e inténtalo de nuevo.',
      }
    }

    if (candidate.intent === 'mark_paid') {
      return pay(candidate.occurrenceKey, candidate.draft.amount, candidate.draft, confirmed)
    }

    const missing = validateDraft(candidate.draft)
    if (missing.length > 0) {
      const slot = missing[0]!
      return { ok: false, error: `Falta ${SLOT_LABELS[slot]}.` }
    }

    const draft = candidate.draft
    const input = toRuleInput(draft, todayISO)
    if (
      origin === 'chat' &&
      input.frequency === 'once' &&
      candidate.registrationMode === 'register_and_pay'
    ) {
      const duplicate = alreadyRecorded(current(), input, input.startDateISO)
      if (duplicate && duplicate.id !== candidate.duplicateEntryId)
        return {
          ok: false,
          error: 'Ya se registró este movimiento. Revisa el historial antes de repetirlo.',
        }
    }
    const payment = paymentPocket(current(), input.amount, input.pocketId)
    if (!payment.pocket) return { ok: false, error: 'Revisa el bolsillo del movimiento.' }
    if (
      origin === 'chat' &&
      input.kind === 'expense' &&
      candidate.registrationMode === 'register_and_pay'
    ) {
      const review = overdraftReview(payment, JSON.stringify(input), input.title)
      if (review && review.key !== confirmed) return { ok: false, review }
    }
    let rule: MovementRule
    try {
      rule = upsertRule(input)
    } catch {
      return { ok: false, error: 'No se pudo guardar el movimiento.' }
    }
    const projectedKey =
      draft.frequency === 'once' ? undefined : firstOccurrenceKeyForRule(rule, todayISO)
    const occurrenceKey = registrationOccurrenceKey(rule, draft, projectedKey)

    if (candidate.registrationMode !== 'register_and_pay') {
      return {
        ok: true,
        receipt: stamp({
          summary: `Registrado · ${candidate.label}`,
          undo: { kind: 'delete_rule', ruleId: rule.id },
          ruleId: rule.id,
          markPaid: { ruleId: rule.id, occurrenceKey },
        }),
      }
    }

    const occurrenceDateISO = occurrenceKey.slice(-10)
    try {
      const paid = payRuleOccurrence(rule.id, occurrenceDateISO, draft.startDateISO)
      if (!paid.ok || !current().paidOccurrenceKeys[occurrenceKey]) {
        deleteRule(rule.id)
        return { ok: false, error: paid.error ?? 'No se pudo marcar el pago del movimiento.' }
      }
    } catch {
      try {
        deleteRule(rule.id)
      } catch {
        return { ok: false, error: 'Revisa el movimiento pendiente antes de volver a intentarlo.' }
      }
      return { ok: false, error: 'No se pudo registrar el pago.' }
    }

    return {
      ok: true,
      receipt: stamp({
        summary: `Registrado y pagado · ${candidate.label}`,
        undo: { kind: 'register_and_pay', ruleId: rule.id, occurrenceKey },
        ruleId: rule.id,
      }),
    }
  }

  function undo(receipt: ChatReceipt): { ok: boolean; error?: string } {
    const state = current()
    if (!isMovementReceiptCurrent(state, receipt))
      return { ok: false, error: 'El movimiento cambió. Revisa su detalle.' }
    const action = receipt.undo
    try {
      if (action.kind === 'register_and_pay' && editableRecording(state, action.occurrenceKey))
        return actions.removeRecording(action.occurrenceKey, false)
      const partial =
        'occurrenceKey' in action && state.paidOccurrencePartials?.[action.occurrenceKey]?.length
      const result = applyChatUndo(action, {
        ...actions,
        // The receipt itself reflects the undo. Do not offer a second undo on top.
        toggleOccurrencePaid: (key) =>
          toggleOccurrencePaid(key, false, true, undefined, undefined, undefined, undefined, false),
        reverseLastOccurrencePartialPayment: partial
          ? actions.reverseLastOccurrencePartialPayment
          : undefined,
      })
      if (result.ok && 'ruleId' in action && current().rules.some((r) => r.id === action.ruleId))
        return { ok: false, error: 'Revisa los pagos de este movimiento.' }
      return result
    } catch {
      return { ok: false, error: 'No se pudo deshacer el movimiento.' }
    }
  }

  return { execute, undo, pay, stamp }
}
