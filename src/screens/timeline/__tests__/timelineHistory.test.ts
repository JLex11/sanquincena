import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import type { LedgerEntry, TimelineEvent } from '../../../domain/types'
import { timelineHistory, timelineLedgerEntry } from '../timelineHistory'
import { buildTimelineItems, createTimelineBuildCache, timelineRowText } from '../timelineListItems'

const today = '2026-12-19'
const scheduled = '2026-12-15'
const paidAt = '2026-12-17'
const occurrenceKey = `rent:${scheduled}`

function stateWith(...ledger: LedgerEntry[]) {
  return { ...createEmptyFinancialState(today), ledger }
}

function paymentToggles(events: TimelineEvent[]) {
  const items = buildTimelineItems(events, {
    criteria: { filter: 'all' },
    selectedFilterLabel: 'Todos',
    activeFilterSummary: '',
    scheme: 'light',
    cache: createTimelineBuildCache(),
  })
  return items.flatMap((item) => (item.type === 'eventRow' ? [item.data.canTogglePaid] : []))
}

function entry(id: string, overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id,
    kind: 'rule_payment',
    sourceId: 'rent',
    occurrenceKey,
    effectiveDateISO: paidAt,
    recordedDateISO: today,
    amount: -90_000,
    pocketDeltas: { operating: -90_000 },
    cashAffected: true,
    title: 'Arriendo',
    category: 'Vivienda',
    ...overrides,
  }
}

const paid: TimelineEvent = {
  id: occurrenceKey,
  key: occurrenceKey,
  ruleId: 'rent',
  dateISO: today,
  scheduledDateISO: scheduled,
  originalDateISO: scheduled,
  source: 'rule',
  kind: 'expense',
  title: 'Arriendo',
  category: 'Vivienda',
  amount: -90_000,
  pocketId: 'operating',
  paid: true,
  skipped: false,
  isException: false,
  balanceAfter: 500_000,
}

test('history orders by effective date and reconstructs transfers from pocket deltas', () => {
  const transfer = entry('transfer', {
    kind: 'pocket_transfer',
    occurrenceKey: undefined,
    sourceId: 'saving',
    title: 'Ahorro',
    effectiveDateISO: scheduled,
    amount: 0,
    pocketDeltas: { remunerated: 30_000, operating: -30_000 },
  })
  const state = stateWith(entry('rent'), transfer)
  const events = timelineHistory(state, [], today)
  expect(events.map((e) => e.dateISO)).toEqual([scheduled, paidAt])
  expect(events[0]).toMatchObject({
    kind: 'transfer',
    paid: true,
    amount: 30_000,
    pocketId: 'operating',
    toPocketId: 'remunerated',
  })
  expect(events.map((e) => timelineLedgerEntry(state, e.key)?.id)).toEqual(['transfer', 'rent'])
  expect(timelineLedgerEntry(state, occurrenceKey)).toBeUndefined()
})

test('a reversal removes both rows and invalidates a previously visible detail key', () => {
  const payment = entry('payment')
  const [before] = timelineHistory(stateWith(payment), [], today)
  const state = stateWith(
    payment,
    entry('undo', {
      kind: 'rule_payment_reversal',
      reversesId: payment.id,
      amount: 90_000,
      pocketDeltas: { operating: 90_000 },
    }),
    entry('adjust', { kind: 'balance_adjustment', occurrenceKey: undefined }),
    entry('opening', { kind: 'opening_balance', occurrenceKey: undefined }),
  )
  expect(timelineHistory(state, [], today)).toEqual([])
  expect(timelineLedgerEntry(state, before!.key)).toBeUndefined()
})

test('a paid projected rule keeps its detail key and appears once on its actual payment day', () => {
  const state = stateWith(entry('payment'))
  const events = timelineHistory(state, [paid], today)
  expect(events).toHaveLength(1)
  expect(events[0]).toMatchObject({
    key: occurrenceKey,
    dateISO: paidAt,
    scheduledDateISO: scheduled,
  })
  expect(paid.dateISO).toBe(today)
})

