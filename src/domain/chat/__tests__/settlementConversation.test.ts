import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { shouldFallbackChat } from '../../localModel/chatFallback'
import { pocketBalance } from '../../pockets'
import { receivableRemainingAmount } from '../../receivable'
import { receivableEffect } from '../../receivableEffect'
import { interpretChatMessage } from '../interpret'
import type { SettlementDraft } from '../settlement'
import { applySettlement } from '../settlementEngine'
import { reviewSettlement } from '../settlementReview'

const todayISO = '2026-12-16'

function conversation() {
  const state = createEmptyFinancialState('2026-12-01')
  state.initialized = true
  state.pockets.push({
    id: 'nequi',
    name: 'Nequi',
    balance: 500_000,
    rateEA: 0,
    createdAtISO: '2026-12-01',
  })
  state.receivables.push({
    id: 'in',
    debtor: 'Carlos',
    title: 'Préstamo',
    amount: 1_500_000,
    collected: false,
    expectedDateISO: '2026-12-30',
    includedInProjection: true,
  })
  state.debts.push({
    id: 'out',
    name: 'Moto',
    creditor: 'Carlos',
    kind: 'loan',
    balance: 2_000_000,
    monthlyPayment: 400_000,
    annualRateEA: 0,
    cutoffDay: 1,
    paymentDay: 20,
    extraPayments: [],
    active: true,
  })
  function say(text: string, pendingSettlement?: SettlementDraft) {
    const result = interpretChatMessage(text, { state, todayISO, pendingSettlement })
    expect(result.candidates).toEqual([])
    expect(result.parsed.candidates).toEqual([])
    expect(shouldFallbackChat(result)).toBe(false)
    if (!result.settlement) throw new Error(`No se interpretó: ${text}`)
    return result.settlement
  }
  function confirm(draft: SettlementDraft) {
    const review = reviewSettlement(draft, state, todayISO)
    if (!review.order) throw new Error(JSON.stringify(review))
    const result = applySettlement(state, review.order, todayISO, 'test-payment')
    if (!result.ok) throw new Error(result.error)
    return result.state
  }
  return { say, confirm, state }
}

test('Carlos me pagó 1000000: la vista previa conserva el saldo y confirmar no duplica ingresos', () => {
  const { say, confirm, state } = conversation()
  const before = JSON.stringify(state)
  const draft = say('Carlos me pagó 1000000')
  const review = reviewSettlement(draft, state, todayISO)
  expect(review.order?.direction).toBe('collect')
  expect(review.remaining).toBe(500_000)
  expect(JSON.stringify(state)).toBe(before)
  const next = confirm(draft)
  expect(next.debts).toEqual(state.debts)
  expect(pocketBalance(next, 'operating')).toBe(pocketBalance(state, 'operating') + 1_000_000)
  expect(receivableEffect(next, next.ledger!.at(-1)!)?.economicAmount).toBe(0)
  expect(next.rules).toEqual(state.rules)
})

test('una corrección mantiene la contraparte, la fecha efectiva y el bolsillo', () => {
  const { say, confirm } = conversation()
  const start = say('Carlos me pagó')
  const amount = say('Un millón', start)
  const dated = say('Fue ayer y me llegó a Nequi', amount)
  const corrected = say('Perdón, fueron 900 mil', dated)
  const next = confirm(corrected)
  expect(pocketBalance(next, 'nequi')).toBe(1_400_000)
  expect(receivableRemainingAmount(next.receivables[0]!)).toBe(600_000)
  expect(next.ledger!.at(-1)).toMatchObject({
    effectiveDateISO: '2026-12-15',
    recordedDateISO: todayISO,
  })
})

test('la misma persona puede ser acreedor y deudor: el verbo determina la dirección', () => {
  const { say, confirm, state } = conversation()
  const next = confirm(say('Le pagué 300 mil a Carlos desde Nequi'))
  expect(next.receivables).toEqual(state.receivables)
  expect(next.debts[0]?.balance).toBe(1_700_000)
  expect(pocketBalance(next, 'nequi')).toBe(200_000)
})

test('sin coincidencia ofrece movimiento independiente, sin registrarlo', () => {
  const { say, state } = conversation()
  const review = reviewSettlement(say('Laura me pagó 1000000'), state, todayISO)
  expect(review.order).toBeUndefined()
  expect(review.choices.some((choice) => choice.patch.independent)).toBe(true)
})

