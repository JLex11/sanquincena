import { describe, expect, test } from 'bun:test'
import { createSampleFinancialState } from '../backup'
import { projectCashFlow } from '../projection'

const TODAY = '2026-01-01'

describe('projectCashFlow optional output windows', () => {
  test('the default remains the complete projection', () => {
    const state = createSampleFinancialState(TODAY)
    const result = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 90 })
    expect(result.points).toHaveLength(90)
    expect(result.timelineEvents.length).toBeGreaterThan(0)
    expect(result.projectedEndTotal).toBe(result.points[result.points.length - 1]!.total)
  })

  test('includePoints false keeps every summary and all timeline events', () => {
    const state = createSampleFinancialState(TODAY)
    const options = { startDateISO: TODAY, horizonDays: 90 }
    const complete = projectCashFlow(state, options)
    const withoutPoints = projectCashFlow(state, { ...options, includePoints: false })

    expect(withoutPoints.points).toEqual([])
    expect(withoutPoints.timelineEvents).toEqual(complete.timelineEvents)
    expect(withoutPoints.floorBreaches).toEqual(complete.floorBreaches)
    expect(withoutPoints.lowestPoint).toEqual(complete.lowestPoint)
    expect(withoutPoints.projectedEndTotal).toBe(complete.projectedEndTotal)
    expect(withoutPoints.projectedTotalInterestEarned).toBe(complete.projectedTotalInterestEarned)
  })

  test('includeTimelineEvents false keeps every point and the ending balance', () => {
    const state = createSampleFinancialState(TODAY)
    const options = { startDateISO: TODAY, horizonDays: 90 }
    const complete = projectCashFlow(state, options)
    const withoutEvents = projectCashFlow(state, { ...options, includeTimelineEvents: false })

    expect(withoutEvents.timelineEvents).toEqual([])
    expect(withoutEvents.points).toEqual(complete.points)
    expect(withoutEvents.projectedEndTotal).toBe(complete.projectedEndTotal)
    expect(withoutEvents.projectedTotalInterestEarned).toBe(complete.projectedTotalInterestEarned)
  })

  test('both flags off still returns the balances, floor breaches and lowest point', () => {
    const state = createSampleFinancialState(TODAY)
    state.liquidityFloor = 20_000_000
    const complete = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 90 })
    const summary = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 90,
      includePoints: false,
      includeTimelineEvents: false,
    })
    expect(summary.points).toEqual([])
    expect(summary.timelineEvents).toEqual([])
    expect(summary.floorBreaches).toEqual(complete.floorBreaches)
    expect(summary.lowestPoint).toEqual(complete.lowestPoint)
    expect(summary.projectedEndTotal).toBe(complete.projectedEndTotal)
  })
})
