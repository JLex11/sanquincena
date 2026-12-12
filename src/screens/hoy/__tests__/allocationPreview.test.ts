import { describe, expect, test } from 'bun:test'
import { allocationPreview } from '../allocationPreview'

describe('vista previa del reparto', () => {
  test('sin destinos conserva todo el ingreso', () => {
    expect(allocationPreview(100, 0, 0, 0)).toEqual({
      remaining: 100,
      appliedDebt: 0,
      overdrawnField: undefined,
    })
  })
  test('si el abono liquida la deuda, deja el excedente en la cuenta', () => {
    expect(allocationPreview(100, 80, 50, 20)).toEqual({
      remaining: 30,
      appliedDebt: 50,
      overdrawnField: undefined,
    })
  })
  test('marca el primer destino que supera lo recibido antes de aplicar el tope de saldo', () => {
    expect(allocationPreview(100, 101, 40, 20).overdrawnField).toBe('debt')
    expect(allocationPreview(100, 90, 40, 20).overdrawnField).toBe('goal')
    expect(allocationPreview(100, 80, 90, 20).overdrawnField).toBeUndefined()
    expect(allocationPreview(100, 80, 90, 40).remaining).toBe(-20)
  })
})
