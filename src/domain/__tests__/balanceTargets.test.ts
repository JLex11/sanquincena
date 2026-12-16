import { expect, test } from 'bun:test'
import { balanceTargets } from '../balanceTargets'
import { createDefaultPockets } from '../pockets'

const pockets = createDefaultPockets('2026-12-16')
pockets[0]!.balance = -10000
pockets[1]!.balance = 380000
test('edits only reconcile changed active pockets, preserving other overdrafts', () => {
  expect(balanceTargets(pockets, { remunerated: 325000, missing: 42 })).toEqual({
    current: 370000,
    nextTotal: 315000,
    delta: -55000,
    targets: { remunerated: 325000 },
  })
  expect(balanceTargets(pockets, { remunerated: 380000 }).targets).toEqual({})
  expect(balanceTargets(pockets, { operating: 0 }).targets).toEqual({ operating: 0 })
  expect(balanceTargets(pockets.slice(1), { remunerated: 0 }).nextTotal).toBe(0)
})
test('a total only changes operating, and a zero net transfer retains both legs', () => {
  expect(balanceTargets(pockets, { remunerated: 0 }, 400000).targets).toEqual({ operating: 20000 })
  expect(balanceTargets(pockets, { remunerated: 0 }, 370000).targets).toEqual({})
  const move = balanceTargets(pockets, { operating: 0, remunerated: 370000 })
  expect(move.delta).toBe(0)
  expect(move.targets).toEqual({ operating: 0, remunerated: 370000 })
})
