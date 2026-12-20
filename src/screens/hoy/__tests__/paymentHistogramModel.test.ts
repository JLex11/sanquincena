import { expect, test } from 'bun:test'
import { columnIndexAt as paymentIndexAt } from '../../../components/chartScrub'
import type { Commitment } from '../../../domain/commitments'
import { firstUnfundedPayments, paymentHistogram } from '../paymentHistogramModel'

const today = '2026-12-30'
const cycle = { source: 'detected', nextPaydayISO: '2027-01-02' } as const

function payment(
  key: string,
  amount: number,
  dateISO = today,
  overrides: Partial<Commitment> = {},
): Commitment {
  return {
    id: key,
    key,
    title: key,
    dateISO,
    scheduledDateISO: dateISO,
    amount,
    category: '',
    pocketId: 'operating',
    source: 'rule',
    direction: 'out',
    status: 'pending',
    ...overrides,
  }
}

test('suma todos los pagos por fecha, también el día de nómina y solo el saldo pendiente de un abono', () => {
  const bills = [
    payment('internet', 50_000),
    payment('agua', 60_000),
    payment('arriendo', 300_000, today, {
      expectedAmount: -500_000,
      paidAmount: -200_000,
      remainingAmount: -300_000,
    }),
    payment('luz', 80_000),
    payment('cuota', 450_000, cycle.nextPaydayISO, { source: 'debt' }),
  ]
  const result = paymentHistogram(bills, cycle, today, [])
  expect(result?.total).toBe(940_000)
  expect(result?.peak).toBe(490_000)
  expect(result?.days.map((day) => [day.dateISO, day.amount, day.payday])).toEqual([
    [today, 490_000, false],
    ['2026-12-31', 0, false],
    ['2027-01-01', 0, false],
    [cycle.nextPaydayISO, 450_000, true],
  ])
  expect(result?.days[0]?.payments).toEqual(bills.slice(0, 4))
  expect(result?.days[1]?.payments).toEqual([])
})

test('descarta ingresos, movimientos internos, compras a crédito, simulaciones, vencidos y eventos fuera del periodo', () => {
  const excluded: Partial<Commitment>[] = [
    { direction: 'in' },
    { direction: 'move', source: 'transfer' },
    { source: 'card_purchase' },
    { source: 'scenario' },
    { source: 'yield' },
    { status: 'paid' },
    { status: 'skipped' },
    { status: 'overdue', scheduledDateISO: '2026-12-29' },
    { amount: 0 },
  ]
  const events = excluded.map((overrides, i) => payment(String(i), 100, today, overrides))
  events.push(payment('ayer', 100, '2026-12-29'), payment('después', 100, '2027-01-03'))
  expect(paymentHistogram(events, cycle, today, [])).toBeNull()
})

test('asocia cada déficit a su día aunque no haya pagos y descarta alertas ajenas al periodo', () => {
  const breach = { dateISO: '2026-12-31', projectedTotal: 20, liquidityFloor: 100, deficit: 80 }
  const result = paymentHistogram([payment('luz', 80)], cycle, today, [
    breach,
    { ...breach, dateISO: '2027-01-03' },
  ])
  expect(result?.days.map((day) => day.breach)).toEqual([undefined, breach, undefined, undefined])
  expect(result?.total).toBe(80)
})

test('el primer faltante de cada bolsillo se señala sin confundirlo con el mínimo global', () => {
  const bills = [
    payment('agua', 100),
    payment('luz', 20, '2026-12-31'),
    payment('gas', 10, '2027-01-01'),
  ]
  const row = { balance: 100, committed: 130, goalReserved: 0, remaining: -30, outflows: bills }
  const other = { balance: 200, committed: 0, goalReserved: 0, remaining: 200, outflows: [] }
  const unfunded = firstUnfundedPayments(
    new Map([
      ['operating', row],
      ['other', other],
    ]),
  )
  expect([...unfunded]).toEqual(['luz'])
  const result = paymentHistogram(bills, cycle, today, [], unfunded)
  expect(result?.days.map((day) => !!day.pocketShortfall)).toEqual([false, true, false, false])
  expect(result?.days[1]?.breach).toBeUndefined()
})

test('el ciclo estimado cubre siete días sin señalar una nómina supuesta', () => {
  const result = paymentHistogram(
    [payment('fin', 20, '2027-01-05'), payment('fuera', 30, '2027-01-06')],
    { ...cycle, source: 'estimated' },
    today,
    [],
  )
  expect(result?.days).toHaveLength(7)
  expect(result?.days.some((day) => day.payday)).toBe(false)
  expect(result?.total).toBe(20)
})

test('omite periodos de un día y recorta ciclos largos sin inventar una fecha de pago', () => {
  expect(
    paymentHistogram([payment('hoy', 10)], { ...cycle, nextPaydayISO: today }, today, []),
  ).toBeNull()
  const result = paymentHistogram(
    [payment('fin', 20, '2027-02-02'), payment('fuera', 30, '2027-02-03')],
    { source: 'manual', nextPaydayISO: '2027-02-03' },
    today,
    [],
  )
  expect(result?.days).toHaveLength(35)
  expect(result?.days.some((day) => day.payday)).toBe(false)
  expect(result?.total).toBe(20)
})

test('selecciona cada columna en todo su ancho y limita el arrastre a ambos extremos', () => {
  expect([-5, 0, 99.9, 100, 250, 399, 400, 450].map((x) => paymentIndexAt(x, 400, 4))).toEqual([
    0, 0, 0, 1, 2, 3, 3, 3,
  ])
  expect(paymentIndexAt(20, 0, 4)).toBeNull()
  expect(paymentIndexAt(20, 400, 0)).toBeNull()
  expect(paymentIndexAt(Number.NaN, 400, 4)).toBeNull()
  expect(paymentIndexAt(20, Number.POSITIVE_INFINITY, 4)).toBeNull()
})
