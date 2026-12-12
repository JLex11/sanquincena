import { describe, expect, test } from 'bun:test'
import type { TimelineEvent } from '../../../domain/types'
import { nextTimelineEvents } from '../timelinePreview'

function event(dateISO: string, skipped = false): TimelineEvent {
  return { dateISO, skipped } as TimelineEvent
}

describe('nextTimelineEvents', () => {
  test('keeps upcoming events soonest first and caps the count', () => {
    const events = [
      event('2026-12-20'),
      event('2026-12-11'),
      event('2026-12-15'),
      event('2027-01-02'),
    ]
    expect(nextTimelineEvents(events, '2026-12-11', 2).map((e) => e.dateISO)).toEqual([
      '2026-12-11',
      '2026-12-15',
    ])
  })

  test('drops past and skipped events, keeps today', () => {
    const events = [event('2026-12-10'), event('2026-12-11', true), event('2026-12-11')]
    expect(nextTimelineEvents(events, '2026-12-11', 3).map((e) => e.dateISO)).toEqual([
      '2026-12-11',
    ])
  })

  test('empty when nothing is upcoming, and count 0 short-circuits', () => {
    expect(nextTimelineEvents([event('2026-12-01')], '2026-12-11', 3)).toEqual([])
    expect(nextTimelineEvents([event('2026-12-12')], '2026-12-11', 0)).toEqual([])
  })

  test('does not mutate the input order', () => {
    const events = [event('2026-12-20'), event('2026-12-12')]
    nextTimelineEvents(events, '2026-12-11', 2)
    expect(events.map((e) => e.dateISO)).toEqual(['2026-12-20', '2026-12-12'])
  })
})
