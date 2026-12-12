import { describe, expect, test } from 'bun:test'
import { analyzeMessage } from '../../inbox/pipeline'
import type { MessageEnvelope } from '../../inbox/types'
import { analyzeReceipt } from '../../receipt/pipeline'
import { applyInboxFallback, shouldFallbackInbox } from '../inboxFallback'
import { literalName } from '../literalName'
import { applyReceiptFallback } from '../receiptFallback'
import { decodeV3 } from '../v3'

const envelope: MessageEnvelope = {
  id: 'literal',
  source: 'paste',
  receivedAtISO: '2026-12-11T11:30:00-05:00',
  body: 'Nequi: Enviaste $64.500 a PEDRO LUIS GOMEZ. Si no reconoces el movimiento avisanos.',
}

describe('literal recipients', () => {
  test('keeps an explicit outgoing transfer on the lexical review path', () => {
    const result = analyzeMessage(envelope)
    expect(result).toMatchObject({
      status: 'review',
      reason: 'external_transfer',
      observation: { merchant: 'PEDRO LUIS GOMEZ', amount: 64500 },
      draft: { title: 'Transferencia · PEDRO LUIS GOMEZ' },
    })
    expect(shouldFallbackInbox(result, envelope)).toBe(false)
    if (result.status !== 'review') throw new Error('expected review')
    const span = result.observation?.evidence.merchant
    expect(envelope.body.slice(span?.start, span?.end)).toBe('PEDRO LUIS GOMEZ')
  })

  test('preserves accents and stops at the document date', () => {
    const body = 'Transferiste COP $200.000 a María del Mar Pérez el 10/12/2026.'
    expect(analyzeMessage({ ...envelope, body })).toMatchObject({
      observation: { merchant: 'María del Mar Pérez' },
    })
  })

  test('keeps El and del inside names, including before a date', () => {
    for (const [body, name] of [
      ['Compraste $15.000 en Café El Triángulo el 10/12/2026.', 'Café El Triángulo'],
      ['Recibiste $15.000 en tu DaviPlata de María del Pilar el 10/12/2026.', 'María del Pilar'],
      ['Transferencia exitosa por $15.000 hacia Luz del Alba desde cuenta *4242.', 'Luz del Alba'],
    ] as const) {
      const result = analyzeMessage({ ...envelope, body })
      if (result.status === 'rejected') throw new Error('expected a transaction')
      expect(result.observation?.merchant ?? result.observation?.payer).toBe(name)
    }
  })

  test('never substitutes account descriptions or guesses between two destinations', () => {
    for (const body of [
      'Transferiste $200.000 a la cuenta *1234.',
      'Enviaste $5.000 a María. Enviaste $3.000 a Andrés.',
      'Enviaste $5.000 a 3001234567.',
    ]) {
      const result = analyzeMessage({ ...envelope, body })
      if (result.status !== 'review') throw new Error('expected review')
      expect(result.observation?.merchant).toBeUndefined()
    }
  })

  test('returns the actual recipient for both mistaken device outputs', () => {
    for (const merchant of ['PEDRO LISGOMEZ', 'PEDRO LUSGOMEZ']) {
      const result = applyInboxFallback(
        JSON.stringify({
          status: 'tx',
          type: 'transfer_out',
          direction: 'expense',
          currency: 'COP',
          amount: 64500,
          merchant,
        }),
        envelope,
        { status: 'review', reason: 'direction_unknown', confidence: 0.4 },
      )
      expect(result).toMatchObject({
        status: 'review',
        observation: { merchant: 'PEDRO LUIS GOMEZ' },
        draft: { title: 'Transferencia · PEDRO LUIS GOMEZ' },
      })
    }
  })
})

