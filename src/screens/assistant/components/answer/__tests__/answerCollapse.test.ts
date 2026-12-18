import './mockNitro'
import { describe, expect, test } from 'bun:test'
import { EVENT_PREVIEW_COUNT } from '../answerLabels'

const { splitRows } = await import('../../ExpandableRows')
const rows = Array.from({ length: 8 }, (_, index) => ({ id: index + 1 }))

describe('answer row collapse', () => {
  test('keeps the five-row preview for movements, categories, debts and receivables', () => {
    expect(EVENT_PREVIEW_COUNT).toBe(5)
    const collapsed = splitRows(rows, EVENT_PREVIEW_COUNT, false)
    const expanded = splitRows(rows, EVENT_PREVIEW_COUNT, true)
    expect(collapsed.preview.map((row) => row.id)).toEqual([1, 2, 3, 4, 5])
    expect(collapsed.extra).toEqual([])
    expect(expanded.preview).toEqual(collapsed.preview)
    expect(expanded.extra.map((row) => row.id)).toEqual([6, 7, 8])
    expect([...expanded.preview, ...expanded.extra]).toEqual(rows)
  })

  test('only the extra receipts enter and leave the stack', () => {
    expect(splitRows(rows, 4, false)).toEqual({ preview: rows.slice(0, 4), extra: [] })
    expect(splitRows(rows, 4, true).extra).toEqual(rows.slice(4))
  })

  test('short and empty lists never render extra rows', () => {
    for (const short of [[], rows.slice(0, 3), rows.slice(0, EVENT_PREVIEW_COUNT)]) {
      for (const mounted of [true, false]) {
        expect(splitRows(short, EVENT_PREVIEW_COUNT, mounted)).toEqual({
          preview: short,
          extra: [],
        })
      }
    }
  })
})
