import { describe, expect, test } from 'bun:test'
import type { DraftCandidate, MarkPaidCandidate, MovementDraft } from '../../../domain/chat/types'
import {
  INLINE_FREQUENCY_OPTIONS,
  applyInlineOverride,
  applyInlineOverrideToCandidate,
  buildContextChips,
  buildNextStepChips,
  inlineOverrideKey,
  quickDateOptions,
  rankCategories,
  safeToSpendWarningForExpense,
} from '../components/chatLayout'

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return {
    kind: 'expense',
    frequency: 'once',
    pocketId: 'operating',
    category: 'Comida',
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

describe('buildContextChips', () => {
  test('orders payment, balance and triage and caps at three', () => {
    const chips = buildContextChips({
      paymentLabel: 'Hoy pagas Servicios',
      pendingReceipts: 2,
      pendingInbox: 5,
    })
    expect(chips.map((chip) => chip.id)).toEqual(['payment', 'balance', 'receipts'])
    expect(chips[0]?.label).toBe('Hoy pagas Servicios')
    expect(chips[1]?.prompt).toBe('¿Cómo voy esta quincena?')
    expect(chips[2]?.label).toBe('2 comprobantes por revisar')
  })

  test('uses singular labels and falls back to the inbox', () => {
    const chips = buildContextChips({ pendingReceipts: 1, pendingInbox: 1 })
    expect(chips.map((chip) => chip.label)).toContain('1 comprobante por revisar')
    expect(chips.map((chip) => chip.label)).toContain('1 mensaje en bandeja')
  })

  test('always offers the balance chip and ignores blank payments', () => {
    const chips = buildContextChips({ paymentLabel: '  ' })
    expect(chips).toEqual([
      { id: 'balance', label: '¿Cómo voy esta quincena?', prompt: '¿Cómo voy esta quincena?' },
    ])
  })
})

describe('buildNextStepChips', () => {
  test('after an expense receipt, offers the safe-to-spend question', () => {
    expect(buildNextStepChips({ turnKind: 'receipt', undoKind: 'delete_rule' })).toEqual([
      {
        id: 'can-spend',
        label: '¿Cuánto puedo gastar ahora?',
        prompt: '¿Cuánto puedo gastar ahora?',
      },
    ])
  })

  test('after paying an occurrence, offers what is pending', () => {
    const chips = buildNextStepChips({ turnKind: 'receipt', undoKind: 'unpay_occurrence' })
    expect(chips.map((chip) => chip.id)).toEqual(['pending'])
  })

  test('after register-and-pay, offers both follow-ups', () => {
    const chips = buildNextStepChips({ turnKind: 'receipt', undoKind: 'register_and_pay' })
    expect(chips.map((chip) => chip.id)).toEqual(['can-spend', 'pending'])
  })

  test('after a movements or breakdown answer, offers the comparison', () => {
    expect(buildNextStepChips({ turnKind: 'answer', queryKind: 'movements' })[0]?.label).toBe(
      'Comparar con mes pasado',
    )
    expect(buildNextStepChips({ turnKind: 'answer', answerKind: 'breakdown' })[0]?.id).toBe('compare')
  })

  test('is empty for other turns and missing info', () => {
    expect(buildNextStepChips(undefined)).toEqual([])
    expect(buildNextStepChips({ turnKind: 'user' })).toEqual([])
    expect(buildNextStepChips({ turnKind: 'receipt', undoKind: 'reverse_transfer' })).toEqual([])
    expect(buildNextStepChips({ turnKind: 'answer', queryKind: 'balance' })).toEqual([])
  })
})

describe('applyInlineOverride', () => {
  test('overrides kind, pocket and category as explicit slots', () => {
    const next = applyInlineOverride(draft(), {
      kind: 'income',
      pocketId: 'savings',
      category: 'Salario',
    })
    expect(next.kind).toBe('income')
    expect(next.pocketId).toBe('savings')
    expect(next.category).toBe('Salario')
    expect(next.provenance.kind).toBe('explicit')
    expect(next.provenance.pocket).toBe('explicit')
    expect(next.provenance.category).toBe('explicit')
  })

  test('monthly derives the day of month from the start date', () => {
    const next = applyInlineOverride(draft({ startDateISO: '2026-12-04' }), {
      frequency: 'monthly',
    })
    expect(next.frequency).toBe('monthly')
    expect(next.dayOfMonth).toBe(4)
  })

  test('once clears the day of month', () => {
    const next = applyInlineOverride(draft({ frequency: 'monthly', dayOfMonth: 15 }), {
      frequency: 'once',
    })
    expect(next.frequency).toBe('once')
    expect(next.dayOfMonth).toBeUndefined()
  })

  test('leaves the draft untouched without an override', () => {
    const base = draft()
    expect(applyInlineOverride(base, undefined)).toBe(base)
  })

  test('does not override mark-paid candidates', () => {
    const paid: MarkPaidCandidate = {
      id: 'p1',
      intent: 'mark_paid',
      draft: draft(),
      label: 'Pagar',
      score: 0.9,
      missing: [],
      ruleId: 'r1',
      ruleTitle: 'Internet',
      occurrenceKey: 'r1:2026-12-04',
      occurrenceDateISO: '2026-12-04',
    }
    expect(applyInlineOverrideToCandidate(paid, { kind: 'income' })).toBe(paid)
  })
})

describe('quickDateOptions and frequencies', () => {
  test('builds Hoy/Ayer/Mañana across month boundaries', () => {
    const options = quickDateOptions('2026-12-01')
    expect(options.map((option) => option.label)).toEqual(['Hoy', 'Ayer', 'Mañana'])
    expect(options.map((option) => option.dateISO)).toEqual([
      '2026-12-01',
      '2026-11-30',
      '2026-12-02',
    ])
  })

  test('offers Una vez, Cada mes and Quincenal', () => {
    expect(INLINE_FREQUENCY_OPTIONS.map((option) => option.value)).toEqual([
      'once',
      'monthly',
      'semimonthly',
    ])
    expect(INLINE_FREQUENCY_OPTIONS.map((option) => option.label)).toEqual([
      'Una vez',
      'Cada mes',
      'Quincenal',
    ])
  })
})

describe('inlineOverrideKey', () => {
  test('is stable for the same candidate and text, and changes with the text', () => {
    const base = inlineOverrideKey(candidate(), 'gaste 45000 en almuerzo')
    expect(inlineOverrideKey(candidate({ id: 'other' }), 'gaste 45000 en almuerzo')).toBe(base)
    expect(inlineOverrideKey(candidate(), '  gaste 45000 en almuerzo  ')).toBe(base)
    expect(inlineOverrideKey(candidate(), 'gaste 50000 en almuerzo')).not.toBe(base)
  })
})

describe('safeToSpendWarningForExpense', () => {
  test('warns when the expense exceeds the available amount', () => {
    expect(
      safeToSpendWarningForExpense({ kind: 'expense', amount: 100000, available: 60000 }),
    ).toBe('Supera tu disponible seguro ($60.000)')
  })

  test('warns with the remainder when the expense lands tight', () => {
    expect(
      safeToSpendWarningForExpense({ kind: 'expense', amount: 20000, available: 60000 }),
    ).toBe('Deja tu disponible en $40.000')
  })

  test('stays silent when the expense fits comfortably', () => {
    expect(
      safeToSpendWarningForExpense({ kind: 'expense', amount: 5000, available: 600000 }),
    ).toBeUndefined()
  })

  test('ignores income, missing amounts and mark-paid candidates', () => {
    expect(
      safeToSpendWarningForExpense({ kind: 'income', amount: 100000, available: 0 }),
    ).toBeUndefined()
    expect(safeToSpendWarningForExpense({ kind: 'expense', available: 0 })).toBeUndefined()
    expect(
      safeToSpendWarningForExpense({ kind: 'expense', amount: 0, available: 0 }),
    ).toBeUndefined()
    expect(
      safeToSpendWarningForExpense({
        intent: 'mark_paid',
        kind: 'expense',
        amount: 100000,
        available: 0,
      }),
    ).toBeUndefined()
  })
})

describe('rankCategories', () => {
  test('ranks the most used categories for the kind, capped', () => {
    const entries = [
      { category: 'Comida', kind: 'expense' as const },
      { category: 'Comida', kind: 'expense' as const },
      { category: 'Transporte', kind: 'expense' as const },
      { category: 'Salario', kind: 'income' as const },
      { category: '   ', kind: 'expense' as const },
    ]
    expect(rankCategories(entries, 'expense', 6)).toEqual(['Comida', 'Transporte'])
    expect(rankCategories(entries, 'expense', 1)).toEqual(['Comida'])
    expect(rankCategories(entries, 'income')).toEqual(['Salario'])
  })
})
