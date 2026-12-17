import { describe, expect, test } from 'bun:test'
import { resolvePayCycle } from '../../../domain/payCycle'
import type { MovementRule } from '../../../domain/types'
import {
  daysForPaydayChoice,
  paydayChoiceForDays,
  paydaySetting,
  profileLayout,
  tabFromRouteParam,
} from '../perfilTabs'

describe('paydaySetting', () => {
  const today = '2026-12-14'
  const salary: MovementRule = {
    id: 'income',
    kind: 'income',
    title: 'Salario',
    amount: 1_500_000,
    category: 'Ingresos',
    frequency: 'semimonthly',
    semimonthlyDays: [15, 30],
    startDateISO: '2026-01-01',
    pocketId: 'operating',
    active: true,
  }

  test('edits the same income that determines the cycle despite different manual days', () => {
    const rules = [salary]
    expect(paydaySetting(resolvePayCycle({ rules }, [5], today), rules)).toEqual({
      title: 'Salario',
      subtitle: '$1.500.000 · Días 15 y 30',
      ruleId: 'income',
    })
  })

  test('falls back to manual days after the salary has ended', () => {
    const rules = [{ ...salary, endDateISO: '2026-12-01' }]
    expect(paydaySetting(resolvePayCycle({ rules }, [5], today), rules)).toEqual({
      title: 'Días de pago',
      subtitle: 'Mensual · Día 5',
      ruleId: undefined,
    })
  })

  test('does not present estimated days as configured', () => {
    expect(paydaySetting(resolvePayCycle({ rules: [] }, undefined, today), []).subtitle).toBe(
      'Por configurar',
    )
  })
})

describe('profileLayout', () => {
  test('reserves only the menu and symmetric gutters for the adaptive split', () => {
    expect(profileLayout(360, false)).toEqual({ menuWidth: 0, gutter: 0 })
    expect(profileLayout(800, true)).toEqual({ menuWidth: 320, gutter: 0 })
    expect(profileLayout(1280, true)).toEqual({ menuWidth: 360, gutter: 80 })
  })
})

describe('tabFromRouteParam', () => {
  test('opens General for missing or unknown params', () => {
    expect(tabFromRouteParam(undefined)).toBe('preferencias')
    expect(tabFromRouteParam('otra')).toBe('preferencias')
    expect(tabFromRouteParam(42)).toBe('preferencias')
  })

  test('accepts the known tabs', () => {
    expect(tabFromRouteParam('perfil')).toBe('perfil')
    expect(tabFromRouteParam('preferencias')).toBe('preferencias')
    expect(tabFromRouteParam('captura')).toBe('captura')
  })
})

describe('paydayChoiceForDays', () => {
  test('maps saved days to choices', () => {
    expect(paydayChoiceForDays([])).toBe('15/30')
    expect(paydayChoiceForDays([15, 30])).toBe('15/30')
    expect(paydayChoiceForDays([30])).toBe('30')
    expect(paydayChoiceForDays([15])).toBe('15')
    expect(paydayChoiceForDays([5, 20])).toBe('custom')
    expect(paydayChoiceForDays([7])).toBe('custom')
  })

  test('round-trips the preset choices', () => {
    expect(daysForPaydayChoice('15/30')).toEqual([15, 30])
    expect(daysForPaydayChoice('30')).toEqual([30])
    expect(daysForPaydayChoice('15')).toEqual([15])
    expect(paydayChoiceForDays(daysForPaydayChoice('15/30'))).toBe('15/30')
  })
})
