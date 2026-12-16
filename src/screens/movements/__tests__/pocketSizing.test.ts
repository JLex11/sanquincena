import { expect, test } from 'bun:test'
import { pocketAmountStyle, pocketAmountWidth, pocketCardWidth } from '../pocketSizing'

test('two pockets fit when possible, additional pockets always peek into view', () => {
  expect(pocketCardWidth(320, 2, 12, 152)).toBe(154)
  for (const viewport of [280, 320, 372, 400, 600]) {
    for (const minimum of [152, 198]) {
      const card = pocketCardWidth(viewport, 4, 12, minimum)
      expect(card).toBeGreaterThanOrEqual(minimum)
      expect(viewport % (card + 12)).toBeGreaterThanOrEqual(32)
    }
  }
})

test('large text keeps all digits and the minus sign in a 12-digit balance', () => {
  const amount = '-$999.999.999.999'
  const minimum = pocketAmountWidth(amount, 16) + 24
  const card = pocketCardWidth(320, 4, 12, minimum)
  const scales = [23, 21, 18, 16].map((fontSize) => ({ fontSize }))
  const chosen = pocketAmountStyle(amount, card - 24, scales)
  expect(pocketAmountWidth(amount, chosen.fontSize)).toBeLessThanOrEqual(card - 24)
  expect(pocketAmountStyle('-$755.000', card - 24, scales)).toBe(scales[0])
})
