import { describe, expect, test } from 'bun:test'
import { buildRuleOccurrenceEvent } from '../ruleOccurrence'
import type { MovementRule } from '../types'

function rule(overrides: Partial<MovementRule> = {}): MovementRule {
  return {
    id: 'rent',
    title: 'Arriendo',
    kind: 'expense',
    amount: 1_550_000,
    frequency: 'monthly',
    startDateISO: '2026-12-01',
    dayOfMonth: 5,
    pocketId: 'operating',
    category: 'Vivienda',
    active: true,
    ...overrides,
  }
}

describe('buildRuleOccurrenceEvent', () => {
  test('builds an expense event for a valid monthly occurrence', () => {
    const event = buildRuleOccurrenceEvent(rule(), '2026-12-05')
    expect(event?.key).toBe('rent:2026-12-05')
    expect(event?.amount).toBe(-1_550_000)
    expect(event?.source).toBe('rule')
    expect(event?.scheduledDateISO).toBe('2026-12-05')
  })

  test('supports past one-time occurrences', () => {
    const event = buildRuleOccurrenceEvent(
      rule({ id: 'lunch', frequency: 'once', startDateISO: '2026-12-03' }),
      '2026-12-03',
    )
    expect(event?.key).toBe('lunch:2026-12-03')
    expect(event?.amount).toBe(-1_550_000)
  })

  test('signs income events positively', () => {
    const event = buildRuleOccurrenceEvent(
      rule({ id: 'salary', kind: 'income', frequency: 'once', startDateISO: '2026-12-04' }),
      '2026-12-04',
    )
    expect(event?.amount).toBe(1_550_000)
  })

  test('returns null for a date that is not an occurrence', () => {
    expect(buildRuleOccurrenceEvent(rule(), '2026-12-06')).toBeNull()
    expect(buildRuleOccurrenceEvent(rule({ frequency: 'once' }), '2026-12-06')).toBeNull()
  })

  test('respects the rule end date', () => {
    expect(buildRuleOccurrenceEvent(rule({ endDateISO: '2026-12-04' }), '2026-12-05')).toBeNull()
  })
})
