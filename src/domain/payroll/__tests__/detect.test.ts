import { describe, expect, test } from 'bun:test'
import { formatCOP } from '../../format'
import type { MovementRule } from '../../types'
import {
  describeSalarySource,
  detectSalarySources,
  monthlyEquivalent,
  salaryFromRuleIds,
  selectDetectedSalary,
  sumSalarySources,
} from '../detect'

function rule(overrides: Partial<MovementRule>): MovementRule {
  return {
    id: 'rule-1',
    title: 'Salario',
    kind: 'income',
    amount: 1_500_000,
    frequency: 'semimonthly',
    startDateISO: '2026-01-15',
    pocketId: 'operating',
    category: 'Ingresos',
    active: true,
    ...overrides,
  }
}

describe('monthlyEquivalent', () => {
  test('normalizes recurring frequencies to a month', () => {
    expect(monthlyEquivalent({ frequency: 'semimonthly', amount: 1_500_000 })).toBe(3_000_000)
    expect(monthlyEquivalent({ frequency: 'monthly', amount: 3_000_000 })).toBe(3_000_000)
    expect(monthlyEquivalent({ frequency: 'biweekly', amount: 1_500_000 })).toBe(3_250_000)
    expect(monthlyEquivalent({ frequency: 'weekly', amount: 750_000 })).toBe(3_250_000)
    expect(monthlyEquivalent({ frequency: 'semiannual', amount: 6_000_000 })).toBe(1_000_000)
    expect(monthlyEquivalent({ frequency: 'once', amount: 2_000_000 })).toBe(2_000_000)
  })
})

describe('detectSalarySources', () => {
  test('detects and sums two semi-monthly salary rules', () => {
    const rules = [
      rule({ id: 'q1', title: 'Salario quincena 1', amount: 1_500_000 }),
      rule({ id: 'q2', title: 'Salario quincena 2', amount: 1_500_000 }),
    ]
    const sources = detectSalarySources(rules)
    expect(sources.map((source) => source.ruleId)).toEqual(['q1', 'q2'])
    expect(sumSalarySources(selectDetectedSalary(sources))).toBe(6_000_000)
  })

  test('excludes rent, one-off income and payroll rules', () => {
    const rules = [
      rule({ id: 'salary', title: 'Salario', amount: 2_000_000 }),
      rule({ id: 'rent', title: 'Arriendo recibido', frequency: 'monthly', amount: 900_000 }),
      rule({ id: 'sale', title: 'Venta de una bici', frequency: 'once', amount: 500_000 }),
      rule({
        id: 'prima',
        title: 'Prima de servicios · dic 2026',
        frequency: 'once',
        amount: 1_000_000,
        category: 'Prestaciones',
      }),
    ]
    const sources = detectSalarySources(rules)
    expect(sources.map((source) => source.ruleId)).toEqual(['salary'])
    expect(sumSalarySources(selectDetectedSalary(sources))).toBe(4_000_000)
  })

  test('ignores expenses and zero amounts', () => {
    const rules = [
      rule({ id: 'expense', title: 'Salario', kind: 'expense' }),
      rule({ id: 'zero', title: 'Salario', amount: 0 }),
    ]
    expect(detectSalarySources(rules)).toEqual([])
  })

  test('accepts a monthly salary and prefers stronger evidence', () => {
    const rules = [
      rule({
        id: 'monthly',
        title: 'Sueldo',
        frequency: 'monthly',
        amount: 4_000_000,
      }),
      rule({
        id: 'other',
        title: 'Ingreso recurrente',
        frequency: 'monthly',
        amount: 500_000,
        category: 'Ingresos',
      }),
    ]
    const sources = detectSalarySources(rules)
    expect(sources[0]!.ruleId).toBe('monthly')
    expect(selectDetectedSalary(sources).map((source) => source.ruleId)).toEqual(['monthly'])
    // A monthly salary is already a monthly amount: it must not be doubled.
    expect(sumSalarySources(selectDetectedSalary(sources))).toBe(4_000_000)
  })
})

describe('describeSalarySource', () => {
  test('shows the per-payment amount and the monthly total for a semimonthly rule', () => {
    const salary = rule({
      frequency: 'semimonthly',
      amount: 2_300_000,
      semimonthlyDays: [15, 30],
    })
    const [source] = detectSalarySources([salary])
    expect(describeSalarySource(source!, salary)).toBe(
      `Salario: ${formatCOP(2_300_000)} por pago · Quincenal · Días 15 y 30 → ${formatCOP(4_600_000)}/mes`,
    )
  })

  test('does not repeat the amount for a monthly rule', () => {
    const salary = rule({ frequency: 'monthly', amount: 4_000_000, dayOfMonth: 5 })
    const [source] = detectSalarySources([salary])
    expect(describeSalarySource(source!, salary)).toBe(
      `Salario: ${formatCOP(4_000_000)} al mes · Mensual · Día 5`,
    )
  })
})

describe('salaryFromRuleIds', () => {
  test('sums only the selected rules', () => {
    const rules = [
      rule({ id: 'a', amount: 1_000_000 }),
      rule({ id: 'b', amount: 1_500_000 }),
      rule({ id: 'c', amount: 2_000_000 }),
    ]
    expect(salaryFromRuleIds(rules, ['a', 'b'])).toBe(5_000_000)
    expect(salaryFromRuleIds(rules, ['missing'])).toBe(0)
  })
})
