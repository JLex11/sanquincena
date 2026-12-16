import { describe, expect, test } from 'bun:test'
import type { DraftCandidate, MovementDraft } from '../../../domain/chat/types'
import {
  movementAlternatives,
  movementCardModel,
  movementMetaLabel,
  receiptTarget,
  receiptTitle,
} from '../components/movementCard'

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
  test('keeps the chosen pocket visible when paying a scheduled bill', () => {
    const model = movementCardModel(
      {
        ...candidate(),
        intent: 'mark_paid',
        ruleId: 'rent',
        ruleTitle: 'Arriendo',
        occurrenceKey: `rent:${TODAY}`,
        occurrenceDateISO: TODAY,
        draft: draft({ amount: 900000, pocketId: 'reserve', provenance: { pocket: 'explicit' } }),
      },
      TODAY,
      [{ id: 'reserve', name: 'Reserva' }],
    )
    expect(movementMetaLabel(model.metaParts)).toBe('Reserva · hoy')
    expect(model.metaParts[0]?.assumed).toBe(false)
  })

  test('describes the movement the preview and the receipt share', () => {
    const model = movementCardModel(candidate(), TODAY)
    expect(model.amountLabel).toBe('$45.000')
    expect(model.title).toBe('Almuerzo')
    expect(model.metaParts.map((part) => part.text)).toEqual(['Alimentación', 'hoy', 'única'])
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
    expect(model.amountLabel).toBe('+$2.300.000')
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
    expect(model.metaParts.map((part) => part.text)).toEqual([
      'Sin categoría',
      'hoy',
      'única',
      'Operativa',
    ])
    expect(model.metaParts.at(-1)?.assumed).toBe(true)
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
    expect(model.metaParts.at(-1)).toEqual({ text: 'Remunerado', muted: false, assumed: false })
    expect(model.metaParts.map((part) => part.text)).not.toContain('asumido')
  })

  test('omits the pocket when the active pockets are not provided', () => {
    const model = movementCardModel(candidate(), TODAY)
    expect(model.metaParts.map((part) => part.text)).toEqual(['Alimentación', 'hoy', 'única'])
  })

  test('keeps placeholders when the draft is incomplete', () => {
    const model = movementCardModel(
      candidate({ draft: draft({ amount: undefined, title: undefined }) }),
      TODAY,
    )
    expect(model.amountLabel).toBe('Sin monto')
    expect(model.amountTone).toBe('muted')
    expect(model.title).toBe('Sin nombre')
    expect(model.titleMuted).toBe(true)
    expect(model.metaParts[0]).toEqual({ text: 'Sin categoría', muted: true })
  })
})
describe('movementMetaLabel', () => {
  test('preserves all four fields without showing their source after a round trip', () => {
    const model = movementCardModel(
      candidate({
        draft: draft({
          category: 'Comida',
          provenance: {
            category: 'explicit',
            startDate: 'default',
            frequency: 'explicit',
            pocket: 'default',
          },
        }),
      }),
      TODAY,
      [{ id: 'operating', name: 'Operativa' }],
    )
    expect(movementMetaLabel(JSON.parse(JSON.stringify(model.metaParts)))).toBe(
      'Alimentación · hoy · única · Operativa',
    )
  })

  test('does not assume missing data and keeps a default frequency visible', () => {
    const model = movementCardModel(candidate({ draft: draft({ startDateISO: undefined }) }), TODAY)
    expect(movementMetaLabel(model.metaParts)).toBe('Sin categoría · Sin fecha · única')
  })

  test('keeps old labels without inferring provenance from muted', () => {
    expect(
      movementMetaLabel([
        { text: 'Comida', muted: false },
        { text: 'hoy', muted: true },
        { text: 'Cada mes', muted: false },
        { text: 'Bolsillo Operativa', muted: true },
        { text: 'asumido', muted: true },
      ]),
    ).toBe('Comida · hoy · Cada mes · Bolsillo Operativa · asumido')
  })
})

