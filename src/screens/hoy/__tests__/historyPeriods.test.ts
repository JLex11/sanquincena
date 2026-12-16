import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { buildClosingSummary } from '../../../domain/closing'
import { appendLedgerEntry } from '../../../domain/ledger'
import { resolvePayCycle } from '../../../domain/payCycle'
import { historyPeriods, spendingCategories } from '../historyPeriods'
import { filterHistory, movementHistory } from '../movementHistory'

function salary(startDateISO: string) {
  const state = createEmptyFinancialState(startDateISO)
  state.rules.push({
    id: 'salary',
    title: 'Salario',
    pocketId: 'operating',
    amount: 1500000,
    kind: 'income',
    category: 'Ingresos',
    frequency: 'semimonthly',
    semimonthlyDays: [15, 30],
    startDateISO,
    active: true,
  })
  return state
}

test('el cierre y el historial comparten la frontera aunque el salario de hoy ya se haya registrado', () => {
  const today = '2026-12-15'
  const state = salary('2026-10-15')
  for (const received of [false, true]) {
    state.paidOccurrenceKeys[`salary:${today}`] = received
    const cycle = resolvePayCycle(state, undefined, today)
    const [current, previous] = historyPeriods(cycle, today)
    expect(current?.range).toEqual({ startISO: today, endISO: today })
    expect(previous?.range).toEqual({ startISO: '2026-11-30', endISO: '2026-12-14' })
    expect(buildClosingSummary(state, cycle, [], today)).toMatchObject({ ...previous!.range })
  }
})

test('el gasto de la fecha de cobro pertenece al nuevo ciclo y el cierre cuenta lo ya incluido', () => {
  let state = salary('2026-11-30')
  for (const [date, amount] of [
    ['2026-11-30', -18000],
    ['2026-12-14', -20000],
    ['2026-12-15', -7000],
  ] as const) {
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      title: 'Compra',
      category: 'Comida',
      amount,
      effectiveDateISO: date,
      recordedDateISO: '2026-12-15',
      cashAffected: false,
      pocketDeltas: {},
    })
  }
  for (const today of ['2026-12-15', '2026-12-16']) {
    const cycle = resolvePayCycle(state, undefined, today)
    const [current, previous] = historyPeriods(cycle, today)
    const history = movementHistory(state, today, [])
    expect(filterHistory(history, current!.range, '').expenses).toBe(7000)
    const prior = filterHistory(history, previous!.range, '')
    expect(prior.expenses).toBe(38000)
    expect(buildClosingSummary(state, cycle, [], today)).toMatchObject({
      periodKey: '2026-11-30:2026-12-15',
      ...previous!.range,
      expenses: prior.expenses,
      movementCount: 2,
    })
  }
})

test('sin fechas de pago no se ofrece un cierre estimado', () => {
  const today = '2026-12-15'
  const state = createEmptyFinancialState(today)
  expect(buildClosingSummary(state, resolvePayCycle(state, [], today), [], today)).toBeNull()
})

test('respeta febrero bisiesto, el cambio de año y los días configurados', () => {
  for (const [today, start, end] of [
    ['2028-03-03', '2028-02-29', '2028-02-28'],
    ['2027-03-03', '2027-02-28', '2027-02-27'],
    ['2027-01-04', '2026-12-30', '2026-12-29'],
  ] as const) {
    const cycle = resolvePayCycle({ rules: [] }, [15, 30], today)
    const [current, previous] = historyPeriods(cycle, today)
    expect(current?.range).toEqual({ startISO: start, endISO: today })
    expect(previous?.range.endISO).toBe(end)
  }
})

test('sin nómina ni días manuales o antes del primer pago no inventa períodos', () => {
  const today = '2026-12-14'
  expect(historyPeriods(resolvePayCycle({ rules: [] }, [], today), today)).toEqual([])
  const state = salary('2026-12-15')
  expect(historyPeriods(resolvePayCycle(state, [], today), today)).toEqual([])
  expect(historyPeriods(resolvePayCycle(state, [], '2026-12-16'), '2026-12-16')).toHaveLength(1)
})

test('la quincena cruza el mes y suma solo el gasto neto de los movimientos filtrados', () => {
  const today = '2026-12-14'
  let state = salary('2026-10-15')
  for (const [date, category, amount] of [
    ['2026-11-29', 'Ocio', -20000],
    ['2026-11-30', 'Comida', -25000],
    ['2026-12-02', 'Alimentación', -8000],
    ['2026-12-14', 'Transporte', -12000],
    ['2026-12-14', 'Ingresos', 300000],
  ] as const) {
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: date,
      recordedDateISO: date,
      title: category,
      category,
      amount,
      pocketDeltas: { operating: amount },
    })
  }
  state = appendLedgerEntry(state, {
    kind: 'expense_refund',
    sourceRecordId: state.ledger![1]!.id,
    effectiveDateISO: today,
    recordedDateISO: today,
    title: 'Devolución',
    category: 'Comida',
    amount: 5000,
    pocketDeltas: { operating: 5000 },
  })
  const history = movementHistory(state, today, [])
  const [period] = historyPeriods(resolvePayCycle(state, [], today), today)
  const summary = filterHistory(history, period!.range, '')
  expect(summary.expenses).toBe(40000)
  expect(spendingCategories(summary.rows)).toEqual([
    { category: 'Alimentación', amount: 28000 },
    { category: 'Transporte', amount: 12000 },
  ])
  expect(spendingCategories(filterHistory(history, period!.range, 'transporte').rows)).toEqual([
    { category: 'Transporte', amount: 12000 },
  ])
})
