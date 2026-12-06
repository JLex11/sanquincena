import { describe, expect, test } from 'bun:test'
import type { MovementRule } from '../../types'
import { draftFromPattern, hasActiveRecurringRuleMatch, matchRecurrencePatterns } from '../suggest'
import type { RecurrenceEvidence, RecurrencePattern } from '../types'

function evidence(overrides: Partial<RecurrenceEvidence> = {}): RecurrenceEvidence {
  return {
    count: 3,
    firstDateISO: '2026-01-05',
    lastDateISO: '2026-03-05',
    medianGapDays: 29.5,
    amountStability: 1,
    regularity: 1,
    coverage: 1,
    ...overrides,
  }
}

function pattern(overrides: Partial<RecurrencePattern> = {}): RecurrencePattern {
  return {
    key: 'expense|operating|netflix|ocio|monthly',
    title: 'Netflix',
    kind: 'expense',
    category: 'Ocio',
    pocketId: 'operating',
    cadence: 'monthly',
    amount: 45_000,
    amountMin: 45_000,
    amountMax: 45_000,
    occurrences: [
      {
        dateISO: '2026-01-05',
        amount: 45_000,
        title: 'Netflix',
        category: 'Ocio',
        pocketId: 'operating',
      },
      {
        dateISO: '2026-02-05',
        amount: 45_000,
        title: 'Netflix',
        category: 'Ocio',
        pocketId: 'operating',
      },
      {
        dateISO: '2026-03-05',
        amount: 45_000,
        title: 'Netflix',
        category: 'Ocio',
        pocketId: 'operating',
      },
    ],
    confidence: 0.9,
    nextExpectedISO: '2026-04-05',
    evidence: evidence(),
    ...overrides,
  }
}

describe('matchRecurrencePatterns', () => {
  test('ranks an exact title, kind, category and amount first', () => {
    const rent = pattern({
      key: 'expense|operating|arriendo|vivienda|monthly',
      title: 'Arriendo',
      category: 'Vivienda',
      amount: 1_200_000,
      amountMin: 1_200_000,
      amountMax: 1_200_000,
    })
    const apartment = pattern({
      key: 'expense|operating|arriendo apartamento|vivienda|monthly',
      title: 'Arriendo apartamento',
      category: 'Vivienda',
      amount: 1_450_000,
      amountMin: 1_450_000,
      amountMax: 1_450_000,
    })

    const matches = matchRecurrencePatterns(
      {
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_200_000,
        category: 'Vivienda',
        pocketId: 'operating',
      },
      [apartment, rent],
    )

    expect(matches).toHaveLength(2)
    expect(matches[0]!.pattern.title).toBe('Arriendo')
    expect(matches[0]!.score).toBe(1)
    expect(matches[0]!.titleScore).toBe(1)
    expect(matches[0]!.amountScore).toBe(1)
  })

  test('matches a containment title such as "netflix premium"', () => {
    const matches = matchRecurrencePatterns({ title: 'netflix premium', kind: 'expense' }, [
      pattern(),
    ])

    expect(matches).toHaveLength(1)
    expect(matches[0]!.titleScore).toBe(1)
  })

  test('does not match a different kind', () => {
    expect(matchRecurrencePatterns({ title: 'Netflix', kind: 'income' }, [pattern()])).toEqual([])
  })

  test('does not match an unrelated title', () => {
    expect(matchRecurrencePatterns({ title: 'Mercado', kind: 'expense' }, [pattern()])).toEqual([])
  })

  test('returns nothing for an empty query', () => {
    expect(matchRecurrencePatterns({ kind: 'expense' }, [pattern()])).toEqual([])
    expect(matchRecurrencePatterns({ title: '   ', kind: 'expense' }, [pattern()])).toEqual([])
  })

  test('scores a close amount higher than a far amount', () => {
    const close = matchRecurrencePatterns({ title: 'Netflix', kind: 'expense', amount: 45_000 }, [
      pattern(),
    ])[0]!
    const far = matchRecurrencePatterns({ title: 'Netflix', kind: 'expense', amount: 120_000 }, [
      pattern(),
    ])[0]!

    expect(close.amountScore).toBe(1)
    expect(far.amountScore).toBeLessThan(close.amountScore)
    expect(far.score).toBeLessThan(close.score)
  })

  test('uses category and pocket as a tie-breaker', () => {
    const operating = pattern({
      key: 'a',
      title: 'Plan',
      category: 'Servicios',
      pocketId: 'operating',
    })
    const remunerated = pattern({
      key: 'b',
      title: 'Plan',
      category: 'Servicios',
      pocketId: 'remunerated',
    })

    const preferred = matchRecurrencePatterns(
      {
        title: 'Plan',
        kind: 'expense',
        category: 'Servicios',
        pocketId: 'remunerated',
      },
      [operating, remunerated],
    )

    expect(preferred[0]!.pattern.pocketId).toBe('remunerated')
    expect(preferred[0]!.score).toBeGreaterThan(preferred[1]!.score)
  })

  test('can match by category alone when the title is empty', () => {
    const matches = matchRecurrencePatterns({ kind: 'expense', category: 'Ocio', amount: 45_000 }, [
      pattern(),
    ])

    expect(matches).toHaveLength(1)
    expect(matches[0]!.titleScore).toBe(0)
  })

  test('honors the limit and sorts deterministically', () => {
    const patterns = [
      pattern({
        key: 'a',
        title: 'Plan A',
        amount: 100_000,
        amountMin: 100_000,
        amountMax: 100_000,
      }),
      pattern({
        key: 'b',
        title: 'Plan B',
        amount: 100_000,
        amountMin: 100_000,
        amountMax: 100_000,
      }),
      pattern({
        key: 'c',
        title: 'Plan C',
        amount: 100_000,
        amountMin: 100_000,
        amountMax: 100_000,
      }),
    ]

    const matches = matchRecurrencePatterns({ title: 'Plan', kind: 'expense' }, patterns, 2)

    expect(matches).toHaveLength(2)
    expect(matches.map((match) => match.pattern.key)).toEqual(['a', 'b'])
  })

  test('is total for an invalid limit', () => {
    expect(
      matchRecurrencePatterns({ title: 'Netflix', kind: 'expense' }, [pattern()], Number.NaN),
    ).toEqual([])
  })
})

