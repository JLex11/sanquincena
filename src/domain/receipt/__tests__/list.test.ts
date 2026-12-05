import { describe, expect, test } from 'bun:test'
import { looksLikeTransactionList } from '../list'

const lines = (text: string) => text.split('\n').map((line) => line.trim())

describe('looksLikeTransactionList', () => {
  test('accepts a normal supermarket receipt', () => {
    expect(
      looksLikeTransactionList(
        lines(`
          ALMACENES EXITO S.A.
          NIT 890.900.608-9
          FACTURA ELECTRONICA DE VENTA
          Fecha: 05/12/2026 14:32
          LECHE 4.500
          PAN 3.200
          SUBTOTAL 7.700
          IVA 1.463
          TOTAL 9.163
        `),
      ),
    ).toBe(false)
  })

  test('detects a bank list even when a row says "Pago factura"', () => {
    expect(
      looksLikeTransactionList(
        lines(`
          Bancolombia
          Transacciones
          Pago factura EPM $ 120.000
          05/12/2026
          Pago factura Claro $ 80.000
          04/12/2026
          Total $ 200.000
        `),
      ),
    ).toBe(true)
  })

  test('detects a summary with an OCR-split header', () => {
    expect(
      looksLikeTransactionList(
        lines(`
          Resu
          men de gastos
          Fecha 05/12/2026
          Supermercado 450.000
          Transporte 200.000
          Total gastos 650.000
        `),
      ),
    ).toBe(true)
  })

  test('detects the real transactions screenshot', () => {
    expect(
      looksLikeTransactionList(
        lines(`
          Transacciones
          CREPES Y WAFFLES
          ARKAD
          4 dic
          COP 156,000
          PERCIMON
          ARKADIA
          4 dic
          COP 74,900
        `),
      ),
    ).toBe(true)
  })

  test('does not flag a receipt with split payment methods', () => {
    expect(
      looksLikeTransactionList(
        lines(`
          RESTAURANTE EL PATIO
          Fecha 05/12/2026
          Pago efectivo 30.000
          Pago tarjeta 20.000
          Total 50.000
        `),
      ),
    ).toBe(false)
  })

  test('does not flag a hotel with check-in and check-out dates', () => {
    expect(
      looksLikeTransactionList(
        lines(`
          HOTEL CENTRAL
          Fecha 05/12/2026
          Check-in 10/12/2026
          Check-out 12/12/2026
          Total 400.000
        `),
      ),
    ).toBe(false)
  })

  test('does not flag a single transfer with value and debited amount', () => {
    expect(
      looksLikeTransactionList(
        lines(`
          Transacciones
          Valor enviado $ 50.000
          Monto debitado $ 50.000
          Cuenta de ahorros *1234
          Fecha 05/12/2026
        `),
      ),
    ).toBe(false)
  })

  test('returns false for empty input', () => {
    expect(looksLikeTransactionList([])).toBe(false)
  })
})
