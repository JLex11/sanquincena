import { describe, expect, test } from 'bun:test'
import { buildDraftLabel, toRuleInput, validateDraft } from '../draft'
import type { MovementDraft } from '../types'

const base: MovementDraft = {
  kind: 'expense',
  frequency: 'once',
  pocketId: 'operating',
  provenance: {},
  ambiguousAmount: false,
}

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return { ...base, ...overrides }
}

describe('validateDraft', () => {
  test('flags a missing or zero amount', () => {
    expect(validateDraft(draft())).toEqual(['amount', 'startDate'])
    expect(validateDraft(draft({ amount: 0, startDateISO: '2026-12-04' }))).toEqual(['amount'])
    expect(validateDraft(draft({ amount: -10, startDateISO: '2026-12-04' }))).toEqual(['amount'])
    expect(validateDraft(draft({ amount: Number.NaN, startDateISO: '2026-12-04' }))).toEqual([
      'amount',
    ])
  })

  test('rejects invalid ISO dates including impossible days', () => {
    expect(validateDraft(draft({ amount: 1000, startDateISO: '2026-02-31' }))).toEqual([
      'startDate',
    ])
    expect(validateDraft(draft({ amount: 1000, startDateISO: '04/12/2026' }))).toEqual([
      'startDate',
    ])
  })

  test('requires a valid day of month only for recurring drafts', () => {
    expect(
      validateDraft(draft({ amount: 1000, startDateISO: '2026-12-04', frequency: 'monthly' })),
    ).toEqual(['frequency'])
    expect(
      validateDraft(
        draft({
          amount: 1000,
          startDateISO: '2026-12-04',
          frequency: 'monthly',
          dayOfMonth: 15,
        }),
      ),
    ).toEqual([])
  })

  test('does not require a day of month for semimonthly drafts', () => {
    // Semimonthly uses two payment days (default 15/30), so a single
    // dayOfMonth is neither required nor used.
    expect(
      validateDraft(draft({ amount: 1000, startDateISO: '2026-12-04', frequency: 'semimonthly' })),
    ).toEqual([])
    expect(
      validateDraft(
        draft({
          amount: 1000,
          startDateISO: '2026-12-04',
          frequency: 'semimonthly',
          semimonthlyDays: [15, 30],
        }),
      ),
    ).toEqual([])
  })

  test('a complete draft has no missing slots', () => {
    expect(validateDraft(draft({ amount: 45000, startDateISO: '2026-12-04' }))).toEqual([])
  })
})

describe('toRuleInput', () => {
  test('defaults the start date to today and rounds COP amounts', () => {
    const rule = toRuleInput(draft({ amount: 45000.6, title: '  Almuerzo  ' }), '2026-12-04')
    expect(rule).toMatchObject({
      title: 'Almuerzo',
      kind: 'expense',
      amount: 45001,
      frequency: 'once',
      startDateISO: '2026-12-04',
      pocketId: 'operating',
      category: '',
    })
    expect(rule.dayOfMonth).toBeUndefined()
    expect(rule.semiannualMonths).toBeUndefined()
  })

  test('derives the day of month from the start date for monthly rules', () => {
    const rule = toRuleInput(
      draft({ amount: 120000, frequency: 'monthly', startDateISO: '2026-12-04' }),
      '2026-12-04',
    )
    expect(rule.dayOfMonth).toBe(4)
  })

  test('keeps an explicit day of month clamped to 1..31', () => {
    const rule = toRuleInput(
      draft({ amount: 120000, frequency: 'monthly', startDateISO: '2026-12-04', dayOfMonth: 42 }),
      '2026-12-04',
    )
    expect(rule.dayOfMonth).toBe(31)
  })

  test('creates semiannual months six months apart', () => {
    const rule = toRuleInput(
      draft({ amount: 120000, frequency: 'semiannual', startDateISO: '2026-11-04' }),
      '2026-12-04',
    )
    expect(rule.semiannualMonths).toEqual([11, 5])
  })

  test('emits semimonthly days, and no day of month, for semimonthly rules', () => {
    const rule = toRuleInput(
      draft({ amount: 120000, frequency: 'semimonthly', startDateISO: '2026-12-04' }),
      '2026-12-04',
    )
    expect(rule.semimonthlyDays).toEqual([15, 30])
    expect(rule.dayOfMonth).toBeUndefined()
  })

  test('normalizes explicit semimonthly days', () => {
    const rule = toRuleInput(
      draft({
        amount: 120000,
        frequency: 'semimonthly',
        startDateISO: '2026-12-04',
        semimonthlyDays: [30, 15],
      }),
      '2026-12-04',
    )
    expect(rule.semimonthlyDays).toEqual([15, 30])
  })

  test('falls back to Gasto/Ingreso when no title is present', () => {
    expect(toRuleInput(draft({ amount: 1 }), '2026-12-04').title).toBe('Gasto')
    expect(toRuleInput(draft({ kind: 'income', amount: 1 }), '2026-12-04').title).toBe('Ingreso')
  })
})

describe('buildDraftLabel', () => {
  test('uses hoy for today and the short date otherwise', () => {
    expect(
      buildDraftLabel(
        draft({ amount: 45000, title: 'Almuerzo', startDateISO: '2026-12-04' }),
        '2026-12-04',
      ),
    ).toBe('Gasto $45.000 · Almuerzo · hoy')
    expect(
      buildDraftLabel(
        draft({ amount: 45000, title: 'Almuerzo', startDateISO: '2026-12-15' }),
        '2026-12-04',
      ),
    ).toBe('Gasto $45.000 · Almuerzo · 15 Dic')
    expect(
      buildDraftLabel(
        draft({ amount: 45000, title: 'Regalos', startDateISO: '2027-11-30' }),
        '2026-12-04',
      ),
    ).toBe('Gasto $45.000 · Regalos · 30 Nov 2027')
  })

  test('shows missing amount and date explicitly', () => {
    expect(buildDraftLabel(draft({ title: 'Arriendo' }), '2026-12-04')).toBe(
      'Gasto sin monto · Arriendo · sin fecha',
    )
  })

  test('omits the fallback title when there is no name or category', () => {
    expect(
      buildDraftLabel(draft({ amount: 45000, startDateISO: '2026-12-04' }), '2026-12-04'),
    ).toBe('Gasto $45.000 · hoy')
    expect(
      buildDraftLabel(
        draft({ kind: 'income', amount: 45000, startDateISO: '2026-12-04' }),
        '2026-12-04',
      ),
    ).toBe('Ingreso $45.000 · hoy')
  })

  test('adds the frequency label for recurring drafts', () => {
    expect(
      buildDraftLabel(
        draft({
          amount: 120000,
          title: 'Internet',
          frequency: 'monthly',
          startDateISO: '2026-12-04',
        }),
        '2026-12-04',
      ),
    ).toBe('Gasto $120.000 · Internet · hoy · mensual')
  })

  test('labels semimonthly as quincenal and biweekly as every 14 days', () => {
    expect(
      buildDraftLabel(
        draft({
          amount: 120000,
          title: 'Internet',
          frequency: 'semimonthly',
          startDateISO: '2026-12-04',
        }),
        '2026-12-04',
      ),
    ).toBe('Gasto $120.000 · Internet · hoy · quincenal')
    expect(
      buildDraftLabel(
        draft({
          amount: 120000,
          title: 'Internet',
          frequency: 'biweekly',
          startDateISO: '2026-12-04',
        }),
        '2026-12-04',
      ),
    ).toBe('Gasto $120.000 · Internet · hoy · cada 14 días')
  })
})
