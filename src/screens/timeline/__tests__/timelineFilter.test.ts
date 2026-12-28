import { describe, expect, test } from 'bun:test'
import type { TimelineEvent } from '../../../domain/types'
import {
  matchesTimelineFilter,
  type TimelineFilterCriteria,
  timelineRouteParams,
} from '../timelineFilter'

test('detail pane keeps scheduled range and clears stale link filters when merged', () => {
  const range = { startISO: '2026-11-01', endISO: '2026-11-30', scheduled: true }
  const current = {
    filter: 'expense',
    range,
    category: 'Comida',
    recordStatus: 'pending',
    monthKey: '2026-11',
    overdueBeforeISO: '2026-11-19',
  } as const
  const route = { linkId: 'sidebar-1', ...timelineRouteParams(current) }
  expect(route.initialRange).toEqual(range)
  expect(route.initialFilter).toBe('expense')
  const cleared = { ...route, ...timelineRouteParams({ filter: 'all' }) }
  expect(cleared.linkId).toBe('sidebar-1')
  expect(cleared.initialFilter).toBe('all')
  expect(cleared.initialRange).toBeUndefined()
  expect(cleared.initialRecordStatus).toBeUndefined()
  expect(cleared.initialMonthKey).toBeUndefined()
  expect(cleared.initialCategory).toBeUndefined()
  expect(cleared.initialSearch).toBeUndefined()
  expect(cleared.initialPocketId).toBeUndefined()
  expect(cleared.initialOverdueBeforeISO).toBeUndefined()
})

test('matchesTimelineFilter filters by pocketId and clears via timelineRouteParams', () => {
  const nequiEvent = makeEvent({ pocketId: 'nequi' })
  const opEvent = makeEvent({ pocketId: 'operating' })
  expect(matchesTimelineFilter(nequiEvent, { filter: 'all', pocketId: 'nequi' })).toBe(true)
  expect(matchesTimelineFilter(opEvent, { filter: 'all', pocketId: 'nequi' })).toBe(false)
  expect(timelineRouteParams({ filter: 'all', pocketId: 'nequi' }).initialPocketId).toBe('nequi')
  expect(timelineRouteParams({ filter: 'all' }).initialPocketId).toBeUndefined()
})

test('matchesTimelineFilter filters titles by normalized search query', () => {
  const event = makeEvent({ title: 'Éxito Almuerzo Ejecutivo' })
  expect(matchesTimelineFilter(event, { filter: 'all', search: 'exito' })).toBe(true)
  expect(matchesTimelineFilter(event, { filter: 'all', search: 'almuerzo exito' })).toBe(true)
  expect(matchesTimelineFilter(event, { filter: 'all', search: 'rappi' })).toBe(false)
  expect(matchesTimelineFilter(event, { filter: 'all', search: '   ' })).toBe(true)
  expect(timelineRouteParams({ filter: 'expense', search: 'Rappi' }).initialSearch).toBe('Rappi')
})

function makeEvent(overrides: Partial<TimelineEvent> = {}): TimelineEvent {
  return {
    id: 'event-1',
    key: 'rule:1:2026-11-05',
    dateISO: '2026-11-05',
    scheduledDateISO: '2026-11-05',
    originalDateISO: '2026-11-05',
    source: 'rule',
    kind: 'expense',
    title: 'Mercado',
    category: 'Comida',
    amount: -50000,
    pocketId: 'operating',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 1000000,
    ...overrides,
  }
}

const allCriteria: TimelineFilterCriteria = { filter: 'all' }

test('due today excludes payments carried over, while projection ranges keep them', () => {
  const range = { startISO: '2026-11-06', endISO: '2026-11-06' }
  const overdue = makeEvent({ dateISO: range.startISO })
  expect(matchesTimelineFilter(overdue, { ...allCriteria, range })).toBe(true)
  const due = { ...allCriteria, range: { ...range, scheduled: true } }
  expect(matchesTimelineFilter(overdue, due)).toBe(false)
  expect(matchesTimelineFilter({ ...overdue, scheduledDateISO: range.startISO }, due)).toBe(true)
})

test('Hoy links to unpaid overdue outflows by scheduled date, even when rolled forward', () => {
  const criteria = { ...allCriteria, overdueBeforeISO: '2026-11-06' }
  const event = makeEvent({ dateISO: '2026-11-06' })
  expect(matchesTimelineFilter(event, criteria)).toBe(true)
  for (const change of [
    { paid: true },
    { skipped: true },
    { scheduledDateISO: '2026-11-06' },
    { kind: 'income' as const },
  ]) {
    expect(matchesTimelineFilter({ ...event, ...change }, criteria)).toBe(false)
  }
})

