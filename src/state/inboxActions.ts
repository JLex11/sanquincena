import { useCallback, useMemo } from 'react'
import { toRuleInput, validateDraft } from '../domain/chat/draft'
import type { ChatCandidate, MovementDraft } from '../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../domain/format'
import type { InboxRegistration } from '../domain/inbox/inboxItem'
import type { PocketId } from '../domain/types'
import type { ChatReceipt } from './chatActions'
import { useChatActions } from './chatActions'
import { useFinancialActions, useTodayISO } from './financialSelectors'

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
  | {
      kind: 'card_purchase'
      summary: string
      debtId: string
      planId: string
    }
  | {
      kind: 'card_payment'
      summary: string
      debtId: string
      affectsCash: boolean
    }
  | {
      kind: 'receivable_collection'
      summary: string
      receivableId: string
      collectionId: string
      pocketId: PocketId
      affectsCash: boolean
      settled: boolean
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
  const todayISO = useTodayISO()
  const {
    upsertRule,
    deleteRule,
    toggleOccurrencePaid,
    reverseLastOccurrencePartialPayment,
    recordCardPurchase,
    reverseCardPurchase,
    payDebtInstallment,
    undoDebtInstallment,
    recordReceivableCollection,
    reverseReceivableCollection,
  } = useFinancialActions()
  const { execute, undo: undoChat } = useChatActions()

  const confirm = useCallback(
    (draft: MovementDraft, options: InboxConfirmOptions): InboxConfirmResult => {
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
    },
    [execute, todayISO, toggleOccurrencePaid, upsertRule],
  )

  const confirmCardPurchase = useCallback(
    (
      debtId: string,
      draft: MovementDraft,
      installmentsTotal: number,
      interestFree?: boolean,
    ): InboxConfirmResult => {
      const missing = validateDraft(draft)
      if (missing.length > 0) {
        return { ok: false, error: 'Falta completar el movimiento.' }
      }

      const purchaseDateISO = draft.startDateISO ?? todayISO
      const title = draft.title?.trim() || 'Compra con tarjeta'
      const amount = draft.amount ?? 0
      const category = draft.category?.trim() ?? ''
      const result = recordCardPurchase({
        debtId,
        title,
        amount,
        category,
        purchaseDateISO,
        installmentsTotal,
        ...(interestFree !== undefined ? { interestFree } : {}),
      })
      if (!result.ok) {
        return { ok: false, error: result.error }
      }

      const installmentsLabel = installmentsTotal === 1 ? '1 cuota' : `${installmentsTotal} cuotas`
      const dateLabel = formatSpanishDate(purchaseDateISO, 'short')
      return {
        ok: true,
        receipt: {
          kind: 'card_purchase',
          summary: `Compra a tarjeta · ${title} · ${installmentsLabel} · ${dateLabel}`,
          debtId,
          planId: result.plan.id,
        },
      }
    },
    [recordCardPurchase, todayISO],
  )

  const confirmCardPayment = useCallback(
    (debtId: string, amount: number, affectsCash: boolean): InboxConfirmResult => {
      if (!Number.isFinite(amount) || amount <= 0) {
        return { ok: false, error: 'El monto debe ser mayor a $0.' }
      }
      const result = payDebtInstallment(debtId, undefined, affectsCash, amount)
      if (!result.ok) {
        return { ok: false, error: result.error ?? 'No se pudo registrar el pago de tarjeta.' }
      }
      return {
        ok: true,
        receipt: {
          kind: 'card_payment',
          summary: affectsCash
            ? 'Pago de tarjeta registrado · descontado del bolsillo operativo'
            : 'Pago de tarjeta registrado · solo historial',
          debtId,
          affectsCash,
        },
      }
    },
    [payDebtInstallment],
  )

  const confirmReceivableCollection = useCallback(
    (input: {
      receivableId: string
      amount: number
      pocketId?: PocketId
      dateISO?: string
      affectsCash: boolean
    }): InboxConfirmResult => {
      if (!Number.isFinite(input.amount) || input.amount <= 0) {
        return { ok: false, error: 'El monto debe ser mayor a $0.' }
      }
      const result = recordReceivableCollection({
        receivableId: input.receivableId,
        amount: input.amount,
        ...(input.pocketId !== undefined ? { pocketId: input.pocketId } : {}),
        ...(input.dateISO !== undefined ? { dateISO: input.dateISO } : {}),
        affectsCash: input.affectsCash,
      })
      if (!result.ok) {
        return { ok: false, error: result.error }
      }
      const statusText = result.settled
        ? 'Cuenta por cobrar saldada'
        : `Abono aplicado · faltan ${formatCOP(result.remainingAfter)}`
      return {
        ok: true,
        receipt: {
          kind: 'receivable_collection',
          summary: input.affectsCash ? statusText : `${statusText} · solo historial`,
          receivableId: input.receivableId,
          collectionId: result.collectionId,
          pocketId: result.pocketId,
          affectsCash: input.affectsCash,
          settled: result.settled,
        },
      }
    },
    [recordReceivableCollection],
  )

  const undo = useCallback(
    (receipt: InboxReceipt) => {
      if (receipt.kind === 'chat') {
        undoChat(receipt.chat)
        return
      }
      if (receipt.kind === 'card_purchase') {
        reverseCardPurchase(receipt.debtId, receipt.planId)
        return
      }
      if (receipt.kind === 'card_payment') {
        undoDebtInstallment(receipt.debtId)
        return
      }
      if (receipt.kind === 'receivable_collection') {
        reverseReceivableCollection(receipt.receivableId, receipt.collectionId)
        return
      }
      // Same rule as chat undo: reverse only the newest installment; the
      // confirmation may have completed an occurrence with manual partials.
      const reversed = reverseLastOccurrencePartialPayment(receipt.occurrenceKey)
      if (!reversed.ok) {
        toggleOccurrencePaid(receipt.occurrenceKey, false, false, receipt.effectiveDateISO)
      }
      deleteRule(receipt.ruleId)
    },
    [
      deleteRule,
      reverseCardPurchase,
      reverseLastOccurrencePartialPayment,
      reverseReceivableCollection,
      toggleOccurrencePaid,
      undoChat,
      undoDebtInstallment,
    ],
  )

  return useMemo(
    () => ({ confirm, confirmCardPurchase, confirmCardPayment, confirmReceivableCollection, undo }),
    [confirm, confirmCardPayment, confirmCardPurchase, confirmReceivableCollection, undo],
  )
}

