import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import { daysInTwelveMonthHorizon } from '../../domain/format'
import type { ProjectionResult } from '../../domain/types'
import {
  ledgerFromState,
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
        operatingDelta: 0,
        remuneratedDelta: 0,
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