describe('matchesTimelineFilter · empty criteria', () => {
  test('an event with no extra criteria matches the all filter', () => {
    expect(matchesTimelineFilter(makeEvent(), allCriteria)).toBe(true)
  })

  test('blank category and empty range object are ignored', () => {
    expect(
      matchesTimelineFilter(makeEvent(), {
        filter: 'all',
        category: '   ',
      }),
    ).toBe(true)
  })
})

describe('matchesTimelineFilter · type filter', () => {
  test('income keeps only income events', () => {
    const criteria: TimelineFilterCriteria = { filter: 'income' }
    expect(matchesTimelineFilter(makeEvent({ kind: 'income' }), criteria)).toBe(true)
    expect(matchesTimelineFilter(makeEvent({ kind: 'expense' }), criteria)).toBe(false)
    expect(matchesTimelineFilter(makeEvent({ kind: 'transfer' }), criteria)).toBe(false)
  })

  test('expense keeps only expense events', () => {
    const criteria: TimelineFilterCriteria = { filter: 'expense' }
    expect(matchesTimelineFilter(makeEvent({ kind: 'expense' }), criteria)).toBe(true)
    expect(matchesTimelineFilter(makeEvent({ kind: 'income' }), criteria)).toBe(false)
    expect(matchesTimelineFilter(makeEvent({ kind: 'transfer' }), criteria)).toBe(false)
  })
})

describe('matchesTimelineFilter · pending filter', () => {
  const criteria: TimelineFilterCriteria = { filter: 'pending' }

  test('keeps unpaid, unskipped non-yield events', () => {
    expect(matchesTimelineFilter(makeEvent(), criteria)).toBe(true)
  })

  test('drops paid events', () => {
    expect(matchesTimelineFilter(makeEvent({ paid: true }), criteria)).toBe(false)
  })

  test('drops skipped events', () => {
    expect(matchesTimelineFilter(makeEvent({ skipped: true }), criteria)).toBe(false)
  })

  test('drops estimated yield events even when unpaid', () => {
    expect(matchesTimelineFilter(makeEvent({ source: 'yield', kind: 'income' }), criteria)).toBe(
      false,
    )
  })

  test('keeps unpaid debts and receivables', () => {
    expect(matchesTimelineFilter(makeEvent({ source: 'debt' }), criteria)).toBe(true)
    expect(matchesTimelineFilter(makeEvent({ source: 'receivable' }), criteria)).toBe(true)
  })
})

describe('matchesTimelineFilter · month', () => {
  test('matches the month portion of dateISO', () => {
    expect(
      matchesTimelineFilter(makeEvent({ dateISO: '2026-11-30' }), {
        filter: 'all',
        monthKey: '2026-11',
      }),
    ).toBe(true)
  })

  test('rejects events from another month', () => {
    expect(
      matchesTimelineFilter(makeEvent({ dateISO: '2026-12-01' }), {
        filter: 'all',
        monthKey: '2026-11',
      }),
    ).toBe(false)
  })
})

describe('matchesTimelineFilter · range', () => {
  const range = { startISO: '2026-11-05', endISO: '2026-11-10' }

  test('includes both range boundaries', () => {
    expect(
      matchesTimelineFilter(makeEvent({ dateISO: '2026-11-05' }), { filter: 'all', range }),
    ).toBe(true)
    expect(
      matchesTimelineFilter(makeEvent({ dateISO: '2026-11-10' }), { filter: 'all', range }),
    ).toBe(true)
  })

  test('rejects dates before the start and after the end', () => {
    expect(
      matchesTimelineFilter(makeEvent({ dateISO: '2026-11-04' }), { filter: 'all', range }),
    ).toBe(false)
    expect(
      matchesTimelineFilter(makeEvent({ dateISO: '2026-11-11' }), { filter: 'all', range }),
    ).toBe(false)
  })

  test('uses dateISO, not scheduledDateISO, for the range check', () => {
    expect(
      matchesTimelineFilter(makeEvent({ dateISO: '2026-11-06', scheduledDateISO: '2026-12-20' }), {
        filter: 'all',
        range,
      }),
    ).toBe(true)
  })
})

describe('matchesTimelineFilter · category', () => {
  test('matches case-insensitively and trims the criteria', () => {
    expect(
      matchesTimelineFilter(makeEvent({ category: 'Comida' }), {
        filter: 'all',
        category: '  comida  ',
      }),
    ).toBe(true)
    expect(
      matchesTimelineFilter(makeEvent({ category: 'COMIDA' }), {
        filter: 'all',
        category: 'Comida',
      }),
    ).toBe(true)
  })

  test('matches ignoring accents on either side', () => {
    expect(
      matchesTimelineFilter(makeEvent({ category: 'Educación' }), {
        filter: 'all',
        category: 'educacion',
      }),
    ).toBe(true)
    expect(
      matchesTimelineFilter(makeEvent({ category: 'Salud' }), {
        filter: 'all',
        category: 'SALÚD',
      }),
    ).toBe(true)
  })

  test('rejects a different category', () => {
    expect(
      matchesTimelineFilter(makeEvent({ category: 'Comida' }), {
        filter: 'all',
        category: 'Transporte',
      }),
    ).toBe(false)
  })
})

