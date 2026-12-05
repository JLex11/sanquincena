import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { buildRuleOccurrenceEvent, ruleOccurrenceEventFor } from '../ruleOccurrence'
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

describe('ruleOccurrenceEventFor', () => {
  function stateWith(overrides: Partial<MovementRule> = {}) {
    const state = createEmptyFinancialState('2026-12-04')
    state.rules.push(rule(overrides))
    return state
  }

  test('rebuilds a past occurrence that the forward projection skips', () => {
    const state = stateWith({ frequency: 'once', startDateISO: '2026-12-03' })
    const event = ruleOccurrenceEventFor(state, 'rent:2026-12-03')
    expect(event?.key).toBe('rent:2026-12-03')
    expect(event?.scheduledDateISO).toBe('2026-12-03')
    expect(event?.amount).toBe(-1_550_000)
  })

  test('returns null for a malformed key or an unknown rule', () => {
    const state = stateWith()
    expect(ruleOccurrenceEventFor(state, 'rent')).toBeNull()
    expect(ruleOccurrenceEventFor(state, 'other:2026-12-05')).toBeNull()
    expect(ruleOccurrenceEventFor(state, 'rent:not-a-date')).toBeNull()
  })

  test('applies an exception override', () => {
    const state = stateWith()
    state.exceptions['rent:2026-12-05'] = {
      key: 'rent:2026-12-05',
      ruleId: 'rent',
      originalDateISO: '2026-12-05',
      overrideAmount: 1_200_000,
      overrideDateISO: '2026-12-07',
      overrideTitle: 'Arriendo ajustado',
    }
    const event = ruleOccurrenceEventFor(state, 'rent:2026-12-05')
    expect(event?.amount).toBe(-1_200_000)
    expect(event?.scheduledDateISO).toBe('2026-12-07')
    expect(event?.title).toBe('Arriendo ajustado')
    expect(event?.isException).toBe(true)
  })
})
