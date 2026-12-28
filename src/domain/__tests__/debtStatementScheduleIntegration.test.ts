import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { buildCommitments } from '../commitments'
import { syncDebtStatementInState } from '../debtStatementSync'
import type { ResolvedPayCycle } from '../payCycle'
import { projectCashFlow } from '../projection'
import { buildReminderPlan } from '../reminders'
import type { SimulationPatch } from '../types'

const today = '2026-12-28'
const due = '2027-08-10'

function syncedLoan() {
  const state = createEmptyFinancialState(today)
  state.debts = [
    {
      id: 'comfama',
      name: 'Comfama',
      kind: 'loan',
      balance: 2_500_000,
      monthlyPayment: 200_000,
      annualRateEA: 0,
      cutoffDay: 10,
      paymentDay: 10,
      scheduleStartDateISO: '2026-11-10',
      active: true,
      extraPayments: [],
    },
  ]
  const result = syncDebtStatementInState(
    state,
    'comfama',
    { balance: 2_000_000, nextPaymentDateISO: due, expectedDebt: state.debts[0]! },
    today,
    'sync',
  )
  if (!result.ok) throw new Error(result.error)
  return result.state
}

const simulation: SimulationPatch = {
  enabled: true,
  extraMonthlyIncome: 0,
  extraMonthlyExpense: 0,
  oneTimeDeltaToday: 0,
  extraDebtMonthlyPayment: 50_000,
}

describe('calendario de préstamo conciliado', () => {
  test('la proyección normal y un escenario empiezan en la próxima cuota, no antes', () => {
    for (const sim of [undefined, simulation]) {
      const result = projectCashFlow(syncedLoan(), {
        startDateISO: today,
        horizonDays: 270,
        ...(sim ? { simulation: sim } : {}),
      })
      const events = result.timelineEvents.filter((event) => event.debtId === 'comfama')
      expect(events.length).toBeGreaterThan(0)
      expect(events[0]?.scheduledDateISO).toBe(due)
      expect(events.every((event) => event.scheduledDateISO >= due)).toBe(true)
    }
  })

  test('no crea aviso de mora y sí avisa cuando se aproxima la cuota real', () => {
    const state = syncedLoan()
    const cycle: ResolvedPayCycle = {
      source: 'estimated',
      days: [15, 30],
      nextPaydayISO: '2027-08-15',
      previousPaydayISO: '2027-07-30',
      daysUntilNextPayday: 6,
      upcomingPaydaysISO: ['2027-08-15'],
      previousPaydaysISO: ['2027-07-30'],
    }
    const remindersAt = (dateISO: string) => {
      const projection = projectCashFlow(state, { startDateISO: dateISO, horizonDays: 30 })
      return buildReminderPlan({
        state,
        cycle,
        projection,
        todayISO: dateISO,
        enabled: true,
        hideAmounts: false,
        commitments: buildCommitments(projection.timelineEvents, dateISO),
      }).filter((reminder) => reminder.kind === 'payment_due')
    }
    expect(remindersAt(today)).toEqual([])
    const reminders = remindersAt('2027-08-09')
    expect(reminders).toHaveLength(1)
    expect(reminders[0]?.title).toContain('Comfama')
    expect(reminders[0]?.dateISO).toBe('2027-08-09')
  })
})