describe('matchesTimelineFilter · combined criteria', () => {
  test('requires every criterion to match', () => {
    const criteria: TimelineFilterCriteria = {
      filter: 'expense',
      monthKey: '2026-11',
      category: 'comida',
      range: { startISO: '2026-11-01', endISO: '2026-11-30' },
    }
    expect(matchesTimelineFilter(makeEvent(), criteria)).toBe(true)
    expect(matchesTimelineFilter(makeEvent({ kind: 'income' }), criteria)).toBe(false)
    expect(matchesTimelineFilter(makeEvent({ dateISO: '2026-12-05' }), criteria)).toBe(false)
    expect(matchesTimelineFilter(makeEvent({ category: 'Transporte' }), criteria)).toBe(false)
    expect(
      matchesTimelineFilter(makeEvent({ paid: true }), { ...criteria, filter: 'pending' }),
    ).toBe(false)
  })

  test('a single mismatching criterion rejects an otherwise matching event', () => {
    expect(
      matchesTimelineFilter(makeEvent({ category: 'Comida' }), {
        filter: 'all',
        monthKey: '2026-12',
        category: 'Comida',
      }),
    ).toBe(false)
  })
})

describe('matchesTimelineFilter · record status', () => {
  test('paid keeps only paid events', () => {
    const criteria: TimelineFilterCriteria = { filter: 'all', recordStatus: 'paid' }
    expect(matchesTimelineFilter(makeEvent({ paid: true }), criteria)).toBe(true)
    expect(matchesTimelineFilter(makeEvent({ paid: false }), criteria)).toBe(false)
  })

  test('pending keeps only unpaid, unskipped non-yield events', () => {
    const criteria: TimelineFilterCriteria = { filter: 'all', recordStatus: 'pending' }
    expect(matchesTimelineFilter(makeEvent(), criteria)).toBe(true)
    expect(matchesTimelineFilter(makeEvent({ paid: true }), criteria)).toBe(false)
    expect(matchesTimelineFilter(makeEvent({ skipped: true }), criteria)).toBe(false)
    expect(matchesTimelineFilter(makeEvent({ source: 'yield' }), criteria)).toBe(false)
  })
})

describe('matchesTimelineFilter · yield filter', () => {
  const criteria: TimelineFilterCriteria = { filter: 'yield' }

  test('keeps only yield events', () => {
    expect(matchesTimelineFilter(makeEvent({ source: 'yield', kind: 'income' }), criteria)).toBe(
      true,
    )
    expect(matchesTimelineFilter(makeEvent({ source: 'rule' }), criteria)).toBe(false)
    expect(matchesTimelineFilter(makeEvent({ source: 'debt' }), criteria)).toBe(false)
    expect(matchesTimelineFilter(makeEvent({ source: 'receivable' }), criteria)).toBe(false)
    expect(matchesTimelineFilter(makeEvent({ source: 'transfer' }), criteria)).toBe(false)
  })

  test('keeps estimated yields regardless of paid or skipped state', () => {
    expect(matchesTimelineFilter(makeEvent({ source: 'yield', paid: true }), criteria)).toBe(true)
    expect(matchesTimelineFilter(makeEvent({ source: 'yield', skipped: true }), criteria)).toBe(
      true,
    )
  })

  test('pending rejects yield events', () => {
    expect(
      matchesTimelineFilter(makeEvent({ source: 'yield', kind: 'income' }), { filter: 'pending' }),
    ).toBe(false)
  })

  test('all still includes yield events alongside regular ones', () => {
    expect(matchesTimelineFilter(makeEvent({ source: 'yield', kind: 'income' }), allCriteria)).toBe(
      true,
    )
    expect(matchesTimelineFilter(makeEvent({ source: 'rule' }), allCriteria)).toBe(true)
  })

  test('combines with month and range criteria', () => {
    expect(
      matchesTimelineFilter(makeEvent({ source: 'yield', dateISO: '2026-11-05' }), {
        filter: 'yield',
        monthKey: '2026-11',
      }),
    ).toBe(true)
    expect(
      matchesTimelineFilter(makeEvent({ source: 'yield', dateISO: '2026-11-05' }), {
        filter: 'yield',
        monthKey: '2026-12',
      }),
    ).toBe(false)
    expect(
      matchesTimelineFilter(makeEvent({ source: 'yield', dateISO: '2026-11-05' }), {
        filter: 'yield',
        range: { startISO: '2026-11-01', endISO: '2026-11-30' },
      }),
    ).toBe(true)
  })
})
