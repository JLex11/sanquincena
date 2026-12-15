import { expect, test } from 'bun:test'
import type { TimelineEvent } from '../../../domain/types'
import { planOverview } from '../planOverview'

const today = '2026-12-15'
const payment = {
  dateISO: today,
  scheduledDateISO: today,
  kind: 'expense',
  amount: -18000,
  source: 'rule',
} as TimelineEvent

test('empty, paid or skipped items and internal transfers do not forecast a balance change', () => {
  expect(planOverview([], today)).toEqual({ upcoming: [], hasCashFlow: false })
  const transfer = { ...payment, kind: 'transfer' } as const
  expect(
    planOverview([{ ...payment, paid: true }, { ...payment, skipped: true }, transfer], today),
  ).toEqual({ upcoming: [transfer], hasCashFlow: false })
})

test('interest and overdue payments affect the estimate without displacing upcoming payments', () => {
  const overdue = { ...payment, scheduledDateISO: '2026-12-14' }
  const interest = { ...payment, kind: 'income', source: 'yield', amount: 15 } as const
  expect(planOverview([interest, overdue], today)).toEqual({ upcoming: [], hasCashFlow: true })
  const later = { ...payment, dateISO: '2026-12-18', scheduledDateISO: '2026-12-18' }
  expect(
    planOverview([interest, overdue, later, payment, { ...later, dateISO: '2026-12-20' }], today)
      .upcoming,
  ).toEqual([payment, later])
})
