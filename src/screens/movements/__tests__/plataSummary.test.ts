import { expect, test } from 'bun:test'
import { canFilterMovements, spendingLimitSummary } from '../plataSummary'

test('Plata solo ofrece filtros cuando ambas opciones tienen resultados', () => {
  expect(canFilterMovements([])).toBe(false)
  expect(canFilterMovements([{ kind: 'expense' }, { kind: 'expense' }])).toBe(false)
  expect(canFilterMovements([{ kind: 'income' }])).toBe(false)
  expect(canFilterMovements([{ kind: 'expense' }, { kind: 'income' }])).toBe(true)
})

test('Sin límites definidos no presenta un presupuesto ficticio de cero', () => {
  expect(spendingLimitSummary(null)).toBeUndefined()
  expect(spendingLimitSummary({ totalSpent: 18000, totalLimit: 0, overCount: 0 })).toBeUndefined()
})

test('Un exceso por categoría tiene prioridad aunque el presupuesto total alcance', () => {
  const overview = { totalSpent: 18000, totalLimit: 200000, overCount: 0 }
  expect(spendingLimitSummary(overview)).toBe('$18.000 de $200.000 este mes')
  expect(spendingLimitSummary({ ...overview, overCount: 1 })).toBe(
    'Superaste el límite de una categoría',
  )
  expect(spendingLimitSummary({ ...overview, overCount: 2 })).toBe(
    'Superaste el límite de 2 categorías',
  )
})