describe('receiptTarget', () => {
  const ruleId = 'rent'
  const occurrenceKey = 'rent:2026-12-01'
  const state = { rules: [], paidOccurrenceKeys: { [occurrenceKey]: true } }
  test('opens the exact paid occurrence before and after a correction', () => {
    for (const undo of [
      { kind: 'unpay_occurrence', occurrenceKey },
      { kind: 'register_and_pay', ruleId, occurrenceKey },
    ] as const) {
      const receipt = { summary: 'Pagado', ruleId, undo }
      expect(receiptTarget(receipt, state, false)).toEqual({ ruleId, occurrenceKey })
      expect(receiptTarget(receipt, state, true)).toEqual({ ruleId, occurrenceKey })
      expect(receiptTarget(receipt, { rules: [], paidOccurrenceKeys: {} }, true)).toBeUndefined()
    }
  })
  test('keeps plan editing until paid outside the chat', () => {
    const receipt = {
      summary: 'Registrado',
      ruleId,
      undo: { kind: 'delete_rule' as const, ruleId },
      markPaid: { ruleId, occurrenceKey },
    }
    expect(receiptTarget(receipt, { rules: [], paidOccurrenceKeys: {} }, false)).toEqual({ ruleId })
    expect(receiptTarget(receipt, state, true)).toEqual({ ruleId, occurrenceKey })
  })
})

describe('receiptTitle', () => {
  test('shows kind and payment effect without fabricating a kind for old receipts', () => {
    const expense = movementCardModel(candidate(), TODAY)
    const income = movementCardModel(
      candidate({ draft: draft({ kind: 'income', amount: 10000 }) }),
      TODAY,
    )
    const registered = {
      summary: 'Registrado',
      undo: { kind: 'delete_rule' as const, ruleId: 'r1' },
    }
    const paid = {
      summary: 'Registrado y pagado',
      undo: { kind: 'register_and_pay' as const, ruleId: 'r1', occurrenceKey: 'r1:2026-12-05' },
    }
    expect(receiptTitle(registered, expense)).toBe('Gasto registrado')
    expect(receiptTitle(registered, { ...expense, kindAssumed: true })).toBe('Gasto registrado')
    expect(receiptTitle(paid, income)).toBe('Ingreso recibido')
    expect(receiptTitle(paid)).toBe('Registrado y pagado')
    expect(receiptTitle(registered)).toBe('Registrado')
  })

  test('falls back to the operation type when an old receipt lacks a snapshot', () => {
    const receipt = {
      summary: 'Pagado',
      undo: { kind: 'unpay_occurrence' as const, occurrenceKey: 'r1:2026-12-05' },
    }
    expect(receiptTitle(receipt)).toBe('Pagado')
    expect(
      receiptTitle({
        ...receipt,
        operation: { label: 'Pago confirmado', amount: 50000, title: 'Luz' },
      }),
    ).toBe('Pago confirmado')
  })
})

describe('movementAlternatives', () => {
  const base = candidate()
  function other(change: Partial<MovementDraft>): DraftCandidate {
    return candidate({ id: 'c2', draft: { ...base.draft, ...change } })
  }

  test('keeps real candidates without modifying the suggested draft', () => {
    const income = other({ kind: 'income' })
    const monthly = other({ frequency: 'monthly', dayOfMonth: 5 })
    const amount = other({ amount: 20000 })
    const choices = movementAlternatives(base, [income, monthly, amount])
    expect(choices.map((item) => item.label)).toEqual([
      '¿Ingreso de $45.000?',
      '¿Cada mes?',
      '¿$20.000?',
    ])
    expect(choices[0]?.candidate).toBe(income)
    expect(base.draft.kind).toBe('expense')
  })

  test('excludes compound changes, duplicate options and ambiguous scales', () => {
    expect(
      movementAlternatives(base, [
        base,
        other({ amount: 45, ambiguousAmount: true }),
        other({ kind: 'income', amount: 20000 }),
        other({ frequency: 'monthly', title: 'Taxi' }),
      ]),
    ).toEqual([])
  })
})
