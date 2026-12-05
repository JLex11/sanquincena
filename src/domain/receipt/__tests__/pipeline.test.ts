import { describe, expect, test } from 'bun:test'
import { analyzeReceipt } from '../pipeline'
import type { ReceiptAnalysis } from '../types'

const TODAY = '2026-12-05'
const RECEIVED = '2026-12-05T15:30:00.000Z'

function analyze(text: string): ReceiptAnalysis {
  return analyzeReceipt({ text, todayISO: TODAY, receivedAtISO: RECEIVED })
}

function accepted(result: ReceiptAnalysis) {
  expect(result.status).toBe('accepted')
  if (result.status !== 'accepted') throw new Error(`Expected accepted, got ${result.status}`)
  return result
}

describe('receipt pipeline — purchase receipts', () => {
  test('reads a supermarket receipt: total wins over subtotal and change', () => {
    const result = accepted(
      analyze(`
      ALMACENES EXITO S.A.
      NIT 890.900.608-9
      FACTURA ELECTRONICA DE VENTA
      Fecha: 05/12/2026 14:32
      CAJA 12
      LECHE 4.500
      PAN 3.200
      SUBTOTAL 7.700
      IVA 1.463
      TOTAL 9.163
      EFECTIVO 10.000
      CAMBIO 837
    `),
    )

    expect(result.observation.amount).toBe(9163)
    expect(result.observation.merchant).toContain('EXITO')
    expect(result.observation.nit).toBe('8909006089')
    expect(result.observation.occurredAtISO).toBe('2026-12-05')
    expect(result.observation.category).toBe('Comida')
    expect(result.draft.amount).toBe(9163)
    expect(result.draft.frequency).toBe('once')
  })

  test('prefers TOTAL A PAGAR over IVA and tip', () => {
    const result = accepted(
      analyze(`
      RESTAURANTE EL PATIO
      NIT 901.234.567-8
      Fecha 04/12/2026
      MESA 3
      HAMBURGUESA 32.000
      CERVEZA 12.000
      SUBTOTAL 44.000
      IVA 8.360
      PROPINA SUGERIDA 4.400
      TOTAL A PAGAR 52.360
      TARJETA DEBITO *1234
    `),
    )

    expect(result.observation.amount).toBe(52360)
    expect(result.observation.merchant).toContain('RESTAURANTE')
    expect(result.observation.cardLast4).toBe('1234')
    expect(result.observation.category).toBe('Comida')
  })

  test('reads a gas station receipt with an ISO date', () => {
    const result = accepted(
      analyze(`
      EDS TERPEL
      NIT 900.123.456-7
      FECHA 2026-12-03
      GASOLINA CORRIENTE
      GALONES 8.2
      TOTAL 120.000
    `),
    )

    expect(result.observation.amount).toBe(120000)
    expect(result.observation.occurredAtISO).toBe('2026-12-03')
    expect(result.observation.category).toBe('Transporte')
  })

  test('repairs OCR confusions in TOTAL and amounts', () => {
    const result = accepted(
      analyze(`
      TIENDA LA ESQUINA
      NIT 123.456.789-0
      FECHA O5/12/2026
      T0TAL 45.9O0
    `),
    )

    expect(result.observation.amount).toBe(45900)
    expect(result.observation.occurredAtISO).toBe('2026-12-05')
  })

  test('flags two different TOTAL lines as ambiguous', () => {
    const result = analyze(`
      TIENDA LA ESQUINA
      NIT 123.456.789-0
      FECHA 05/12/2026
      TOTAL 23.800
      TOTAL 25.000
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') expect(result.reason).toBe('total_ambiguous')
  })

  test('reviews a receipt without a total instead of inventing one', () => {
    const result = analyze(`
      TIENDA LA ESQUINA
      NIT 123.456.789-0
      FECHA 05/12/2026
      GRACIAS POR SU COMPRA
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') expect(result.reason).toBe('total_missing')
  })

  test('reviews a missing date and keeps the received date in the draft', () => {
    const result = analyze(`
      TIENDA LA ESQUINA
      NIT 123.456.789-0
      TOTAL 10.000
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('date_missing')
      expect(result.observation?.occurredAtISO).toBe('2026-12-05')
    }
  })

  test('reviews foreign currency instead of registering it as COP', () => {
    const result = analyze(`
      TIENDA USA
      NIT 123.456.789-0
      FECHA 05/12/2026
      TOTAL USD 25,00
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('foreign_currency')
      expect(result.observation?.currency).toBe('USD')
    }
  })

  test('marks unknown text as not a receipt', () => {
    const result = analyze('Hola mundo')
    expect(result.status).toBe('review')
    if (result.status === 'review') expect(result.reason).toBe('not_receipt')
  })

  test('rejects empty OCR text', () => {
    const result = analyze('   \n  ')
    expect(result.status).toBe('rejected')
  })
})

describe('receipt pipeline — bank transfer screenshots', () => {
  test('maps a Nequi outgoing transfer to a reviewable draft', () => {
    const result = analyze(`
      Nequi
      Enviaste $ 50.000
      a Juan Pérez
      Cuenta *1234
      05/12/2026 09:41
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('external_transfer')
      expect(result.observation?.amount).toBe(50000)
      expect(result.observation?.direction).toBe('expense')
      expect(result.draft?.amount).toBe(50000)
    }
  })

  test('maps a Bancolombia incoming payment to income', () => {
    const result = analyze(`
      Bancolombia
      Recibiste un pago de Ana Gómez por $ 80.000
      Cuenta de ahorros *5678
      05/12/2026 10:15
    `)

    expect(result.status).toBe('accepted')
    if (result.status === 'accepted') {
      expect(result.observation.amount).toBe(80000)
      expect(result.observation.direction).toBe('income')
      expect(result.draft.kind).toBe('income')
    }
  })

  test('reads a Bre-B payment with "Enviado a" as an outgoing transfer', () => {
    const result = analyze(`
      Bre-B
      ¡Pago exitoso!
      Comprobante No. TrbYQNvdv0EC
      02 dic 2026 - 8:30 a.m.
      Valor del pago
      $ 50.000
      Costo del pago
      $ 0,00
      ¿A quién le llegó la plata?
      Enviado a
      EX0***
      Alfanumérica
      @exomultas
      ¿De dónde salió?
      Cuenta de Ahorros
      *3545
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('external_transfer')
      expect(result.observation?.amount).toBe(50000)
      expect(result.observation?.occurredAtISO).toBe('2026-12-02')
      expect(result.observation?.merchant).toBe('EXO***')
      expect(result.observation?.kind).toBe('transfer_out')
    }
  })

  test('reads a Nequi transfer with "Producto destino"', () => {
    const result = analyze(`
      ¡Transferencia exitosa!
      Comprobante No. 2027670761
      29 Nov 2026 - 02:26 p. m.
      Datos de la transferencia
      Valor de la transferencia
      $ 40.000
      Producto destino
      Jhon Alexander Calle Chavarría
      Nequi
      3137497463
      Producto origen
      Elkin de jesus galvis
      Ahorros
      *7582
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('external_transfer')
      expect(result.observation?.amount).toBe(40000)
      expect(result.observation?.occurredAtISO).toBe('2026-11-29')
      expect(result.observation?.merchant).toContain('Jhon Alexander')
    }
  })

  test('repairs a month split by the OCR line break', () => {
    const result = analyze(`
      Comprobante de pago
      Envío Realizado
      Para
      Jhon Alexander Calle Chavarria
      ¿Cuánto?
      $ 60.000,00
      Número Nequi
      313 749 7463
      Fecha
      01 de ic
      bre de 2026 a las 12:27 p. m.
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('external_transfer')
      expect(result.observation?.amount).toBe(60000)
      expect(result.observation?.occurredAtISO).toBe('2026-12-01')
      expect(result.draft?.startDateISO).toBe('2026-12-01')
    }
  })

  test('flags a transaction list instead of picking one amount', () => {
    const result = analyze(`
      Transacciones
      CREPES Y WAFFLES
      ARKAD
      4 dic
      COP 156,000
      PERCIMON
      ARKADIA
      4 dic
      COP 74,900
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('multiple_transactions')
    }
  })

  test('flags a bank activity list before it guesses a single movement', () => {
    const result = analyze(`
      Bancolombia
      Cuenta de ahorros *5678
      Transacción
      Compra en EXITO $ 50.000
      05/12/2026
      Pago PSE $ 200.000
      05/12/2026
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('multiple_transactions')
      expect(result.observation).toBeUndefined()
    }
  })

  test('flags a monthly summary with a TOTAL as a list, not a purchase', () => {
    const result = analyze(`
      Resumen de gastos
      Fecha 05/12/2026
      Supermercado 450.000
      Transporte 200.000
      Total gastos 650.000
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('multiple_transactions')
    }
  })

  test('an outbound verb wins over the income noun «abono»', () => {
    const result = analyze(
      'Bancolombia: Enviaste $50.000 a Juan Pérez. Abono a tu cuenta *1234 el 05/12/26 a las 09:41. Ref 123456',
    )

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('external_transfer')
      expect(result.observation?.kind).toBe('transfer_out')
      expect(result.observation?.direction).toBe('expense')
    }
  })

  test('a bank screenshot without a document date goes to review', () => {
    const result = analyzeReceipt({
      text: `
        Bancolombia
        Recibiste un pago de Ana Gómez por $ 80.000
        Cuenta de ahorros *5678
      `,
      receivedAtISO: '2026-12-06T02:00:00.000Z',
      todayISO: '2026-12-05',
    })

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('date_missing')
      expect(result.observation?.occurredAtISO).toBe('2026-12-05')
    }
  })

  test('does not use an item line as the merchant', () => {
    const result = analyze(`
      LECHE ENTERA 4.500
      PAN 3.200
      FECHA 05/12/2026
      TOTAL 7.700
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('merchant_missing')
      expect(result.observation?.merchant).not.toBe('LECHE ENTERA 4.500')
    }
  })

  test('a bank purchase without a merchant goes to review', () => {
    const result = analyze(
      'Bancolombia: Compraste $50.000. Cuenta de ahorros *1234. Ref 445566. 05/12/26',
    )

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('merchant_missing')
      expect(result.observation?.merchant).toBeUndefined()
    }
  })

  test('does not auto-register a bank list that mentions factura and TOTAL', () => {
    const result = analyze(`
      Bancolombia
      Transacciones
      Pago factura EPM $ 120.000
      05/12/2026
      Pago factura Claro $ 80.000
      04/12/2026
      Total $ 200.000
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('multiple_transactions')
      expect(result.observation).toBeUndefined()
    }
  })

  test('does not flag a receipt with split payment methods', () => {
    const result = analyze(`
      RESTAURANTE EL PATIO
      Fecha 05/12/2026
      Pago efectivo 30.000
      Pago tarjeta 20.000
      Total 50.000
    `)
    expect(result.status).toBe('accepted')
  })

  test('does not flag a hotel with check-in and check-out dates', () => {
    const result = analyze(`
      HOTEL CENTRAL
      Fecha 05/12/2026
      Check-in 10/12/2026
      Check-out 12/12/2026
      Total 400.000
    `)
    expect(result.status).toBe('accepted')
  })

  test('a single transfer with valor enviado/monto debitado is not a list', () => {
    const result = analyze(`
      Transacciones
      Valor enviado $ 50.000
      Monto debitado $ 50.000
      Cuenta de ahorros *1234
      Fecha 05/12/2026
    `)
    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('external_transfer')
      expect(result.observation?.kind).toBe('transfer_out')
    }
  })

  test('abono a tu tarjeta is a card payment, not income', () => {
    const result = analyze(`
      Bancolombia
      Abono a tu tarjeta *1234 por $500.000
      Cuenta de ahorros *5678
      Ref 445566
      05/12/26
    `)
    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('card_payment')
      expect(result.observation?.kind).toBe('card_payment')
      expect(result.observation?.direction).toBe('expense')
    }
  })

  test('a purchase receipt for a card payment goes to review', () => {
    const result = analyze(`
      TIENDA
      NIT 900.123.456-7
      Pago tarjeta de credito *1234
      Fecha 05/12/2026
      TOTAL 500.000
    `)
    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('card_payment')
      expect(result.observation?.kind).toBe('card_payment')
    }
  })

  test('transferencia exitosa + recibiste is income, not an outgoing transfer', () => {
    const result = analyze(
      'Bancolombia: Transferencia exitosa. Recibiste $250.000 de JUAN PEREZ el 05/12/26.',
    )
    expect(result.status).toBe('accepted')
    if (result.status === 'accepted') {
      expect(result.observation.direction).toBe('income')
      expect(result.observation.kind).toBe('income')
      expect(result.observation.merchant).toBe('JUAN PEREZ')
    }
  })

  test('a Bre-B message with "te envio" is income, not a list', () => {
    const result = analyze('Bre-B: Juan Perez te envio $120.000 el 05/12/26')
    expect(result.status).not.toBe('accepted')
    if (result.status === 'review') {
      expect(result.reason).not.toBe('multiple_transactions')
      expect(result.observation?.direction).toBe('income')
    }
  })

  test('an item line without thousands separators is not a merchant', () => {
    const result = analyze(`
      LECHE ENTERA 4500
      PAN 3200
      FECHA 05/12/2026
      TOTAL 7700
    `)
    expect(result.status).toBe('review')
    if (result.status === 'review') {
      expect(result.reason).toBe('merchant_missing')
      expect(result.observation?.merchant).toBeUndefined()
    }
  })

  test('income payer is not a truncated currency amount', () => {
    const result = analyze('Bancolombia: Recibiste un abono de $80.000 el 05/12/26')
    expect(result.status).toBe('accepted')
    if (result.status === 'accepted') {
      expect(result.observation.direction).toBe('income')
      expect(result.observation.merchant).toBeUndefined()
    }
  })

  test('extracts the merchant from "Compraste en EXITO por"', () => {
    const result = analyze('Bancolombia: Compraste en EXITO por $50.000 el 05/12/26')
    expect(result.status).toBe('accepted')
    if (result.status === 'accepted') {
      expect(result.observation.merchant).toBe('EXITO')
    }
  })

  test('prefers the issue date over a due date', () => {
    const result = analyze(`
      EMPRESA DE ENERGIA
      NIT 890.123.456-7
      Fecha 05/12/2026
      Fecha limite 15/12/2026
      TOTAL 100.000
    `)
    expect(result.status).toBe('accepted')
    if (result.status === 'accepted') {
      expect(result.observation.occurredAtISO).toBe('2026-12-05')
    }
  })

  test('a balance-only bank screen is not registered', () => {
    const result = analyze(`
      Bancolombia
      Saldo disponible
      $ 1.250.000
      Cuenta *5678
    `)

    expect(result.status).toBe('review')
    if (result.status === 'review') expect(result.reason).toBe('not_receipt')
  })
})
