import { describe, expect, test } from 'bun:test'
import { exportBackupJson, importBackupJson } from '../backup'
import { createDefaultPockets } from '../pockets'
import { projectCashFlow } from '../projection'
import {
  groupReceivablesByDebtor,
  isReceivablePartiallyCollected,
  receivableCollectedAmount,
  receivableRemainingAmount,
  recordReceivableCollectionInState,
  reverseReceivableCollectionInState,
  saveReceivableDetails,
  setReceivableCollected,
} from '../receivable'
import { reconcileRealBalanceToday } from '../reconciliation'
import type { FinancialState, Receivable } from '../types'

const base = {
  debtor: 'Carlos Pérez',
  title: 'Préstamo a Carlos Pérez',
  amount: 50_000,
  expectedDateISO: '2026-04-01',
  collected: false,
}

function makeState(receivables: Receivable[]): FinancialState {
  const pockets = [
    ...createDefaultPockets('2026-04-01'),
    {
      id: 'nequi',
      name: 'Nequi',
      balance: 100_000,
      rateEA: 0,
      createdAtISO: '2026-04-01',
    },
  ]
  return {
    schemaVersion: 4,
    initialized: true,
    anchorDateISO: '2026-04-01',
    pockets,
    liquidityFloor: 0,
    rules: [],
    exceptions: {},
    paidOccurrenceKeys: {},
    transfers: [],
    debts: [],
    receivables,
    goals: [],
  }
}

describe('receivable contact phone', () => {
  test('stores the picked phone trimmed', () => {
    const saved = saveReceivableDetails('rec-1', { ...base, contactPhone: '  +57 311 555 0100  ' })
    expect(saved.contactPhone).toBe('+57 311 555 0100')
  })

  test('omits the phone when none was captured', () => {
    const saved = saveReceivableDetails('rec-2', { ...base, contactPhone: undefined })
    expect(saved.contactPhone).toBeUndefined()
    expect('contactPhone' in saved).toBe(false)
  })

  test('clears a previously captured phone when the new one is empty', () => {
    const existing = saveReceivableDetails('rec-3', {
      ...base,
      contactPhone: '+57 311 555 0100',
    })
    const saved = saveReceivableDetails('rec-3', { ...base, contactPhone: '' }, existing)
    expect(saved.contactPhone).toBeUndefined()
  })
})

