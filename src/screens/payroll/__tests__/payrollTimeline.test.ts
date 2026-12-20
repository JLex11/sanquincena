import { expect, test } from 'bun:test'
import { calculatePayroll } from '../../../domain/payroll/calculate'
import type { PayrollInputs } from '../../../domain/payroll/types'
import { payrollTimeline } from '../payrollTimeline'

const inputs: PayrollInputs = {
  asOfISO: '2026-09-15',
  employmentStartISO: '2024-01-01',
  monthlySalary: 4_000_000,
  variableMonthlyPay: 0,
  transportAllowanceMode: 'none',
  vacationTakenDays: 0,
  vacationCarryoverDays: 0,
}

test('el selector cuenta días calendario y conserva el 29 de febrero', () => {
  const leap = { ...inputs, asOfISO: '2024-02-29' }
  expect(payrollTimeline(leap)).toMatchObject({ dateISO: leap.asOfISO, day: 59, maxDay: 365 })
  expect(payrollTimeline(leap, 60).dateISO).toBe('2024-03-01')
  expect(payrollTimeline(leap, 366).dateISO).toBe('2024-12-31')
  expect(payrollTimeline(inputs, -1).dateISO).toBe('2026-01-01')
})

test('antes del ingreso no hay acumulado y se conserva la proyección del segundo semestre', () => {
  const later = { ...inputs, employmentStartISO: '2026-07-01' }
  const before = payrollTimeline(later, 180)
  expect(before.dateISO).toBe('2026-06-30')
  expect(before.accrued).toBe(0)
  expect(before.payouts).toHaveLength(4)
  expect(before.payouts.find((p) => p.concept === 'prima_junio')?.amount).toBe(0)
  expect(before.projected).toBeGreaterThan(0)
  expect(payrollTimeline(later, 181).accrued).toBeGreaterThan(0)
})

test('el corte mantiene los tramos salariales y los intereses calculados para cada fecha', () => {
  const history = {
    ...inputs,
    salarySegments: [
      { fromISO: '2026-01-01', inputAmount: 3_000_000, monthlySalary: 3_000_000 },
      { fromISO: '2026-07-01', inputAmount: 4_000_000, monthlySalary: 4_000_000 },
    ],
  }
  for (const [day, asOfISO] of [
    [180, '2026-06-30'],
    [242, '2026-08-31'],
  ] as const) {
    const snapshot = payrollTimeline(history, day)
    const expected = Object.values(calculatePayroll({ ...history, asOfISO }).current)
    expect(snapshot.dateISO).toBe(asOfISO)
    expect(snapshot.payouts).toEqual(expected)
    expect(snapshot.accrued).toBe(expected.reduce((sum, p) => sum + p.accruedToDate, 0))
    expect(snapshot.projected).toBe(expected.reduce((sum, p) => sum + p.amount, 0))
  }
  expect(history.asOfISO).toBe(inputs.asOfISO)
})

test('al cerrar el año se alcanza la proyección de los cuatro conceptos', () => {
  const end = payrollTimeline(inputs, 999)
  expect(end).toMatchObject({ day: 364, maxDay: 364, dateISO: '2026-12-31' })
  expect(end.projected).toBe(8_480_000)
  expect(end.accrued).toBe(end.projected)
})
