import { expect, test } from 'bun:test'
import { assistantStarters } from '../assistantStarters'

test('assistant starters keep the seven catalogued prompts and stable ids', () => {
  expect(
    Object.fromEntries(
      Object.entries(assistantStarters).map(([key, starter]) => [key, starter.prompt]),
    ),
  ).toEqual({
    vehicle: '¿Cuánto aparto para mi moto?',
    goals: '¿Cómo alcanzar mis metas antes?',
    spend: '¿Cuánto puedo gastar ahora?',
    upcoming: '¿Qué pagos tengo pendientes?',
    expenses: '¿Cuánto gasté este mes?',
    debts: '¿Cuánto debo?',
    receivables: '¿Cuánto me deben?',
  })
  const starters = Object.values(assistantStarters)
  expect(starters.every((starter) => starter.prompt.trim().length > 0)).toBe(true)
  expect(new Set(starters.map((starter) => starter.id)).size).toBe(starters.length)
})
