import { expect, test } from 'bun:test'
import { generateDebtSchedule } from '../../../domain/amortization'
import type { Debt } from '../../../domain/types'
import { cardStrategyForSave, debtFormDays, debtFormRate, ratePercentText } from '../debtFormTerms'

const loan: Debt = {
  id: 'loan',
  name: 'Familiar',
  kind: 'loan',
  balance: 600000,
  monthlyPayment: 200000,
  paymentDay: 31,
  cutoffDay: 31,
  annualRateEA: 0,
  extraPayments: [],
  active: true,
}

test('un préstamo sin tasa ni corte conserva la cuota y ajusta el día 31 en febrero', () => {
  const days = debtFormDays('loan', '31', '')
  const annualRateEA = debtFormRate('')
  expect(days).toEqual({ paymentDay: 31, cutoffDay: 31 })
  expect(annualRateEA).toBe(0)
  const { rows } = generateDebtSchedule(
    {
      ...loan,
      paymentDay: days.paymentDay!,
      cutoffDay: days.cutoffDay!,
      annualRateEA: annualRateEA!,
    },
    '2026-01-10',
  )
  expect(rows.map((row) => [row.dateISO, row.payment, row.interest])).toEqual([
    ['2026-01-31', 200000, 0],
    ['2026-02-28', 200000, 0],
    ['2026-03-31', 200000, 0],
  ])
})

test('cambiar de tarjeta a préstamo ignora el corte incompleto y conserva el histórico', () => {
  expect(debtFormDays('loan', '9', '', 15)).toEqual({ paymentDay: 9, cutoffDay: 15 })
  expect(debtFormDays('credit_card', '9', '15')).toEqual({ paymentDay: 9, cutoffDay: 15 })
  for (const invalid of ['', '0', '32', '15a', '1.5']) {
    expect(debtFormDays('credit_card', '9', invalid).cutoffDay).toBeNull()
    expect(debtFormDays('loan', invalid, '15').paymentDay).toBeNull()
  }
})

test('la tasa distingue valores omitidos, porcentajes válidos y entradas inválidas', () => {
  expect(debtFormRate('26,8')).toBeCloseTo(0.268)
  expect(debtFormRate('0')).toBe(0)
  expect(debtFormRate('1000')).toBe(10)
  for (const invalid of ['-2', '26x', '1,2.3', '1000.01', 'Infinity', '.'])
    expect(debtFormRate(invalid)).toBeNull()
})

test('editar solo el nombre conserva tasa exacta y estrategia implícita de tarjetas antiguas', () => {
  const card: Debt = { ...loan, kind: 'credit_card', annualRateEA: 0.231234567890123 }
  expect(debtFormRate(ratePercentText(card.annualRateEA), card.annualRateEA)).toBe(
    card.annualRateEA,
  )
  expect(cardStrategyForSave('fixed', card)).toEqual({})
  expect(cardStrategyForSave('full_cycle', card)).toEqual({ paymentStrategy: 'full_cycle' })
  expect(cardStrategyForSave('fixed', { ...card, paymentStrategy: 'minimum_estimated' })).toEqual({
    paymentStrategy: 'fixed',
  })
})