describe('literal merchants', () => {
  test('keeps the printed restaurant for both v3.1 Android predictions', () => {
    const input = {
      text: [
        'RESTAURANTE EL FOGON PAISA',
        'NIT 901223344-5',
        '10/12/2026 13:45',
        'BANDEJA PAISA 38.000',
        'JUGO MORA 9.000',
        'SUBT0TAL 47.000',
        'IMPOCONSUMO 8% 3.760',
        'PROPINA 4.700',
        'T0TAL A PAGAR 55.460',
        'EFECTIVO 100.000',
        'VUELTAS 44.540',
      ].join('\n'),
      receivedAtISO: envelope.receivedAtISO,
      todayISO: '2026-12-11',
    }
    const base = analyzeReceipt(input)
    expect(base).toMatchObject({ observation: { merchant: 'RESTAURANTE EL FOGON PAISA' } })
    for (const merchant of ['El Fórum Paisa', 'La Cempadería']) {
      const decoded = decodeV3(
        'RECEIPT',
        'v31',
        JSON.stringify([1, 55460, 'expense', 'COP', merchant, 2, '2026-12-10']),
      )
      // Exercise the recovery path even if the lexical parser already accepted this receipt.
      const result = applyReceiptFallback(JSON.stringify(decoded), input, {
        status: 'review',
        reason: 'merchant_missing',
        confidence: 0.4,
      })
      expect(result).toMatchObject({
        status: 'review',
        draft: { title: 'RESTAURANTE EL FOGON PAISA', amount: 55460 },
      })
    }
  })

  test('recovers the rest of a truncated sender or invoice heading', () => {
    expect(
      literalName(
        'INBOX',
        'Recibiste $20.000 en tu DaviPlata de Luz Marina Córdoba. Consulta tus movimientos.',
        'transfer_in',
        'Luz Marina',
        undefined,
      ),
    ).toBe('Luz Marina Córdoba')
    expect(
      literalName(
        'RECEIPT',
        'Parrilla Los Álamos\nFACTURA 234\nTOTAL $20.000',
        'purchase',
        'Parrilla',
        undefined,
      ),
    ).toBe('Parrilla Los Álamos')
  })

  test('uses the OCR business name instead of a hallucinated suffix or customer', () => {
    for (const merchant of ['El Fogón Palestina', 'Juan Pérez', 'Jugo']) {
      const result = applyReceiptFallback(
        JSON.stringify({
          status: 'tx',
          kind: 'purchase',
          direction: 'expense',
          currency: 'COP',
          amount: 55460,
          merchant,
        }),
        {
          text: 'FACTURA\nComercio: El Fogón Paisa\nCliente: Juan Pérez\nJugo $8.000\nTOTAL $55.460',
          receivedAtISO: envelope.receivedAtISO,
          todayISO: '2026-12-11',
        },
        { status: 'review', reason: 'total_ambiguous', confidence: 0.4 },
      )
      expect(result).toMatchObject({
        status: 'review',
        observation: { merchant: 'El Fogón Paisa' },
        draft: { title: 'El Fogón Paisa' },
      })
    }
  })

  test('preserves a source-backed trade name even when the header uses a legal name', () => {
    expect(
      literalName(
        'RECEIPT',
        'SODIMAC COLOMBIA\nHOMECENTER\nTOTAL $45.000',
        'purchase',
        'Homecenter',
        'SODIMAC COLOMBIA',
      ),
    ).toBe('Homecenter')
    expect(literalName('INBOX', 'Pagaste $5.000 en Peña', 'purchase', 'Pena', undefined)).toBe(
      'Peña',
    )
  })

  test('uses bank extraction for a screenshot, preserving the sender spelling', () => {
    expect(literalName('RECEIPT', envelope.body, 'transfer_out', 'PEDRO LISGOMEZ', undefined)).toBe(
      'PEDRO LUIS GOMEZ',
    )
  })

  test('rejects fabricated or partial names without a reliable lexical source', () => {
    expect(
      literalName('INBOX', 'Movimiento $250 en líneaX', 'income', 'línea', undefined),
    ).toBeUndefined()
    expect(
      literalName('RECEIPT', 'TOTAL: $90.000', 'purchase', 'Almacenes Norte', undefined),
    ).toBeUndefined()
    expect(literalName('INBOX', 'Movimiento $250', 'purchase', 'Tienda', 'Comercio base')).toBe(
      'Comercio base',
    )
  })
})
