import { describe, expect, test } from 'bun:test'
import { describeRuleSchedule, FREQUENCY_LABELS } from '../frequency'
import { isRuleOccurrence, nextRuleOccurrence, ruleOccurrenceDatesBetween } from '../ruleSchedule'
import type { MovementRule } from '../types'

function rule(overrides: Partial<MovementRule> & Pick<MovementRule, 'frequency'>): MovementRule {
  return {
    id: 'rule-annual',
    title: 'SOAT',
    kind: 'expense',
    amount: 800_000,
    startDateISO: '2026-03-15',
    dayOfMonth: 15,
    pocketId: 'operating',
    category: 'Moto',
    active: true,
    vehicleId: 'veh-1',
    vehicleExpenseKind: 'soat',
    ...overrides,
  }
}

describe('annual vehicle rules', () => {
  test('occur only on the anniversary of the start date', () => {
    const annual = rule({ frequency: 'annual' })
    expect(isRuleOccurrence(annual, '2026-03-15')).toBe(true)
    expect(isRuleOccurrence(annual, '2027-03-15')).toBe(true)
    expect(isRuleOccurrence(annual, '2027-04-15')).toBe(false)
    expect(isRuleOccurrence(annual, '2026-03-16')).toBe(false)
  })

  test('list every yearly occurrence inside a range', () => {
    const annual = rule({ frequency: 'annual' })
    expect(ruleOccurrenceDatesBetween(annual, '2026-01-01', '2028-12-31')).toEqual([
      '2026-03-15',
      '2027-03-15',
      '2028-03-15',
    ])
  })

  test('next occurrence is on or after the searched date', () => {
    const annual = rule({ frequency: 'annual' })
    expect(nextRuleOccurrence(annual, '2026-06-01')).toBe('2027-03-15')
    expect(nextRuleOccurrence(annual, '2026-03-15')).toBe('2026-03-15')
  })

  test('clamps February 29 to February 28 on non-leap years and restores it later', () => {
    const leap = rule({ frequency: 'annual', startDateISO: '2024-02-29', dayOfMonth: 29 })
    const dates = ruleOccurrenceDatesBetween(leap, '2024-01-01', '2028-12-31')
    expect(dates).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29'])
    expect(dates).toContain('2025-02-28')
    expect(dates).toContain('2028-02-29')
  })

  test('describes the annual frequency in words', () => {
    const annual = rule({ frequency: 'annual' })
    expect(FREQUENCY_LABELS.annual).toBe('Anual')
    expect(describeRuleSchedule(annual)).toContain('Anual')
  })

  test('has no next occurrence once the end date has passed', () => {
    const ended = rule({ frequency: 'annual', endDateISO: '2026-12-31' })
    expect(nextRuleOccurrence(ended, '2026-06-01')).toBeUndefined()
    expect(ruleOccurrenceDatesBetween(ended, '2026-01-01', '2028-12-31')).toEqual(['2026-03-15'])
  })
})
