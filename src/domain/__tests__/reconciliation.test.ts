import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { pocketBalance } from '../pockets'
import { reconcileRealBalanceToday } from '../reconciliation'

describe('reconcileRealBalanceToday', () => {
  test('updates the operating pocket, sets initialized: true, anchorDateISO, and lastReconciledAt', () => {
    const base = createEmptyFinancialState('2026-01-01')
    const updated = reconcileRealBalanceToday(
      base,
      { pocketBalances: { operating: 1_450_000 } },
      '2026-03-15',
    )

    expect(updated).not.toBe(base)
    expect(base.initialized).toBe(false)
    expect(updated.initialized).toBe(true)
    expect(updated.anchorDateISO).toBe('2026-03-15')
    expect(pocketBalance(updated, 'operating')).toBe(1_450_000)
    expect(typeof updated.lastReconciledAt).toBe('string')
  })

  test('computes the operating balance from totalBalance minus the other pockets', () => {
    const base = createEmptyFinancialState('2026-03-15')
    const remunerated = base.pockets.find((pocket) => pocket.id === 'remunerated')!
    remunerated.balance = 3_000_000
    const updated = reconcileRealBalanceToday(base, { totalBalance: 4_250_000 }, '2026-03-15')

    expect(pocketBalance(updated, 'remunerated')).toBe(3_000_000)
    expect(pocketBalance(updated, 'operating')).toBe(1_250_000)
  })

  test('accepts zero balances and negative overdraft, and throws on non-finite input', () => {
    const base = createEmptyFinancialState('2026-03-15')
    const operating = base.pockets.find((pocket) => pocket.id === 'operating')!
    operating.balance = 500_000

    const zeroed = reconcileRealBalanceToday(
      base,
      { pocketBalances: { operating: 0, remunerated: 0 } },
      '2026-03-15',
    )
    expect(pocketBalance(zeroed, 'operating')).toBe(0)
    expect(pocketBalance(zeroed, 'remunerated')).toBe(0)

    const overdraft = reconcileRealBalanceToday(
      base,
      { pocketBalances: { operating: -150_000 } },
      '2026-03-15',
    )
    expect(pocketBalance(overdraft, 'operating')).toBe(-150_000)

    expect(() =>
      reconcileRealBalanceToday(base, { pocketBalances: { operating: Number.NaN } }, '2026-03-15'),
    ).toThrow(RangeError)
  })
})
