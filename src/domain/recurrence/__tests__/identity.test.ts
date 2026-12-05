import { describe, expect, test } from 'bun:test'
import type { LedgerEntry } from '../../types'
import {
  isEligibleLedgerEntry,
  normalizeRecurrenceTitle,
  recurrenceIdentityKey,
  recurrenceKindFromAmount,
  recurrencePocketFromEntry,
  recurrenceTitleOverlap,
  recurrenceTitleSignature,
} from '../identity'

function entry(overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id: 'le-1',
    kind: 'rule_payment',
    effectiveDateISO: '2026-01-05',
    recordedDateISO: '2026-01-05',
    amount: -45_000,
    operatingDelta: -45_000,
    remuneratedDelta: 0,
    cashAffected: true,
    title: 'Café',
    category: 'Comida',
    ...overrides,
  }
}

describe('title normalization', () => {
  test('folds accents, punctuation and case', () => {
    expect(normalizeRecurrenceTitle('Café & Pan.')).toBe('cafe pan')
    expect(recurrenceTitleSignature('Café & Pan')).toBe(recurrenceTitleSignature('pan cafe'))
    expect(recurrenceTitleOverlap('Café & Pan', 'cafe pan')).toBe(1)
  })

  test('uses containment for a prefix-style title', () => {
    expect(recurrenceTitleOverlap('arriendo', 'Arriendo apartamento')).toBe(1)
    expect(recurrenceTitleOverlap('netflix premium', 'Netflix')).toBe(1)
  })

  test('does not match unrelated titles', () => {
    expect(recurrenceTitleOverlap('Mercado', 'Netflix')).toBe(0)
    expect(recurrenceTitleOverlap('', 'Netflix')).toBe(0)
  })
})

describe('identity key', () => {
  test('is order-insensitive and ignores category accents', () => {
    const left = recurrenceIdentityKey({
      title: 'Café Pan',
      kind: 'expense',
      category: 'Alimentación',
      pocketId: 'operating',
    })
    const right = recurrenceIdentityKey({
      title: 'pan cafe',
      kind: 'expense',
      category: 'alimentacion',
      pocketId: 'operating',
    })

    expect(left).toBe(right)
  })

  test('separates different kinds and pockets', () => {
    const base = {
      title: 'Plan',
      kind: 'expense' as const,
      category: 'Servicios',
      pocketId: 'operating' as const,
    }

    expect(recurrenceIdentityKey(base)).not.toBe(recurrenceIdentityKey({ ...base, kind: 'income' }))
    expect(recurrenceIdentityKey(base)).not.toBe(
      recurrenceIdentityKey({ ...base, pocketId: 'remunerated' }),
    )
  })
})

describe('entry classification', () => {
  test('derives kind and pocket', () => {
    expect(recurrenceKindFromAmount(-1)).toBe('expense')
    expect(recurrenceKindFromAmount(1)).toBe('income')
    expect(recurrencePocketFromEntry(entry({ operatingDelta: 0, remuneratedDelta: 100_000 }))).toBe(
      'remunerated',
    )
    expect(recurrencePocketFromEntry(entry({ operatingDelta: -45_000, remuneratedDelta: 0 }))).toBe(
      'operating',
    )
  })

  test('rejects non-recurring ledger kinds and reversals', () => {
    const debtIds = new Set(['debt-1'])

    expect(isEligibleLedgerEntry(entry(), debtIds)).toBe(true)
    expect(isEligibleLedgerEntry(entry({ kind: 'opening_balance' }), debtIds)).toBe(false)
    expect(isEligibleLedgerEntry(entry({ kind: 'balance_adjustment' }), debtIds)).toBe(false)
    expect(isEligibleLedgerEntry(entry({ kind: 'pocket_transfer' }), debtIds)).toBe(false)
    expect(isEligibleLedgerEntry(entry({ kind: 'yield_accrual' }), debtIds)).toBe(false)
    expect(isEligibleLedgerEntry(entry({ kind: 'debt_payment' }), debtIds)).toBe(false)
    expect(isEligibleLedgerEntry(entry({ kind: 'rule_payment_reversal' }), debtIds)).toBe(false)
    expect(isEligibleLedgerEntry(entry({ reversesId: 'le-0' }), debtIds)).toBe(false)
    expect(isEligibleLedgerEntry(entry({ sourceId: 'debt-1' }), debtIds)).toBe(false)
    expect(isEligibleLedgerEntry(entry({ amount: 0 }), debtIds)).toBe(false)
    expect(isEligibleLedgerEntry(entry({ amount: Number.NaN }), debtIds)).toBe(false)
  })
})
