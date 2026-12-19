import { describe, expect, test } from 'bun:test'
import type { ChatHandoff } from '../../../../domain/chat/types'
import { handoffCardModel } from '../handoffCardModel'

describe('handoff card model', () => {
  test('debt handoff exposes amount, detail and form label', () => {
    const handoff: ChatHandoff = {
      intent: 'create_debt',
      label: 'Deuda $2.000.000 · Tarjeta',
      prefill: { name: 'Tarjeta', balance: 2_000_000, monthlyPayment: 100_000 },
    }
    const model = handoffCardModel(handoff)
    expect(model).toMatchObject({
      kind: 'debt',
      amount: 2_000_000,
      caption: 'Tarjeta · $100.000 al mes',
      openAccessibilityLabel: 'Abrir formulario: Deuda $2.000.000 · Tarjeta',
      canConfirm: false,
    })
    expect(model?.debtor).toBeUndefined()
  })

  test('receivable handoff exposes debtor and form label', () => {
    const handoff: ChatHandoff = {
      intent: 'create_receivable',
      label: 'Por cobrar $350.000 · Laura',
      prefill: { debtor: 'Laura', title: 'Préstamo', amount: 350_000 },
    }
    const model = handoffCardModel(handoff)
    expect(model).toMatchObject({
      kind: 'receivable',
      amount: 350_000,
      debtor: 'Laura',
      caption: 'Préstamo',
      openAccessibilityLabel: 'Abrir formulario: Por cobrar $350.000 · Laura',
      canConfirm: false,
    })
  })

  test('transfer handoff resolves pockets, direction and confirmation', () => {
    const handoff: ChatHandoff = {
      intent: 'transfer_pockets',
      label: 'Transferencia $200.000 · Operativa → Remunerado',
      prefill: { from: 'operating', to: 'remunerated', amount: 200_000 },
    }
    const pockets = [
      { id: 'operating' as const, name: 'Operativa', balance: 1_000_000 },
      { id: 'remunerated' as const, name: 'Remunerado', balance: 500_000 },
    ]
    const model = handoffCardModel(handoff, { pockets, canConfirm: true })
    expect(model).toMatchObject({
      kind: 'transfer',
      amount: 200_000,
      from: 'operating',
      fromLabel: 'Operativa',
      canConfirm: true,
      direction: 'Operativa → Remunerado',
      openAccessibilityLabel: 'Abrir formulario: Transferencia $200.000 · Operativa → Remunerado',
    })
    expect(model?.destinations.map((pocket) => pocket.id)).toEqual(['remunerated'])
    expect(model?.to?.id).toBe('remunerated')

    expect(handoffCardModel(handoff, { pockets, canConfirm: false })?.canConfirm).toBe(false)
  })

  test('unknown runtime handoff intents produce no card model', () => {
    const unknown = {
      intent: 'future_intent',
      label: 'Futuro',
      prefill: {},
    } as unknown as ChatHandoff
    expect(handoffCardModel(unknown)).toBeUndefined()
  })
})
