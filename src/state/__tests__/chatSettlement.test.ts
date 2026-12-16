import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../../domain/backup'
import type { SettlementOrder } from '../../domain/chat/settlement'
import { formatCOP } from '../../domain/format'
import { summarizeLedger } from '../../domain/ledger'
import {
  emptyChatHistoryDocument,
  loadChatHistoryDocument,
  saveChatHistoryDocument,
} from '../../storage/chatHistoryRepository'
import { createMemoryStore } from '../../storage/kv'
import { createChatActions } from '../chatActions'
import { createChatSettlementActions, findChatSettlementDuplicate } from '../chatSettlement'

const dateISO = '2026-12-16'
const order: SettlementOrder = {
  direction: 'collect',
  pocketId: 'operating',
  affectsCash: true,
  dateISO,
  parts: [
    { id: 'a', amount: 10000 },
    { id: 'b', amount: 20000 },
  ],
  extraIncome: 5000,
}

function setup() {
  const before = createEmptyFinancialState(dateISO)
  before.receivables = order.parts.map(({ id, amount }) => ({
    id,
    amount,
    debtor: 'Laura',
    title: `Cuenta ${id}`,
    expectedDateISO: dateISO,
    includedInProjection: true,
    collected: false,
  }))
  before.debts = [
    {
      id: 'loan',
      kind: 'loan',
      name: 'Crédito',
      creditor: 'Carlos',
      balance: 90000,
      monthlyPayment: 30000,
      annualRateEA: 0,
      cutoffDay: 1,
      paymentDay: 18,
      extraPayments: [],
      active: true,
    },
  ]
  before.pockets[0]!.balance = 100000
  const deps = { store: createMemoryStore(), now: () => new Date(`${dateISO}T12:00:00Z`) }
  const store = { state: before, commits: 0, fail: false }
  const currentFinancialState = () => store.state
  const actions = createChatSettlementActions(
    currentFinancialState,
    (next) => {
      if (store.fail) throw Error('storage')
      store.commits++
      store.state = { ...next }
      return store.state
    },
    dateISO,
    () => 'test-id',
    deps,
  )
  return { actions, before, store, deps, currentFinancialState }
}

describe('chat settlements', () => {
  test('one commit for a split including extra income, full undo via chat and registry cleanup', () => {
    const { actions, before, store, deps, currentFinancialState } = setup()
    const result = actions.recordChatSettlement(order, before)
    if (!result.ok) throw Error(result.error)
    expect(store.commits).toBe(1)
    expect(store.state.pockets[0]?.balance).toBe(135000)
    expect(result.receipt.operation).toMatchObject({
      title: 'Laura',
      amount: 35000,
      positive: true,
    })
    expect(result.receipt.operation?.detail).toContain(`Ingreso adicional ${formatCOP(5000)}`)
    expect(result.receipt.operation?.detail).toContain(`Saldo pendiente: ${formatCOP(0)}`)
    expect(findChatSettlementDuplicate(store.state, order, deps)).toMatchObject({
      amount: 35000,
      collectionIds: ['record:split:test-id'],
    })
    const unexpected = (): never => {
      throw Error('Unexpected fallback action')
    }
    const chat = createChatActions(
      {
        ...actions,
        currentFinancialState,
        upsertRule: unexpected,
        deleteRule: unexpected,
        toggleOccurrencePaid: unexpected,
        payRuleOccurrence: unexpected,
        removeRecording: unexpected,
        reverseLastOccurrencePartialPayment: unexpected,
        markReceivableCollected: unexpected,
        undoDebtInstallment: unexpected,
        transferBetweenPockets: unexpected,
      },
      dateISO,
    )
    expect(chat.undo(result.receipt).ok).toBe(true)
    expect({ ...store.state, ledger: before.ledger }).toEqual(before)
    expect(store.state.ledger?.[1]).toMatchObject({
      kind: 'receivable_collection_reversal',
      reversesId: store.state.ledger![0]!.id,
      amount: -35000,
    })
    expect(findChatSettlementDuplicate(before, order, deps)).toBeUndefined()
    const restored = importBackupJson(exportBackupJson(store.state))
    if (!restored.ok) throw Error(restored.error)
    expect(summarizeLedger(restored.state, dateISO, dateISO)).toMatchObject({
      income: 0,
      expense: 0,
      cashIncome: 0,
      cashExpense: 0,
      entryCount: 2,
    })
    expect(chat.undo(result.receipt).ok).toBe(false)
    expect(store.commits).toBe(2)
  })
  test('debt extra principal restores the exact prior records and cash; failed undo is retryable', () => {
    const { actions, before, store, deps } = setup()
    const payment: SettlementOrder = {
      ...order,
      direction: 'pay',
      extraIncome: undefined,
      extraPrincipal: true,
      parts: [{ id: 'loan', amount: 10000 }],
    }
    const result = actions.recordChatSettlement(payment, before)
    if (!result.ok) throw Error(result.error)
    expect(result.receipt.operation?.detail).toContain(formatCOP(80000))
    expect(findChatSettlementDuplicate(before, payment, deps)?.amount).toBe(-10000)
    store.fail = true
    expect(actions.undoChatSettlement('test-id').ok).toBe(false)
    expect(store.state.debts[0]?.extraPayments).toHaveLength(1)
    store.fail = false
    expect(actions.undoChatSettlement('test-id').ok).toBe(true)
    expect({ ...store.state, ledger: before.ledger }).toEqual(before)
    expect(store.state.ledger?.[1]).toMatchObject({
      kind: 'debt_payment_reversal',
      reversesId: store.state.ledger![0]!.id,
      amount: 10000,
    })
  })
  test('stale previews, invalid splits and failed persistence leave no registry entry; later edits are protected', () => {
    const { actions, before, store, deps } = setup()
    expect(actions.recordChatSettlement(order, { ...before }).ok).toBe(false)
    expect(
      actions.recordChatSettlement(
        { ...order, parts: [...order.parts, { id: 'unknown', amount: 1 }] },
        before,
      ).ok,
    ).toBe(false)
    store.fail = true
    expect(actions.recordChatSettlement(order, before).ok).toBe(false)
    expect(store.commits).toBe(0)
    expect(findChatSettlementDuplicate(before, order, deps)).toBeUndefined()
    store.fail = false
    expect(actions.recordChatSettlement(order, before).ok).toBe(true)
    expect(actions.undoChatSettlement('wrong').ok).toBe(false)
    store.state = { ...store.state, liquidityFloor: 5000 }
    expect(actions.undoChatSettlement('test-id').ok).toBe(false)
    expect(store.state.liquidityFloor).toBe(5000)
    expect(store.commits).toBe(1)
  })
  test('restored receipt preserves frozen details as history', () => {
    const { actions, before, deps } = setup()
    const result = actions.recordChatSettlement({ ...order, affectsCash: false }, before)
    if (!result.ok) throw Error(result.error)
    const timestamp = deps.now().toISOString()
    saveChatHistoryDocument(deps.store, {
      ...emptyChatHistoryDocument(),
      active: {
        id: 'active',
        title: 'Abono',
        startedAtISO: timestamp,
        updatedAtISO: timestamp,
        turns: [
          {
            id: 'receipt',
            kind: 'receipt',
            receipt: result.receipt,
            label: 'Cobro',
            undone: false,
          },
        ],
      },
    })
    expect(loadChatHistoryDocument(deps.store).active?.turns[0]).toMatchObject({
      historical: true,
      receipt: result.receipt,
    })
  })
})
