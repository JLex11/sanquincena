import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { recordedBalances } from '../movementBalance'
import { updateOccurrenceException } from '../occurrenceException'
import {
  expensePaymentEvent,
  type OccurrencePartialPaymentInput,
  registerOccurrencePartialPayment,
  reverseLastOccurrencePartialPayment,
  setOccurrencePaid,
  summarizeOccurrencePayments,
} from '../occurrencePayment'
import { pocketBalance, pocketImpact } from '../pockets'
import { projectCashFlow } from '../projection'
import { reconcileRealBalanceToday } from '../reconciliation'
import type { FinancialState, TimelineEvent } from '../types'

function setPocketBalance(state: FinancialState, pocketId: string, balance: number) {
  const pocket = state.pockets.find((item) => item.id === pocketId)
  if (!pocket) throw new Error(`Missing pocket ${pocketId}`)
  pocket.balance = balance
}

const INCOME_KEY = 'salary:2026-02-10'
const SCHEDULED_DATE = '2026-02-10'
const PARTIAL_DATE = '2026-02-05'
const REMAINING_DATE = '2026-02-20'

function incomeState(): FinancialState {
  const state = createEmptyFinancialState('2026-01-01')
  setPocketBalance(state, 'operating', 500)
  state.rules.push({
    id: 'salary',
    title: 'Salario',
    kind: 'income',
    amount: 1000,
    frequency: 'once',
    startDateISO: SCHEDULED_DATE,
    pocketId: 'operating',
    category: 'Ingresos',
    active: true,
  })
  return state
}

function occurrenceEvent(
  state: FinancialState,
  key: string,
  startDateISO = '2026-01-01',
  horizonDays = 90,
): TimelineEvent {
  const event = projectCashFlow(state, { startDateISO, horizonDays }).timelineEvents.find(
    (item) => item.key === key,
  )
  if (!event) throw new Error(`Missing projected event ${key}`)
  return event
}

