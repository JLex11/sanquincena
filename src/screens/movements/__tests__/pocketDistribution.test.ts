import { expect, test } from 'bun:test'
import { createDefaultPockets } from '../../../domain/pockets'
import { pocketDistribution } from '../pocketDistributionModel'

const defaults = createDefaultPockets('2026-12-20')
const pockets = (...balances: number[]) =>
  balances.map((balance, i) => ({ ...defaults[0], balance, id: String(i) }))

test('starts without moving the carousel and allows selection of tiny shares by pocket ID', () => {
  const active = pockets(1, 99999, 0)
  const first = pocketDistribution(active)
  expect(first?.selected).toBeUndefined()
  expect(first?.segments.map((s) => s.id)).toEqual(['0', '1'])
  expect(pocketDistribution(active, '1')?.selected?.share).toBe('>99,9 %')
  expect(pocketDistribution(active, '0')?.selected?.share).toBe('<0,1 %')
})

test('anchors by ID despite omitted balances and drops unavailable selections', () => {
  const active = pockets(300, -500, 100)
  expect(pocketDistribution(active, '2')?.selected).toMatchObject({
    id: '2',
    share: '25 %',
    basis: 'de los saldos positivos',
  })
  expect(pocketDistribution(active, '1')?.selected).toBeUndefined()
  expect(pocketDistribution(active, 'missing')?.selected).toBeUndefined()
  expect(pocketDistribution(pockets(0, 100), '1')?.selected?.share).toBe('100 %')
})

test('skips an empty distribution or a single active pocket', () => {
  expect(pocketDistribution(defaults)).toBeNull()
  expect(pocketDistribution(pockets(-10, 0))).toBeNull()
  expect(pocketDistribution(pockets(10))).toBeNull()
})