test('a non-cash card purchase and its projected plan appear only once', () => {
  const state = stateWith(
    entry('purchase', {
      kind: 'card_purchase',
      occurrenceKey: undefined,
      sourceId: 'card',
      cardDebtId: 'card',
      sourceRecordId: 'plan',
      cashAffected: false,
      pocketDeltas: {},
    }),
  )
  const plan: TimelineEvent = {
    ...paid,
    source: 'card_purchase',
    key: 'card_purchase:card:plan',
    debtId: 'card',
    cardPlanId: 'plan',
    ruleId: undefined,
    scheduledDateISO: paidAt,
    originalDateISO: paidAt,
  }
  const events = timelineHistory(state, [plan], today)
  expect(events).toHaveLength(1)
  expect(events[0]).toMatchObject({ key: plan.key, dateISO: paidAt })
})

test('a legacy payment with an unknown projected amount can still show its receipt', () => {
  const state = stateWith(entry('payment'))
  const events = timelineHistory(
    state,
    [{ ...paid, amount: 0, historicalAmountUnknown: true }],
    today,
  )
  expect(events).toHaveLength(1)
  expect(events[0]?.amount).toBe(-90_000)
  expect(timelineLedgerEntry(state, events[0]!.key)?.id).toBe('payment')
})

test('legacy payments fall back to the scheduled date while unpaid arrears stay on today', () => {
  const state = createEmptyFinancialState(today)
  delete state.ledger
  const pending = { ...paid, paid: false, ruleId: 'overdue', key: `overdue:${scheduled}` }
  const events = timelineHistory(state, [pending, paid], today)
  expect(events[0]?.estimatedDate).toBe(true)
  expect(events.map((e) => [e.key, e.dateISO])).toEqual([
    [paid.key, scheduled],
    [pending.key, today],
  ])
})

test('the day, month and detail labels use the effective payment date', () => {
  const events = timelineHistory(stateWith(entry('payment')), [paid], today)
  const items = buildTimelineItems(events, {
    criteria: { filter: 'expense', range: { startISO: paidAt, endISO: paidAt } },
    selectedFilterLabel: 'Gastos',
    activeFilterSummary: '',
    scheme: 'light',
    cache: createTimelineBuildCache(),
  })
  const row = items.find((item) => item.type === 'eventRow')
  if (!row) throw new Error('Missing recorded payment')
  const text = timelineRowText(row.data)
  expect(text.dateShort).toBe('17 Dic')
  expect(text.subtitle).toContain('Previsto 15 Dic')
  expect(text.detailA11yLabel).toContain('17 Dic')
})

test('an occurrence paid in parts shows each payment without repeating the projected total', () => {
  const state = stateWith(
    entry('part1', {
      effectiveDateISO: scheduled,
      amount: -40_000,
      pocketDeltas: { operating: -40_000 },
    }),
    entry('part2', { amount: -50_000, pocketDeltas: { operating: -50_000 } }),
  )
  const events = timelineHistory(state, [paid], today)
  expect(events.map((e) => [e.dateISO, e.amount])).toEqual([
    [scheduled, -40_000],
    [paidAt, -50_000],
  ])
  expect(new Set(events.map((e) => e.key)).size).toBe(2)
  expect(paymentToggles(events)).toEqual([false, false])
})

test('a past debt payment never takes the toggle from the first projected installment', () => {
  const state = stateWith(
    entry('previous', { kind: 'debt_payment', sourceId: 'loan', occurrenceKey: undefined }),
  )
  const installments = [today, '2027-01-19'].map(
    (dateISO): TimelineEvent => ({
      ...paid,
      source: 'debt',
      debtId: 'loan',
      ruleId: undefined,
      paid: false,
      key: `debt:loan:${dateISO}`,
      dateISO,
      scheduledDateISO: dateISO,
      originalDateISO: dateISO,
    }),
  )
  expect(paymentToggles(timelineHistory(state, installments, today))).toEqual([false, true, false])
})
