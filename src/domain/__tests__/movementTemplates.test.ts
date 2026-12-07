import { describe, expect, test } from 'bun:test'
import { describeRuleSchedule, normalizeSemimonthlyDays } from '../frequency'
import {
  getMovementTemplate,
  MOVEMENT_TEMPLATES,
  movementTemplateDefaults,
} from '../movementTemplates'
import type { MovementRule } from '../types'

describe('movementTemplates', () => {
  test('template ids are unique and cover both kinds', () => {
    const ids = MOVEMENT_TEMPLATES.map((template) => template.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(MOVEMENT_TEMPLATES.some((template) => template.kind === 'income')).toBe(true)
    expect(MOVEMENT_TEMPLATES.some((template) => template.kind === 'expense')).toBe(true)
  })

  test('every template owns its contextual copy and a single primary action', () => {
    for (const template of MOVEMENT_TEMPLATES) {
      expect(template.label.trim().length).toBeGreaterThan(0)
      expect(template.category.trim().length).toBeGreaterThan(0)
      expect(template.formTitle.trim().length).toBeGreaterThan(0)
      expect(template.amountLabel.trim().length).toBeGreaterThan(0)
      expect(template.ctaLabel.trim().length).toBeGreaterThan(0)
    }
  })

  test('the first picker screen only shows the most common templates', () => {
    const primary = MOVEMENT_TEMPLATES.filter((template) => template.primary).map((t) => t.id)
    expect(primary).toEqual([
      'salary',
      'extra_income',
      'rent',
      'utilities',
      'subscriptions',
      'groceries',
    ])
  })

  test('salary is a semimonthly income on the 15th and 30th', () => {
    const salary = getMovementTemplate('salary')
    expect(salary).toBeDefined()
    expect(salary?.layout).toBe('salary')
    const defaults = movementTemplateDefaults(salary!)
    expect(defaults.kind).toBe('income')
    expect(defaults.category).toBe('Ingresos')
    expect(defaults.frequency).toBe('semimonthly')
    expect(defaults.semimonthlyDays).toEqual([15, 30])
    expect(defaults.title).toBe('Salario')
  })

  test('monthly templates start from a preset billing day', () => {
    const rent = getMovementTemplate('rent')!
    expect(rent.layout).toBe('billing')
    expect(movementTemplateDefaults(rent).dayOfMonth).toBe(1)
    const utilities = getMovementTemplate('utilities')!
    expect(movementTemplateDefaults(utilities).dayOfMonth).toBe(15)
  })

  test('utilities keeps one template with a provider selector', () => {
    const utilities = getMovementTemplate('utilities')!
    expect(utilities.layout).toBe('provider')
    expect(utilities.providers?.map((provider) => provider.label)).toContain('Energía')
    const energy = movementTemplateDefaults(utilities, { providerId: 'energy' })
    expect(energy.title).toBe('Energía')
    expect(energy.category).toBe('Servicios')
    const other = movementTemplateDefaults(utilities, { providerId: 'other' })
    expect(other.title).toBe('')
  })

  test('subscriptions offer known services and keep a free-text option', () => {
    const subscriptions = getMovementTemplate('subscriptions')!
    expect(subscriptions.layout).toBe('subscription')
    expect(subscriptions.providers?.map((provider) => provider.title)).toContain('Netflix')
    expect(subscriptions.providers?.at(-1)?.id).toBe('other')
  })

  test('variable amounts are suggested instead of prefilled', () => {
    expect(getMovementTemplate('utilities')?.amountIsVariable).toBe(true)
    expect(getMovementTemplate('groceries')?.amountIsVariable).toBe(true)
    expect(getMovementTemplate('rent')?.amountIsVariable).toBeUndefined()
    expect(getMovementTemplate('salary')?.amountIsVariable).toBeUndefined()
  })

  test('only the groceries template offers the monthly buffer', () => {
    const bufferTemplates = MOVEMENT_TEMPLATES.filter((template) => template.allowsMonthlyBuffer)
    expect(bufferTemplates.map((template) => template.id)).toEqual(['groceries'])
  })

  test('education can be monthly or semestral', () => {
    const education = getMovementTemplate('education')!
    expect(education.frequencyChoices).toEqual(['monthly', 'semiannual'])
  })

  test('unknown template ids resolve to undefined', () => {
    expect(getMovementTemplate('nope')).toBeUndefined()
    expect(getMovementTemplate(undefined)).toBeUndefined()
  })
})

describe('frequency helpers', () => {
  test('semimonthly days are clamped and sorted', () => {
    expect(normalizeSemimonthlyDays()).toEqual([15, 30])
    expect(normalizeSemimonthlyDays([30, 15])).toEqual([15, 30])
    expect(normalizeSemimonthlyDays([0, 99])).toEqual([1, 31])
  })

  test('describeRuleSchedule reads the semimonthly payroll days', () => {
    const salary: MovementRule = {
      id: 'salary',
      title: 'Salario',
      kind: 'income',
      amount: 2_000_000,
      frequency: 'semimonthly',
      startDateISO: '2026-01-01',
      semimonthlyDays: [15, 30],
      pocketId: 'operating',
      category: 'Ingresos',
      active: true,
    }
    expect(describeRuleSchedule(salary)).toBe('Quincenal · Días 15 y 30')
  })

  test('biweekly and semimonthly have distinct labels', () => {
    const biweekly: MovementRule = {
      id: 'biweekly',
      title: 'Quincena',
      kind: 'expense',
      amount: 50_000,
      frequency: 'biweekly',
      startDateISO: '2026-01-05',
      pocketId: 'operating',
      category: 'General',
      active: true,
    }
    expect(describeRuleSchedule(biweekly)).toBe('Cada 14 días · 05 Ene')
  })
})
