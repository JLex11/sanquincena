import { describe, expect, test } from 'bun:test'
import { answerFilterToTimelineParams } from '../assistantFilterLink'

describe('answerFilterToTimelineParams', () => {
  test('maps movement kind and range in the same month', () => {
    const params = answerFilterToTimelineParams({
      kind: 'expense',
      period: { startISO: '2026-12-01', endISO: '2026-12-04' },
    })
    expect(params).toEqual({
      initialFilter: 'expense',
      initialRange: { startISO: '2026-12-01', endISO: '2026-12-04' },
      initialMonthKey: '2026-12',
    })
  })

  test('maps registered answers to the pending filter', () => {
    const params = answerFilterToTimelineParams({
      kind: 'expense',
      scope: 'registered',
      period: { startISO: '2026-12-01', endISO: '2026-12-31' },
    })
    expect(params.initialFilter).toBe('pending')
    expect(params.initialRecordStatus).toBe('pending')
  })

  test('marks a paid scope as paid in the timeline', () => {
    const params = answerFilterToTimelineParams({
      kind: 'expense',
      scope: 'paid',
      period: { startISO: '2026-12-01', endISO: '2026-12-04' },
    })
    expect(params.initialRecordStatus).toBe('paid')
  })

  test('keeps category and cross-month ranges without a month key', () => {
    const params = answerFilterToTimelineParams({
      period: { startISO: '2026-11-20', endISO: '2026-12-05' },
      category: 'Comida',
    })
    expect(params.initialCategory).toBe('Comida')
    expect(params.initialMonthKey).toBeUndefined()
    expect(params.initialRange).toEqual({ startISO: '2026-11-20', endISO: '2026-12-05' })
  })

  test('ignores the timeline-unaware source', () => {
    const params = answerFilterToTimelineParams({ source: 'debt' })
    expect(params).toEqual({})
  })

  test('maps estimated yields to the yield filter without a record status', () => {
    const params = answerFilterToTimelineParams({
      source: 'yield',
      period: { startISO: '2026-12-01', endISO: '2026-12-31' },
    })
    expect(params).toEqual({
      initialFilter: 'yield',
      initialRange: { startISO: '2026-12-01', endISO: '2026-12-31' },
      initialMonthKey: '2026-12',
    })
    expect(params.initialRecordStatus).toBeUndefined()
  })

  test('ignores a paid scope on estimated yields', () => {
    const params = answerFilterToTimelineParams({
      source: 'yield',
      scope: 'paid',
      period: { startISO: '2026-11-20', endISO: '2026-12-05' },
    })
    expect(params.initialFilter).toBe('yield')
    expect(params.initialRecordStatus).toBeUndefined()
    expect(params.initialMonthKey).toBeUndefined()
  })

  test('propagates trimmed search filter to initialSearch', () => {
    const params = answerFilterToTimelineParams({
      kind: 'expense',
      search: '  Rappi  ',
    })
    expect(params.initialSearch).toBe('Rappi')
    expect(answerFilterToTimelineParams({ search: '   ' }).initialSearch).toBeUndefined()
  })

  test('propagates pocketId to initialPocketId', () => {
    const params = answerFilterToTimelineParams({
      kind: 'expense',
      pocketId: 'nequi',
    })
    expect(params.initialPocketId).toBe('nequi')
  })
})
