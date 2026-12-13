import { expect, test } from 'bun:test'
import { createSampleFinancialState } from '../../../domain/backup'
import { planDebtSummary } from '../debtSummary'

const anchor = '2026-12-13'
const card = createSampleFinancialState(anchor).debts[0]!

test('Plan shows the exact adjusted statement instead of the recurring payment', () => {
  const adjusted = {
    ...card,
    currentStatementOverride: { amount: 491674, dueDateISO: '2027-01-05' },
  }
  expect(planDebtSummary([card], anchor).subtitle).toContain('Próxima cuota $450.000')
  expect(planDebtSummary([adjusted], anchor).subtitle).toContain('Próxima cuota $491.674')
  expect(
    planDebtSummary([{ ...adjusted, scheduleStartDateISO: '2027-01-06' }], anchor).subtitle,
  ).toContain('Próxima cuota $450.000')
})

test('sums one installment per active debt, including deferred purchases and capped final payments', () => {
  const deferred = {
    ...card,
    monthlyPayment: 0,
    installmentPlans: [
      {
        id: 'purchase',
        title: 'Compra',
        category: 'Compras',
        purchaseDateISO: anchor,
        firstDueDateISO: '2027-03-05',
        principalAmount: card.balance,
        remainingPrincipal: card.balance,
        installmentsTotal: 4,
        installmentsPaid: 0,
        interestFree: true,
      },
    ],
  }
  const last = { ...card, id: 'loan', kind: 'loan' as const, balance: 25000, annualRateEA: 0 }
  const result = planDebtSummary([deferred, last, { ...card, id: 'old', active: false }], anchor)
  expect(result.count).toBe(2)
  expect(result.subtitle).toContain('Suma de próximas cuotas $625.000')
})

test('settled debts do not advertise a payment', () => {
  expect(planDebtSummary([{ ...card, balance: 0 }], anchor)).toEqual({
    count: 0,
    subtitle: 'Cuotas, abonos y cobros',
  })
})
