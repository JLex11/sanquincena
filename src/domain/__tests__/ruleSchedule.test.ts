import { describe, expect, test } from 'bun:test'
import { isRuleOccurrence, nextRuleOccurrence, ruleOccurrenceDatesBetween } from '../ruleSchedule'
import type { MovementRule } from '../types'

function rule(overrides: Partial<MovementRule> & Pick<MovementRule, 'frequency'>): MovementRule {
  return {
    id: 'r1',
    title: 'Prueba',
    kind: 'expense',
    amount: 100,
    startDateISO: '2026-01-05',
    pocketId: 'operating',
    category: 'General',
    active: true,
    ...overrides,
  }
}

describe('ruleSchedule', () => {
  test('weekly occurrences are anchored to the start date', () => {
    const weekly = rule({ frequency: 'weekly' })
    expect(ruleOccurrenceDatesBetween(weekly, '2026-01-01', '2026-02-02')).toEqual([
      '2026-01-05',
      '2026-01-12',
      '2026-01-19',
      '2026-01-26',
      '2026-02-02',
    ])
    expect(isRuleOccurrence(weekly, '2026-01-19')).toBe(true)
    expect(isRuleOccurrence(weekly, '2026-01-20')).toBe(false)
  })

  test('biweekly occurrences advance every 14 days', () => {
    const biweekly = rule({ frequency: 'biweekly' })
    expect(ruleOccurrenceDatesBetween(biweekly, '2026-01-01', '2026-03-01')).toEqual([
      '2026-01-05',
      '2026-01-19',
      '2026-02-02',
      '2026-02-16',
    ])
  })

  test('monthly and buffer rules clamp the payment day at month end', () => {
    const monthly = rule({ frequency: 'monthly', dayOfMonth: 31, startDateISO: '2026-01-31' })
    expect(ruleOccurrenceDatesBetween(monthly, '2026-01-01', '2026-04-30')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ])
    expect(isRuleOccurrence(monthly, '2026-02-28')).toBe(true)
    expect(isRuleOccurrence(monthly, '2026-02-27')).toBe(false)
  })

  test('semiannual rules only emit in their configured months', () => {
    const semiannual = rule({
      frequency: 'semiannual',
      startDateISO: '2026-06-15',
      dayOfMonth: 15,
      semiannualMonths: [6, 12],
    })
    expect(ruleOccurrenceDatesBetween(semiannual, '2026-01-01', '2026-12-31')).toEqual([
      '2026-06-15',
      '2026-12-15',
    ])
  })

  test('nextRuleOccurrence skips dates before the requested day', () => {
    const weekly = rule({ frequency: 'weekly' })
    expect(nextRuleOccurrence(weekly, '2026-01-20')).toBe('2026-01-26')
    const monthly = rule({ frequency: 'monthly', dayOfMonth: 5 })
    expect(nextRuleOccurrence(monthly, '2026-01-06')).toBe('2026-02-05')
  })

  test('end date stops future occurrences', () => {
    const weekly = rule({ frequency: 'weekly', endDateISO: '2026-01-19' })
    expect(ruleOccurrenceDatesBetween(weekly, '2026-01-01', '2026-02-28')).toEqual([
      '2026-01-05',
      '2026-01-12',
      '2026-01-19',
    ])
    expect(nextRuleOccurrence(weekly, '2026-01-20')).toBeUndefined()
  })

  test('startDateISO only bounds the first date and never duplicates dayOfMonth', () => {
    const monthly = rule({
      frequency: 'monthly',
      startDateISO: '2026-12-05',
      dayOfMonth: 10,
    })
    expect(ruleOccurrenceDatesBetween(monthly, '2026-12-01', '2027-02-28')).toEqual([
      '2026-12-10',
      '2027-01-10',
      '2027-02-10',
    ])
    expect(isRuleOccurrence(monthly, '2027-01-05')).toBe(false)
    expect(isRuleOccurrence(monthly, '2027-01-10')).toBe(true)
  })

  test('semimonthly rules pay twice a month on their configured days', () => {
    const salary = rule({
      frequency: 'semimonthly',
      kind: 'income',
      startDateISO: '2026-01-01',
      semimonthlyDays: [15, 30],
    })
    expect(ruleOccurrenceDatesBetween(salary, '2026-01-01', '2026-03-31')).toEqual([
      '2026-01-15',
      '2026-01-30',
      '2026-02-15',
      '2026-02-28',
      '2026-03-15',
      '2026-03-30',
    ])
    expect(isRuleOccurrence(salary, '2026-02-15')).toBe(true)
    expect(isRuleOccurrence(salary, '2026-02-28')).toBe(true)
    expect(isRuleOccurrence(salary, '2026-02-14')).toBe(false)
  })

  test('semimonthly defaults to the 15th and 30th and respects the start date', () => {
    const salary = rule({ frequency: 'semimonthly', startDateISO: '2026-01-20' })
    expect(ruleOccurrenceDatesBetween(salary, '2026-01-01', '2026-02-28')).toEqual([
      '2026-01-30',
      '2026-02-15',
      '2026-02-28',
    ])
  })

  test('semimonthly nextRuleOccurrence crosses the month correctly', () => {
    const salary = rule({ frequency: 'semimonthly', startDateISO: '2026-01-01' })
    expect(nextRuleOccurrence(salary, '2026-01-16')).toBe('2026-01-30')
    expect(nextRuleOccurrence(salary, '2026-01-31')).toBe('2026-02-15')
    expect(nextRuleOccurrence(salary, '2026-02-29')).toBe('2026-03-15')
  })

  test('semimonthly deduplicates days that clamp to the same date', () => {
    const salary = rule({
      frequency: 'semimonthly',
      startDateISO: '2026-01-01',
      semimonthlyDays: [30, 31],
    })
    expect(ruleOccurrenceDatesBetween(salary, '2026-02-01', '2026-02-28')).toEqual(['2026-02-28'])
  })
})
