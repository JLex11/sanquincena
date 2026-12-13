import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { calculateFinalSettlement, calculatePayroll } from '../../payroll/calculate'
import { normalizePayrollProfile } from '../../payroll/normalize'
import { buildPayrollInputs } from '../../payroll/resolve'
import { normalizeText } from '../normalize'
import { buildLaborAnswer, detectLaborTopic } from '../query/laborTool'

const todayISO = '2026-12-13'
const profile = normalizePayrollProfile(
  {
    employmentStartISO: '2026-03-01',
    manualMonthlySalary: 2100000,
    monthlyWithholding: 12000,
    vacationCarryoverDays: 2,
    vacationTakenByYear: { '2026': 3 },
    salaryHistory: [
      { effectiveFromISO: '2026-03-01', monthlyAmount: 1900000 },
      { effectiveFromISO: '2026-10-01', monthlyAmount: 2100000 },
    ],
  },
  todayISO,
)!
const state = { ...createEmptyFinancialState(todayISO), payroll: profile }
const { inputs } = buildPayrollInputs({ profile, todayISO, rules: [] })
const expected = calculatePayroll(inputs)
const answer = (toolText: string, selectionId?: string) =>
  buildLaborAnswer(
    { kind: 'tool', topic: detectLaborTopic(normalizeText(toolText).text), toolText, selectionId },
    state,
    todayISO,
  )
test('payroll queries follow current salary, overrides, history and days taken', () => {
  expect(answer('¿Cuánto recibo de salario neto?')).toMatchObject({
    amount: expected.netSalary.net,
  })
  expect(answer('¿Cuánto me llega de cesantías?')).toMatchObject({
    amount: expected.current.cesantias.amount,
  })
  expect(answer('¿Cuánto llevo de intereses sobre cesantías?')).toMatchObject({
    amount: expected.current.intereses.accruedToDate,
  })
  expect(answer('¿Cuántos días de vacaciones tengo?')).toMatchObject({
    amount: expected.vacations.amount,
    title: `${expected.vacations.balanceDays.toFixed(1)} días disponibles`,
  })
})
test('settlement uses specified termination date and rejects invalid dates', () => {
  expect(answer('¿Cuánto vale mi liquidación?')).toMatchObject({
    amount: calculateFinalSettlement({ ...inputs, endDateISO: todayISO }).total,
  })
  expect(answer('Liquidación al 31 de diciembre de 2026 con 3 días pendientes')).toMatchObject({
    amount: calculateFinalSettlement({
      ...inputs,
      endDateISO: '2026-12-31',
      includePendingSalary: true,
      pendingSalaryDays: 3,
    }).total,
  })
  expect(answer('Liquidación al 31 de febrero').kind).toBe('clarify')
  expect(answer('Liquidación al 2026-01-01').kind).toBe('clarify')
})
test('overtime is never a receivable and requires a count and type', () => {
  expect(detectLaborTopic('cuanto me deben por horas extra')).toBe('overtime')
  expect(answer('¿Cuánto me deben por horas extra?').kind).toBe('clarify')
  expect(answer('¿Cuánto valen 2 horas extra?').kind).toBe('clarify')
  expect(answer('¿Cuánto valen 2 horas extra?', 'extra_day')).toMatchObject({ amount: 25000 })
  expect(answer('¿Cuánto valen 1,5 horas extra nocturnas?')).toMatchObject({ amount: 26250 })
  expect(answer('¿Cuánto valen 2 horas extra diurnas y 3 horas extra nocturnas?').kind).toBe(
    'clarify',
  )
})
test('no profile or missing salary never produces zero benefits', () => {
  expect(answer('¿Cuánto recibí de cesantías el año pasado?').kind).toBe('clarify')
  for (const topic of [
    'severance',
    'vacation',
    'net_salary',
    'settlement',
    'severance_interest',
  ] as const) {
    expect(
      buildLaborAnswer({ kind: 'tool', topic }, createEmptyFinancialState(todayISO), todayISO).kind,
    ).toBe('clarify')
  }
  for (const text of [
    'como va mi meta de vacaciones',
    'cuanto gaste en vacaciones',
    'liquidacion de tarjeta',
    'presupuesto de vacaciones',
  ])
    expect(detectLaborTopic(text)).toBeUndefined()
})
