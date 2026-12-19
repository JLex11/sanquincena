import { describe, expect, test } from 'bun:test'
import type { SingleChatAnswer } from '../../chat/query/types'
import { queryFacts } from '../queryFacts'

const metric = {
  kind: 'metric',
  title: 'Gastos',
  amount: 80,
  overline: 'Hoy',
  caption: 'Hasta el cierre',
  filter: {},
} satisfies SingleChatAnswer
const period = { startISO: '2026-12-01', endISO: '2026-12-15' }

describe('queryFacts', () => {
  test('keeps the signed shortfall and the actual balance without reconstructing either amount', () => {
    const rows = [
      { label: 'Saldo actual', amount: 150 },
      { label: 'Metas', amount: -200 },
    ]
    const facts = queryFacts({ ...metric, amount: -50, detail: { kind: 'available', rows } })
    expect(facts.primary).toEqual({
      label: 'Faltante',
      amount: -50,
      caption: metric.caption,
      tone: 'negative',
    })
    expect(facts.rows[0]).toEqual(rows[0]!)
    expect(facts.rows[1]?.amount).toBe(-200)
    const balance = queryFacts({
      ...metric,
      detail: { kind: 'balance', rows: [{ label: 'Banco', amount: 80 }] },
      caption: 'Banco $80',
    })
    expect(balance.primary).toEqual({ label: 'Saldo actual', amount: 80, caption: 'Hoy' })
    expect(balance.hasDetail).toBe(true)
  })

  test('briefing leads with spending instead of the remaining amount or pending count', () => {
    const facts = queryFacts({
      ...metric,
      detail: {
        kind: 'briefing',
        spent: 900,
        expected: 0,
        pendingCount: 2,
        pendingTotal: 30,
        status: 'Vas justo',
        closingNote: 'Cierre anterior',
      },
    })
    expect(facts.primary?.amount).toBe(900)
    expect(facts.secondary?.amount).toBe(80)
    expect(facts.rows.map((row) => row.amount)).toEqual([30])
    expect(facts.note?.text).toBe('Cierre anterior')
  })

  test('preserves scope, date and all rows independently of rendering limits', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      label: String(i),
      amount: i,
      caption: 'Detalle',
    }))
    const facts = queryFacts({
      ...metric,
      scope: 'registered',
      detail: { kind: 'movements', periodLabel: 'Diciembre', rows },
      footnote: 'Sin transferencias',
    })
    expect(facts.primary?.caption).toBe('Diciembre · Registrado')
    expect(facts.rows).toEqual(rows)
    expect(facts.note?.text).toBe('Sin transferencias')
    for (const kind of ['tool', 'goals', 'vehicle'] as const) {
      expect(queryFacts({ ...metric, detail: { kind, rows } }).rows).toEqual(rows)
    }
    expect(queryFacts(metric).primary?.caption).toContain(metric.caption)
  })

  test('keeps the hypothetical context and original monthly balances', () => {
    const simulated = queryFacts({
      ...metric,
      detail: {
        kind: 'simulation',
        scenario: 'Si gastas 20',
        explanation: 'No cubre la reserva.',
        params: { mode: 'expense', initialAmount: 20, availableBefore: 100 },
      },
    })
    expect(simulated.primary?.caption).toContain('Si gastas 20')
    expect(simulated.hasDetail).toBe(true)
    expect(simulated.note?.text).toBe('No cubre la reserva.')
    const purchase = queryFacts({
      ...metric,
      detail: {
        kind: 'affordability',
        targetAmount: 50,
        baseFloor: 20,
        months: [{ monthISO: '2026-12', label: 'Dic', closingBalance: 100 }],
      },
    })
    expect(purchase.primary?.amount).toBe(50)
    expect(purchase.rows[0]?.amount).toBe(100)
  })

  test('selects the provided net worth and income, keeping exclusions', () => {
    const net = queryFacts({
      ...metric,
      amount: -400,
      caption: 'Excluye activos sin registrar.',
      detail: {
        kind: 'net_worth',
        availableTotal: 500,
        debtsTotal: 1200,
        receivablesTotal: 300,
        monthlyIncome: 2000,
      },
    })
    expect(net.primary).toMatchObject({ label: 'Patrimonio neto', amount: -400 })
    expect(net.note?.text).toContain('Excluye')
    const income = queryFacts({
      ...metric,
      detail: {
        kind: 'income_split',
        monthlyIncome: 2000,
        recurringExpenses: 1000,
        debtPayments: 500,
        surplus: 500,
        surplusWithoutDebts: 1000,
      },
    })
    expect(income.primary).toMatchObject({ label: 'Ingreso mensual', amount: 2000 })
    expect(income.secondary?.amount).toBe(500)
  })

  test('rates, item counts and clarifications never become COP', () => {
    const inputs: SingleChatAnswer[] = [
      {
        ...metric,
        amount: 2400,
        caption: '24% E.A.',
        detail: {
          kind: 'rate_comparison',
          rows: [{ id: 'd', label: 'Deuda', rateEA: 0.24, tone: 'debt' }],
        },
      },
      {
        kind: 'inbox',
        title: 'Bandeja',
        total: 1,
        hasMore: false,
        caption: '1 mensaje',
        items: [
          {
            id: 'i',
            dateISO: period.startISO,
            title: 'Compra',
            amount: 100,
            currency: 'USD',
            status: 'review',
            possibleDuplicate: true,
          },
        ],
      },
      {
        kind: 'receipts',
        title: 'Comprobantes',
        total: 0,
        hasMore: false,
        caption: 'Nada por revisar.',
        items: [],
      },
      { kind: 'clarify', title: 'Sin datos', body: 'Indica la fecha.', suggestions: [] },
    ]
    const facts = inputs.map(queryFacts)
    for (const item of facts) {
      expect(item.primary).toBeUndefined()
      expect(item.secondary).toBeUndefined()
      expect(item.rows).toEqual([])
      expect(item.note?.text).toBeTruthy()
    }
    expect(facts[1]?.note?.text).toContain('duplicado')
    expect(facts.map((item) => item.hasDetail)).toEqual([true, true, false, false])
  })

  test('separates paid and registered totals, comparison periods and trend series', () => {
    const row = { label: 'Comida', amount: 20, share: 1, filter: {} }
    const breakdown = queryFacts({
      kind: 'breakdown',
      title: 'En qué gasté',
      scope: 'all',
      total: 20,
      rows: [row],
      caption: 'Dic',
      secondary: { scope: 'registered', total: 10, rows: [{ ...row, amount: 10 }], caption: 'Dic' },
    })
    expect(breakdown.primary?.amount).toBe(20)
    expect(breakdown.secondary?.amount).toBe(10)
    expect(breakdown.rows.map((item) => item.caption)).toEqual(['Pagado', 'Registrado'])
    const comparison = queryFacts({
      kind: 'comparison',
      title: 'Gastos',
      scope: 'paid',
      current: { period, amount: 20, label: 'Dic', caption: '' },
      previous: { period, amount: 10, label: 'Nov', caption: '' },
      delta: 10,
      direction: 'up',
      deltaPercent: 100,
      overline: 'Dic vs Nov',
      caption: '',
      filter: {},
    })
    expect(comparison.primary?.caption).toContain('Dic')
    expect(comparison.secondary?.caption).toContain('Nov')
    expect(comparison.rows.map((item) => item.amount)).toEqual([10])
    const trend = queryFacts({
      kind: 'trend',
      title: 'Tendencia',
      scope: 'paid',
      months: [{ monthISO: '2026-12', label: 'Dic', income: 200, expense: 80 }],
      caption: 'Diciembre',
      filter: {},
    })
    expect(trend.rows.map((item) => item.amount)).toEqual([80, 200])
  })

  test('omits unknown amounts and preserves both warnings and overdue dates', () => {
    const event = {
      key: 'a',
      dateISO: period.startISO,
      title: 'Pago',
      category: 'Casa',
      amount: 90,
      kind: 'expense',
      source: 'rule',
      recordStatus: 'pending',
      overdue: true,
      unknownAmount: false,
    } as const
    const facts = queryFacts({
      kind: 'events',
      title: 'Pagos',
      filter: { period },
      events: [event, { ...event, key: 'b', unknownAmount: true }],
      hasMore: false,
      footnote: 'Solo registrados',
    })
    expect(facts.primary).toBeUndefined()
    expect(facts.rows).toHaveLength(1)
    expect(facts.rows[0]?.caption).toContain('Atrasado')
    expect(facts.note?.text).toContain('sin monto')
    expect(facts.note?.text).toContain('Solo registrados')
  })

  test('keeps floor breaches, next installments and receivable dates distinct from totals', () => {
    const projection = queryFacts({
      kind: 'projection',
      title: 'Proyección',
      endBalance: 90,
      endDateISO: period.endISO,
      lowest: { dateISO: period.startISO, total: -10 },
      points: [],
      breaches: 2,
      caption: 'Diciembre',
    })
    expect(projection.primary?.amount).toBe(90)
    expect(projection.secondary?.amount).toBe(-10)
    expect(projection.note?.text).toContain('piso')
    const debt = queryFacts({
      kind: 'debts',
      title: 'Deudas',
      total: 200,
      rows: [{ debtId: '1', name: 'Tarjeta', balance: 200, monthlyPayment: 20 }],
      nextPayment: { debtId: '1', debtName: 'Tarjeta', amount: 21, dateISO: period.endISO },
      caption: '1 deuda',
    })
    expect(debt.primary?.amount).toBe(200)
    expect(debt.secondary?.amount).toBe(21)
    const pending = queryFacts({
      kind: 'receivables',
      title: 'Cobros',
      total: 300,
      rows: [
        {
          receivableId: '1',
          debtor: 'Ana',
          title: 'Compra',
          amount: 300,
          expectedDateISO: period.endISO,
        },
      ],
      caption: '1 cobro',
    })
    expect(pending.rows[0]?.caption).toContain('15')
  })
})
