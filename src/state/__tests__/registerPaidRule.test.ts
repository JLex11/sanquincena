import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import type { FinancialState } from '../../domain/types'
import { createFinancialSession } from '../../storage/financialSession'
import { createMemoryStore } from '../../storage/kv'
import { loadFinancialState, saveFinancialState } from '../../storage/repository'
import { createRegisterPaidRule } from '../registerPaidRule'

const today = '2026-12-14'
const purchase = {
  title: 'Mercado',
  kind: 'expense',
  amount: 45_000,
  frequency: 'once',
  startDateISO: '2026-12-12',
  category: 'Alimentación',
  pocketId: 'remunerated',
} as const

function recording() {
  const base = createMemoryStore()
  const initial = createEmptyFinancialState(today)
  initial.pockets[1]!.balance = 100_000
  saveFinancialState(base, initial)
  const session = createFinancialSession(base, { tryAcquire: () => true, release() {} })
  let state = session.load(today)
  const committed: FinancialState[] = []
  const register = createRegisterPaidRule(
    () => state,
    (next) => {
      saveFinancialState(session.store, next)
      committed.push(next)
      state = next
    },
    today,
    () => `rule-${committed.length}`,
  )
  return { base, committed, register, read: () => loadFinancialState(base, today) }
}

for (const affectBalance of [true, false]) {
  test(`one write includes the rule, paid occurrence and ledger entry (cash=${affectBalance})`, () => {
    const { committed, register, read } = recording()
    const result = register(purchase, affectBalance)
    expect(result).toMatchObject({ ok: true, occurrenceKey: 'rule-0:2026-12-12' })
    expect(committed).toHaveLength(1)
    const saved = read()
    expect(saved.rules).toHaveLength(1)
    expect(saved.paidOccurrenceKeys['rule-0:2026-12-12']).toBe(true)
    expect(saved.pockets.map((pocket) => pocket.balance)).toEqual([
      0,
      affectBalance ? 55_000 : 100_000,
    ])
    expect(saved.ledger).toHaveLength(1)
    expect(saved.ledger?.[0]).toMatchObject({
      effectiveDateISO: '2026-12-12',
      kind: 'rule_payment',
      amount: -45_000,
      cashAffected: affectBalance,
    })
  })
}

test('a change during review prevents both schedule and payment from being written', () => {
  const { base, committed, register, read } = recording()
  const other = read()
  other.pockets[1]!.balance = 80_000
  saveFinancialState(base, other)
  const result = register(purchase, true)
  expect(result.ok).toBe(false)
  if (!result.ok) expect(result.error).toContain('historial')
  expect(committed).toHaveLength(0)
  expect(read()).toEqual(other)
})

test('invalid schedule or unavailable pocket leaves no orphan rule', () => {
  const { committed, register, read } = recording()
  const before = read()
  expect(register({ ...purchase, endDateISO: '2026-12-01' }, true).ok).toBe(false)
  expect(register({ ...purchase, pocketId: 'missing' }, false).ok).toBe(false)
  expect(committed).toHaveLength(0)
  expect(read()).toEqual(before)
})

test('recurring income keeps its effective date while settling the first projected occurrence', () => {
  const { register, read } = recording()
  expect(
    register({ ...purchase, kind: 'income', frequency: 'monthly', dayOfMonth: 2 }, true),
  ).toMatchObject({
    ok: true,
    occurrenceKey: 'rule-0:2027-01-02',
  })
  const saved = read()
  expect(saved.ledger?.[0]?.effectiveDateISO).toBe(purchase.startDateISO)
  expect(saved.pockets[1]!.balance).toBe(145_000)
})
