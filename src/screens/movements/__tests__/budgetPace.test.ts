import { describe, expect, test } from 'bun:test'
import { budgetPace, budgetScale } from '../budgetPace'

describe('ritmo de gasto mensual', () => {
  test('incluye hoy en el disponible diario y redondea hacia abajo', () => {
    expect(budgetPace('2026-04-15', 250_000, 500_001)).toEqual({
      day: 15,
      days: 30,
      remainingDays: 16,
      expected: 250_001,
      remaining: 250_001,
      daily: 15_625,
      status: 'ok',
    })
    expect(budgetPace('2026-01-01', 0, 310_000)).toMatchObject({
      remainingDays: 31,
      expected: 10_000,
      daily: 10_000,
    })
  })

  test('el marcador depende del calendario y solo alerta al superar el monto esperado', () => {
    expect(budgetPace('2024-02-28', 280_000, 290_000)).toMatchObject({
      days: 29,
      expected: 280_000,
      status: 'ok',
    })
    expect(budgetPace('2024-02-28', 280_001, 290_000).status).toBe('ahead')
    expect(budgetPace('2025-02-28', 280_001, 290_000)).toMatchObject({
      days: 28,
      expected: 290_000,
      status: 'ok',
      daily: 9_999,
    })
  })

  test('distingue un límite nuevo, uno agotado y uno excedido', () => {
    expect(budgetPace('2026-12-10', 500, 0)).toMatchObject({ status: 'unset', daily: 0 })
    expect(budgetPace('2026-12-10', 500, 500)).toMatchObject({ status: 'exhausted', daily: 0 })
    expect(budgetPace('2026-12-10', 600, 500)).toMatchObject({
      status: 'over',
      remaining: -100,
      daily: 0,
    })
  })
})

describe('escala del límite', () => {
  test('deja espacio para subir el límite y representar el gasto excedido', () => {
    expect(budgetScale(0, 0)).toBe(500_000)
    expect(budgetScale(321_000, 100_000)).toBe(490_000)
    expect(budgetScale(0, 500_000)).toBe(1_000_000)
    expect(budgetScale(100_000, 1_500_000)).toBe(1_700_000)
    expect(budgetScale(1, 0)).toBe(2)
  })

  test('el máximo coincide con los doce dígitos del campo de monto', () => {
    expect(budgetScale(900_000_000_000, 0)).toBe(999_999_999_999)
  })
})
