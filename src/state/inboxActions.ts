import { toRuleInput, validateDraft } from '../domain/chat/draft'
import type { ChatCandidate, MovementDraft } from '../domain/chat/types'
import { formatSpanishDate } from '../domain/format'
import type { InboxRegistration } from '../domain/inbox/inboxItem'
import type { ChatReceipt } from './chatActions'
import { useChatActions } from './chatActions'
import { useFinancialStore } from './FinancialStore'

export interface InboxConfirmOptions {
  affectsCash: boolean
}

export type InboxReceipt =
  | { kind: 'chat'; summary: string; chat: ChatReceipt }
  | {
      kind: 'history'
      summary: string
      ruleId: string
      occurrenceKey: string
      effectiveDateISO: string
    }

export interface InboxConfirmResult {
  ok: boolean
  error?: string
  receipt?: InboxReceipt
}

/**
 * Confirms an engine draft. Cash messages reuse the chat's atomic
 * register-and-pay path. Historical messages register and pay with
 * affectBalance=false, so the balance is not debited twice.
 */
export function useInboxActions() {
  const { upsertRule, deleteRule, toggleOccurrencePaid, todayISO } = useFinancialStore()
  const { execute, undo: undoChat } = useChatActions()

  const confirm = (draft: MovementDraft, options: InboxConfirmOptions): InboxConfirmResult => {
    const missing = validateDraft(draft)
    if (missing.length > 0) {
      return { ok: false, error: 'Falta completar el movimiento.' }
    }

    if (options.affectsCash) {
      const candidate: ChatCandidate = {
        id: 'inbox-confirm',
        intent: 'create_movement',
        draft,
        label: `${draft.kind === 'income' ? 'Ingreso' : 'Gasto'} ${draft.title ?? ''}`.trim(),
        score: 1,
        missing: [],
        registrationMode: 'register_and_pay',
      }
      const result = execute(candidate)
      if (!result.ok || !result.receipt) {
        return { ok: false, error: result.error ?? 'No se pudo registrar el movimiento.' }
      }
      return {
        ok: true,
        receipt: { kind: 'chat', summary: result.receipt.summary, chat: result.receipt },
      }
    }

    const rule = upsertRule(toRuleInput(draft, todayISO))
    const effectiveDateISO = draft.startDateISO ?? rule.startDateISO
    const occurrenceKey = `${rule.id}:${effectiveDateISO}`
    toggleOccurrencePaid(occurrenceKey, true, false, effectiveDateISO)
    const dateLabel = formatSpanishDate(effectiveDateISO, 'short')

    return {
      ok: true,
      receipt: {
        kind: 'history',
        summary: `Registrado · ${draft.title ?? 'Movimiento'} · ${dateLabel}`,
        ruleId: rule.id,
        occurrenceKey,
        effectiveDateISO,
      },
    }
  }

  const undo = (receipt: InboxReceipt) => {
    if (receipt.kind === 'chat') {
      undoChat(receipt.chat)
      return
    }
    toggleOccurrencePaid(receipt.occurrenceKey, false, false, receipt.effectiveDateISO)
    deleteRule(receipt.ruleId)
  }

  return { confirm, undo }
}

/**
 * Turns the receipt returned by the chat/inbox executor into the persisted
 * registration metadata used to undo it later.
 */
export function registrationFromReceipt(
  receipt: InboxReceipt | undefined,
): InboxRegistration | undefined {
  if (receipt === undefined) return undefined
  if (receipt.kind === 'history') {
    return {
      ruleId: receipt.ruleId,
      occurrenceKey: receipt.occurrenceKey,
      effectiveDateISO: receipt.effectiveDateISO,
      affectsCash: false,
    }
  }

  const undo = receipt.chat.undo
  if (undo.kind === 'register_and_pay') {
    return { ruleId: undo.ruleId, occurrenceKey: undo.occurrenceKey, affectsCash: true }
  }
  if (undo.kind === 'delete_rule') {
    return { ruleId: undo.ruleId, affectsCash: true }
  }
  if (undo.kind === 'unpay_occurrence') {
    return { occurrenceKey: undo.occurrenceKey, affectsCash: true }
  }
  return { affectsCash: true }
}
