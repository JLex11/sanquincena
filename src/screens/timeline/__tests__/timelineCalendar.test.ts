import { describe, expect, test } from 'bun:test'
import type { TimelineEvent } from '../../../domain/types'
import {
  activityDates,
  calendarDayTitle,
  calendarItems,
  nearbyActivity,
  weekDates,
} from '../timelineCalendarModel'
import type { TimelineFilterCriteria } from '../timelineFilter'
import { buildTimelineItems, createTimelineBuildCache } from '../timelineListItems'

function event(
  key: string,
  dateISO: string,
  overrides: Partial<TimelineEvent> = {},
): TimelineEvent {
  return {
    key,
    id: key,
    dateISO,
    originalDateISO: dateISO,
    scheduledDateISO: dateISO,
    source: 'rule',
    title: 'Mercado',
    category: 'Comida',
    kind: 'expense',
    amount: -50_000,
    pocketId: 'operating',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 100_000,
    ...overrides,
  }
}

function build(events: TimelineEvent[], criteria: TimelineFilterCriteria = { filter: 'all' }) {
  return buildTimelineItems(events, {
    criteria,
    selectedFilterLabel: criteria.filter,
    activeFilterSummary: '',
    scheme: 'light',
    cache: createTimelineBuildCache(),
  })
}

describe('timeline calendar', () => {
  test('names today and the selected weekday across month boundaries', () => {
    expect(calendarDayTitle('2026-12-31', '2026-12-31')).toBe('Hoy, jueves 31 dic')
    expect(calendarDayTitle('2027-01-01', '2026-12-31')).toBe('Viernes 1 ene')
  })

  test('Monday and Sunday resolve to the same week across a year boundary', () => {
    const week = weekDates('2026-12-28')
    expect(week).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ])
    expect(weekDates('2027-01-03')).toEqual(week)
    expect(weekDates('2024-03-01')[3]).toBe('2024-02-29')
  })

  const events = [
    event('a', '2026-12-15'),
    event('b', '2026-12-15'),
    event('c', '2026-12-17', { kind: 'income', amount: 90_000 }),
    event('d', '2027-01-15'),
  ]

  test('dots mark each matching date once and ignore headers and empty filter results', () => {
    const items = build(events, { filter: 'expense' })
    expect([...activityDates(items)]).toEqual(['2026-12-15', '2027-01-15'])
    const empty = build(events, { filter: 'yield' })
    expect(activityDates(empty).size).toBe(0)
    expect(calendarItems(empty, 'day', '2026-12-15')).toEqual([])
    expect(calendarItems(empty, 'all', '2026-12-15')).toBe(empty)
  })

  test('day keeps row order, month keeps its header, and all restores the original list', () => {
    const items = build(events)
    const day = '2026-12-15'
    expect(calendarItems(items, 'day', day).map((item) => item.key)).toEqual(['event:a', 'event:b'])
    expect(calendarItems(items, 'day', '2026-12-16')).toEqual([])
    expect(calendarItems(items, 'month', day).map((item) => item.key)).toEqual([
      'month:2026-12',
      'event:a',
      'event:b',
      'event:c',
    ])
    expect(calendarItems(items, 'all', day)).toBe(items)
  })

  test('a delayed expense appears on its projected day even with a scheduled range', () => {
    const due = '2026-12-31'
    const today = '2027-01-03'
    const items = build([event('late', today, { originalDateISO: due, scheduledDateISO: due })], {
      filter: 'pending',
      range: { startISO: due, endISO: due, scheduled: true },
    })
    expect([...activityDates(items)]).toEqual([today])
    expect(calendarItems(items, 'day', due)).toEqual([])
    expect(calendarItems(items, 'day', today)[0]?.key).toBe('event:late')
  })

  test('selecting a later installment alone does not enable payment out of order', () => {
    const debt = { source: 'debt', debtId: 'loan' } as const
    const items = build([event('first', '2026-12-15', debt), event('second', '2027-01-15', debt)])
    expect(calendarItems(items, 'day', '2026-12-15')[0]).toMatchObject({
      data: { canTogglePaid: true },
    })
    expect(calendarItems(items, 'day', '2027-01-15')[0]).toMatchObject({
      data: { canTogglePaid: false },
    })
  })

  test('empty day suggests next activity, then latest previous date if there is no next', () => {
    const dates = new Set(['2027-01-15', '2026-12-15', '2027-01-01'])
    expect(nearbyActivity(dates, '2026-12-16')).toBe('2027-01-01')
    expect(nearbyActivity(dates, '2027-01-20')).toBe('2027-01-15')
    expect(nearbyActivity(new Set(), '2026-12-16')).toBeUndefined()
  })
})
