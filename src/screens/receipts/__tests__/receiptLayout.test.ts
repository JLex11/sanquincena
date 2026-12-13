import { expect, test } from 'bun:test'
import { classifyLayout } from '../../../components/ui/adaptiveLayout'
import { receiptLayout } from '../receiptLayout'

function review(width: number, height: number, left = 0, right = 0, enabled = true) {
  return receiptLayout(
    classifyLayout(
      { width, height },
      { left, right, top: 24, bottom: 24 },
      enabled,
      false,
      1,
      false,
    ),
  )
}

test('celular vertical e iOS conservan la vista y las acciones originales', () => {
  for (const value of [review(412, 915), review(1280, 800, 0, 0, false)]) {
    expect(value.split).toBe(false)
    expect(value.previewWidth).toBeUndefined()
    expect(value.splitFeed).toBe(false)
  }
})

test('la cámara a ambos lados deja el mismo ancho para la revisión', () => {
  const landscape = review(640, 320, 56)
  expect(landscape).toEqual(review(640, 320, 0, 56))
  expect(landscape.previewWidth).toBe(194)
  expect(landscape.splitFeed).toBe(true)
  expect(review(500, 300, 44).previewWidth).toBe(136)
  expect(review(500, 300, 44).splitFeed).toBe(false)
})

test('el comprobante y los campos comparten una superficie limitada en tablet', () => {
  expect(review(1280, 800).previewWidth).toBe(440)
  expect(review(800, 1280).previewWidth).toBe(400)
  expect(review(600, 960).split).toBe(false)
})
