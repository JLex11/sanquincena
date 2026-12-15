import { createEmptyFinancialState } from '../../domain/backup'
import { setOccurrencePaid } from '../../domain/occurrencePayment'
import { resolvePayCycle } from '../../domain/payCycle'
import { projectCashFlow } from '../../domain/projection'
import { computeSafeToSpend } from '../../domain/safeToSpend'
import type { MovementRule } from '../../domain/types'

// Fixed dates keep the seven-day example identical even on payday.
export function exampleWeek(expense: number) {
  const todayISO = '2026-12-08'
  const state = createEmptyFinancialState(todayISO)
  const account = state.pockets[0]!
  account.balance = 350_000
  const rule: MovementRule = {
    id: 'services',
    title: 'Servicios',
    amount: 70_000,
    kind: 'expense',
    pocketId: account.id,
    category: 'Hogar',
    frequency: 'once',
    startDateISO: '2026-12-10',
    active: true,
  }
  state.rules = [rule]
  if (expense > 0)
    state.rules.push({
      ...rule,
      id: 'lunch',
      title: 'Almuerzo',
      category: 'Comida',
      amount: expense,
      startDateISO: todayISO,
    })
  const options = { startDateISO: todayISO, horizonDays: 8, includePoints: false }
  const event = projectCashFlow(state, options).timelineEvents.find(
    (item) => item.ruleId === 'lunch',
  )
  const result = event ? setOccurrencePaid(state, event.key, true, event, true, todayISO) : state
  return computeSafeToSpend({
    state: result,
    todayISO,
    cycle: resolvePayCycle(result, [15, 30], todayISO),
    events: projectCashFlow(result, options).timelineEvents,
    goals: [],
  })
}
