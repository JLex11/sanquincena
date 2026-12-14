import { describe, expect, test } from 'bun:test'
import {
  receivableCollectionChipAmounts,
  receivableCollectionError,
  receivableHalfAmount,
  receivableProgressFraction,
} from '../receivable'
import type { Receivable } from '../types'

function makeReceivable(overrides: Partial<Receivable> = {}): Receivable {
  return {
    id: 'rec-1',
    debtor: 'Carlos Pérez',
    title: 'Préstamo',
    amount: 800_000,
    expectedDateISO: '2026-12-28',
    includedInProjection: true,
    collected: false,
    ...overrides,
  }
}

describe('receivable collection helpers', () => {
  test('progress reflects active collections and clamps to 0..1', () => {
    const partial = makeReceivable({
      collections: [
        {
          id: 'c1',
          dateISO: '2026-12-01',
          amount: 300_000,
          pocketId: 'operating',
          cashAffected: true,
        },
      ],
    })
    expect(receivableProgressFraction(partial)).toBe(0.375)
    expect(receivableProgressFraction(makeReceivable({ amount: 0 }))).toBe(0)
    expect(receivableProgressFraction(makeReceivable({ collected: true }))).toBe(1)
  })

  test('half rounds to nearest thousand and never exceeds the balance', () => {
    expect(receivableHalfAmount(500_000)).toBe(250_000)
    expect(receivableHalfAmount(425_000)).toBe(213_000)
    expect(receivableHalfAmount(800)).toBe(800)
    expect(receivableHalfAmount(1_500)).toBe(1_000)
    expect(receivableHalfAmount(0)).toBe(0)
  })

  test('chips offer full, half and $100.000 without duplicates or amounts above balance', () => {
    expect(receivableCollectionChipAmounts(500_000)).toEqual([500_000, 250_000, 100_000])
    expect(receivableCollectionChipAmounts(80_000)).toEqual([80_000, 40_000])
    expect(receivableCollectionChipAmounts(200_000)).toEqual([200_000, 100_000])
    expect(receivableCollectionChipAmounts(1_000)).toEqual([1_000])
    expect(receivableCollectionChipAmounts(3_000)).toEqual([3_000, 2_000])
    expect(receivableCollectionChipAmounts(0)).toEqual([])
  })

  test('validation rejects zero, settled accounts and amounts above the balance', () => {
    expect(receivableCollectionError(0, 500_000)).toBe('Ingresa un monto mayor que cero.')
    expect(receivableCollectionError(500_000, 0)).toBe('Esta cuenta ya está saldada.')
    expect(receivableCollectionError(600_000, 500_000)).toBe(
      'No puede superar el saldo de $500.000.',
    )
    expect(receivableCollectionError(500_000, 500_000)).toBeNull()
    expect(receivableCollectionError(250_000, 500_000)).toBeNull()
  })
})
