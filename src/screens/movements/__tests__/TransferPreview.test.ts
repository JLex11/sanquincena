import { describe, expect, test } from 'bun:test'
import { transferAmountAt, transferPreview } from '../TransferPreviewModel'

describe('dragging the projected balance divider', () => {
  test('tracks the same scale as both shares and clamps in both directions', () => {
    expect(transferAmountAt(11, 222, 300000, 700000)).toBe(300000)
    expect(transferAmountAt(41, 222, 300000, 700000)).toBe(150000)
    expect(transferAmountAt(71, 222, 300000, 700000)).toBe(0)
    expect(transferAmountAt(211, 222, 300000, 700000)).toBe(0)
    expect(transferAmountAt(111, 222, 300000, 0)).toBe(150000)
  })
  test('never overdraws accrued cents or interprets an invalid gesture', () => {
    expect(transferAmountAt(-10, 222, 25.9, 0)).toBe(25)
    expect(transferAmountAt(12, 0, 25, 0)).toBeNull()
    expect(transferAmountAt(Number.NaN, 222, 25, 0)).toBeNull()
    expect(transferAmountAt(12, 222, 25, -1)).toBeNull()
  })
})

describe('transfer preview', () => {
  test('zero and full amount keep the same two-pocket total', () => {
    expect(transferPreview(540_000, 0, 0)).toEqual({
      sourceAfter: 540_000,
      destinationAfter: 0,
      showBars: true,
    })
    expect(transferPreview(540_000, 60_000, 540_000)).toEqual({
      sourceAfter: 0,
      destinationAfter: 600_000,
      showBars: true,
    })
  })

  test('retains fractional balances while transferring whole pesos', () => {
    expect(transferPreview(100.75, 9.25, 39.6)).toEqual({
      sourceAfter: 60.75,
      destinationAfter: 49.25,
      showBars: true,
    })
  })

  test('keeps signed amounts without a misleading share when covering an overdraft', () => {
    expect(transferPreview(100, -30, 10)).toEqual({
      sourceAfter: 90,
      destinationAfter: -20,
      showBars: false,
    })
    expect(transferPreview(100, -30, 80).showBars).toBe(false)
  })
})
