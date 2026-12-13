import { expect, test } from 'bun:test'
import { parseChatMessage } from '../../domain/chat/parse'
import { assistantQueries } from '../assistantQueries'

test('every contextual link opens a supported consultation without proposing a transaction', () => {
  const intents = Object.fromEntries(
    Object.entries(assistantQueries).map(([key, prompt]) => [
      key,
      parseChatMessage(prompt, { todayISO: '2026-12-13' }).intent,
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
  expect(parseChatMessage(assistantQueries.goals, { todayISO: '2026-12-13' }).query).toMatchObject({
    kind: 'goals',
    goalView: 'pace',
  })
  expect(
    parseChatMessage(assistantQueries.vehicle, { todayISO: '2026-12-13' }).query,
  ).toMatchObject({ kind: 'vehicle', vehicleView: 'contribution' })
})
