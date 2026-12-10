import { useCallback } from 'react'
import { toRuleInput, validateDraft } from '../domain/chat/draft'
import type { ChatReceipt, ChatUndo } from '../domain/chat/receipt'
import {
  type ChatCandidate,
  type ChatSlot,
  EXECUTION_SCORE_THRESHOLD,
  type MovementDraft,
} from '../domain/chat/types'
import { addDaysISO, daysInTwelveMonthHorizon, formatSpanishDate } from '../domain/format'
import { ruleOccurrenceDatesBetween } from '../domain/ruleSchedule'
import type { FinancialState, MovementRule, PocketId } from '../domain/types'
import { useFinancialActions, useTodayISO } from './financialSelectors'

export type { ChatReceipt, ChatUndo } from '../domain/chat/receipt'

export interface ChatUndoHandlers {
  deleteRule: (ruleId: string) => void
  toggleOccurrencePaid: (occurrenceKey: string, paid?: boolean) => void
  /** Reverses only the newest installment; undo uses it so pre-existing manual partials survive. Optional for legacy/test handlers. */
  reverseLastOccurrencePartialPayment?: (occurrenceKey: string) => { ok: boolean; error?: string }
  markReceivableCollected: (
    receivableId: string,
    collected: boolean,
    addToOperating: boolean,
  ) => void
  undoDebtInstallment: (debtId: string) => void
  transferBetweenPockets: (input: { from: PocketId; to: PocketId; amount: number }) => {
    ok: boolean
    error?: string
  }
}

export interface ChatExecuteResult {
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

/**
 * Applies an undo in dependency order. A combined registration must reverse the
 * payment before deleting its rule, so the reversal still finds the rule's
 * occurrence event and the cash is restored. Unpaying without a recorded
 * payment is a no-op; deleting the rule still happens.
 */
function undoOccurrencePayment(occurrenceKey: string, handlers: ChatUndoHandlers): void {
  // If installments exist, the chat only added the newest one (completing an
  // occurrence that already had manual partials): reverse just that one.
  // toggleOccurrencePaid(false) would erase partials the chat never created.
  const reversed = handlers.reverseLastOccurrencePartialPayment?.(occurrenceKey)
  if (reversed?.ok) return
  handlers.toggleOccurrencePaid(occurrenceKey, false)
}

export function applyChatUndo(undo: ChatUndo, handlers: ChatUndoHandlers): void {
  switch (undo.kind) {
    case 'delete_rule':
      handlers.deleteRule(undo.ruleId)
      return
    case 'unpay_occurrence':
      undoOccurrencePayment(undo.occurrenceKey, handlers)
      return
    case 'register_and_pay':
      undoOccurrencePayment(undo.occurrenceKey, handlers)
      handlers.deleteRule(undo.ruleId)
      return
    case 'uncollect_receivable':
      handlers.markReceivableCollected(undo.receivableId, false, false)
      return
    case 'undo_debt_installment':
      handlers.undoDebtInstallment(undo.debtId)
      return
    case 'reverse_transfer':
      handlers.transferBetweenPockets({
        from: undo.to,
        to: undo.from,
        amount: undo.amount,
      })
  }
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

/**
 * Executes a confirmed candidate with the existing store actions and returns
 * the inverse operation. No new money math lives here: the domain draft is the
 * only input and `upsertRule`/`toggleOccurrencePaid` persist it.
 *
 * `upsertRule` commits synchronously through `commitState`, which updates the
 * store's `stateRef` before returning. The payment that follows therefore sees
 * the freshly registered rule; no extra state hand-off is needed.
 */
export function useChatActions() {
  const todayISO = useTodayISO()
  const {
    upsertRule,
    deleteRule,
    toggleOccurrencePaid,
    payRuleOccurrence,
    reverseLastOccurrencePartialPayment,
    markReceivableCollected,
    undoDebtInstallment,
    transferBetweenPockets,
  } = useFinancialActions()

  const execute = useCallback(
    (candidate: ChatCandidate): ChatExecuteResult => {
      if (candidate.score < EXECUTION_SCORE_THRESHOLD) {
        return {
          ok: false,
          error: 'No estoy seguro de esta interpretación. Ajusta el texto e inténtalo de nuevo.',
        }
      }

      if (candidate.intent === 'mark_paid') {
        toggleOccurrencePaid(candidate.occurrenceKey, true)
        return {
          ok: true,
          receipt: {
            summary: `Pagado · ${candidate.ruleTitle} · ${formatSpanishDate(
              candidate.occurrenceDateISO,
              'short',
            )}`,
            undo: {
              kind: 'unpay_occurrence',
              occurrenceKey: candidate.occurrenceKey,
            },
            ruleId: candidate.ruleId,
          },
        }
      }

      const missing = validateDraft(candidate.draft)
      if (missing.length > 0) {
        const slot = missing[0]!
        return { ok: false, error: `Falta ${SLOT_LABELS[slot]}.` }
      }

      const draft = candidate.draft
      const rule = upsertRule(toRuleInput(draft, todayISO))
      const projectedKey =
        draft.frequency === 'once' ? undefined : firstOccurrenceKeyForRule(rule, todayISO)
      const occurrenceKey = registrationOccurrenceKey(rule, draft, projectedKey)

      if (candidate.registrationMode !== 'register_and_pay') {
        return {
          ok: true,
          receipt: {
            summary: `Registrado · ${candidate.label}`,
            undo: { kind: 'delete_rule', ruleId: rule.id },
            ruleId: rule.id,
            markPaid: { ruleId: rule.id, occurrenceKey },
          },
        }
      }

      const occurrenceDateISO = occurrenceKey.slice(-10)
      const payment = payRuleOccurrence(rule.id, occurrenceDateISO, draft.startDateISO)
      if (!payment.ok) {
        deleteRule(rule.id)
        return {
          ok: false,
          error: payment.error ?? 'No se pudo marcar el pago del movimiento.',
        }
      }

      return {
        ok: true,
        receipt: {
          summary: `Registrado y pagado · ${candidate.label}`,
          undo: { kind: 'register_and_pay', ruleId: rule.id, occurrenceKey },
          ruleId: rule.id,
        },
      }
    },
    [deleteRule, payRuleOccurrence, todayISO, toggleOccurrencePaid, upsertRule],
  )

  const undo = useCallback(
    (receipt: ChatReceipt) => {
      applyChatUndo(receipt.undo, {
        deleteRule,
        toggleOccurrencePaid,
        reverseLastOccurrencePartialPayment,
        markReceivableCollected,
        undoDebtInstallment,
        transferBetweenPockets,
      })
    },
    [
      deleteRule,
      markReceivableCollected,
      reverseLastOccurrencePartialPayment,
      toggleOccurrencePaid,
      transferBetweenPockets,
      undoDebtInstallment,
    ],
  )

  return { execute, undo }
}