describe('partial and pocket-scoped receivable collections', () => {
  const rec: Receivable = {
    id: 'rec-1',
    debtor: 'Juan Pérez',
    title: 'Préstamo moto',
    amount: 200_000,
    expectedDateISO: '2026-04-10',
    includedInProjection: true,
    collected: false,
  }

  test('applies a partial collection to a specific pocket without settling', () => {
    const state = makeState([rec])
    const res = recordReceivableCollectionInState(state, {
      receivableId: 'rec-1',
      amount: 80_000,
      dateISO: '2026-04-05',
      recordId: 'rcol-1',
      pocketId: 'nequi',
      affectsCash: true,
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.settled).toBe(false)
    expect(res.appliedAmount).toBe(80_000)
    expect(res.remainingAfter).toBe(120_000)

    const updated = res.state.receivables[0]!
    expect(updated.collected).toBe(false)
    expect(isReceivablePartiallyCollected(updated)).toBe(true)
    expect(receivableCollectedAmount(updated)).toBe(80_000)
    expect(receivableRemainingAmount(updated)).toBe(120_000)
    expect(res.state.pockets.find((p) => p.id === 'nequi')?.balance).toBe(180_000)
    expect(res.state.ledger?.at(-1)?.kind).toBe('receivable_collection')
    expect(res.state.ledger?.at(-1)?.sourceRecordId).toBe('rcol-1')

    const groups = groupReceivablesByDebtor(res.state.receivables, '2026-04-05')
    expect(groups[0]?.pendingTotal).toBe(120_000)
    expect(groups[0]?.collectedTotal).toBe(80_000)
  })

  test('caps an overpayment at the remaining balance and marks collected', () => {
    const state = makeState([rec])
    const first = recordReceivableCollectionInState(state, {
      receivableId: 'rec-1',
      amount: 80_000,
      dateISO: '2026-04-05',
      recordId: 'rcol-1',
      pocketId: 'nequi',
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const second = recordReceivableCollectionInState(first.state, {
      receivableId: 'rec-1',
      amount: 150_000,
      dateISO: '2026-04-08',
      recordId: 'rcol-2',
      pocketId: 'nequi',
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.appliedAmount).toBe(120_000)
    expect(second.remainingAfter).toBe(0)
    expect(second.settled).toBe(true)
    expect(second.state.receivables[0]?.collected).toBe(true)
    expect(second.state.receivables[0]?.collectedAtISO).toBe('2026-04-08')
    expect(second.state.pockets.find((p) => p.id === 'nequi')?.balance).toBe(300_000)
  })

  test('reverses a collection cleanly and re-opens a settled receivable', () => {
    const state = makeState([rec])
    const first = recordReceivableCollectionInState(state, {
      receivableId: 'rec-1',
      amount: 200_000,
      dateISO: '2026-04-05',
      recordId: 'rcol-1',
      pocketId: 'nequi',
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const undone = reverseReceivableCollectionInState(first.state, 'rec-1', 'rcol-1', '2026-04-05')
    expect(undone.ok).toBe(true)
    if (!undone.ok) return
    expect(undone.state.receivables[0]?.collected).toBe(false)
    expect(receivableRemainingAmount(undone.state.receivables[0]!)).toBe(200_000)
    expect(undone.state.pockets.find((p) => p.id === 'nequi')?.balance).toBe(100_000)
    const reversal = undone.state.ledger?.at(-1)
    expect(reversal?.kind).toBe('receivable_collection_reversal')
    expect(reversal?.reversesId).toBe(first.state.ledger?.at(-1)?.id)
  })

  test('does not touch pocket balance when reversing after that pocket was reconciled', () => {
    const state = makeState([rec])
    const first = recordReceivableCollectionInState(state, {
      receivableId: 'rec-1',
      amount: 80_000,
      dateISO: '2026-04-05',
      recordId: 'rcol-1',
      pocketId: 'nequi',
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const reconciled = reconcileRealBalanceToday(
      first.state,
      { pocketBalances: { nequi: 180_000 } },
      '2026-04-06',
    )
    expect(reconciled.receivables[0]?.collections?.[0]?.cashAffected).toBe(false)

    const undone = reverseReceivableCollectionInState(reconciled, 'rec-1', 'rcol-1', '2026-04-06')
    expect(undone.ok).toBe(true)
    if (!undone.ok) return
    expect(undone.state.pockets.find((p) => p.id === 'nequi')?.balance).toBe(180_000)
    expect(receivableRemainingAmount(undone.state.receivables[0]!)).toBe(200_000)
  })

  test('projection only includes the remaining uncollected amount', () => {
    const state = makeState([rec])
    const first = recordReceivableCollectionInState(state, {
      receivableId: 'rec-1',
      amount: 80_000,
      dateISO: '2026-04-05',
      recordId: 'rcol-1',
      pocketId: 'nequi',
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const projection = projectCashFlow(first.state, {
      startDateISO: '2026-04-05',
      horizonDays: 30,
    })
    const event = projection.timelineEvents.find((ev) => ev.receivableId === 'rec-1')
    expect(event?.amount).toBe(120_000)
    expect(event?.expectedAmount).toBe(200_000)
    expect(event?.paidAmount).toBe(80_000)
    expect(event?.remainingAmount).toBe(120_000)
  })

  test('manual setReceivableCollected credits only the remaining amount after partials', () => {
    const state = makeState([rec])
    const first = recordReceivableCollectionInState(state, {
      receivableId: 'rec-1',
      amount: 80_000,
      dateISO: '2026-04-05',
      recordId: 'rcol-1',
      pocketId: 'nequi',
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const settled = setReceivableCollected(first.state, 'rec-1', true, true, '2026-04-07')
    expect(settled.receivables[0]?.collected).toBe(true)
    expect(settled.pockets.find((p) => p.id === 'operating')?.balance).toBe(120_000)
  })

  test('backup export and import preserve receivable collections', () => {
    const state = makeState([rec])
    const first = recordReceivableCollectionInState(state, {
      receivableId: 'rec-1',
      amount: 80_000,
      dateISO: '2026-04-05',
      recordId: 'rcol-1',
      pocketId: 'nequi',
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const payload = exportBackupJson(first.state)
    const imported = importBackupJson(payload)
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    expect(imported.state.receivables[0]?.collections).toHaveLength(1)
    expect(imported.state.receivables[0]?.collections?.[0]?.pocketId).toBe('nequi')
    expect(receivableRemainingAmount(imported.state.receivables[0]!)).toBe(120_000)
  })
})