describe('draftFromPattern', () => {
  test('builds a monthly draft with history provenance and day of month', () => {
    const draft = draftFromPattern(pattern(), '2026-03-10')

    expect(draft).toEqual({
      kind: 'expense',
      title: 'Netflix',
      amount: 45_000,
      frequency: 'monthly',
      startDateISO: '2026-04-05',
      dayOfMonth: 5,
      category: 'Ocio',
      pocketId: 'operating',
      provenance: {
        kind: 'history',
        title: 'history',
        amount: 'history',
        frequency: 'history',
        startDate: 'history',
        category: 'history',
        pocket: 'history',
      },
      ambiguousAmount: false,
    })
  })

  test('builds a weekly draft without day of month', () => {
    const draft = draftFromPattern(
      pattern({ cadence: 'weekly', nextExpectedISO: '2026-03-09' }),
      '2026-03-10',
    )

    expect(draft.frequency).toBe('weekly')
    expect(draft.startDateISO).toBe('2026-03-09')
    expect(draft.dayOfMonth).toBeUndefined()
  })

  test('builds a semiannual draft with day of month', () => {
    const draft = draftFromPattern(
      pattern({ cadence: 'semiannual', nextExpectedISO: '2026-07-15' }),
      '2026-03-10',
    )

    expect(draft.frequency).toBe('semiannual')
    expect(draft.dayOfMonth).toBe(15)
  })

  test('is total for a non-finite amount', () => {
    const draft = draftFromPattern(pattern({ amount: Number.NaN }), '2026-03-10')

    expect(draft.amount).toBe(0)
  })
})

describe('hasActiveRecurringRuleMatch', () => {
  const baseRule: MovementRule = {
    id: 'r-internet',
    title: 'Internet',
    kind: 'expense',
    amount: 90_000,
    frequency: 'monthly',
    startDateISO: '2026-12-05',
    dayOfMonth: 10,
    pocketId: 'operating',
    category: 'Servicios',
    active: true,
  }

  test('matches active recurring rules with the same kind and overlapping title', () => {
    expect(hasActiveRecurringRuleMatch([baseRule], { title: 'internet', kind: 'expense' })).toBe(
      true,
    )
    expect(
      hasActiveRecurringRuleMatch([{ ...baseRule, frequency: 'monthly_buffer' }], {
        title: 'Internet hogar',
        kind: 'expense',
      }),
    ).toBe(true)
  })

  test('ignores once, inactive, opposite-kind, or unrelated rules', () => {
    expect(
      hasActiveRecurringRuleMatch([{ ...baseRule, frequency: 'once' }], {
        title: 'Internet',
        kind: 'expense',
      }),
    ).toBe(false)
    expect(
      hasActiveRecurringRuleMatch([{ ...baseRule, active: false }], {
        title: 'Internet',
        kind: 'expense',
      }),
    ).toBe(false)
    expect(hasActiveRecurringRuleMatch([baseRule], { title: 'Internet', kind: 'income' })).toBe(
      false,
    )
    expect(hasActiveRecurringRuleMatch([baseRule], { title: 'Mercado', kind: 'expense' })).toBe(
      false,
    )
  })
})