function mustRegisterPartial(
  state: FinancialState,
  key: string,
  event: TimelineEvent,
  input: OccurrencePartialPaymentInput,
  todayISO?: string,
): FinancialState {
  const result = registerOccurrencePartialPayment(state, key, event, input, todayISO)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function mustReverseLast(state: FinancialState, key: string, todayISO?: string): FinancialState {
  const result = reverseLastOccurrencePartialPayment(state, key, todayISO)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

/** State after a 400 income partial on PARTIAL_DATE, with the remaining 600 promised for REMAINING_DATE. */
function incomeWithPartial400(): FinancialState {
  const state = incomeState()
  const event = occurrenceEvent(state, INCOME_KEY)
  return mustRegisterPartial(
    state,
    INCOME_KEY,
    event,
    { amount: 400, dateISO: PARTIAL_DATE, remainingDateISO: REMAINING_DATE },
    PARTIAL_DATE,
  )
}
describe('bolsillo del pago de arriendo', () => {
  function rent() {
    const state = incomeState()
    state.rules[0] = {
      ...state.rules[0]!,
      kind: 'expense',
      title: 'Arriendo',
      id: 'rent',
      amount: 900000,
      frequency: 'monthly',
      dayOfMonth: 10,
    }
    setPocketBalance(state, 'operating', -755000)
    setPocketBalance(state, 'remunerated', 4200000)
    const key = 'rent:2026-02-10'
    return { state, key, event: occurrenceEvent(state, key) }
  }

  test('prevé el saldo del origen y solo advierte al empeorar un saldo negativo', () => {
    const { state } = rent()
    expect(pocketImpact(state.pockets[0]!, -900000)).toEqual({
      before: -755000,
      after: -1655000,
      overdrawn: true,
    })
    expect(pocketImpact(state.pockets[0]!, 5000).overdrawn).toBe(false)
    expect(pocketImpact(state.pockets[1]!, -4200000).overdrawn).toBe(false)
  })

  test('pagar desde otra cuenta conserva la siguiente cuota, el historial y el reverso tras restaurar', () => {
    const { state, key, event } = rent()
    const source = expensePaymentEvent(state, event, 'remunerated')!
    const paid = setOccurrencePaid(state, key, true, source)
    expect(setOccurrencePaid(paid, key, true, source)).toBe(paid)
    expect(pocketBalance(paid, 'operating')).toBe(-755000)
    expect(pocketBalance(paid, 'remunerated')).toBe(3300000)
    expect(recordedBalances(paid, 'remunerated').get(key)).toBe(3300000)
    expect(occurrenceEvent(paid, key).pocketId).toBe('remunerated')
    expect(occurrenceEvent(paid, 'rent:2026-03-10').pocketId).toBe('operating')
    const restored = importBackupJson(exportBackupJson(paid))
    if (!restored.ok) throw Error(restored.error)
    const reversed = setOccurrencePaid(restored.state, key, false, event)
    expect(pocketBalance(reversed, 'remunerated')).toBe(4200000)
    expect(pocketBalance(reversed, 'operating')).toBe(-755000)
  })

  test('el primer abono fija la cuenta y el resto solo descuenta el faltante', () => {
    const { state, key, event } = rent()
    const input = { paymentPocketId: 'remunerated', amount: 100000, dateISO: SCHEDULED_DATE }
    const partial = mustRegisterPartial(state, key, event, input)
    expect(
      registerOccurrencePartialPayment(partial, key, event, {
        ...input,
        paymentPocketId: 'operating',
      }).ok,
    ).toBe(false)
    const paid = setOccurrencePaid(partial, key, true, event)
    expect(pocketBalance(paid, 'remunerated')).toBe(3300000)
    expect(pocketBalance(setOccurrencePaid(paid, key, false), 'remunerated')).toBe(4200000)
    state.pockets[1]!.archived = true
    expect(expensePaymentEvent(state, event, 'remunerated')).toBeUndefined()
    expect(registerOccurrencePartialPayment(state, key, event, input).ok).toBe(false)
  })
})

function incomeCompletedViaPartials(): FinancialState {
  const state = incomeState()
  const event = occurrenceEvent(state, INCOME_KEY)
  const first = mustRegisterPartial(
    state,
    INCOME_KEY,
    event,
    { amount: 400, dateISO: PARTIAL_DATE, remainingDateISO: REMAINING_DATE },
    PARTIAL_DATE,
  )
  return mustRegisterPartial(
    first,
    INCOME_KEY,
    event,
    { amount: 600, dateISO: REMAINING_DATE },
    REMAINING_DATE,
  )
}

describe('occurrence partial payments', () => {
  test('records a partial income payment without marking the occurrence paid and projects only the remainder', () => {
    const state = incomeState()
    const event = occurrenceEvent(state, INCOME_KEY)
    expect(event.amount).toBe(1000)

    const result = registerOccurrencePartialPayment(
      state,
      INCOME_KEY,
      event,
      { amount: 400, dateISO: PARTIAL_DATE, remainingDateISO: REMAINING_DATE },
      PARTIAL_DATE,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const paid = result.state

    expect(pocketBalance(paid, 'operating')).toBe(900)
    expect(paid.paidOccurrenceKeys[INCOME_KEY]).not.toBe(true)
    const snapshot = paid.paidOccurrenceSnapshots?.[INCOME_KEY]
    expect(snapshot?.amount).toBe(400)
    expect(snapshot?.expectedAmount).toBe(1000)
    expect(snapshot?.remainingExpectedDateISO).toBe(REMAINING_DATE)
    expect(snapshot?.scheduledDateISO).toBe(SCHEDULED_DATE)
    expect(paid.paidOccurrencePartials?.[INCOME_KEY]).toEqual([
      {
        id: 'pp-1',
        amount: 400,
        pocketId: 'operating',
        dateISO: PARTIAL_DATE,
        cashAffected: true,
      },
    ])

    const payments = (paid.ledger ?? []).filter((entry) => entry.kind === 'rule_payment')
    expect(payments).toHaveLength(1)
    expect(payments[0]).toMatchObject({
      amount: 400,
      occurrenceKey: INCOME_KEY,
      cashAffected: true,
      effectiveDateISO: PARTIAL_DATE,
    })
    expect(payments[0]!.pocketDeltas).toEqual({ operating: 400 })

    const summary = summarizeOccurrencePayments(paid, INCOME_KEY)
    expect(summary.paidAmount).toBe(400)
    expect(summary.expectedAmount).toBe(1000)
    expect(summary.remainingAmount).toBe(600)
    expect(summary.isPartial).toBe(true)
    expect(summary.isComplete).toBe(false)

    const projection = projectCashFlow(paid, {
      startDateISO: PARTIAL_DATE,
      horizonDays: 30,
    })
    const projected = projection.timelineEvents.find((item) => item.key === INCOME_KEY)!
    expect(projected.paid).toBe(false)
    expect(projected.amount).toBe(600)
    expect(projected.paidAmount).toBe(400)
    expect(projected.remainingAmount).toBe(600)
    expect(projected.expectedAmount).toBe(1000)
    expect(projected.scheduledDateISO).toBe(REMAINING_DATE)
    // Pocket already holds the 400 received; the projection adds only the
    // missing 600, so the full 1000 is not counted twice.
    expect(projection.projectedEndTotal).toBe(1500)
  })

  test('completes the occurrence with a second partial payment for the exact remainder', () => {
    const paid = incomeCompletedViaPartials()

    expect(pocketBalance(paid, 'operating')).toBe(1500)
    expect(paid.paidOccurrenceKeys[INCOME_KEY]).toBe(true)
    const snapshot = paid.paidOccurrenceSnapshots?.[INCOME_KEY]
    expect(snapshot?.amount).toBe(1000)
    expect(snapshot?.expectedAmount).toBe(1000)
    expect(snapshot?.remainingExpectedDateISO).toBeUndefined()
    expect(paid.paidOccurrencePartials?.[INCOME_KEY]?.map((item) => item.amount)).toEqual([
      400, 600,
    ])
    expect(
      (paid.ledger ?? [])
        .filter((entry) => entry.kind === 'rule_payment' && entry.occurrenceKey === INCOME_KEY)
        .map((entry) => entry.amount),
    ).toEqual([400, 600])

    const summary = summarizeOccurrencePayments(paid, INCOME_KEY)
    expect(summary.paidAmount).toBe(1000)
    expect(summary.remainingAmount).toBe(0)
    expect(summary.isComplete).toBe(true)
    expect(summary.isPartial).toBe(false)

    const projection = projectCashFlow(paid, {
      startDateISO: PARTIAL_DATE,
      horizonDays: 30,
    })
    const projected = projection.timelineEvents.find((item) => item.key === INCOME_KEY)!
    expect(projected.paid).toBe(true)
    expect(projected.amount).toBe(1000)
    expect(projected.paidAmount).toBe(1000)
    expect(projected.remainingAmount).toBe(0)
    expect(projected.expectedAmount).toBe(1000)
    expect(projection.projectedEndTotal).toBe(1500)
  })

  test('records a partial expense payment with signed amounts', () => {
    const state = createEmptyFinancialState('2026-01-01')
    setPocketBalance(state, 'operating', 1000)
    state.rules.push({
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 200,
      frequency: 'once',
      startDateISO: SCHEDULED_DATE,
      pocketId: 'operating',
      category: 'Hogar',
      active: true,
    })
    const key = 'rent:2026-02-10'
    const event = occurrenceEvent(state, key)
    const paid = mustRegisterPartial(
      state,
      key,
      event,
      { amount: 50, dateISO: PARTIAL_DATE, remainingDateISO: REMAINING_DATE },
      PARTIAL_DATE,
    )

    expect(pocketBalance(paid, 'operating')).toBe(950)
    expect(paid.paidOccurrenceKeys[key]).not.toBe(true)
    const snapshot = paid.paidOccurrenceSnapshots?.[key]
    expect(snapshot?.amount).toBe(-50)
    expect(snapshot?.expectedAmount).toBe(-200)
    expect(snapshot?.remainingExpectedDateISO).toBe(REMAINING_DATE)
    expect(paid.ledger).toHaveLength(1)
    expect(paid.ledger![0]).toMatchObject({
      kind: 'rule_payment',
      amount: -50,
      occurrenceKey: key,
      cashAffected: true,
    })
    expect(paid.ledger![0]!.pocketDeltas).toEqual({ operating: -50 })

    const summary = summarizeOccurrencePayments(paid, key)
    expect(summary.paidAmount).toBe(-50)
    expect(summary.expectedAmount).toBe(-200)
    expect(summary.remainingAmount).toBe(-150)

    const projection = projectCashFlow(paid, {
      startDateISO: PARTIAL_DATE,
      horizonDays: 30,
    })
    const projected = projection.timelineEvents.find((item) => item.key === key)!
    expect(projected.paid).toBe(false)
    expect(projected.amount).toBe(-150)
    expect(projected.paidAmount).toBe(-50)
    expect(projected.remainingAmount).toBe(-150)
    expect(projected.expectedAmount).toBe(-200)
    expect(projected.scheduledDateISO).toBe(REMAINING_DATE)
    expect(projection.projectedEndTotal).toBe(800)
  })

  test('counts a partial payment toward the remainder without touching the pocket when affectBalance is false', () => {
    const state = incomeState()
    const event = occurrenceEvent(state, INCOME_KEY)
    const paid = mustRegisterPartial(
      state,
      INCOME_KEY,
      event,
      {
        amount: 400,
        dateISO: PARTIAL_DATE,
        affectBalance: false,
        remainingDateISO: REMAINING_DATE,
      },
      PARTIAL_DATE,
    )

    expect(pocketBalance(paid, 'operating')).toBe(500)
    expect(paid.paidOccurrenceKeys[INCOME_KEY]).not.toBe(true)
    expect(paid.paidOccurrenceSnapshots?.[INCOME_KEY]?.amount).toBe(400)

    const summary = summarizeOccurrencePayments(paid, INCOME_KEY)
    expect(summary.paidAmount).toBe(400)
    expect(summary.expectedAmount).toBe(1000)
    expect(summary.remainingAmount).toBe(600)
    expect(summary.isPartial).toBe(true)

    const projected = occurrenceEvent(paid, INCOME_KEY, PARTIAL_DATE, 30)
    expect(projected.amount).toBe(600)

    expect(paid.ledger).toHaveLength(1)
    expect(paid.ledger![0]).toMatchObject({
      kind: 'rule_payment',
      amount: 400,
      occurrenceKey: INCOME_KEY,
      cashAffected: false,
    })
    expect(paid.ledger![0]!.pocketDeltas).toEqual({})
  })

  test('rejects partial payments above the remainder unless closing with the received total', () => {
    const state = incomeWithPartial400()
    const event = occurrenceEvent(incomeState(), INCOME_KEY)

    const exceeds = registerOccurrencePartialPayment(
      state,
      INCOME_KEY,
      event,
      { amount: 700, dateISO: '2026-02-06' },
      '2026-02-06',
    )
    expect(exceeds.ok).toBe(false)
    // The rejected attempt leaves the state it was given untouched.
    expect(pocketBalance(state, 'operating')).toBe(900)
    expect(state.paidOccurrencePartials?.[INCOME_KEY]).toHaveLength(1)
    expect(state.paidOccurrenceSnapshots?.[INCOME_KEY]?.amount).toBe(400)
    expect(state.paidOccurrenceKeys[INCOME_KEY]).not.toBe(true)

    const closed = mustRegisterPartial(
      state,
      INCOME_KEY,
      event,
      { amount: 300, dateISO: '2026-02-06', closeWithAmount: true },
      '2026-02-06',
    )
    expect(pocketBalance(closed, 'operating')).toBe(1200)
    expect(closed.paidOccurrenceKeys[INCOME_KEY]).toBe(true)
    const snapshot = closed.paidOccurrenceSnapshots?.[INCOME_KEY]
    expect(snapshot?.amount).toBe(700)
    expect(snapshot?.expectedAmount).toBe(700)
    expect(snapshot?.remainingExpectedDateISO).toBeUndefined()
    expect(closed.paidOccurrencePartials?.[INCOME_KEY]?.map((item) => item.amount)).toEqual([
      400, 300,
    ])

    const summary = summarizeOccurrencePayments(closed, INCOME_KEY)
    expect(summary.paidAmount).toBe(700)
    expect(summary.expectedAmount).toBe(700)
    expect(summary.remainingAmount).toBe(0)
    expect(summary.isComplete).toBe(true)
  })

  test('reverses the only partial payment and restores the pocket', () => {
    const paid = incomeWithPartial400()
    const payment = paid.ledger![0]!
    expect(payment.kind).toBe('rule_payment')

    const reversed = mustReverseLast(paid, INCOME_KEY, '2026-02-06')
    expect(pocketBalance(reversed, 'operating')).toBe(500)
    expect(reversed.paidOccurrenceKeys[INCOME_KEY]).not.toBe(true)
    expect(reversed.paidOccurrencePartials?.[INCOME_KEY]).toBeUndefined()
    expect(reversed.paidOccurrenceSnapshots?.[INCOME_KEY]).toBeUndefined()
    expect(reversed.paidOccurrenceAdjustments?.[INCOME_KEY]).toBeUndefined()
    expect(summarizeOccurrencePayments(reversed, INCOME_KEY).paidAmount).toBe(0)
    expect(summarizeOccurrencePayments(reversed, INCOME_KEY).isPartial).toBe(false)

    const reversal = reversed.ledger!.at(-1)!
    expect(reversal).toMatchObject({
      kind: 'rule_payment_reversal',
      amount: -400,
      occurrenceKey: INCOME_KEY,
      cashAffected: true,
      reversesId: payment.id,
    })
    expect(reversal.pocketDeltas).toEqual({ operating: -400 })
  })

  test('reopens a completed occurrence when reversing its last partial payment', () => {
    const completed = incomeCompletedViaPartials()
    const lastPayment = completed.ledger!.at(-1)!

    const reopened = mustReverseLast(completed, INCOME_KEY, '2026-02-21')
    expect(pocketBalance(reopened, 'operating')).toBe(900)
    expect(reopened.paidOccurrenceKeys[INCOME_KEY]).not.toBe(true)
    expect(reopened.paidOccurrencePartials?.[INCOME_KEY]?.map((item) => item.amount)).toEqual([400])
    const snapshot = reopened.paidOccurrenceSnapshots?.[INCOME_KEY]
    expect(snapshot?.amount).toBe(400)
    expect(snapshot?.expectedAmount).toBe(1000)

    // The missing balance is exactly the installment just reversed (600).
    const summary = summarizeOccurrencePayments(reopened, INCOME_KEY)
    expect(summary.paidAmount).toBe(400)
    expect(summary.remainingAmount).toBe(600)
    expect(summary.isPartial).toBe(true)
    expect(summary.isComplete).toBe(false)

    const projected = occurrenceEvent(reopened, INCOME_KEY, PARTIAL_DATE, 30)
    expect(projected.paid).toBe(false)
    expect(projected.amount).toBe(600)

    const reversal = reopened.ledger!.at(-1)!
    expect(reversal).toMatchObject({
      kind: 'rule_payment_reversal',
      amount: -600,
      reversesId: lastPayment.id,
    })
    expect(reversal.pocketDeltas).toEqual({ operating: -600 })
  })

  test('does not move the pocket when reversing a partial already absorbed by reconciliation', () => {
    const paid = incomeWithPartial400()
    const payment = paid.ledger![0]!

    const reconciled = reconcileRealBalanceToday(
      paid,
      { pocketBalances: { operating: 900 } },
      PARTIAL_DATE,
    )
    expect(pocketBalance(reconciled, 'operating')).toBe(900)
    expect(reconciled.paidOccurrencePartials?.[INCOME_KEY]?.[0]?.cashAffected).toBe(false)

    const reversed = mustReverseLast(reconciled, INCOME_KEY, '2026-02-06')
    // The 400 is already part of the reconciled real balance, so the
    // reversal must not subtract it a second time.
    expect(pocketBalance(reversed, 'operating')).toBe(900)
    expect(reversed.paidOccurrencePartials?.[INCOME_KEY]).toBeUndefined()
    expect(reversed.paidOccurrenceSnapshots?.[INCOME_KEY]).toBeUndefined()

    const reversal = reversed.ledger!.at(-1)!
    expect(reversal).toMatchObject({
      kind: 'rule_payment_reversal',
      amount: -400,
      occurrenceKey: INCOME_KEY,
      cashAffected: false,
      reversesId: payment.id,
    })
    expect(reversal.pocketDeltas).toEqual({})
  })

  test('blocks occurrence exceptions while partial payments exist', () => {
    const paid = incomeWithPartial400()

    const withException = updateOccurrenceException(paid, INCOME_KEY, {
      key: INCOME_KEY,
      ruleId: 'salary',
      originalDateISO: SCHEDULED_DATE,
      skipped: true,
    })
    expect(withException.ok).toBe(false)

    const withoutException = updateOccurrenceException(paid, INCOME_KEY)
    expect(withoutException.ok).toBe(false)

    expect(paid.exceptions[INCOME_KEY]).toBeUndefined()
  })

  test('keeps the frozen expected total after the rule amount changes', () => {
    const paid = incomeWithPartial400()
    const edited: FinancialState = {
      ...paid,
      rules: [{ ...paid.rules[0]!, amount: 2000 }],
    }

    const summary = summarizeOccurrencePayments(edited, INCOME_KEY)
    expect(summary.expectedAmount).toBe(1000)
    expect(summary.remainingAmount).toBe(600)

    const projection = projectCashFlow(edited, {
      startDateISO: PARTIAL_DATE,
      horizonDays: 30,
    })
    const projected = projection.timelineEvents.find((item) => item.key === INCOME_KEY)!
    expect(projected.paid).toBe(false)
    expect(projected.amount).toBe(600)
    expect(projected.expectedAmount).toBe(1000)
    expect(projected.paidAmount).toBe(400)
    expect(projected.remainingAmount).toBe(600)
    expect(projected.scheduledDateISO).toBe(REMAINING_DATE)
    expect(projection.projectedEndTotal).toBe(1500)
  })

  test('preserves partial payments in a backup round-trip and imports backups without the partials field', () => {
    const paid = incomeWithPartial400()

    const restored = importBackupJson(exportBackupJson(paid))
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    expect(pocketBalance(restored.state, 'operating')).toBe(900)
    expect(restored.state.paidOccurrencePartials?.[INCOME_KEY]).toEqual([
      {
        id: 'pp-1',
        amount: 400,
        pocketId: 'operating',
        dateISO: PARTIAL_DATE,
        cashAffected: true,
      },
    ])
    const snapshot = restored.state.paidOccurrenceSnapshots?.[INCOME_KEY]
    expect(snapshot?.amount).toBe(400)
    expect(snapshot?.expectedAmount).toBe(1000)
    expect(snapshot?.remainingExpectedDateISO).toBe(REMAINING_DATE)

    // Genuine legacy backups predate paidOccurrencePartials and never carry
    // an incomplete snapshot: a completed occurrence without the field must
    // import cleanly (old-format paid snapshot).
    const legacy = JSON.parse(exportBackupJson(paid)) as {
      state: FinancialState
    }
    delete legacy.state.paidOccurrencePartials
    legacy.state.paidOccurrenceKeys[INCOME_KEY] = true
    const importedLegacy = importBackupJson(JSON.stringify(legacy))
    expect(importedLegacy.ok).toBe(true)
    if (!importedLegacy.ok) return
    expect(importedLegacy.state.paidOccurrencePartials?.[INCOME_KEY]).toBeUndefined()
    // Stripping the field from an INCOMPLETE partial, however, yields an
    // inconsistent document (snapshot without a complete payment) and the
    // strict validator rightly rejects it.
    const stripped = JSON.parse(exportBackupJson(paid)) as { state: Record<string, unknown> }
    delete stripped.state.paidOccurrencePartials
    expect(importBackupJson(JSON.stringify(stripped)).ok).toBe(false)
  })

  test('setOccurrencePaid(true) after a partial payment only credits the missing remainder', () => {
    const paid = incomeWithPartial400()
    const projectedEvent = occurrenceEvent(paid, INCOME_KEY, PARTIAL_DATE, 30)
    expect(projectedEvent.amount).toBe(600)

    const completed = setOccurrencePaid(paid, INCOME_KEY, true, projectedEvent)
    expect(pocketBalance(completed, 'operating')).toBe(1500)
    expect(completed.paidOccurrenceKeys[INCOME_KEY]).toBe(true)
    expect(completed.paidOccurrenceSnapshots?.[INCOME_KEY]?.amount).toBe(1000)
    expect(completed.paidOccurrenceSnapshots?.[INCOME_KEY]?.expectedAmount).toBe(1000)
    expect(completed.paidOccurrencePartials?.[INCOME_KEY]?.map((item) => item.amount)).toEqual([
      400, 600,
    ])

    const lastEntry = completed.ledger!.at(-1)!
    expect(lastEntry).toMatchObject({
      kind: 'rule_payment',
      amount: 600,
      occurrenceKey: INCOME_KEY,
      cashAffected: true,
    })
    expect(lastEntry.pocketDeltas).toEqual({ operating: 600 })
  })

  test('setOccurrencePaid(false) after completing via partials reverses every installment', () => {
    const completed = incomeCompletedViaPartials()
    const payments = (completed.ledger ?? []).filter(
      (entry) => entry.kind === 'rule_payment' && entry.occurrenceKey === INCOME_KEY,
    )
    expect(payments).toHaveLength(2)
    // Only the two partial payments have moved cash so far.
    expect(pocketBalance(completed, 'operating')).toBe(1500)

    const reversed = setOccurrencePaid(completed, INCOME_KEY, false)
    expect(pocketBalance(reversed, 'operating')).toBe(500)
    expect(reversed.paidOccurrenceKeys[INCOME_KEY]).not.toBe(true)
    expect(reversed.paidOccurrencePartials?.[INCOME_KEY]).toBeUndefined()
    expect(reversed.paidOccurrenceSnapshots?.[INCOME_KEY]).toBeUndefined()
    expect(reversed.paidOccurrenceAdjustments?.[INCOME_KEY]).toBeUndefined()

    const reversals = (reversed.ledger ?? []).filter(
      (entry) => entry.kind === 'rule_payment_reversal',
    )
    expect(reversals.map((entry) => entry.amount)).toEqual([-600, -400])
    expect(reversals.map((entry) => entry.reversesId)).toEqual([payments[1]!.id, payments[0]!.id])
  })

  test('reversing a closeWithAmount installment restores the originally programmed total', () => {
    const base = incomeState()
    const event = occurrenceEvent(base, INCOME_KEY)
    const first = mustRegisterPartial(
      base,
      INCOME_KEY,
      event,
      { amount: 400, dateISO: PARTIAL_DATE },
      PARTIAL_DATE,
    )
    const closed = mustRegisterPartial(
      first,
      INCOME_KEY,
      occurrenceEvent(first, INCOME_KEY),
      { amount: 300, dateISO: REMAINING_DATE, closeWithAmount: true },
      REMAINING_DATE,
    )
    expect(closed.paidOccurrenceKeys[INCOME_KEY]).toBe(true)
    expect(closed.paidOccurrenceSnapshots?.[INCOME_KEY]?.expectedAmount).toBe(700)
    expect(closed.paidOccurrenceSnapshots?.[INCOME_KEY]?.programmedAmount).toBe(1000)
    expect(closed.paidOccurrencePartials?.[INCOME_KEY]?.[1]?.closedWithAmount).toBe(true)

    const reopened = mustReverseLast(closed, INCOME_KEY, REMAINING_DATE)
    expect(reopened.paidOccurrenceKeys[INCOME_KEY]).not.toBe(true)
    // The 300 close installment is gone, but the programmed 1000 (not the
    // closed 700) governs what is still missing.
    expect(reopened.paidOccurrenceSnapshots?.[INCOME_KEY]?.expectedAmount).toBe(1000)
    const summary = summarizeOccurrencePayments(reopened, INCOME_KEY)
    expect(summary.remainingAmount).toBe(600)
    const projected = occurrenceEvent(reopened, INCOME_KEY, PARTIAL_DATE, 60)
    expect(projected.amount).toBe(600)
    expect(projected.expectedAmount).toBe(1000)
  })

  test('orphaned partial (rule deleted) still projects the missing balance', () => {
    const paid = incomeWithPartial400()
    const orphaned: FinancialState = { ...paid, rules: [] }
    const projection = projectCashFlow(orphaned, {
      startDateISO: PARTIAL_DATE,
      horizonDays: 60,
    })
    const event = projection.timelineEvents.find((item) => item.key === INCOME_KEY)!
    expect(event.paid).toBe(false)
    expect(event.amount).toBe(600)
    expect(event.paidAmount).toBe(400)
    expect(event.remainingAmount).toBe(600)
    expect(event.expectedAmount).toBe(1000)
    // 900 already in pocket + 600 still coming at the promised date.
    expect(projection.projectedEndTotal).toBe(1500)
  })
})
