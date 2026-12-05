import { describe, expect, test } from 'bun:test'
import type { DraftCandidate, MovementDraft } from '../../../domain/chat/types'
import { movementCardModel } from '../components/movementCard'

const TODAY = '2026-12-05'

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return {
    kind: 'expense',
    frequency: 'once',
    pocketId: 'operating',
    startDateISO: TODAY,
    provenance: { kind: 'explicit', startDate: 'explicit', frequency: 'default' },
    ambiguousAmount: false,
    ...overrides,
  }
}

function candidate(overrides: Partial<DraftCandidate> = {}): DraftCandidate {
  return {
    id: 'c1',
    intent: 'create_movement',
    draft: draft({ amount: 45000, title: 'Almuerzo', category: 'Comida' }),
    label: 'Gasto $45.000 · Almuerzo · hoy',
    score: 0.9,
    missing: [],
    ...overrides,
  }
}

describe('movementCardModel', () => {
  test('describes the movement the preview and the receipt share', () => {
    const model = movementCardModel(candidate(), TODAY)
    expect(model.amountLabel).toBe('$45.000')
    expect(model.title).toBe('Almuerzo')
    expect(model.metaParts.map((part) => part.text)).toEqual(['Comida', 'hoy', 'única'])
    expect(model.kindAssumed).toBe(false)
    expect(model.amountTone).toBe('neutral')
  })

  test('marks an inferred kind and tones income as positive', () => {
    const model = movementCardModel(
      candidate({
        draft: draft({
          kind: 'income',
          amount: 2300000,
          title: 'Salario',
          provenance: { kind: 'default', startDate: 'default', frequency: 'default' },
        }),
      }),
      TODAY,
    )
    expect(model.kindAssumed).toBe(true)
    expect(model.amountTone).toBe('positive')
  })

  test('keeps placeholders when the draft is incomplete', () => {
    const model = movementCardModel(
      candidate({ draft: draft({ amount: undefined, title: undefined }) }),
      TODAY,
    )
    expect(model.amountLabel).toBe('—')
    expect(model.amountTone).toBe('muted')
    expect(model.title).toBe('Sin nombre')
    expect(model.titleMuted).toBe(true)
    expect(model.metaParts[0]).toEqual({ text: 'Sin categoría', muted: true })
  })
})
