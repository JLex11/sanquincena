import { accruePastPocketYield } from '../domain/advanceDate'
import type { ChatReceipt } from '../domain/chat/receipt'
import type { SettlementOrder, SettlementResult } from '../domain/chat/settlement'
import { applySettlement } from '../domain/chat/settlementEngine'
import { formatCOP, formatSpanishDate } from '../domain/format'
import { bankLinkKey } from '../domain/inbox/bankResolution'
import { appendLedgerEntry, getLedger } from '../domain/ledger'
import type { FinancialState } from '../domain/types'
import {
  findRegisteredDuplicate,
  type MovementRegistryDeps,
  recordRegisteredMovement,
  removeRegisteredMovement,
} from './movementRegistry'

export interface ChatSettlementActions {
  recordChatSettlement(
    order: SettlementOrder,
    expected: FinancialState,
  ): { ok: true; receipt: ChatReceipt } | { ok: false; error: string }
  undoChatSettlement(id: string): { ok: boolean; error?: string }
}

function movement(state: FinancialState, order: SettlementOrder) {
  const first = order.parts[0]?.id
  const debt = state.debts.find((d) => d.id === first)
  const collect = order.direction === 'collect'
  const partyKey = collect
    ? state.receivables.find((r) => r.id === first)?.debtor
    : debt?.creditor?.trim() || debt?.name
  const total = order.parts.reduce((sum, part) => sum + part.amount, order.extraIncome ?? 0)
  return { amount: collect ? total : -total, occurredAtISO: order.dateISO, partyKey }
}

/** Advisory: distinguish a repeated message from another equal payment before confirmation. */
export function findChatSettlementDuplicate(
  state: FinancialState,
  order: SettlementOrder,
  deps?: MovementRegistryDeps,
) {
  return findRegisteredDuplicate(movement(state, order), deps)
}

function settlementReceipt(
  state: FinancialState,
  order: SettlementOrder,
  result: Extract<SettlementResult, { ok: true }>,
  id: string,
): ChatReceipt {
  const collect = order.direction === 'collect'
  const label = collect
    ? 'Cobro registrado'
    : order.extraPrincipal
      ? 'Abono a capital'
      : 'Pago registrado'
  const { partyKey, amount } = movement(state, order)
  const allocations = order.parts.map((part) => {
    const name = collect
      ? state.receivables.find((r) => r.id === part.id)?.title
      : state.debts.find((d) => d.id === part.id)?.name
    return order.parts.length > 1 ? `${name}: ${formatCOP(part.amount)}` : name
  })
  const title = partyKey || allocations[0] || (collect ? 'Cuenta por cobrar' : 'Deuda')
  const detail = [
    ...allocations.filter((name) => name !== title),
    result.interest
      ? `Capital ${formatCOP(result.principal)} e intereses ${formatCOP(result.interest)}`
      : undefined,
    order.extraIncome ? `Ingreso adicional ${formatCOP(order.extraIncome)}` : undefined,
    `Saldo pendiente: ${formatCOP(result.remaining)}`,
    order.affectsCash
      ? state.pockets.find((p) => p.id === order.pocketId)?.name
      : 'Sin afectar el saldo del bolsillo',
    formatSpanishDate(order.dateISO, 'medium'),
  ]
    .filter(Boolean)
    .join(' · ')
  return {
    summary: `${label} · ${title} · ${formatCOP(Math.abs(amount))} · ${detail}`,
    operation: { label, title, amount: Math.abs(amount), positive: collect, detail },
    undo: { kind: 'undo_settlement', id },
  }
}

export function createChatSettlementActions(
  current: () => FinancialState,
  commitAccrued: (state: FinancialState) => FinancialState,
  todayISO: string,
  generateId: () => string,
  deps?: MovementRegistryDeps,
): ChatSettlementActions {
  // One live snapshot per store. Identity guards every affected structure, including
  // linked card plans and any vehicle goals synchronized by the commit.
  let last: { id: string; before: FinancialState; after: FinancialState } | undefined
  return {
    recordChatSettlement(order, expected) {
      if (current() !== expected)
        return { ok: false, error: 'Los saldos cambiaron. Revisa el abono antes de confirmar.' }
      try {
        const before = accruePastPocketYield(expected, todayISO)
        const id = generateId()
        const result = applySettlement(before, order, todayISO, id)
        if (!result.ok) return result
        const receipt = settlementReceipt(before, order, result, id)
        const entries = result.state.ledger?.slice(before.ledger?.length ?? 0) ?? []
        const collectionIds = entries.flatMap((entry) => {
          if (entry.kind === 'debt_payment') return [bankLinkKey(entry.id, 'expense')]
          if (entry.kind === 'receivable_collection' && entry.sourceRecordId)
            return [`record:${entry.sourceRecordId}`]
          return []
        })
        const registration = {
          ...movement(before, order),
          sourceKind: 'assistant' as const,
          sourceId: id,
          collectionIds,
        }
        const after = commitAccrued(result.state)
        last = { id, before, after }
        recordRegisteredMovement(registration, deps)
        return { ok: true, receipt }
      } catch {
        return { ok: false, error: 'No se pudo guardar el abono.' }
      }
    },
    undoChatSettlement(id) {
      if (!last || last.id !== id || current() !== last.after)
        return { ok: false, error: 'El registro cambió o la sesión terminó. Revisa el historial.' }
      try {
        // Restore exact schedules (including extra principal and card plans),
        // but keep the original entries and their reversals in the audit trail.
        let restored: FinancialState = { ...last.before, ledger: last.after.ledger }
        const entries = getLedger(last.after).slice(getLedger(last.before).length)
        for (const entry of entries) {
          if (entry.kind !== 'debt_payment' && entry.kind !== 'receivable_collection')
            return {
              ok: false,
              error: 'El registro contiene otros movimientos. Revisa el historial.',
            }
          restored = appendLedgerEntry(restored, {
            ...entry,
            kind:
              entry.kind === 'debt_payment'
                ? 'debt_payment_reversal'
                : 'receivable_collection_reversal',
            reversesId: entry.id,
            title: `Reverso · ${entry.title}`,
            recordedDateISO: todayISO,
            amount: -entry.amount,
            pocketDeltas: Object.fromEntries(
              Object.entries(entry.pocketDeltas).map(([key, value]) => [key, -value]),
            ),
          })
        }
        commitAccrued(restored)
        last = undefined
        removeRegisteredMovement('assistant', id, deps)
        return { ok: true }
      } catch {
        return { ok: false, error: 'No se pudo deshacer el abono.' }
      }
    },
  }
}
