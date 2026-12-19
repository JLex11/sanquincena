import { describe, expect, test } from 'bun:test'
import { createSampleFinancialState } from '../../../backup'
import { projectCashFlow } from '../../../projection'
import { interpretChatMessage } from '../../interpret'
import { firstAffordableMonthIndex } from '../financialInsights'

const TODAY = '2026-12-18'

function createFixture() {
  const state = createSampleFinancialState(TODAY)
  state.debts.push({
    ...state.debts[0]!,
    id: 'sample-debt-2',
    name: 'Crédito Comfama',
    kind: 'loan',
    balance: 950_000,
    monthlyPayment: 160_000,
    annualRateEA: 0.245,
    cutoffDay: 1,
    paymentDay: 28,
    extraPayments: [],
    active: true,
  })
  const projection = projectCashFlow(state, {
    startDateISO: TODAY,
    horizonDays: 210,
    includeTimelineEvents: true,
  })
  return { state, projection }
}

describe('new financial insight queries', () => {
  const { state, projection } = createFixture()
  const run = (text: string) => interpretChatMessage(text, { todayISO: TODAY, state, projection })

  test('routes and builds affordability answer for purchase planning', () => {
    const res = run('cuando puedo comprar algo de 2 millones')
    expect(res.query?.kind).toBe('affordability')
    expect(res.query?.whatIfAmount).toBe(2_000_000)
    expect(res.answer?.kind).toBe('metric')
    if (res.answer?.kind !== 'metric' || res.answer.detail?.kind !== 'affordability') return
    expect(res.answer.detail.targetAmount).toBe(2_000_000)
    expect(res.answer.detail.months).toHaveLength(6)
    expect(
      firstAffordableMonthIndex(
        [{ closingBalance: 1_000_000 }, { closingBalance: 3_000_000 }],
        2_000_000,
        500_000,
      ),
    ).toBe(1)
    expect(firstAffordableMonthIndex([{ closingBalance: 1_000_000 }], 2_000_000, 0)).toBe(-1)
  })

  test('routes and builds net worth snapshot', () => {
    const res = run('cual es mi patrimonio')
    expect(res.query?.kind).toBe('net_worth')
    expect(res.answer?.kind).toBe('metric')
    if (res.answer?.kind !== 'metric' || res.answer.detail?.kind !== 'net_worth') return
    expect(res.answer.detail.availableTotal).toBe(6_050_000)
    expect(res.answer.detail.debtsTotal).toBeGreaterThan(0)
    expect(res.answer.detail.receivablesTotal).toBe(350_000)
    expect(res.answer.detail.monthlyIncome).toBe(4_600_000)
    expect(res.answer.amount).toBe(
      res.answer.detail.availableTotal +
        res.answer.detail.receivablesTotal -
        res.answer.detail.debtsTotal,
    )
  })

  test('routes and builds descending rate comparison between debts and pockets', () => {
    const res = run('que deuda tiene mas interes')
    expect(res.query?.kind).toBe('rate_comparison')
    expect(res.answer?.kind).toBe('metric')
    if (res.answer?.kind !== 'metric' || res.answer.detail?.kind !== 'rate_comparison') return
    const rows = res.answer.detail.rows
    expect(rows.length).toBeGreaterThanOrEqual(2)
    expect(rows[0]!.tone).toBe('debt')
    expect(rows.some((row) => row.tone === 'pocket')).toBe(true)
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i - 1]!.rateEA).toBeGreaterThanOrEqual(rows[i]!.rateEA)
    }
  })

  test('routes and builds monthly income split', () => {
    const res = run('como se reparte mi salario')
    expect(res.query?.kind).toBe('income_split')
    expect(res.answer?.kind).toBe('metric')
    if (res.answer?.kind !== 'metric' || res.answer.detail?.kind !== 'income_split') return
    expect(res.answer.detail.monthlyIncome).toBe(4_600_000)
    expect(res.answer.detail.debtPayments).toBe(610_000)
    expect(res.answer.detail.surplusWithoutDebts).toBe(
      res.answer.detail.monthlyIncome - res.answer.detail.recurringExpenses,
    )
    expect(res.answer.detail.surplus).toBe(
      res.answer.detail.surplusWithoutDebts - res.answer.detail.debtPayments,
    )
  })
})
