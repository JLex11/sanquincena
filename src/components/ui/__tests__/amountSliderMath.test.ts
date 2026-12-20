import { expect, test } from 'bun:test'
import { sliderAmount, THUMB_SIZE } from '../amountSliderMath'

test('el aporte sugerido conserva los pesos exactos en la marca y sus alrededores', () => {
  const reference = 248_572
  const maximum = reference * 3
  const width = 300 + THUMB_SIZE
  const center = THUMB_SIZE / 2 + 100
  expect(sliderAmount(center, width, maximum)).toBe(249_000)
  for (const dx of [-5, 0, 5]) {
    expect(sliderAmount(center + dx, width, maximum, reference)).toBe(reference)
  }
  for (const dx of [-6, 6]) {
    expect(sliderAmount(center + dx, width, maximum, reference)).toBe(
      sliderAmount(center + dx, width, maximum),
    )
  }
})

test('la marca no bloquea los extremos ni activa un gesto sin ancho útil', () => {
  expect(sliderAmount(THUMB_SIZE / 2, 320, 1_000, 5)).toBe(0)
  expect(sliderAmount(320 - THUMB_SIZE / 2, 320, 1_000, 995)).toBe(1_000)
  expect(sliderAmount(40, THUMB_SIZE, 1_000, 500)).toBeNull()
})
