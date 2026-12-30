import { useCallback, useMemo } from 'react'
import { toRuleInput, validateDraft } from '../domain/chat/draft'
import type { ChatCandidate, MovementDraft } from '../domain/chat/types'
import type { CollectionSplitInput } from '../domain/collectionSplit'
import { formatCOP, formatSpanishDate } from '../domain/format'
import {
  type BankReceipt,
  type BankRequest,
  bankDebtReversed,
} from '../domain/inbox/bankResolution'
import type { InboxRegistration } from '../domain/inbox/inboxItem'
import { refundTotals } from '../domain/ledger'
import { wasCollectionReversed } from '../domain/receivable'
import type { PocketId } from '../domain/types'
import { availableCollectionLinks } from './availableCollectionLinks'
import type { ChatReceipt } from './chatActions'
import { useChatActions } from './chatActions'
import { useFinancialActions, useFinancialState, useTodayISO } from './financialSelectors'

export interface InboxConfirmOptions {
  affectsCash: boolean
}

export type InboxReceipt =
  | { kind: 'bank_match'; bank: BankReceipt; summary: string; affectsCash: boolean }
  | { kind: 'collection_link'; summary: string; entryIds: string[] }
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
      paymentId?: string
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
    registerPaidRule,
    deleteRule,
    toggleOccurrencePaid,
    reverseLastOccurrencePartialPayment,
    recordCardPurchase,
    reverseCardPurchase,
    payDebtInstallment,
    undoDebtInstallment,
    recordCollectionSplit,
    resolveBank,
    undoBank,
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
        const result = execute(candidate, undefined, 'inbox')
        if (!result.ok || !result.receipt) {
          return { ok: false, error: result.error ?? 'No se pudo registrar el movimiento.' }
        }
        return {
          ok: true,
          receipt: { kind: 'chat', summary: result.receipt.summary, chat: result.receipt },
        }
      }

      const result = registerPaidRule(toRuleInput(draft, todayISO), false)
      if (!result.ok) return result
      const { rule, occurrenceKey } = result
      const effectiveDateISO = rule.startDateISO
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
    [execute, todayISO, registerPaidRule],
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
      const result = payDebtInstallment(debtId, undefined, affectsCash, amount, true)
      if (!result.ok) {
        return { ok: false, error: result.error ?? 'No se pudo registrar el pago de tarjeta.' }
      }
      return {
        ok: true,
        receipt: {
          kind: 'card_payment',
          paymentId: result.paymentId,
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

  const state = useFinancialState()
  const confirmBank = useCallback(
    (request: BankRequest): InboxConfirmResult => {
      const result = resolveBank(request)
      if (!result.ok) return result
      const bank = result.receipt
      const summary = {
        debt: bank.entryIds
          ? `Transferencia repartida entre ${bank.entryIds.length} deudas`
          : request.match.kind === 'debt' && request.observation.amount < request.match.dueAmount
            ? `Abono registrado · Quedan ${formatCOP(request.match.dueAmount - request.observation.amount)} de la cuota`
            : 'Pago de deuda registrado',
        existing: bank.entryIds
          ? `${bank.entryIds.length} pagos vinculados · saldo sin cambios`
          : 'Vinculado · saldo sin cambios',
        scheduled: 'Movimiento programado confirmado',
        transfer: 'Transferencia entre bolsillos registrada',
        refund: 'Devolución aplicada al gasto',
      }[bank.kind]
      return {
        ok: true,
        receipt: {
          kind: 'bank_match',
          bank,
          summary,
          affectsCash: bank.kind !== 'existing' && request.affectsCash,
        },
      }
    },
    [resolveBank],
  )
  const confirmCollectionLink = useCallback(
    (ids: string[], amount: number, date: string): InboxConfirmResult => {
      const link = availableCollectionLinks(state, amount, date).find(
        (row) => row.entryIds.length === ids.length && row.entryIds.every((id) => ids.includes(id)),
      )
      return link
        ? {
            ok: true,
            receipt: {
              kind: 'collection_link',
              entryIds: link.entryIds,
              summary: `Cobro de ${link.debtor} vinculado · saldo sin cambios`,
            },
          }
        : { ok: false, error: 'El cobro cambió o ya fue vinculado.' }
    },
    [state],
  )
  const confirmReceivableCollection = useCallback(
    (input: CollectionSplitInput): InboxConfirmResult => {
      const result = recordCollectionSplit(input)
      if (!result.ok) {
        return { ok: false, error: result.error }
      }
      const statusText = result.settled
        ? input.allocations.length > 1
          ? `${input.allocations.length} cuentas saldadas · ${formatCOP(input.amount)}`
          : 'Cuenta por cobrar saldada'
        : `Abono aplicado · faltan ${formatCOP(result.remainingAfter)}`
      return {
        ok: true,
        receipt: {
          kind: 'receivable_collection',
          summary: input.affectsCash ? statusText : `${statusText} · solo historial`,
          receivableId: result.receivableId,
          collectionId: result.collectionId,
          pocketId: result.pocketId,
          affectsCash: input.affectsCash,
          settled: result.settled,
        },
      }
    },
    [recordCollectionSplit],
  )

  const undo = useCallback(
    (receipt: InboxReceipt) => {
      if (receipt.kind === 'bank_match') {
        if (bankDebtReversed(state, receipt.bank)) return { ok: true }
        return undoBank(receipt.bank)
      }
      if (receipt.kind === 'collection_link') return
      const key =
        receipt.kind === 'history'
          ? receipt.occurrenceKey
          : receipt.kind === 'chat' && 'occurrenceKey' in receipt.chat.undo
            ? receipt.chat.undo.occurrenceKey
            : undefined
      if (
        key &&
        state.ledger?.some(
          (entry) => entry.occurrenceKey === key && refundTotals(state).has(entry.id),
        )
      )
        return { ok: false, error: 'Deshaz primero la devolución de este pago.' }
      if (receipt.kind === 'chat') {
        return undoChat(receipt.chat)
      }
      if (receipt.kind === 'card_purchase') {
        return reverseCardPurchase(receipt.debtId, receipt.planId)
      }
      if (receipt.kind === 'card_payment') {
        if (!receipt.paymentId)
          return {
            ok: false,
            error: 'Este pago antiguo no tiene identificador. Revísalo en Deudas.',
          }
        return undoDebtInstallment(receipt.debtId, receipt.paymentId)
      }
      if (receipt.kind === 'receivable_collection') {
        if (wasCollectionReversed(state.receivables, receipt.receivableId, receipt.collectionId))
          return { ok: true }
        return reverseReceivableCollection(receipt.receivableId, receipt.collectionId)
      }
      // Same rule as chat undo: reverse only the newest installment; the
      // confirmation may have completed an occurrence with manual partials.
      const reversed = reverseLastOccurrencePartialPayment(receipt.occurrenceKey)
      if (!reversed.ok) {
        const toggled = toggleOccurrencePaid(
          receipt.occurrenceKey,
          false,
          false,
          receipt.effectiveDateISO,
        )
        if (!toggled.ok) return { ok: false, error: toggled.error ?? reversed.error }
      }
      deleteRule(receipt.ruleId)
      return { ok: true }
    },
    [
      deleteRule,
      reverseCardPurchase,
      reverseLastOccurrencePartialPayment,
      reverseReceivableCollection,
      state,
      toggleOccurrencePaid,
      undoChat,
      undoBank,
      undoDebtInstallment,
    ],
  )

  return useMemo(
    () => ({
      confirm,
      confirmCardPayment,
      confirmCardPurchase,
      confirmReceivableCollection,
      confirmBank,
      confirmCollectionLink,
      undo,
    }),
    [
      confirm,
      confirmCardPayment,
      confirmCardPurchase,
      confirmReceivableCollection,
      confirmBank,
      confirmCollectionLink,
      undo,
    ],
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
  if (receipt.kind === 'bank_match')
    return { kind: 'bank_match', bank: receipt.bank, affectsCash: receipt.affectsCash }
  if (receipt.kind === 'collection_link')
    return { kind: receipt.kind, entryIds: receipt.entryIds, affectsCash: false }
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
      paymentId: receipt.paymentId,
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
