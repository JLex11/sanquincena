import { expect, test } from 'bun:test'
import { createEmptyFinancialState, createSampleFinancialState } from '../../backup'
import { interpretChatMessage } from '../../chat/interpret'
import type { QuerySpec, SingleChatAnswer } from '../../chat/query/types'
import { projectCashFlow } from '../../projection'
import { composeCompound, resolveAnswerView, resolvePresentation } from '..'

function ask(text: string) {
  const todayISO = '2026-12-18'
  const state = createSampleFinancialState(todayISO)
  const projection = projectCashFlow(state, {
    startDateISO: todayISO,
    horizonDays: 210,
    includeTimelineEvents: true,
  })
  const { answer } = interpretChatMessage(text, { todayISO, state, projection })
  if (answer?.kind !== 'compound') throw new Error(text)
  const composition = composeCompound(answer)
  expect(resolvePresentation(resolveAnswerView(answer)).blocks).toEqual(composition.blocks)
  return composition
}

test('links the balance and daily limit in one grid and explains available funds once', () => {
  const { model, blocks } = ask('cuánto tengo y cuánto puedo gastar')
  expect(model.hero?.amount).toBe(1_000_000)
  expect(model.metrics.map((v) => v.amount)).toEqual([6_050_000, 35_714])
  expect(model.rows.map((v) => v.amount)).toEqual([-1_200_000, -3_850_000])
  expect(model.details).toEqual([{ index: 0, label: 'bolsillos' }])
  expect(blocks.map((b) => [b.source, b.inputs])).toEqual([
    ['compound.hero', ['query.2']],
    ['compound.metrics', ['query.1', 'query.2']],
    ['compound.rows', ['query.2']],
    ['compound.details', ['query.1']],
  ])
})

test('keeps liabilities and receivables separate even alongside a net worth and balance', () => {
  const { model, blocks } = ask('saldo, mi patrimonio; deudas\npor cobrar')
  expect(model.hero?.label).toBe('Patrimonio neto')
  expect(model.metrics[0]?.label).toBe('Saldo actual')
  expect(model.comparison.map((v) => v.amount)).toEqual([2_400_000, 350_000])
  expect(blocks.find((b) => b.source === 'compound.comparison')?.inputs).toEqual([
    'query.3',
    'query.4',
  ])
})

function movement(
  kind: 'income' | 'expense',
  amount: number,
  startISO = '2026-12-01',
): SingleChatAnswer {
  return {
    kind: 'metric',
    title: kind,
    overline: 'Dic',
    caption: '',
    amount,
    scope: 'paid',
    filter: { kind, period: { startISO, endISO: '2026-12-18' } },
    detail: { kind: 'movements', periodLabel: 'Dic', rows: [] },
  }
}

function flow(query: Partial<QuerySpec> = {}, startISO?: string) {
  return composeCompound({
    kind: 'compound',
    title: 'Resumen',
    queries: [
      { kind: 'movements', movementKind: 'expense', ...query },
      { kind: 'movements', movementKind: 'income' },
    ],
    answers: [movement('expense', 300, startISO), movement('income', 100)],
  })
}

test('binds both paid ledger totals regardless of the order of the question', () => {
  const todayISO = '2026-12-18'
  const state = createEmptyFinancialState(todayISO)
  state.ledger = [500_000, -300_000].map((amount) => ({
    id: String(amount),
    title: 'Otros',
    category: 'Otros',
    kind: 'rule_payment' as const,
    effectiveDateISO: todayISO,
    recordedDateISO: todayISO,
    amount,
    pocketDeltas: { operating: amount },
    cashAffected: true,
  }))
  for (const text of ['cuánto recibí y cuánto gasté este mes', 'cuánto gasté y recibí este mes']) {
    const { answer } = interpretChatMessage(text, { state, todayISO })
    if (answer?.kind !== 'compound') throw new Error(text)
    expect(composeCompound(answer).model.hero?.amount).toBe(200_000)
  }
})

test('computes signed net from the two paid totals', () => {
  const { model, blocks } = flow()
  expect(model.hero).toMatchObject({ amount: -200, tone: 'negative' })
  expect(blocks[0]?.inputs).toEqual(['query.1', 'query.2'])
  expect(model.comparison.map((v) => v.amount)).toEqual([300, 100])
})

test('avoids netting different periods, filtered totals, measures and pending plans', () => {
  expect(flow({}, '2026-12-02').model.hero).toBeUndefined()
  expect(flow({ category: 'Comida' }).model.hero).toBeUndefined()
  expect(flow({ scope: 'all' }).model.hero).toBeUndefined()
  const { model } = flow({ measure: 'average_daily' })
  expect(model.hero).toBeUndefined()
  expect(model.comparison).toEqual([])
  expect(model.metrics).toHaveLength(2)
})
