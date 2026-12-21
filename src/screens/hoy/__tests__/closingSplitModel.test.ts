import { expect, test } from 'bun:test'
import { closingCategorySegments, closingIncomeSplit } from '../closingSplitModel'

test('reparte el ingreso entre gastos y diferencia en una quincena en verde', () => {
  expect(closingIncomeSplit({ income: 2_500_000, expenses: 1_805_000, net: 695_000 })).toEqual([
    { id: 'gastos', amount: 1_805_000 },
    { id: 'diferencia', amount: 695_000 },
  ])
})

test('cuando el gasto supera el ingreso la barra separa ingresos y déficit', () => {
  expect(closingIncomeSplit({ income: 2_000_000, expenses: 2_600_000, net: -600_000 })).toEqual([
    { id: 'ingresos', amount: 2_000_000 },
    { id: 'deficit', amount: 600_000 },
  ])
})

test('devuelve null sin movimientos y cubre quincenas sin gastos o sin ingresos', () => {
  expect(closingIncomeSplit({ income: 0, expenses: 0, net: 0 })).toBeNull()
  expect(closingIncomeSplit({ income: 2_500_000, expenses: 0, net: 2_500_000 })).toEqual([
    { id: 'gastos', amount: 0 },
    { id: 'diferencia', amount: 2_500_000 },
  ])
  expect(closingIncomeSplit({ income: 0, expenses: 900_000, net: -900_000 })).toEqual([
    { id: 'ingresos', amount: 0 },
    { id: 'deficit', amount: 900_000 },
  ])
})

test('reparte las categorías principales y suma un resto cuando no cubren el gasto', () => {
  const top = [
    { category: 'Alimentación', amount: 300_000 },
    { category: 'Transporte', amount: 100_000 },
  ]
  expect(closingCategorySegments(top, 500_000)).toEqual([
    { id: 'Alimentación', amount: 300_000 },
    { id: 'Transporte', amount: 100_000 },
    { id: 'resto', amount: 100_000, label: 'Resto de categorías' },
  ])
  expect(closingCategorySegments(top, 400_000)).toEqual([
    { id: 'Alimentación', amount: 300_000 },
    { id: 'Transporte', amount: 100_000 },
  ])
  expect(closingCategorySegments(top, 0)).toEqual([])
})
