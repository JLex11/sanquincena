import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import type { SettlementDraft } from '../settlement'
import { parseSettlement } from '../settlementText'

const today = '2026-12-16'
const state = createEmptyFinancialState(today)
state.pockets.push(
  ...['Nequi', 'Nu'].map((name) => ({
    id: `pk-${name}`,
    name,
    balance: 0,
    rateEA: 0,
    createdAtISO: today,
  })),
)
const parse = (text: string, previous?: SettlementDraft) =>
  parseSettlement(text, state, today, previous)

describe('parseSettlement', () => {
  test.each([
    'Carlos me pagó 1000000',
    'me pagó Carlos un millón',
    'Carlos me abonó $1.000.000',
    'Carlos me devolvió 1m',
    'Carlos me pagoo 1000 mil',
  ])('%s', (text) => {
    expect(parse(text)).toMatchObject({
      direction: 'collect',
      party: 'carlos',
      amount: 1_000_000,
      dateISO: today,
      affectsCash: true,
    })
  })

  test('keeps the direction and the meaning of relative amounts', () => {
    expect(parse('Carlos me devolvió todo')).toMatchObject({
      direction: 'collect',
      party: 'carlos',
      mode: 'full',
    })
    expect(parse('me abonó Carlos la mitad')).toMatchObject({
      direction: 'collect',
      party: 'carlos',
      mode: 'half',
    })
    expect(parse('le pagué a Carlos 200 mil desde Nequi')).toMatchObject({
      direction: 'pay',
      party: 'carlos',
      amount: 200_000,
      pocketId: 'pk-Nequi',
    })
  })

  test.each([
    ['pagué la cuota de la moto', 'installment', 'moto'],
    ['completar cuota moto', 'installment', 'moto'],
    ['ya page la cuoat de la moto', 'installment', 'moto'],
    ['hice un abono a capital de la moto por 100 mil', 'extra', 'moto'],
    ['pagué el mínimo de la tarjeta Nu', 'minimum', 'nu'],
    ['tarjeta Nu total', 'full', 'nu'],
    ['pagué el extracto de la tarjeta Nu', 'statement', 'nu'],
  ])('%s', (text, mode, party) => {
    const result = parse(text)
    expect(result).toMatchObject({ direction: 'pay', party, mode })
    expect(result?.pocketId).toBeUndefined()
  })

  test('corrects slots independently and discards outdated splits', () => {
    const initial = parse('Carlos me pagó todo')!
    const amount = parse('un millón', initial)!
    expect(amount.amount).toBe(1_000_000)
    expect(amount.mode).toBeUndefined()
    const dated = parse('fue ayer y me llegó a Nequi', amount)!
    const corrected = parse('perdón fueron 900 mil', {
      ...dated,
      targetId: 'id',
      allocations: [{ id: 'id', amount: 1_000_000 }],
    })!
    expect(corrected).toMatchObject({
      direction: 'collect',
      party: 'carlos',
      dateISO: '2026-12-15',
      amount: 900_000,
      pocketId: 'pk-Nequi',
      targetId: 'id',
    })
    expect(corrected.allocations).toBeUndefined()
    expect(initial.mode).toBe('full')
    expect(parse('le pagué a Ana 10 mil', corrected)).toMatchObject({
      direction: 'pay',
      party: 'ana',
      dateISO: today,
    })
  })

  test.each(['15/12/2026', '2026-12-15', '15 de diciembre'])(
    'separates date %s from amount',
    (date) => {
      expect(parse(`Carlos me pagó 100 mil el ${date}`)).toMatchObject({
        amount: 100_000,
        dateISO: '2026-12-15',
      })
    },
  )

  test.each([
    '0',
    '-100 mil',
    '50',
    '9999999999999999999',
    '20 mil y 30 mil',
    '1000 USD',
    '2000.55',
    '100 mil mañana',
    'mil millones',
    '100 mil el 31/13/2026',
    '100 mil ayer y hoy',
    '100 mil el 31/02/2026',
    '100 mil el 31 de febrero',
    '100 mil el 32',
  ])('flags unsafe input %s', (value) => {
    expect(parse(`Carlos me pagó ${value}`)?.issue).toBeTruthy()
  })

  test.each([
    'pagué 20 mil',
    'pagué 40 mil a crédito',
    'pagué la cuota de manejo',
    'pagué el almuerzo 20 mil',
    'pagué el mercado con la tarjeta Nu',
    'pagué 30 mil con tarjeta',
    'compré 30 mil con tarjeta Nu',
    'gasté ayer 20 mil desde Nequi',
    'mi saldo en Nequi',
    'Carlos no me pagó',
    'si Carlos me pagó 20 mil',
    'cuánto me pagó Carlos',
    '¿Carlos me pagó?',
    'quiero pagar la cuota de la moto',
    'no le pagué a Carlos',
    'Carlos me pagó el sueldo',
    'me pagaron 1 millón',
  ])('ignores unrelated message %s', (text) => {
    expect(parse(text)).toBeUndefined()
    expect(parse(text, parse('Carlos me pagó todo'))).toBeUndefined()
  })
})
