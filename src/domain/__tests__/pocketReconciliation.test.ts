import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { getLedger, summarizeLedger } from '../ledger'
import { setOccurrencePaid } from '../occurrencePayment'
import { resolvePayCycle } from '../payCycle'
import { pocketBalance } from '../pockets'
import { projectCashFlow } from '../projection'
import { reconcileRealBalanceToday } from '../reconciliation'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'
import { computeSafeToSpend } from '../safeToSpend'
import type { FinancialState } from '../types'

const today = '2026-12-14'
const startDateISO = '2026-12-12'
const adjustment = { pocketBalances: { nequi: 325_000 } }

function setup() {
  const state = createEmptyFinancialState(startDateISO)
  state.initialized = true
  state.pockets.find((p) => p.id === 'operating')!.balance = 118_000
  state.pockets.push({
    id: 'nequi',
    name: 'Nequi',
    rateEA: 0,
    balance: 392_000,
    createdAtISO: startDateISO,
  })
  const once = {
    active: true,
    frequency: 'once',
    kind: 'expense',
    startDateISO,
    category: 'Comida',
  } as const
  state.rules = [
    { ...once, id: 'lunch', title: 'Almuerzo', amount: 18_000, pocketId: 'operating' },
    { ...once, id: 'coffee', title: 'Café', amount: 12_000, pocketId: 'nequi' },
    {
      ...once,
      id: 'bill',
      title: 'Celular',
      amount: 20_000,
      pocketId: 'nequi',
      startDateISO: '2026-12-13',
    },
    {
      ...once,
      id: 'salary',
      title: 'Salario',
      kind: 'income',
      category: 'Ingresos',
      frequency: 'semimonthly',
      semimonthlyDays: [15, 30],
      amount: 1_500_000,
      pocketId: 'operating',
      startDateISO: '2026-12-15',
    },
  ]
  return ['lunch', 'coffee'].reduce((prev, id) => {
    const key = `${id}:${startDateISO}`
    return setOccurrencePaid(
      prev,
      key,
      true,
      ruleOccurrenceEventFor(prev, key)!,
      true,
      startDateISO,
    )
  }, state)
}

function snapshot(state: FinancialState, todayISO: string) {
  const projected = projectCashFlow(state, { startDateISO: todayISO, horizonDays: 7 })
  const spend = computeSafeToSpend({
    state,
    todayISO,
    cycle: resolvePayCycle(state, [15, 30], todayISO),
    goals: state.goals ?? [],
    events: projected.timelineEvents,
  })
  return { ...spend, end: projected.projectedEndTotal }
}

test('solo concilia Nequi y conserva la reversibilidad de los pagos en los demás bolsillos', () => {
  const state = setup()
  expect(pocketBalance(state, 'nequi')).toBe(380_000)
  const next = reconcileRealBalanceToday(state, adjustment, today)
  expect(pocketBalance(next, 'nequi')).toBe(325_000)
  expect(pocketBalance(next, 'operating')).toBe(100_000)
  expect(getLedger(next).at(-1)).toMatchObject({
    kind: 'balance_adjustment',
    amount: -55_000,
    pocketDeltas: { nequi: -55_000 },
  })
  expect(summarizeLedger(next, startDateISO, today)).toMatchObject({ income: 0, expense: 30_000 })
  const reversed = setOccurrencePaid(next, `lunch:${startDateISO}`, false, undefined, true, today)
  expect(pocketBalance(reversed, 'operating')).toBe(118_000)
  expect(pocketBalance(reversed, 'nequi')).toBe(325_000)
  expect(summarizeLedger(reversed, startDateISO, today).expense).toBe(12_000)
})

test('la diferencia se descuenta una sola vez y la factura vencida sigue pendiente al cambiar de quincena', () => {
  const state = setup()
  expect(snapshot(state, today)).toMatchObject({
    committed: 20_000,
    available: 460_000,
    end: 1_960_000,
  })
  const next = reconcileRealBalanceToday(state, adjustment, today)
  expect(snapshot(next, today)).toMatchObject({
    committed: 20_000,
    available: 405_000,
    end: 1_905_000,
    nextPaydayISO: '2026-12-15',
  })
  const key = 'salary:2026-12-15'
  const paid = setOccurrencePaid(
    next,
    key,
    true,
    ruleOccurrenceEventFor(next, key)!,
    true,
    '2026-12-15',
  )
  expect(snapshot(paid, '2026-12-16')).toMatchObject({
    totalBalance: 1_925_000,
    committed: 20_000,
    available: 1_905_000,
    end: 1_905_000,
    nextPaydayISO: '2026-12-30',
  })
})
