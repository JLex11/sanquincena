import { describe, expect, test } from 'bun:test'
import { foldMessage } from '../../inbox/fold'
import { looksLikeTransactionList } from '../list'
import { analyzeReceipt } from '../pipeline'

function statementLines(count: number): string[] {
  const lines = ['RESUMEN DE CUENTA', 'BANCOLOMBIA', 'PERIODO 01/11/2026 AL 30/11/2026']
  for (let index = 0; index < count; index += 1) {
    const day = String((index % 28) + 1).padStart(2, '0')
    const month = String((index % 11) + 1).padStart(2, '0')
    const amount = 45_900 + ((index * 1_337) % 500_000)
    lines.push(`${day}/${month}/2026 COMPRA POS EXITO ${amount.toLocaleString('es-CO')}`)
  }
  return lines
}

function receiptLines(itemCount: number): string[] {
  const lines = [
    'RESTAURANTE EL PATIO',
    'NIT 901.234.567-8',
    'FACTURA ELECTRONICA DE VENTA',
    'Fecha 04/12/2026 20:15',
    'MESA 3',
  ]
  for (let index = 0; index < itemCount; index += 1) {
    const amount = 1000 + ((index * 337) % 50_000)
    lines.push(`PRODUCTO ${index + 1} ${amount.toLocaleString('es-CO')}`)
  }
  lines.push(
    'SUBTOTAL 900.000',
    'IVA 171.000',
    'PROPINA 20.000',
    'TOTAL A PAGAR 1.091.000',
    'TARJETA DEBITO *1234',
    'GRACIAS POR SU COMPRA',
  )
  return lines
}

describe('looksLikeTransactionList — bordes', () => {
  test('empty and single-line inputs are not lists', () => {
    expect(looksLikeTransactionList([])).toBe(false)
    expect(looksLikeTransactionList(['TOTAL 45.900'])).toBe(false)
    expect(looksLikeTransactionList(['05/12/2026 COMPRA 45.900'])).toBe(false)
  })

  test('a strong receipt structure wins over a statement header', () => {
    expect(looksLikeTransactionList(receiptLines(20))).toBe(false)
  })

  test('duplicate lines do not count as two different dates', () => {
    const repeated = ['05/12/2026 COMPRA 45.900', '05/12/2026 COMPRA 45.900']
    expect(looksLikeTransactionList(repeated)).toBe(false)
  })

  test('300 and 600 line statements are detected', () => {
    expect(looksLikeTransactionList(statementLines(300))).toBe(true)
    expect(looksLikeTransactionList(statementLines(600))).toBe(true)
  })

  test('repairs a month split across OCR lines before reading the date', () => {
    const text = [
      'RESTAURANTE EL PATIO',
      'NIT 901.234.567-8',
      'FACTURA ELECTRONICA DE VENTA',
      'Fecha 01 de ic',
      'bre de 2026',
      'TOTAL 45.900',
    ].join('\n')
    const result = analyzeReceipt({
      text,
      todayISO: '2026-12-05',
      receivedAtISO: '2026-12-05T15:30:00.000Z',
    })
    expect(result.status).toBe('accepted')
    if (result.status === 'accepted') expect(result.observation.occurredAtISO).toBe('2026-12-01')
  })

  test('analyzeReceipt short-circuits a statement and parses a real receipt', () => {
    const statement = statementLines(300).join('\n')
    expect(
      analyzeReceipt({
        text: statement,
        todayISO: '2026-12-05',
        receivedAtISO: '2026-12-05T15:30:00.000Z',
      }),
    ).toMatchObject({ status: 'review', reason: 'multiple_transactions' })

    const receipt = receiptLines(292).join('\n')
    const result = analyzeReceipt({
      text: receipt,
      todayISO: '2026-12-05',
      receivedAtISO: '2026-12-05T15:30:00.000Z',
    })
    expect(result.status).toBe('accepted')
    if (result.status === 'accepted') expect(result.observation.amount).toBe(1_091_000)
  })
})

describe('foldMessage — longitud y acentos', () => {
  test('folds accents without changing offsets', () => {
    const text = 'Factura NIT 901.234.567-8 FECHA 04/12/2026'
    const folded = foldMessage(text)
    expect(folded.length).toBe(text.length)
    expect(folded).toBe('factura nit 901.234.567-8 fecha 04/12/2026')
  })

  test('keeps emoji offsets and ignores them', () => {
    const text = 'TOTAL 🍔 45.900'
    expect(foldMessage(text).length).toBe(text.length)
    expect(foldMessage(text)).toContain('total')
  })
})
