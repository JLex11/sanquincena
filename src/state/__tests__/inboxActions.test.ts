import { describe, expect, test } from 'bun:test'
import { registrationFromReceipt } from '../inboxActions'

describe('inboxActions.registrationFromReceipt', () => {
  test('returns undefined when receipt is missing', () => {
    expect(registrationFromReceipt(undefined)).toBeUndefined()
  })

  test('maps bank_match, collection_link, card_purchase, card_payment, and receivable_collection', () => {
    const bank = {
      kind: 'debt_payment' as const,
      debtId: 'd-1',
      paymentIds: ['p-1'],
      entryIds: ['le-1'],
    }
    expect(
      registrationFromReceipt({
        kind: 'bank_match',
        bank: bank as never,
        summary: 'Pago',
        affectsCash: true,
      }),
    ).toEqual({ kind: 'bank_match', bank: bank as never, affectsCash: true })

    expect(
      registrationFromReceipt({
        kind: 'collection_link',
        summary: 'Vínculo',
        entryIds: ['le-1', 'le-2'],
      }),
    ).toEqual({ kind: 'collection_link', entryIds: ['le-1', 'le-2'], affectsCash: false })

    expect(
      registrationFromReceipt({
        kind: 'card_purchase',
        summary: 'Compra',
        debtId: 'd-1',
        planId: 'plan-1',
      }),
    ).toEqual({ kind: 'card_purchase', debtId: 'd-1', planId: 'plan-1', affectsCash: false })

    expect(
      registrationFromReceipt({
        kind: 'card_payment',
        paymentId: 'pay-1',
        summary: 'Abono',
        debtId: 'd-1',
        affectsCash: true,
      }),
    ).toEqual({ kind: 'card_payment', paymentId: 'pay-1', debtId: 'd-1', affectsCash: true })

    expect(
      registrationFromReceipt({
        kind: 'receivable_collection',
        summary: 'Cobro',
        receivableId: 'rec-1',
        collectionId: 'col-1',
        pocketId: 'operating',
        affectsCash: true,
        settled: true,
      }),
    ).toEqual({
      kind: 'receivable_collection',
      receivableId: 'rec-1',
      collectionId: 'col-1',
      pocketId: 'operating',
      affectsCash: true,
    })
  })

  test('maps history and chat undo variants to movement registrations', () => {
    expect(
      registrationFromReceipt({
        kind: 'history',
        summary: 'Histórico',
        ruleId: 'r-1',
        occurrenceKey: 'r-1:2026-03-01',
        effectiveDateISO: '2026-03-01',
      }),
    ).toEqual({
      kind: 'movement',
      ruleId: 'r-1',
      occurrenceKey: 'r-1:2026-03-01',
      effectiveDateISO: '2026-03-01',
      affectsCash: false,
    })

    expect(
      registrationFromReceipt({
        kind: 'chat',
        summary: 'Chat',
        chat: {
          summary: 'Chat',
          undo: { kind: 'register_and_pay', ruleId: 'r-2', occurrenceKey: 'r-2:2026-03-02' },
        } as never,
      }),
    ).toEqual({
      kind: 'movement',
      ruleId: 'r-2',
      occurrenceKey: 'r-2:2026-03-02',
      affectsCash: true,
    })

    expect(
      registrationFromReceipt({
        kind: 'chat',
        summary: 'Chat',
        chat: { summary: 'Chat', undo: { kind: 'delete_rule', ruleId: 'r-3' } } as never,
      }),
    ).toEqual({ kind: 'movement', ruleId: 'r-3', affectsCash: true })

    expect(
      registrationFromReceipt({
        kind: 'chat',
        summary: 'Chat',
        chat: {
          summary: 'Chat',
          undo: { kind: 'unpay_occurrence', occurrenceKey: 'r-4:2026-03-04' },
        } as never,
      }),
    ).toEqual({ kind: 'movement', occurrenceKey: 'r-4:2026-03-04', affectsCash: true })

    expect(
      registrationFromReceipt({
        kind: 'chat',
        summary: 'Chat',
        chat: { summary: 'Chat', undo: { kind: 'none' } } as never,
      }),
    ).toEqual({ kind: 'movement', affectsCash: true })
  })
})
