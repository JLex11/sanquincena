import { describe, expect, test } from 'bun:test'
import type { AnswerEvent, AnswerFilter, ChatAnswer } from '../../../domain/chat/query/types'
import { areLivePreviewPropsEqual, livePreviewModel } from '../livePreview'

const filter: AnswerFilter = {}

function makeEvent(overrides: Partial<AnswerEvent> = {}): AnswerEvent {
  return {
    key: 'event-1',
    dateISO: '2026-12-04',
    title: 'Mercado',
    category: 'Comida',
    amount: 45_000,
    kind: 'expense',
    source: 'ledger',
    recordStatus: 'paid',
    unknownAmount: false,
    ...overrides,
  }
}

describe('livePreviewModel', () => {
  test('summarizes each query in order without adding unrelated amounts', () => {
    const metric = { kind: 'metric', amount: 5000, filter, overline: 'Hoy', caption: '' } as const
    expect(
      livePreviewModel({
        kind: 'compound',
        title: 'Tu resumen',
        answers: [
          { ...metric, title: 'Saldo' },
          { ...metric, title: 'Gastos' },
        ],
      }),
    ).toEqual({ title: 'Tu resumen', overline: '2 consultas', caption: 'Saldo · Gastos' })
  })

  test('previews cycle spending separately from available funds', () => {
    expect(
      livePreviewModel({
        kind: 'metric',
        title: 'Cómo voy',
        overline: 'Resumen de quincena',
        amount: 450_000,
        caption: 'Resumen',
        filter,
        detail: {
          kind: 'briefing',
          spent: 80_000,
          expected: 100_000,
          pendingCount: 0,
          pendingTotal: 0,
          status: 'Vas bien',
        },
      }),
    ).toEqual({
      title: 'Gasto del ciclo',
      overline: 'Resumen de quincena',
      amount: 80_000,
      caption: 'Disponible $450.000',
    })
  })

  test('summarizes a metric with overline, amount, caption and secondary', () => {
    const answer: ChatAnswer = {
      kind: 'metric',
      title: 'Gastos de diciembre',
      overline: 'Diciembre',
      amount: 1_250_000,
      caption: 'Frente a noviembre subió un 8 %.',
      secondary: { label: 'Pendiente', amount: 320_000, caption: '3 planes' },
      filter,
      scope: 'paid',
    }

    expect(livePreviewModel(answer)).toEqual({
      title: 'Gastos de diciembre',
      overline: 'Diciembre',
      amount: 1_250_000,
      caption: 'Frente a noviembre subió un 8 %.',
      secondary: 'Pendiente · $320.000 · 3 planes',
      scope: 'paid',
    })
  })

  test('summarizes a breakdown with its total and row count', () => {
    const answer: ChatAnswer = {
      kind: 'breakdown',
      title: 'Gastos por categoría',
      total: 850_000,
      scope: 'paid',
      rows: [
        {
          label: 'Comida',
          amount: 500_000,
          share: 0.588,
          filter,
        },
        {
          label: 'Transporte',
          amount: 350_000,
          share: 0.412,
          filter,
        },
      ],
      caption: 'Diciembre, solo pagados.',
    }

    expect(livePreviewModel(answer)).toEqual({
      title: 'Gastos por categoría',
      overline: 'Diciembre, solo pagados.',
      amount: 850_000,
      caption: '2 categorías',
      scope: 'paid',
    })
  })

  test('falls back to «Desglose» when the breakdown caption is empty', () => {
    const answer: ChatAnswer = {
      kind: 'breakdown',
      title: 'Gastos por categoría',
      total: 0,
      scope: 'registered',
      rows: [],
      caption: '   ',
    }

    expect(livePreviewModel(answer)?.overline).toBe('Desglose')
    expect(livePreviewModel(answer)?.caption).toBe('0 categorías')
  })

  test('summarizes events with their count and total', () => {
    const answer: ChatAnswer = {
      kind: 'events',
      title: 'Movimientos de la semana',
      events: [makeEvent(), makeEvent({ key: 'event-2', title: 'Café' })],
      total: 90_000,
      hasMore: true,
      filter,
      scope: 'paid',
    }

    expect(livePreviewModel(answer)).toEqual({
      title: 'Movimientos de la semana',
      overline: '2 movimientos',
      amount: 90_000,
      caption: 'Hay más movimientos',
      scope: 'paid',
    })
  })

  test('uses the singular for a single event and omits the total when absent', () => {
    const answer: ChatAnswer = {
      kind: 'events',
      title: 'Movimientos de hoy',
      events: [makeEvent()],
      hasMore: false,
      filter,
    }

    const model = livePreviewModel(answer)
    expect(model?.overline).toBe('1 movimiento')
    expect(model?.amount).toBeUndefined()
    expect(model?.caption).toBeUndefined()
    expect(model?.scope).toBeUndefined()
  })

  test('summarizes debts with the caption as overline and the total', () => {
    const answer: ChatAnswer = {
      kind: 'debts',
      title: 'Tus deudas',
      total: -2_400_000,
      rows: [{ debtId: 'debt-1', name: 'Tarjeta', balance: 2_400_000, monthlyPayment: 300_000 }],
      caption: 'Saldo pendiente de todas tus deudas.',
    }

    expect(livePreviewModel(answer)).toEqual({
      title: 'Tus deudas',
      overline: 'Saldo pendiente de todas tus deudas.',
      amount: -2_400_000,
      caption: '1 deuda',
    })
  })

  test('summarizes receivables with the caption as overline and the total', () => {
    const answer: ChatAnswer = {
      kind: 'receivables',
      title: 'Te deben',
      total: 450_000,
      rows: [
        {
          receivableId: 'rec-1',
          debtor: 'Ana',
          title: 'Préstamo',
          amount: 450_000,
          expectedDateISO: '2026-12-15',
        },
      ],
      caption: 'Cuentas por cobrar activas.',
    }

    expect(livePreviewModel(answer)).toEqual({
      title: 'Te deben',
      overline: 'Cuentas por cobrar activas.',
      amount: 450_000,
      caption: '1 cuenta por cobrar',
    })
  })

  test('summarizes a projection with the ending balance', () => {
    const answer: ChatAnswer = {
      kind: 'projection',
      title: 'Proyección a 12 meses',
      endBalance: 3_200_000,
      endDateISO: '2027-12-04',
      lowest: { dateISO: '2027-01-10', total: 120_000 },
      points: [{ dateISO: '2027-12-04', total: 3_200_000 }],
      breaches: 0,
      caption: 'Con tus planes actuales.',
    }

    expect(livePreviewModel(answer)).toEqual({
      title: 'Proyección a 12 meses',
      overline: 'Con tus planes actuales.',
      amount: 3_200_000,
      caption: 'Saldo al 4 Dic 2027',
    })
  })

  test('summarizes a trend without inventing a total amount', () => {
    const answer: ChatAnswer = {
      kind: 'trend',
      title: 'Tendencia de gastos',
      scope: 'paid',
      months: [
        { monthISO: '2026-11', label: 'Nov', income: 100, expense: 200 },
        { monthISO: '2026-12', label: 'Dic', income: 150, expense: 250 },
      ],
      caption: 'Últimos dos meses.',
      filter,
    }

    expect(livePreviewModel(answer)).toEqual({
      title: 'Tendencia de gastos',
      overline: 'Últimos dos meses.',
      caption: '2 meses',
      scope: 'paid',
    })
    expect(
      livePreviewModel({ ...answer, title: 'Tendencia', filter: { kind: 'income' } })?.title,
    ).toBe('Tendencia de ingresos')
  })

  test('keeps clarify interactive and compacts comparisons with their delta', () => {
    const clarify: ChatAnswer = {
      kind: 'clarify',
      title: '¿Qué quieres ver?',
      body: 'Elige un rango.',
      suggestions: [],
    }
    const comparison: ChatAnswer = {
      kind: 'comparison',
      title: 'Diciembre frente a noviembre',
      overline: 'Diciembre',
      current: {
        period: { startISO: '2026-12-01', endISO: '2026-12-31' },
        label: 'Diciembre',
        amount: 900,
        caption: 'x',
      },
      previous: {
        period: { startISO: '2026-11-01', endISO: '2026-11-30' },
        label: 'Noviembre',
        amount: 800,
        caption: 'y',
      },
      delta: 100,
      deltaPercent: 12.5,
      direction: 'up',
      scope: 'paid',
      caption: 'Subió.',
      filter,
    }

    expect(livePreviewModel(clarify)).toBeNull()
    expect(livePreviewModel(comparison)).toEqual({
      title: comparison.title,
      overline: comparison.overline,
      caption: '$100 más · +13 %',
      scope: 'paid',
    })
    expect(
      livePreviewModel({ ...comparison, direction: 'equal', delta: 0, deltaPercent: 0 })?.caption,
    ).toBe('Sin cambio')
    expect(livePreviewModel({ ...comparison, deltaPercent: null })?.caption).toBe(
      '$100 más · Sin base',
    )
  })

  test('summarizes triage answers with their pending counts', () => {
    const inbox: ChatAnswer = {
      kind: 'inbox',
      title: 'Bandeja',
      total: 2,
      items: [
        { id: 'i1', title: 'Bancolombia', amount: 45_000, dateISO: '2026-12-08', status: 'review' },
      ],
      hasMore: false,
      caption: '2 mensajes por revisar · 1 requiere revisión',
    }
    expect(livePreviewModel(inbox)).toEqual({
      title: 'Bandeja',
      overline: '2 mensajes por revisar · 1 requiere revisión',
      caption: '2 mensajes',
    })
    const receipts: ChatAnswer = {
      kind: 'receipts',
      title: 'Comprobantes por revisar',
      total: 1,
      items: [],
      hasMore: false,
      caption: '1 comprobante por revisar · 1 requiere revisión',
    }
    expect(livePreviewModel(receipts)?.caption).toBe('1 comprobante')
  })
})

