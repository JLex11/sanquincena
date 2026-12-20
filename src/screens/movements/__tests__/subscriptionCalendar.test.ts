import { expect, test } from 'bun:test'
import { subscriptionImpact, subscriptionPatterns } from '../../../domain/recurrence/subscriptions'
import type { RecurrencePattern } from '../../../domain/recurrence/types'
import type { MovementRule, TimelineEvent } from '../../../domain/types'
import { subscriptionCalendar } from '../subscriptionCalendar'

const today = '2024-02-19'
const suggestion: RecurrencePattern = {
  key: 'revista',
  title: 'Revista',
  category: 'Ocio',
  pocketId: 'operating',
  kind: 'expense',
  amount: 30000,
  amountMin: 30000,
  amountMax: 30000,
  cadence: 'monthly',
  confidence: 1,
  occurrences: ['2023-10-31', '2023-11-30', '2023-12-31', '2024-01-31'].map((dateISO) => ({
    dateISO,
    title: 'Revista',
    amount: 30000,
    category: 'Ocio',
  })),
  evidence: {
    firstDateISO: '2023-10-31',
    lastDateISO: '2024-01-31',
    count: 4,
    medianGapDays: 31,
    regularity: 1,
    amountStability: 1,
    coverage: 1,
  },
  nextExpectedISO: '2024-02-29',
}
const rule: MovementRule = {
  id: 'r',
  title: 'Revista digital',
  active: true,
  kind: 'expense',
  amount: 45000,
  frequency: 'monthly',
  category: 'Ocio',
  startDateISO: '2023-05-31',
  dayOfMonth: 31,
  pocketId: 'operating',
}
function event(scheduledDateISO: string, changes: Partial<TimelineEvent> = {}): TimelineEvent {
  return {
    id: scheduledDateISO,
    key: scheduledDateISO,
    dateISO: scheduledDateISO,
    scheduledDateISO,
    originalDateISO: scheduledDateISO,
    source: 'rule',
    kind: 'expense',
    ruleId: 'r',
    category: 'Ocio',
    pocketId: 'operating',
    amount: -45000,
    title: 'Revista digital',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 100,
    ...changes,
  }
}

test('solo incluye sugerencias visibles y una fila por regla con sus términos actuales', () => {
  const matched = { ...suggestion, coveredByRuleId: 'r' }
  const hidden = { ...suggestion, key: 'hidden' }
  const weekly = { ...suggestion, key: 'weekly', cadence: 'weekly' as const }
  const income = { ...suggestion, key: 'income', kind: 'income' as const }
  const result = subscriptionPatterns(
    [matched, { ...matched, key: 'duplicate' }, hidden, weekly, income],
    [weekly, income],
    [{ ...rule, frequency: 'semiannual' }],
    today,
  )
  expect(result).toHaveLength(1)
  expect(result[0]).toMatchObject({
    coveredByRuleId: 'r',
    title: rule.title,
    amount: 45000,
    cadence: 'semiannual',
  })
  expect(subscriptionImpact(result[0]!)).toBe(90000)
})

test('incluye suscripciones explícitas sin historial y excluye reglas ajenas, inactivas o vencidas', () => {
  const marked: MovementRule = { ...rule, subscription: true }
  const rules = [
    { ...rule, id: 'other' },
    { ...marked, id: 'inactive', active: false },
    { ...marked, id: 'past', endDateISO: '2024-02-18' },
    { ...marked, endDateISO: today },
  ]
  const result = subscriptionPatterns([], [], rules, today)
  expect(result.map((r) => r.coveredByRuleId)).toEqual(['r'])
  expect(subscriptionImpact(result[0]!)).toBe(540000)
})

test('la primera fecha estimada respeta febrero bisiesto y recupera el día 31', () => {
  const months = subscriptionCalendar(subscriptionPatterns([suggestion], [suggestion]), today, [])
  expect(months).toHaveLength(12)
  expect(months[11]?.month).toBe('2025-01')
  expect(months.slice(0, 4).map((month) => month.charges[0]?.dateISO)).toEqual([
    '2024-02-29',
    '2024-03-31',
    '2024-04-30',
    '2024-05-31',
  ])
  expect(months.reduce((sum, month) => sum + month.total, 0)).toBe(360000)
})

test('agrupa cobros del mismo día y usa el importe semestral completo solo cuando corresponde', () => {
  const patterns = [
    suggestion,
    {
      ...suggestion,
      title: 'Club',
      key: 'club',
      occurrences: [],
      cadence: 'semiannual' as const,
      amount: 90001,
      nextExpectedISO: '2024-03-31',
    },
  ]
  const months = subscriptionCalendar(subscriptionPatterns(patterns, patterns), today, [])
  expect(months[1]?.charges.map((c) => c.pattern.title)).toEqual(['Club', 'Revista'])
  expect(months.filter((m) => m.total === 120001).map((m) => m.month)).toEqual([
    '2024-03',
    '2024-09',
  ])
})

test('los cobros programados usan fechas y saldos pendientes de la proyección, sin duplicar las estimaciones', () => {
  const subscriptions = subscriptionPatterns(
    [{ ...suggestion, coveredByRuleId: 'r' }],
    [],
    [rule],
    today,
  )
  const months = subscriptionCalendar(subscriptions, today, [
    event('2024-02-23', { isException: true, amount: -50000 }),
    event(today, { remainingAmount: -12345 }),
    event('2024-02-17', { dateISO: today }),
    event('2024-02-20', { skipped: true }),
    event('2024-02-21', { paid: true }),
    event('2024-02-22', { ruleId: 'other' }),
    event('2025-02-01'),
  ])
  expect(months[0]?.charges.map((c) => c.dateISO)).toEqual([today, '2024-02-23'])
  expect(months[0]?.total).toBe(62345)
  expect(months.slice(1).every((month) => month.total === 0)).toBe(true)
})
