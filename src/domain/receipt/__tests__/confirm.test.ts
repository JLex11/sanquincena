import { describe, expect, test } from 'bun:test'
import type { MovementDraft } from '../../chat/types'
import { withConfirmedDraft } from '../confirm'
import type { ReceiptAnalysis, ReceiptObservation } from '../types'

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return {
    kind: 'expense',
    title: 'TIENDA',
    amount: 10000,
    frequency: 'once',
    startDateISO: '2026-12-05',
    category: 'Comida',
    pocketId: 'operating',
    provenance: {},
    ambiguousAmount: false,
    ...overrides,
  }
}

function observation(overrides: Partial<ReceiptObservation> = {}): ReceiptObservation {
  return {
    kind: 'purchase',
    direction: 'expense',
    amount: 10000,
    currency: 'COP',
    occurredAtISO: '2026-12-05',
    dateSource: 'document',
    merchant: 'TIENDA',
    confidence: 0.9,
    evidence: {},
    warnings: [],
    ...overrides,
  }
}

function accepted(overrides: Partial<ReceiptObservation> = {}): ReceiptAnalysis {
  const base = observation(overrides)
  return {
    status: 'accepted',
    observation: { ...base, amount: base.amount ?? 10000 },
    draft: draft(),
    confidence: 0.9,
    identity: { strongKey: 'bancolombia:ref:ABC', softKey: 'bancolombia:soft:ABC' },
  }
}

describe('withConfirmedDraft', () => {
  test('turns a rejected OCR into a usable accepted analysis from the form', () => {
    const rejected: ReceiptAnalysis = { status: 'rejected', reason: 'empty', confidence: 0.99 }
    const next = withConfirmedDraft(
      rejected,
      draft({ amount: 23456, title: 'TIENDA LA ESQUINA', startDateISO: '2026-12-04' }),
      '2026-12-05',
    )

    expect(next?.status).toBe('accepted')
    if (next?.status === 'accepted') {
      expect(next.observation.amount).toBe(23456)
      expect(next.observation.merchant).toBe('TIENDA LA ESQUINA')
      expect(next.observation.occurredAtISO).toBe('2026-12-04')
      expect(next.identity).toBeDefined()
    }
  })

  test('preserves the original bank identity when amount, date and merchant do not change', () => {
    const analysis = accepted({ kind: 'refund', direction: 'income' })
    const next = withConfirmedDraft(
      analysis,
      draft({ kind: 'income', amount: 10000, title: 'TIENDA', startDateISO: '2026-12-05' }),
      '2026-12-05',
    )

    expect(next?.status).toBe('accepted')
    if (next?.status === 'accepted') {
      expect(next.identity).toEqual({
        strongKey: 'bancolombia:ref:ABC',
        softKey: 'bancolombia:soft:ABC',
      })
    }
  })

  test('recomputes the identity when the amount changes', () => {
    const analysis = accepted()
    const next = withConfirmedDraft(analysis, draft({ amount: 20000 }), '2026-12-05')

    expect(next?.status).toBe('accepted')
    if (next?.status === 'accepted') {
      expect(next.identity?.strongKey).not.toBe('bancolombia:ref:ABC')
      expect(next.identity?.strongKey.startsWith('receipt:')).toBe(true)
    }
  })

  test('keeps a rejected analysis when the form has no amount', () => {
    const rejected: ReceiptAnalysis = { status: 'rejected', reason: 'empty', confidence: 0.99 }
    const next = withConfirmedDraft(rejected, draft({ amount: undefined }), '2026-12-05')
    expect(next).toEqual(rejected)
  })
})
