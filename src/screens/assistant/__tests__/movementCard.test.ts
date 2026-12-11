import { describe, expect, test } from 'bun:test'
import type { DraftCandidate, MovementDraft } from '../../../domain/chat/types'
import { compactMetaParts, movementCardModel } from '../components/movementCard'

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

  test('names the pocket and marks it assumed when it was not stated', () => {
    const pockets = [
      { id: 'operating', name: 'Operativa' },
      { id: 'remunerated', name: 'Remunerado' },
    ]
    const model = movementCardModel(
      candidate({
        draft: draft({
          amount: 45000,
          title: 'Almuerzo',
          provenance: {
            kind: 'explicit',
            startDate: 'explicit',
            frequency: 'default',
            pocket: 'default',
          },
        }),
      }),
      TODAY,
      pockets,
    )
    expect(model.pocketLabel).toBe('Bolsillo Operativa')
    expect(model.pocketAssumed).toBe(true)
    expect(model.metaParts.map((part) => part.text)).toEqual([
      'Sin categoría',
      'hoy',
      'única',
      'Bolsillo Operativa',
      'asumido',
    ])
    expect(model.metaParts.at(-2)?.muted).toBe(true)
  })

  test('names an explicit pocket without the assumed marker', () => {
    const model = movementCardModel(
      candidate({
        draft: draft({
          pocketId: 'remunerated',
          provenance: { kind: 'explicit', startDate: 'explicit', pocket: 'explicit' },
        }),
      }),
      TODAY,
      { pockets: [{ id: 'remunerated', name: 'Remunerado' }] },
    )
    expect(model.pocketLabel).toBe('Bolsillo Remunerado')
    expect(model.pocketAssumed).toBe(false)
    expect(model.metaParts.map((part) => part.text)).not.toContain('asumido')
  })

  test('omits the pocket when the active pockets are not provided', () => {
    const model = movementCardModel(candidate(), TODAY)
    expect(model.pocketLabel).toBeUndefined()
    expect(model.metaParts.map((part) => part.text)).toEqual(['Comida', 'hoy', 'única'])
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
describe('compactMetaParts', () => {
  test('drops the muted filler defaults for the single-line preview', () => {
    const model = movementCardModel(candidate(), TODAY)
    expect(compactMetaParts(model.metaParts).map((part) => part.text)).toEqual(['Comida', 'hoy'])
  })

  test('keeps the assumed pocket pair when the cap would drop it', () => {
    const pockets = [{ id: 'operating', name: 'Operativa' }]
    const model = movementCardModel(
      candidate({
        draft: draft({
          provenance: {
            kind: 'explicit',
            startDate: 'explicit',
            frequency: 'default',
            pocket: 'default',
          },
        }),
      }),
      TODAY,
      pockets,
    )
    // Full meta: Sin categoría · hoy · única · Bolsillo Operativa · asumido.
    expect(compactMetaParts(model.metaParts).map((part) => part.text)).toEqual([
      'hoy',
      'Bolsillo Operativa',
      'asumido',
    ])
  })

  test('caps at three parts but never drops the assumed pocket pair', () => {
    const parts = [
      { text: 'Comida', muted: false },
      { text: 'hoy', muted: false },
      { text: 'Cada mes', muted: false },
      { text: 'Bolsillo Operativa', muted: true },
      { text: 'asumido', muted: true },
    ]
    expect(compactMetaParts(parts).map((part) => part.text)).toEqual([
      'Comida',
      'Bolsillo Operativa',
      'asumido',
    ])
  })

  test('keeps «asumido» when the pocket starts inside the first three parts', () => {
    const parts = [
      { text: 'Comida', muted: false },
      { text: 'hoy', muted: false },
      { text: 'Bolsillo Operativa', muted: true },
      { text: 'asumido', muted: true },
    ]
    expect(compactMetaParts(parts).map((part) => part.text)).toEqual([
      'Comida',
      'Bolsillo Operativa',
      'asumido',
    ])
  })
})
