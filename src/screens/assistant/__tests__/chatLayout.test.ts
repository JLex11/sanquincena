import { describe, expect, test } from 'bun:test'
import type { DraftCandidate, MovementDraft } from '../../../domain/chat/types'
import { candidateIdentity } from '../components/chatLayout'

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return {
    kind: 'expense',
    frequency: 'once',
    pocketId: 'operating',
    startDateISO: '2026-12-04',
    provenance: {},
    ambiguousAmount: false,
    ...overrides,
  }
}

function candidate(overrides: Partial<DraftCandidate> = {}): DraftCandidate {
  return {
    id: 'c1',
    intent: 'create_movement',
    draft: draft({ amount: 45000, title: 'Almuerzo' }),
    label: 'Gasto $45.000 · Almuerzo · hoy',
    score: 0.9,
    missing: [],
    ...overrides,
  }
}

describe('candidateIdentity', () => {
  test('is stable for the same semantic suggestion', () => {
    expect(candidateIdentity(candidate())).toBe(candidateIdentity(candidate({ id: 'other' })))
  })

  test('changes when the amount, kind, frequency or title changes', () => {
    const base = candidateIdentity(candidate())
    expect(
      candidateIdentity(candidate({ draft: draft({ amount: 50000, title: 'Almuerzo' }) })),
    ).not.toBe(base)
    expect(
      candidateIdentity(
        candidate({ draft: draft({ amount: 45000, title: 'Almuerzo', kind: 'income' }) }),
      ),
    ).not.toBe(base)
    expect(
      candidateIdentity(
        candidate({ draft: draft({ amount: 45000, title: 'Almuerzo', frequency: 'monthly' }) }),
      ),
    ).not.toBe(base)
    expect(
      candidateIdentity(candidate({ draft: draft({ amount: 45000, title: 'Cena' }) })),
    ).not.toBe(base)
  })
})
