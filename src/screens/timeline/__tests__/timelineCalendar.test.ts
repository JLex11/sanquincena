import { describe, expect, test } from 'bun:test'
import type { TimelineEvent } from '../../../domain/types'
import {
  activityMonths,
  calendarDayTitle,
  calendarItems,
  monthAnchor,
  monthKeys,
  nearbyActivity,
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
  test('centers the current month from either end without jumping between anchors', () => {
    const months = monthKeys('2025-12', '2027-12')
    for (const start of [0, 3.25, 20.75, 24]) {
      for (let frame = 0; frame <= 16; frame++) {
        const position = start + (12 - start) * (frame / 16)
        const { key, alignment } = monthAnchor(months, position, 75, 152)
        const offset = months.indexOf(key) * 75 - (alignment - 0.5) * 304
        expect(offset).toBeCloseTo(position * 75)
      }
    }
    expect(monthAnchor(months, 12, 75, 152)).toEqual({ key: '2026-12', alignment: 0.5 })
  })

  test('names today and the selected weekday across month boundaries', () => {
    expect(calendarDayTitle('2026-12-31', '2026-12-31')).toBe('Hoy, jueves 31 dic')
    expect(calendarDayTitle('2027-01-01', '2026-12-31')).toBe('Viernes 1 ene')
  })

  test('months include both endpoints across years and leap February', () => {
    expect(monthKeys('2023-12', '2024-03')).toEqual(['2023-12', '2024-01', '2024-02', '2024-03'])
    expect(monthKeys('2024-02', '2024-02')).toEqual(['2024-02'])
    expect(monthKeys('2024-03', '2024-02')).toEqual([])
    const items = build([event('leap', '2024-02-29'), event('next', '2024-03-01')])
    const february = calendarItems(items, 'month', '2024-02', '2024-03-01')
    expect(february).toHaveLength(2)
    expect(february[0]).toMatchObject({ type: 'dayHeader', data: { label: 'Jueves 29 feb' } })
  })

  const events = [
    event('a', '2026-12-15'),
    event('b', '2026-12-15'),
    event('c', '2026-12-17', { kind: 'income', amount: 90_000 }),
    event('d', '2027-01-15'),
  ]

  const today = '2026-12-15'

  test('dots mark only months containing matching movements', () => {
    const items = build(events, { filter: 'expense' })
    expect([...activityMonths(items)]).toEqual(['2026-12', '2027-01'])
    expect([...activityMonths(build(events, { filter: 'income' }))]).toEqual(['2026-12'])
    const empty = build(events, { filter: 'yield' })
    expect(activityMonths(empty).size).toBe(0)
    expect(calendarItems(empty, 'month', '2026-12', today)).toEqual([])
    expect(calendarItems(empty, 'all', '2026-12', today)).toBe(empty)
  })

  test('month groups rows chronologically under one header per day and all restores the list', () => {
    const items = build(events)
    const month = calendarItems(items, 'month', '2026-12', today)
    expect(month.map((item) => [item.type, item.key])).toEqual([
      ['dayHeader', 'day:2026-12-15'],
      ['dayRow', 'event:a'],
      ['dayRow', 'event:b'],
      ['dayHeader', 'day:2026-12-17'],
      ['dayRow', 'event:c'],
    ])
    expect(month[0]?.data).toMatchObject({ label: 'Hoy, martes 15 dic' })
    expect(calendarItems(items, 'all', '2026-12', today)).toBe(items)
  })

  test('a delayed expense appears on its projected day even with a scheduled range', () => {
    const due = '2026-12-31'
    const today = '2027-01-03'
    const items = build([event('late', today, { originalDateISO: due, scheduledDateISO: due })], {
      filter: 'pending',
      range: { startISO: due, endISO: due, scheduled: true },
    })
    expect([...activityMonths(items)]).toEqual(['2027-01'])
    expect(calendarItems(items, 'month', '2026-12', today)).toEqual([])
    expect(calendarItems(items, 'month', '2027-01', today)[1]?.key).toBe('event:late')
  })

  test('selecting a later installment alone does not enable payment out of order', () => {
    const debt = { source: 'debt', debtId: 'loan' } as const
    const items = build([event('first', '2026-12-15', debt), event('second', '2027-01-15', debt)])
    expect(calendarItems(items, 'month', '2026-12', today)[1]).toMatchObject({
      data: { canTogglePaid: true },
    })
    expect(calendarItems(items, 'month', '2027-01', today)[1]).toMatchObject({
      data: { canTogglePaid: false },
    })
  })

  test('empty month suggests the next active month, falling back to the last previous month', () => {
    const months = new Set(['2027-03', '2026-11', '2027-01'])
    expect(nearbyActivity(months, '2026-12')).toBe('2027-01')
    expect(nearbyActivity(months, '2027-04')).toBe('2027-03')
    expect(nearbyActivity(new Set(), '2026-12')).toBeUndefined()
  })
})