test('no se ejecuta un lote parcial ni se registra una consulta como pago', () => {
  const { state } = conversation()
  for (const text of [
    'Carlos me pagó 1000000 y gasté 30 mil en almuerzo',
    '¿Carlos me pagó 1000000?',
    'Carlos no me pagó 1000000',
    'Carlos no me abonó 200 mil',
    'No le pagué 100 mil a Carlos',
    'Simula un abono de 200 mil a la moto',
  ]) {
    const result = interpretChatMessage(text, { state, todayISO })
    expect(result.candidates).toEqual([])
    if (result.settlement)
      expect(reviewSettlement(result.settlement, state, todayISO).order).toBeUndefined()
  }
})

test('pago total, selección por nombre y cobro ya conciliado', () => {
  const { say, confirm, state } = conversation()
  const full = confirm(say('Pagué todo lo de Carlos'))
  expect(full.debts[0]?.balance).toBe(0)
  const unassigned = say('Pagué 300 mil desde ahorros')
  expect(unassigned.pocketId).toBe('remunerated')
  expect(reviewSettlement(unassigned, state, todayISO).order).toBeUndefined()
  const selected = say('Moto', unassigned)
  expect(selected.party).toBe('moto')
  expect(selected.amount).toBe(300000)
  const received = confirm(say('Carlos me pagó 100 mil sin afectar el saldo'))
  expect(received.pockets).toEqual(state.pockets)
  expect(receivableRemainingAmount(received.receivables[0]!)).toBe(1_400_000)
})

test('una respuesta anterior nunca paga la cuota siguiente ni vuelve a cobrar una cuenta saldada', () => {
  const { say, confirm } = conversation()
  const installment = say('Pagué la cuota de la moto')
  const paid = confirm(installment)
  expect(
    reviewSettlement(
      { ...installment, targetId: 'out', expectedDueDateISO: '2026-12-20' },
      paid,
      todayISO,
    ).order,
  ).toBeUndefined()
  const draft = say('Carlos me devolvió todo')
  const collected = confirm(draft)
  const review = reviewSettlement(draft, collected, todayISO)
  expect(review.prompt).toContain('saldada')
  expect(review.order).toBeUndefined()
})

test('al completar la cuota solo se ofrece lo que falta', () => {
  const { say, confirm } = conversation()
  const partial = confirm(say('Le pagué 300 mil a Carlos'))
  const draft = say('Completé la cuota de la moto')
  const review = reviewSettlement(draft, partial, todayISO)
  expect(review.order?.parts).toEqual([{ id: 'out', amount: 100000 }])
})

test('respeta los conectores de un nombre y revisa una cuota recibida', () => {
  const { state, say, confirm } = conversation()
  state.receivables[0]!.debtor = 'Contacto de ejemplo'
  const draft = say('Contacto de ejemplo me pagó 100 mil')
  expect(reviewSettlement(draft, state, todayISO).order?.parts[0]?.id).toBe('in')
  const corrected = say('Perdón, fueron 150 mil', draft)
  expect(receivableRemainingAmount(confirm(corrected).receivables[0]!)).toBe(1_350_000)
  expect(say('Contacto de ejemplo me pagó la cuota de 100 mil').mode).toBeUndefined()
})

test('abono extra y pago de préstamo reconocen a la persona correcta', () => {
  const { say } = conversation()
  expect(say('Abono extra de 500 mil a Carlos')).toMatchObject({ mode: 'extra', party: 'carlos' })
  expect(say('Le hice un abono de 200 mil a Carlos')).toMatchObject({
    direction: 'pay',
    party: 'carlos',
  })
  expect(say('Pagué los 500 mil que le debía a Carlos')).toMatchObject({
    direction: 'pay',
    party: 'carlos',
  })
  expect(say('Carlos me pagó 100 mil por el préstamo')).toMatchObject({
    direction: 'collect',
    party: 'carlos',
  })
})

test('una tarjeta y un préstamo con el mismo acreedor no se liquidan juntos', () => {
  const { state, say, confirm } = conversation()
  state.debts.push({ ...state.debts[0]!, id: 'card', name: 'Visa', kind: 'credit_card' })
  const paid = confirm(say('Pagué toda la tarjeta de Carlos'))
  expect(paid.debts[0]?.balance).toBe(2_000_000)
  expect(paid.debts[1]?.balance).toBe(0)
})
