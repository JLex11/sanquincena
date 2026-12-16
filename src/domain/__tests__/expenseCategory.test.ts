import { expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { monthlyExpensesByCategory } from '../budgets'
import {
  categorizePaidExpense,
  expenseCategoryChoices,
  suggestedExpenseCategory,
} from '../expenseCategory'
import { setOccurrencePaid } from '../occurrencePayment'
import { buildRuleOccurrenceEvent } from '../ruleOccurrence'

test('las sugerencias respetan palabras completas y el selector conserva límites propios', () => {
  expect(suggestedExpenseCategory(' Almuerzo de hoy ')).toBe('Alimentación')
  expect(suggestedExpenseCategory('CAFÉ')).toBe('Alimentación')
  expect(suggestedExpenseCategory('Bus')).toBe('Transporte')
  expect(suggestedExpenseCategory('Buscador')).toBeUndefined()
  const labels = expenseCategoryChoices([
    { category: 'Comida', monthlyLimit: 1 },
    { category: 'Clases', monthlyLimit: 2 },
  ])
  expect(labels.slice(0, 2)).toEqual(['Alimentación', 'Clases'])
  expect(labels.length).toBe(new Set(labels).size)
})

for (const frequency of ['once', 'monthly'] as const)
  test(`corregir categoría de ${frequency} afecta el mes sin mover caja y sobrevive al respaldo`, () => {
    const day = '2026-12-15'
    const state = createEmptyFinancialState(day)
    state.initialized = true
    state.pockets[0]!.balance = 350000
    const rule = {
      id: 'lunch',
      title: 'Almuerzo',
      amount: 18000,
      kind: 'expense',
      frequency,
      startDateISO: day,
      dayOfMonth: 15,
      category: '',
      pocketId: 'operating',
      active: true,
    } as const
    state.rules.push(rule)
    const event = buildRuleOccurrenceEvent(rule, day)!
    const paid = setOccurrencePaid(state, event.key, true, event, true, day)
    expect(monthlyExpensesByCategory(paid, day)).toEqual({ 'Sin categoría': 18000 })
    const fixed = categorizePaidExpense(paid, event.key, 'Comida')
    expect(fixed.pockets).toBe(paid.pockets)
    expect(fixed.ledger).toBe(paid.ledger)
    expect(fixed.rules[0]?.category).toBe(frequency === 'once' ? 'Alimentación' : '')
    expect(monthlyExpensesByCategory(fixed, day)).toEqual({ Alimentación: 18000 })
    const imported = importBackupJson(exportBackupJson(fixed))
    if (!imported.ok) throw new Error(imported.error)
    expect(monthlyExpensesByCategory(imported.state, day)).toEqual({ Alimentación: 18000 })
    const undone = setOccurrencePaid(fixed, event.key, false, event, true, day)
    expect(monthlyExpensesByCategory(undone, day)).toEqual({})
    expect(undone.pockets[0]?.balance).toBe(350000)
  })
