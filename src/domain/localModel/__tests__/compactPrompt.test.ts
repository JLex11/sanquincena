import { describe, expect, test } from 'bun:test'
import { compactPrompt } from '../compactPrompt'
import { buildChatPrompt, buildInboxPrompt, buildReceiptPrompt } from '../contract'

const today = '2026-12-11'
const inbox = (text: string) => buildInboxPrompt(text, today, 'nequi')
const receipt = (text: string) => buildReceiptPrompt(text, today)
const payment = 'Nequi: Enviaste $64.500 a PEDRO LUIS GOMEZ el 10/12/2026 a las 10:21.'
const support = 'Si no reconoces este movimiento, avísanos.'

describe('compactPrompt', () => {
  test('preserves CHAT and prompts with absent or mismatched headers', () => {
    const text = `${payment} ${support}`
    const chat = buildChatPrompt(text, today, ['Cuenta operativa'])
    expect(compactPrompt('CHAT', chat)).toBe(chat)
    expect(compactPrompt('INBOX', chat)).toBe(chat)
    expect(compactPrompt('INBOX', text)).toBe(text)
    expect(compactPrompt('RECEIPT', '[RECEIPT] today=2026-12-11')).toBe(
      '[RECEIPT] today=2026-12-11',
    )
  })

  test('removes a known support footer without touching the dated payment or recipient', () => {
    for (const suffix of [support, 'Si no realizaste esta operación comunícate con nosotros.']) {
      expect(compactPrompt('INBOX', inbox(`${payment}\n${suffix}`))).toBe(inbox(payment))
    }
  })

  test('keeps support contacts, follow-ups, denials and messages without a transaction', () => {
    for (const text of [
      `${payment} Dudas al 018000912345.`,
      `${payment} ${support} Saldo: $400.000.`,
      `${payment} No reconoces este movimiento.`,
      `${payment} Si no realizaste esta operación llama al 123.`,
      `Gana hasta $100.000 con esta promoción. ${support}`,
      `Tu código es 123456. ${support}`,
    ])
      expect(compactPrompt('INBOX', inbox(text))).toBe(inbox(text))
  })

  test('keeps gratitude as a receipt classification cue even with an explicit COP total', () => {
    for (const body of [
      'PEAJE CENTRAL\r\nFECHA 10/12/2026\r\nTOTAL PAGADO: 7.000',
      'BARBERÍA CENTRAL\nTOTAL: $30.000',
      'LAVADERO CENTRAL\nTOTAL: $40.000',
      'VALOR ILEGIBLE',
      'TOTAL: $7.000\nTOTAL: $9.000',
      'TOTAL USD 70.05',
      'Nequi\nTransferencia exitosa\nTOTAL: $7.000',
    ]) {
      const prompt = receipt(`${body}\nGRACIAS POR SU VISITA`)
      expect(compactPrompt('RECEIPT', prompt)).toBe(prompt)
    }
  })

  test('shortens long reconciled item lists and preserves the complete settlement', () => {
    const top = 'MERCADO CENTRAL\nNIT 900.000.000\n10/12/2026 14:20\nFACTURA POS'
    const items = ['PAN $1.000', ...Array(20).fill('ARROZ $2.000'), 'LECHE $3.000']
    const tail =
      'SUBTOTAL: $44.000\nIVA: $2.000\nTOTAL: $46.000\nEFECTIVO: $50.000\nCAMBIO: $4.000\nGRACIAS POR SU VISITA\n'
    const full = receipt([top, ...items, tail].join('\n'))
    const reduced = receipt([top, items[0], items.at(-1), tail].join('\n'))
    expect(compactPrompt('RECEIPT', full)).toBe(reduced)
    expect(compactPrompt('RECEIPT', reduced)).toBe(reduced)
    for (const inconsistent of [
      full.replace('$44.000', '$43.000'),
      full.replace('ARROZ', 'DESCUENTO'),
      full.replace('ARROZ', 'PAGO RECHAZADO'),
      full.replace('ARROZ', '10/12/2026 12:00'),
      full.replace('TOTAL: $46.000', 'TOTAL: $46.000\nTOTAL: $47.000'),
    ])
      expect(compactPrompt('RECEIPT', inconsistent)).toBe(inconsistent)
  })
})
