import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { balanceReview } from '../balanceReview'
import { appendLedgerEntry } from '../ledger'
import { registerOccurrencePartialPayment, setOccurrencePaid } from '../occurrencePayment'
import { paymentDuplicates } from '../paymentDuplicates'
import { reconcileRealBalanceToday } from '../reconciliation'
import { correctPayment, removeRecording } from '../recordedEdit'
import { buildRuleOccurrenceEvent } from '../ruleOccurrence'
import type { FinancialState, MovementRule } from '../types'

const date = '2026-12-15'
const empty = () => createEmptyFinancialState('2026-11-01')
const meal: MovementRule = {
  id: 'a',
  title: 'Café social',
  amount: 18000,
  kind: 'expense',
  category: 'Alimentación',
  startDateISO: date,
  frequency: 'once',
  active: true,
  pocketId: 'operating',
}
function pay(
  state: FinancialState,
  id: string,
  changes: Partial<MovementRule> = {},
  effective = date,
  cash = true,
) {
  const rule = { ...meal, id, ...changes }
  const event = buildRuleOccurrenceEvent(rule, date)!
  return setOccurrencePaid(
    { ...state, rules: [...state.rules, rule] },
    event.key,
    true,
    event,
    cash,
    effective,
  )
}

test('reúne copias distintas de la más reciente a la primera y mantiene el mismo criterio al ajustar', () => {
  const two = pay(pay(empty(), 'a'), 'b', { title: '  CAFE   SOCIAL  ' })
  const three = pay(two, 'c')
  expect(paymentDuplicates(three, date)).toEqual([three.ledger!.map((e) => e.id).reverse()])
  expect(balanceReview(three, [], 'operating', 18000, date)[0]).toMatchObject({
    kind: 'duplicate',
    occurrenceKey: `c:${date}`,
  })
  const corrected = correctPayment(three, `b:${date}`, { ...meal, amount: 19000 }, date)
  expect(paymentDuplicates(corrected, date)).toEqual([[three.ledger![2]!.id, three.ledger![0]!.id]])
  const removed = removeRecording(corrected, `c:${date}`, date)
  expect(paymentDuplicates(removed, date)).toEqual([])
  expect(paymentDuplicates(three, '2026-12-14')).toEqual([])
})

test('una coincidencia necesita el mismo concepto, fecha efectiva, bolsillo e importe firmado', () => {
  const one = pay(empty(), 'a')
  for (const change of [
    { title: 'Café' },
    { amount: 18001 },
    { kind: 'income' as const },
    { pocketId: 'remunerated' },
  ]) {
    expect(paymentDuplicates(pay(one, 'b', change), date)).toEqual([])
  }
  expect(paymentDuplicates(pay(one, 'b', {}, '2026-12-14'), date)).toEqual([])
  expect(paymentDuplicates(pay(one, 'b', {}, date, false), date)).toEqual([])
  const recurring = pay(empty(), 'a', { frequency: 'monthly', dayOfMonth: 15 })
  expect(
    paymentDuplicates(pay(recurring, 'b', { frequency: 'monthly', dayOfMonth: 15 }), date),
  ).toEqual([])
  expect(paymentDuplicates(pay(recurring, 'b'), date)).toHaveLength(1)
})

test('excluye abonos, devoluciones, registros estimados y conciliaciones', () => {
  const one = pay(empty(), 'a')
  const two = pay(one, 'b')
  const refunded = appendLedgerEntry(two, {
    kind: 'expense_refund',
    amount: 1000,
    title: 'Devolución',
    category: meal.category,
    sourceRecordId: two.ledger![0]!.id,
    effectiveDateISO: date,
    recordedDateISO: date,
    pocketDeltas: { operating: 1000 },
  })
  expect(paymentDuplicates(refunded, date)).toEqual([])
  const reconciled = reconcileRealBalanceToday(two, { pocketBalances: { operating: 15000 } }, date)
  expect(paymentDuplicates(reconciled, date)).toEqual([])
  expect(
    paymentDuplicates(
      { ...two, ledger: two.ledger!.map((e) => ({ ...e, estimatedDate: true })) },
      date,
    ),
  ).toEqual([])
  const rule = { ...meal, id: 'installment' }
  const event = buildRuleOccurrenceEvent(rule, date)!
  const partial = registerOccurrencePartialPayment(
    { ...one, rules: [...one.rules, rule] },
    event.key,
    event,
    { dateISO: date, amount: meal.amount },
  )
  if (!partial.ok) throw new Error(partial.error)
  expect(paymentDuplicates(partial.state, date)).toEqual([])
})
