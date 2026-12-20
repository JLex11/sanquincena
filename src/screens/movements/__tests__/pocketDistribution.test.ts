import { expect, test } from 'bun:test'
import { shareIndexAt } from '../../../components/shareMath'
import { createDefaultPockets } from '../../../domain/pockets'
import { carouselIndexAt, pocketDistribution } from '../pocketDistributionModel'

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

test('el arrastre recorre los segmentos según sus saldos, incluidos los extremos pequeños', () => {
  const { segments } = pocketDistribution(pockets(1, 0, -40, 24, 75))!
  expect([-1, 0, 1, 2, 49, 50, 201].map((x) => shareIndexAt(x, 200, segments))).toEqual([
    0, 0, 0, 1, 1, 2, 2,
  ])
  expect(shareIndexAt(30, 0, segments)).toBeNull()
  expect(shareIndexAt(NaN, 200, segments)).toBeNull()
  expect(shareIndexAt(0, 200, [])).toBeNull()
})

test('el carrusel devuelve el mismo bolsillo al centrar una tarjeta o llegar a un extremo', () => {
  for (const count of [2, 3, 7, 25]) {
    for (const viewport of [300, 356, 440]) {
      const stride = 200
      if (count * stride <= viewport) continue
      for (let i = 0; i < count; i++) {
        const offset = Math.max(
          0,
          Math.min(count * stride - viewport, (i + 0.5) * stride - viewport / 2),
        )
        expect(carouselIndexAt(offset, viewport, stride, count)).toBe(i)
      }
    }
  }
  expect(carouselIndexAt(0, 440, 200, 2)).toBeNull()
  expect(carouselIndexAt(-10, 356, 200, 3)).toBe(0)
  expect(carouselIndexAt(300, 356, 200, 3)).toBe(2)
})
