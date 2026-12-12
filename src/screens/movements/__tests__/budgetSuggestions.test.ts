import { expect, test } from 'bun:test'
import { mergeBudgetSuggestions } from '../budgetSuggestions'

const row = (category: string, monthlyLimit = 0) => ({ category, monthlyLimit })

test('sugerir límites completa los vacíos sin reemplazar ediciones ni deshacer bajas', () => {
  const rows = [row('Salud', 10000), row('Ocio'), row('Hogar')]
  const next = mergeBudgetSuggestions(
    rows,
    ['Hogar'],
    [row('Salud', 35000), row('Ocio', 20000), row('Hogar', 40000), row('Viajes', 50000)],
  )
  expect(next).toEqual([
    row('Salud', 10000),
    row('Ocio', 20000),
    row('Hogar'),
    row('Viajes', 50000),
  ])
  expect(rows).toEqual([row('Salud', 10000), row('Ocio'), row('Hogar')])
})

test('los valores por defecto sin historial no obligan a registrar sobres vacíos', () => {
  const rows = [row('Salud', 10000)]
  expect(mergeBudgetSuggestions(rows, [], [row('Ocio'), row('Salud', 12000)])).toBe(rows)
})

test('solo cuentan los sobres activos para el límite de veinte', () => {
  const rows = Array.from({ length: 20 }, (_, n) => row(String(n), 10000))
  const suggestions = [row('Viajes', 50000), row('Ocio', 10000)]
  expect(mergeBudgetSuggestions(rows, [], suggestions)).toBe(rows)
  expect(mergeBudgetSuggestions(rows, ['0'], suggestions)).toEqual([...rows, suggestions[0]])
})
