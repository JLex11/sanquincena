import { expect, test } from 'bun:test'
import { parseChatMessage } from '../../domain/chat/parse'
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

test('every starter link opens a supported consultation without proposing a transaction', () => {
  const intents = Object.fromEntries(
    Object.entries(assistantStarters).map(([key, starter]) => [
      key,
      parseChatMessage(starter.prompt, { todayISO: '2026-12-13' }).intent,
    ]),
  )
  expect(intents).toEqual({
    goals: 'query_movements',
    vehicle: 'query_movements',
    spend: 'query_balance',
    upcoming: 'query_upcoming',
    expenses: 'query_movements',
    debts: 'query_debts',
    receivables: 'query_receivables',
  })
  expect(
    parseChatMessage(assistantStarters.goals.prompt, { todayISO: '2026-12-13' }).query,
  ).toMatchObject({
    kind: 'goals',
    goalView: 'pace',
  })
  expect(
    parseChatMessage(assistantStarters.vehicle.prompt, { todayISO: '2026-12-13' }).query,
  ).toMatchObject({ kind: 'vehicle', vehicleView: 'contribution' })
})