describe('areLivePreviewPropsEqual', () => {
  const baseMetric: ChatAnswer = {
    kind: 'metric',
    title: 'Gastos de diciembre',
    overline: 'Diciembre',
    amount: 1_250_000,
    caption: 'Frente a noviembre subió un 8 %.',
    secondary: { label: 'Pendiente', amount: 320_000, caption: '3 planes' },
    filter,
    scope: 'paid',
  }

  const baseComparison: ChatAnswer = {
    kind: 'comparison',
    title: 'Diciembre frente a noviembre',
    overline: 'Diciembre',
    current: {
      period: { startISO: '2026-12-01', endISO: '2026-12-31' },
      label: 'Diciembre',
      amount: 900,
      caption: 'x',
    },
    previous: {
      period: { startISO: '2026-11-01', endISO: '2026-11-30' },
      label: 'Noviembre',
      amount: 800,
      caption: 'y',
    },
    delta: 100,
    deltaPercent: 12.5,
    direction: 'up',
    scope: 'paid',
    caption: 'Subió.',
    filter,
  }

  test('returns true for distinct answer instances with identical preview fields', () => {
    const nextMetric: ChatAnswer = {
      ...baseMetric,
      secondary: { ...baseMetric.secondary! },
      filter: { ...filter },
    }
    expect(areLivePreviewPropsEqual({ answer: baseMetric }, { answer: nextMetric })).toBe(true)
  })

  test('returns false when any displayed preview field changes', () => {
    expect(
      areLivePreviewPropsEqual({ answer: baseMetric }, { answer: { ...baseMetric, amount: 1 } }),
    ).toBe(false)
    expect(
      areLivePreviewPropsEqual(
        { answer: baseMetric },
        { answer: { ...baseMetric, title: 'Ingresos' } },
      ),
    ).toBe(false)
    expect(
      areLivePreviewPropsEqual(
        { answer: baseMetric },
        { answer: { ...baseMetric, overline: 'Noviembre' } },
      ),
    ).toBe(false)
    expect(
      areLivePreviewPropsEqual(
        { answer: baseMetric },
        { answer: { ...baseMetric, caption: 'Otro detalle.' } },
      ),
    ).toBe(false)
    expect(
      areLivePreviewPropsEqual(
        { answer: baseMetric },
        { answer: { ...baseMetric, secondary: undefined } },
      ),
    ).toBe(false)
    expect(
      areLivePreviewPropsEqual({ answer: baseMetric }, { answer: { ...baseMetric, scope: 'all' } }),
    ).toBe(false)
  })

  test('checks onRespond only for comparison and trend answers', () => {
    const first = () => {}
    const second = () => {}
    expect(
      areLivePreviewPropsEqual(
        { answer: baseMetric, onRespond: first },
        { answer: { ...baseMetric }, onRespond: second },
      ),
    ).toBe(true)
    expect(
      areLivePreviewPropsEqual(
        { answer: baseComparison, onRespond: first },
        { answer: { ...baseComparison }, onRespond: second },
      ),
    ).toBe(false)
    expect(
      areLivePreviewPropsEqual(
        { answer: baseComparison, onRespond: first },
        { answer: { ...baseComparison }, onRespond: first },
      ),
    ).toBe(true)
    expect(
      areLivePreviewPropsEqual(
        { answer: baseComparison, onRespond: first },
        { answer: { ...baseComparison } },
      ),
    ).toBe(false)

    const trend: ChatAnswer = {
      kind: 'trend',
      title: 'Tendencia',
      caption: 'Últimos meses',
      scope: 'paid',
      filter,
      months: [],
    }
    expect(
      areLivePreviewPropsEqual(
        { answer: trend, onRespond: first },
        { answer: { ...trend }, onRespond: second },
      ),
    ).toBe(false)
  })

  test('returns true when both models are null and false when only one is null', () => {
    const clarify: ChatAnswer = {
      kind: 'clarify',
      title: '¿Cuál?',
      body: 'Elige.',
      suggestions: [],
    }
    expect(areLivePreviewPropsEqual({ answer: clarify }, { answer: { ...clarify } })).toBe(true)
    expect(areLivePreviewPropsEqual({ answer: clarify }, { answer: baseMetric })).toBe(false)
  })
})
