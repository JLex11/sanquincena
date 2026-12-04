import { useCallback } from 'react'
import { toRuleInput, validateDraft } from '../domain/chat/draft'
import { type ChatCandidate, type ChatSlot, EXECUTION_SCORE_THRESHOLD } from '../domain/chat/types'
import { formatSpanishDate } from '../domain/format'
import { useFinancialStore } from './FinancialStore'

export type ChatUndo =
  | { kind: 'delete_rule'; ruleId: string }
  | { kind: 'unpay_occurrence'; occurrenceKey: string }

export interface ChatReceipt {
  summary: string
  undo: ChatUndo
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
 * Executes a confirmed candidate with the existing store actions and returns
 * the inverse operation. No new money math lives here: the domain draft is the
 * only input and `upsertRule`/`toggleOccurrencePaid` persist it.
 */
export function useChatActions() {
  const { upsertRule, deleteRule, toggleOccurrencePaid, todayISO } = useFinancialStore()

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
          },
        }
      }

      const missing = validateDraft(candidate.draft)
      if (missing.length > 0) {
        const slot = missing[0]!
        return { ok: false, error: `Falta ${SLOT_LABELS[slot]}.` }
      }

      const rule = upsertRule(toRuleInput(candidate.draft, todayISO))
      return {
        ok: true,
        receipt: {
          summary: `Registrado · ${candidate.label}`,
          undo: { kind: 'delete_rule', ruleId: rule.id },
        },
      }
    },
    [toggleOccurrencePaid, todayISO, upsertRule],
  )

  const undo = useCallback(
    (receipt: ChatReceipt) => {
      if (receipt.undo.kind === 'delete_rule') {
        deleteRule(receipt.undo.ruleId)
        return
      }
      toggleOccurrencePaid(receipt.undo.occurrenceKey, false)
    },
    [deleteRule, toggleOccurrencePaid],
  )

  return { execute, undo }
}
