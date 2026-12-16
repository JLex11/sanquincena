import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { appendLedgerEntry } from '../../../ledger'
import { setOccurrencePaid } from '../../../occurrencePayment'
import { projectCashFlow } from '../../../projection'
import { ruleOccurrenceEventFor } from '../../../ruleOccurrence'
import type { FinancialState } from '../../../types'
import { buildBriefingAnswer } from '../briefing'

function fixture() {
  let state = createEmptyFinancialState('2026-11-01')
  state.pockets[0]!.balance = 150_000
  for (const [date, amount] of [
    ['2026-11-30', 18_000],
    ['2026-12-14', 20_000],
    ['2026-12-15', 3_000],
  ] as const) {
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: date,
      recordedDateISO: date,
      title: 'Comida',
      category: 'Alimentación',
      amount: -amount,
      pocketDeltas: { operating: -amount },
    })
  }
  return state
}

function briefing(state: FinancialState, todayISO: string, manual?: number[]) {
  const forecast = projectCashFlow(state, { startDateISO: todayISO, horizonDays: 31 })
  const answer = buildBriefingAnswer(state, todayISO, forecast, manual)
  if (answer.kind !== 'metric' || answer.detail?.kind !== 'briefing')
    throw Error('Missing briefing')
  return { available: answer.amount, spent: answer.detail.spent, expected: answer.detail.expected }
}

test('the spending period starts on payday even before the deposit', () => {
  const state = fixture()
  state.rules = [
    {
      id: 'salary',
      kind: 'income',
      title: 'Salario',
      amount: 1_500_000,
      frequency: 'semimonthly',
      semimonthlyDays: [15, 30],
      startDateISO: '2026-11-01',
      pocketId: 'operating',
      category: 'Ingresos',
      active: true,
    },
  ]
  expect(briefing(state, '2026-12-14').spent).toBe(38_000)
  const day = '2026-12-15'
  expect(briefing(state, day)).toEqual({ available: 150_000, spent: 3_000, expected: 10_200 })
  const key = 'salary:2026-12-15'
  const paid = setOccurrencePaid(state, key, true, ruleOccurrenceEventFor(state, key)!)
  expect(briefing(paid, day)).toEqual({ available: 1_650_000, spent: 3_000, expected: 110_200 })
  expect(briefing(paid, '2026-12-16').spent).toBe(3_000)
})

test('manual boundaries and calendar fallback match spending queries', () => {
  const state = fixture()
  expect(briefing(state, '2026-12-15', [15, 30]).spent).toBe(3_000)
  expect(briefing(state, '2026-12-15').spent).toBe(23_000)
})
