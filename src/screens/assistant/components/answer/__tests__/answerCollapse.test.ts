import './mockNitro'
import { describe, expect, test } from 'bun:test'
import { EVENT_PREVIEW_COUNT } from '../answerLabels'

const { visibleBreakdownRows } = await import('../BreakdownAnswer')
const { visibleReceivableRows } = await import('../ReceivablesAnswer')

const rows = Array.from({ length: 8 }, (_, index) => ({ id: index + 1 }))

describe('answer row collapse', () => {
  test('keeps the shared five-row preview contract', () => {
    expect(EVENT_PREVIEW_COUNT).toBe(5)
    expect(rows.slice(0, EVENT_PREVIEW_COUNT)).toHaveLength(5)
  })

  test('breakdown shows five rows by default and every row when expanded', () => {
    expect(visibleBreakdownRows(rows, false)).toHaveLength(5)
    expect(visibleBreakdownRows(rows, false).map((row) => row.id)).toEqual([1, 2, 3, 4, 5])
    expect(visibleBreakdownRows(rows, true)).toHaveLength(8)
    expect(visibleBreakdownRows(rows, true)).toEqual(rows)
  })

  test('receivables show five rows by default and every row when expanded', () => {
    expect(visibleReceivableRows(rows, false)).toHaveLength(5)
    expect(visibleReceivableRows(rows, false).map((row) => row.id)).toEqual([1, 2, 3, 4, 5])
    expect(visibleReceivableRows(rows, true)).toHaveLength(8)
    expect(visibleReceivableRows(rows, true)).toEqual(rows)
  })

  test('short lists are never truncated', () => {
    const short = rows.slice(0, 3)
    expect(visibleBreakdownRows(short, false)).toEqual(short)
    expect(visibleReceivableRows(short, false)).toEqual(short)
    expect(visibleBreakdownRows([], false)).toEqual([])
    expect(visibleReceivableRows([], true)).toEqual([])
  })
})
