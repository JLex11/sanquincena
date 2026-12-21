import { describe, expect, test } from 'bun:test'
import { sliderAmount } from '../../../components/ui/amountSliderMath'
import {
  needsFineTransfer,
  stepTransfer,
  transferAmountAt,
  transferPreview,
  transferRenderAmounts,
  transferReserve,
} from '../TransferPreviewModel'

describe('fine transfer and segment controls', () => {
  test('small sources have the full slider travel without distorting the actual balances', () => {
    expect(needsFineTransfer(50_000, 4_950_000)).toBe(true)
    expect(sliderAmount(161, 322, 50_000)).toBe(25_000)
    expect(transferPreview(50_000, 4_950_000, 25_000)).toMatchObject({
      sourceAfter: 25_000,
      destinationAfter: 4_975_000,
    })
    expect(needsFineTransfer(150_000, 850_000)).toBe(false)
    expect(needsFineTransfer(4_950_000, 50_000)).toBe(false)
    expect(needsFineTransfer(0, 500)).toBe(false)
  })
  test('steps by a tenth of the original source, clamping to available whole pesos', () => {
    expect(stepTransfer(150_000, 500_000, 1)).toBe(200_000)
    expect(stepTransfer(150_000, 500_000, -1)).toBe(100_000)
    expect(stepTransfer(0, 1.2, 1)).toBe(1)
    expect(stepTransfer(24, 25.9, 1)).toBe(25)
    expect(stepTransfer(5, 100, -1)).toBe(0)
  })
  test('highlights only transferred pesos that were reserved, including underfunded pockets', () => {
    expect(transferReserve(500, 300, 300)).toEqual({ reserved: 200, used: 0 })
    expect(transferReserve(500, 300, 350)).toEqual({ reserved: 200, used: 50 })
    expect(transferReserve(500, -120, 80)).toEqual({ reserved: 500, used: 80 })
    expect(transferReserve(500, 500, 80)).toEqual({ reserved: 0, used: 0 })
  })
})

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

describe('render amounts freeze the bar past the source balance', () => {
  test('valid amounts keep the exact preview shares', () => {
    expect(transferRenderAmounts(540_000, 60_000, 0)).toEqual({
      sourceAfter: 540_000,
      destinationAfter: 60_000,
    })
    expect(transferRenderAmounts(100.75, 9.25, 39.6)).toEqual({
      sourceAfter: 60.75,
      destinationAfter: 49.25,
    })
  })

  test('an amount above the source clamps to an empty source instead of a negative share', () => {
    expect(transferRenderAmounts(100_000, 250_000, 100_000)).toEqual({
      sourceAfter: 0,
      destinationAfter: 350_000,
    })
    expect(transferRenderAmounts(100_000, 250_000, 150_000)).toEqual({
      sourceAfter: 0,
      destinationAfter: 400_000,
    })
  })
})
