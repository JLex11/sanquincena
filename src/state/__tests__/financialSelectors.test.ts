import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import { daysInTwelveMonthHorizon } from '../../domain/format'
import type { ProjectionResult } from '../../domain/types'
import {
  ledgerFromState,
  memoizeFinancialSelector,
  resolveProjectionError,
  resolveProjectionHorizonDays,
  resolveYearHorizonDays,
} from '../financialSelectors'

function projectionWithError(error?: string): ProjectionResult {
  return {
    ...(error !== undefined ? { error } : {}),
    points: [],
    timelineEvents: [],
    floorBreaches: [],
    lowestPoint: null,
    projectedEndTotal: 0,
    projectedTotalInterestEarned: 0,
  }
}

describe('financialSelectors pure helpers', () => {
  test('shares a calculation across screens and keeps frozen profile snapshots separate', () => {
    const personal = createEmptyFinancialState('2026-01-01')
    const business = createEmptyFinancialState('2026-01-01')
    const events: string[] = []
    let calls = 0
    const derive = memoizeFinancialSelector(
      (state, timeline: string[], today: string, until: string) => {
        calls += 1
        return { state, timeline, today, until }
      },
    )
    const first = derive(personal, events, '2026-01-01', '2026-01-15')
    expect(derive(personal, events, '2026-01-01', '2026-01-15')).toBe(first)
    expect(derive(business, events, '2026-01-01', '2026-01-15').state).toBe(business)
    expect(derive(personal, events, '2026-01-01', '2026-01-15')).toBe(first)
    expect(calls).toBe(2)
    expect(derive(personal, events, '2026-01-02', '2026-01-15').today).toBe('2026-01-02')
    expect(derive(personal, events, '2026-01-02', '2026-01-30').until).toBe('2026-01-30')
    const newTimeline: string[] = []
    expect(derive(personal, newTimeline, '2026-01-02', '2026-01-30').timeline).toBe(newTimeline)
    expect(calls).toBe(5)
  })

  test('resolves the preference horizon and the calendar twelve-month window independently', () => {
    expect(resolveProjectionHorizonDays({ defaultHorizonDays: 90 }, '2026-01-01')).toBe(90)
    expect(resolveProjectionHorizonDays({ defaultHorizonDays: 365 }, '2026-01-01')).toBe(
      daysInTwelveMonthHorizon('2026-01-01'),
    )
    expect(resolveYearHorizonDays('2026-01-01')).toBe(daysInTwelveMonthHorizon('2026-01-01'))
    // Leap year: the window is the calendar year after the start date.
    expect(resolveProjectionHorizonDays({ defaultHorizonDays: 365 }, '2024-01-01')).toBe(366)
    expect(resolveYearHorizonDays('2024-01-01')).toBe(366)
  })

  test('surfaces the requested projection error first and falls back to the year projection', () => {
    expect(
      resolveProjectionError(projectionWithError('preference'), projectionWithError('year')),
    ).toBe('preference')
    expect(resolveProjectionError(projectionWithError(), projectionWithError('year'))).toBe('year')
    expect(resolveProjectionError(projectionWithError(), projectionWithError())).toBeUndefined()
  })

  test('reads the ledger without inventing a new array when the document has none', () => {
    const withLedger = createEmptyFinancialState('2026-01-01')
    withLedger.ledger = [
      {
        id: 'le-1',
        kind: 'opening_balance',
        effectiveDateISO: '2026-01-01',
        recordedDateISO: '2026-01-01',
        amount: 0,
        pocketDeltas: {},
        cashAffected: true,
        title: 'Apertura',
        category: 'Apertura',
      },
    ]
    expect(ledgerFromState(withLedger)).toBe(withLedger.ledger)

    const withoutLedger = createEmptyFinancialState('2026-01-01')
    delete withoutLedger.ledger
    expect(ledgerFromState(withoutLedger)).toBe(ledgerFromState(withoutLedger))
    expect(ledgerFromState(withoutLedger)).toHaveLength(0)
  })
})
