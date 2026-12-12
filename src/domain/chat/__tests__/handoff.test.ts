import { describe, expect, test } from 'bun:test'
import { buildChatHandoff } from '../handoff'
import type { AmountEntity, DateEntity, ParsedEntities } from '../types'

function amount(value: number, ambiguous = false): AmountEntity {
  const raw = String(value)
  return { start: 0, end: raw.length, value, raw, ambiguous }
}

function date(dateISO: string, start: number): DateEntity {
  return { start, end: start + 10, dateISO, raw: dateISO, precision: 'exact' }
}

function entities(partial: Partial<ParsedEntities> = {}): ParsedEntities {
  return {
    amounts: [],
    dates: [],
    frequencies: [],
    pockets: [],
    categories: [],
    contentTokens: [],
    ...partial,
  }
}

describe('buildChatHandoff', () => {
  test('ignores intents that are not a form handoff', () => {
    for (const intent of ['create_movement', 'mark_paid', 'query_debts', 'unknown'] as const) {
      expect(
        buildChatHandoff({
          intent,
          text: 'gaste 50 mil',
          entities: entities({ amounts: [amount(50_000)] }),
          title: 'Gaste',
          confidence: 0.9,
        }),
      ).toBeNull()
    }
  })

  test('ignores low-confidence intents', () => {
    expect(
      buildChatHandoff({
        intent: 'create_debt',
        text: 'deuda 2 millones',
        entities: entities({ amounts: [amount(2_000_000)] }),
        confidence: 0.49,
      }),
    ).toBeNull()
  })

  test('builds a debt prefill with the largest unambiguous amount', () => {
    const handoff = buildChatHandoff({
      intent: 'create_debt',
      text: 'deuda 2 millones y 500 mil de la tarjeta nu',
      entities: entities({ amounts: [amount(500_000), amount(2_000_000)] }),
      title: 'Deuda de la tarjeta Nu',
      confidence: 0.7,
    })

    expect(handoff).toEqual({
      intent: 'create_debt',
      label: 'Deuda $2.000.000 · Tarjeta Nu',
      prefill: { name: 'Tarjeta Nu', balance: 2_000_000 },
    })
  })

  test('falls back to the first amount scaled x1000 when every amount is ambiguous', () => {
    const handoff = buildChatHandoff({
      intent: 'create_debt',
      text: 'deuda 50 y 80',
      entities: entities({ amounts: [amount(50, true), amount(80, true)] }),
      confidence: 0.7,
    })

    if (handoff?.intent !== 'create_debt') throw new Error('expected a debt handoff')
    expect(handoff.prefill.balance).toBe(50_000)
  })

  test('allows a name-only debt handoff but drops an empty one', () => {
    const named = buildChatHandoff({
      intent: 'create_debt',
      text: 'deuda de la tarjeta nu',
      entities: entities(),
      title: 'Deuda de la tarjeta Nu',
      confidence: 0.7,
    })
    expect(named?.prefill).toEqual({ name: 'Tarjeta Nu' })

    const empty = buildChatHandoff({
      intent: 'create_debt',
      text: 'nueva deuda',
      entities: entities(),
      title: 'Deuda',
      confidence: 0.7,
    })
    expect(empty).toBeNull()
  })

  test('extracts the debtor at the end of the sentence', () => {
    const handoff = buildChatHandoff({
      intent: 'create_receivable',
      text: 'preste 350 mil a laura',
      entities: entities({ amounts: [amount(350_000)] }),
      title: 'Preste a Laura',
      confidence: 0.7,
    })

    expect(handoff).toEqual({
      intent: 'create_receivable',
      label: 'Por cobrar $350.000',
      prefill: { debtor: 'Laura', amount: 350_000 },
    })
  })

  test('extracts a debtor introduced by "de" and rejects stopwords', () => {
    const withDe = buildChatHandoff({
      intent: 'create_receivable',
      text: 'preste 350 mil de laura',
      entities: entities({ amounts: [amount(350_000)] }),
      title: 'Preste',
      confidence: 0.7,
    })
    if (withDe?.intent !== 'create_receivable') throw new Error('expected a receivable handoff')
    expect(withDe.prefill.debtor).toBe('Laura')

    const stopword = buildChatHandoff({
      intent: 'create_receivable',
      text: 'preste 350 mil a la',
      entities: entities({ amounts: [amount(350_000)] }),
      title: 'Preste',
      confidence: 0.7,
    })
    if (stopword?.intent !== 'create_receivable') throw new Error('expected a receivable handoff')
    expect(stopword.prefill.debtor).toBeUndefined()
  })

  test('does not read a date at the end as the debtor', () => {
    const text = 'preste 350 mil el 20 de diciembre'
    const decemberStart = text.indexOf('diciembre')
    const handoff = buildChatHandoff({
      intent: 'create_receivable',
      text,
      entities: entities({
        amounts: [amount(350_000)],
        dates: [date('2026-12-20', decemberStart)],
      }),
      confidence: 0.7,
    })

    if (handoff?.intent !== 'create_receivable') throw new Error('expected a receivable handoff')
    expect(handoff.prefill.debtor).toBeUndefined()
    expect(handoff.prefill.expectedDateISO).toBe('2026-12-20')
  })

  test('builds a transfer from the operating pocket by default', () => {
    const handoff = buildChatHandoff({
      intent: 'transfer_pockets',
      text: 'pasa 200 mil a la remunerada',
      entities: entities({ amounts: [amount(200_000)] }),
      confidence: 0.7,
    })

    expect(handoff).toEqual({
      intent: 'transfer_pockets',
      fromAssumed: true,
      label: 'Transferencia $200.000 · Operativa → Remunerado',
      prefill: { from: 'operating', to: 'remunerated', amount: 200_000 },
    })
  })

  test('builds a transfer from the remunerated pocket when the text says so', () => {
    for (const text of [
      'saca 100 mil de la remunerada',
      'pasa 100 mil desde la remunerada',
      'mueve 100 mil desde la remunerada',
    ]) {
      const handoff = buildChatHandoff({
        intent: 'transfer_pockets',
        text,
        entities: entities({ amounts: [amount(100_000)] }),
        confidence: 0.7,
      })
      if (handoff?.intent !== 'transfer_pockets') throw new Error('expected a transfer handoff')
      expect(handoff.prefill.from).toBe('remunerated')
      expect(handoff.fromAssumed).toBeUndefined()
      expect(handoff.label).toBe('Transferencia $100.000 · Remunerado → Operativa')
    }
  })

  test('extracts a debtor between "me debe" and the amount', () => {
    const handoff = buildChatHandoff({
      intent: 'create_receivable',
      text: 'me debe laura 350 mil',
      entities: entities({ amounts: [amount(350_000)] }),
      title: 'Me debe Laura',
      confidence: 0.7,
    })

    expect(handoff).toEqual({
      intent: 'create_receivable',
      label: 'Por cobrar $350.000',
      prefill: { debtor: 'Laura', amount: 350_000 },
    })
  })

  test('rejects a stopword between "me debe" and the amount', () => {
    const handoff = buildChatHandoff({
      intent: 'create_receivable',
      text: 'me debe la 350 mil',
      entities: entities({ amounts: [amount(350_000)] }),
      title: 'Me debe la',
      confidence: 0.7,
    })

    if (handoff?.intent !== 'create_receivable') throw new Error('expected a receivable handoff')
    expect(handoff.prefill.debtor).toBeUndefined()
  })

  test('does not invent a debtor for "me deben <amount>"', () => {
    const handoff = buildChatHandoff({
      intent: 'create_receivable',
      text: 'me deben 350 mil',
      entities: entities({ amounts: [amount(350_000)] }),
      title: 'Deben',
      confidence: 0.7,
    })

    expect(handoff).toEqual({
      intent: 'create_receivable',
      label: 'Por cobrar $350.000',
      prefill: { amount: 350_000 },
    })
  })

  test('drops the debt verb from the name', () => {
    const handoff = buildChatHandoff({
      intent: 'create_debt',
      text: 'debo 2 millones de la tarjeta nu',
      entities: entities({ amounts: [amount(2_000_000)] }),
      title: 'Debo de la tarjeta nu',
      confidence: 0.7,
    })

    expect(handoff).toEqual({
      intent: 'create_debt',
      label: 'Deuda $2.000.000 · Tarjeta nu',
      prefill: { name: 'Tarjeta nu', balance: 2_000_000 },
    })
  })

  test('builds a transfer from operating for "ahorra <amount>"', () => {
    const handoff = buildChatHandoff({
      intent: 'transfer_pockets',
      text: 'ahorra 200 mil',
      entities: entities({ amounts: [amount(200_000)] }),
      confidence: 0.7,
    })

    expect(handoff).toEqual({
      intent: 'transfer_pockets',
      fromAssumed: true,
      label: 'Transferencia $200.000 · Operativa → Remunerado',
      prefill: { from: 'operating', to: 'remunerated', amount: 200_000 },
    })
  })

  test('falls back to a yield pocket as destination when the legacy one is gone', () => {
    const pockets = [
      {
        id: 'operating',
        name: 'Cuenta operativa',
        balance: 0,
        rateEA: 0,
        system: true,
        createdAtISO: '2026-12-04',
      },
      {
        id: 'pk-1',
        name: 'Ahorro viaje',
        balance: 0,
        rateEA: 0.12,
        createdAtISO: '2026-12-04',
      },
    ]
    const handoff = buildChatHandoff({
      intent: 'transfer_pockets',
      text: 'pasa 200 mil a la remunerada',
      entities: entities({ amounts: [amount(200_000)] }),
      confidence: 0.7,
      pockets,
    })

    expect(handoff).toEqual({
      intent: 'transfer_pockets',
      fromAssumed: true,
      label: 'Transferencia $200.000 · Cuenta operativa → Ahorro viaje',
      prefill: { from: 'operating', to: 'pk-1', amount: 200_000 },
    })
  })

  test('falls back from the legacy remunerated source to a yield pocket', () => {
    const text = 'saca 100 mil de la remunerada'
    const pockets = [
      {
        id: 'operating',
        name: 'Cuenta operativa',
        balance: 0,
        rateEA: 0,
        system: true,
        createdAtISO: '2026-12-04',
      },
      {
        id: 'pk-1',
        name: 'Ahorro viaje',
        balance: 0,
        rateEA: 0.12,
        createdAtISO: '2026-12-04',
      },
    ]
    const handoff = buildChatHandoff({
      intent: 'transfer_pockets',
      text,
      entities: entities({
        amounts: [amount(100_000)],
        pockets: [
          {
            start: text.indexOf('remunerada'),
            end: text.length,
            pocketId: 'remunerated',
            raw: 'remunerada',
          },
        ],
      }),
      confidence: 0.7,
      pockets,
    })

    expect(handoff).toEqual({
      intent: 'transfer_pockets',
      label: 'Transferencia $100.000 · Ahorro viaje → Cuenta operativa',
      prefill: { from: 'pk-1', to: 'operating', amount: 100_000 },
    })
  })

  test('requires an amount for a transfer', () => {
    expect(
      buildChatHandoff({
        intent: 'transfer_pockets',
        text: 'pasa a la remunerada',
        entities: entities(),
        title: 'Pasa',
        confidence: 0.7,
      }),
    ).toBeNull()
  })
})