/**
 * Turns the receipt returned by the chat/inbox executor into the persisted
 * registration metadata used to undo it later.
 */
export function registrationFromReceipt(
  receipt: InboxReceipt | undefined,
): InboxRegistration | undefined {
  if (receipt === undefined) return undefined
  if (receipt.kind === 'card_purchase') {
    return {
      kind: 'card_purchase',
      debtId: receipt.debtId,
      planId: receipt.planId,
      affectsCash: false,
    }
  }
  if (receipt.kind === 'card_payment') {
    return {
      kind: 'card_payment',
      debtId: receipt.debtId,
      affectsCash: receipt.affectsCash,
    }
  }
  if (receipt.kind === 'receivable_collection') {
    return {
      kind: 'receivable_collection',
      receivableId: receipt.receivableId,
      collectionId: receipt.collectionId,
      pocketId: receipt.pocketId,
      affectsCash: receipt.affectsCash,
    }
  }
  if (receipt.kind === 'history') {
    return {
      kind: 'movement',
      ruleId: receipt.ruleId,
      occurrenceKey: receipt.occurrenceKey,
      effectiveDateISO: receipt.effectiveDateISO,
      affectsCash: false,
    }
  }

  const undo = receipt.chat.undo
  if (undo.kind === 'register_and_pay') {
    return {
      kind: 'movement',
      ruleId: undo.ruleId,
      occurrenceKey: undo.occurrenceKey,
      affectsCash: true,
    }
  }
  if (undo.kind === 'delete_rule') {
    return { kind: 'movement', ruleId: undo.ruleId, affectsCash: true }
  }
  if (undo.kind === 'unpay_occurrence') {
    return { kind: 'movement', occurrenceKey: undo.occurrenceKey, affectsCash: true }
  }
  return { kind: 'movement', affectsCash: true }
}
