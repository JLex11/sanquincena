import './mockNitro'
import { describe, expect, test } from 'bun:test'

const { balanceRowKey, computeBalanceSelection } = await import('../BalanceMetricBody')

describe('computeBalanceSelection', () => {
  const rows = [
    { id: 'operating', label: 'Operativa', amount: 1_000_000 },
    { id: 'savings', label: 'Ahorro', amount: 500_000 },
    { id: 'moto', label: 'Moto', amount: 500_000 },
  ]

  test('includes every pocket and sums shares to 1 when none are excluded', () => {
    const result = computeBalanceSelection(rows, new Set())
    expect(result.includedTotal).toBe(2_000_000)
    expect(result.excludedCount).toBe(0)
    expect(result.shares).toEqual([0.5, 0.25, 0.25])
  })

  test('recomputes total and percentages across remaining included pockets', () => {
    const excluded = new Set([balanceRowKey(rows[0]!, 0)])
    const result = computeBalanceSelection(rows, excluded)
    expect(result.includedTotal).toBe(1_000_000)
    expect(result.excludedCount).toBe(1)
    expect(result.shares).toEqual([undefined, 0.5, 0.5])
  })

  test('handles excluding all pockets cleanly', () => {
    const excluded = new Set(rows.map((row, index) => balanceRowKey(row, index)))
    const result = computeBalanceSelection(rows, excluded)
    expect(result.includedTotal).toBe(0)
    expect(result.excludedCount).toBe(3)
    expect(result.shares).toEqual([undefined, undefined, undefined])
  })
})
