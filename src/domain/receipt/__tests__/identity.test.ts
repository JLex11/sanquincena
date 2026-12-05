import { describe, expect, test } from 'bun:test'
import type { LedgerEntry } from '../../types'
import { findLedgerDuplicate, identityFor } from '../identity'
import type { ReceiptObservation } from '../types'

function observation(overrides: Partial<ReceiptObservation> = {}): ReceiptObservation {
  return {
    kind: 'purchase',
    direction: 'expense',
    amount: 9163,
    currency: 'COP',
    occurredAtISO: '2026-12-05',
    dateSource: 'document',
    merchant: 'ALMACENES EXITO',
    confidence: 0.9,
    evidence: {},
    warnings: [],
    ...overrides,
  }
}

function entry(overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id: 'ledger-1',
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-05',
    recordedDateISO: '2026-12-05T12:00:00.000Z',
    amount: -9163,
    operatingDelta: -9163,
    remuneratedDelta: 0,
    cashAffected: true,
    title: 'ALMACENES EXITO',
    category: 'Comida',
    ...overrides,
  }
}

describe('receipt identity', () => {
  test('uses the NIT as the strong key when present', () => {
    const identity = identityFor(observation({ nit: '8909006089' }))
    expect(identity.strongKey).toBe('receipt:nit:8909006089:2026-12-05:9163')
    expect(identity.softKey).toBe('receipt:almacenesexito:9163:2026-12-05')
  })

  test('falls back to merchant, date and amount without a NIT', () => {
    const identity = identityFor(observation())
    expect(identity.strongKey).toBe('receipt:almacenesexito:2026-12-05:9163:')
  })

  test('finds a ledger movement with the same signed amount and date', () => {
    expect(findLedgerDuplicate([entry()], observation())?.id).toBe('ledger-1')
    expect(findLedgerDuplicate([entry({ amount: -1000 })], observation())).toBeUndefined()
    expect(
      findLedgerDuplicate([entry({ effectiveDateISO: '2026-12-10' })], observation()),
    ).toBeUndefined()
  })

  test('ignores an entry that was already reversed', () => {
    const original = entry({ id: 'original' })
    const reversal = entry({ id: 'reversal', reversesId: 'original', amount: 9163 })
    expect(findLedgerDuplicate([original, reversal], observation())).toBeUndefined()
  })

  test('ignores reversals', () => {
    expect(findLedgerDuplicate([entry({ reversesId: 'ledger-0' })], observation())).toBeUndefined()
  })
})
