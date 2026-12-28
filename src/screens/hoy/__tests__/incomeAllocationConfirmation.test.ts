import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { applyIncomeAllocation } from '../../../domain/incomeAllocation'
import { setOccurrencePaid } from '../../../domain/occurrencePayment'
import { ruleOccurrenceEventFor } from '../../../domain/ruleOccurrence'
import type { LedgerEntry } from '../../../domain/types'
import {
  allocationConfirmationDecision,
  allocationConfirmationKey,
  possibleRecordedIncome,
} from '../incomeAllocationConfirmation'

const dateISO = '2026-12-20'
const draft = {
  amount: 1000000,
  dateISO,
  debtId: '',
  debtAmount: 0,
  goalId: 'goal',
  goalAmount: 400000,
}
const entry: LedgerEntry = {
  id: 'le-1',
  kind: 'rule_payment',
  effectiveDateISO: dateISO,
  recordedDateISO: dateISO,
  amount: 1000000,
  cashAffected: true,
  pocketDeltas: { operating: 1000000 },
  title: 'Prima',
  category: 'Prestaciones',
}

describe('possible recorded income', () => {
  test('only suggests exact positive rule payments for the same effective date', () => {
    const ledger: LedgerEntry[] = [
      entry,
      { ...entry, id: 'other-date', effectiveDateISO: '2026-12-19' },
      { ...entry, id: 'other-amount', amount: 999999 },
      { ...entry, id: 'expense', amount: -1000000 },
      { ...entry, id: 'transfer', kind: 'pocket_transfer' },
      { ...entry, id: 'recorded-without-cash', cashAffected: false, pocketDeltas: {} },
    ]
    expect(possibleRecordedIncome(ledger, draft.amount, dateISO).map((e) => e.id)).toEqual([
      'le-1',
      'recorded-without-cash',
    ])
    expect(possibleRecordedIncome(ledger, 0, dateISO)).toEqual([])
    expect(possibleRecordedIncome(ledger, NaN, dateISO)).toEqual([])
  })

  test('excludes reversed payments but finds later re-registration', () => {
    const reversal: LedgerEntry = {
      ...entry,
      id: 'reversal',
      kind: 'rule_payment_reversal',
      amount: -1000000,
      reversesId: entry.id,
    }
    expect(possibleRecordedIncome([entry, reversal], draft.amount, dateISO)).toEqual([])
    const again = { ...entry, id: 'again' }
    expect(possibleRecordedIncome([entry, reversal, again], draft.amount, dateISO)).toEqual([again])
  })
})

describe('confirmation', () => {
  test('binds acknowledgement to the entire draft and current matches', () => {
    const key = allocationConfirmationKey(draft, [entry])!
    expect(allocationConfirmationDecision(key, undefined)).toBe('warn')
    expect(allocationConfirmationDecision(key, key)).toBe('proceed')
    expect(allocationConfirmationDecision(undefined, undefined)).toBe('proceed')
    for (const changed of [
      { amount: 2 },
      { dateISO: '2026-12-21' },
      { debtId: 'd' },
      { debtAmount: 1 },
      { goalId: 'g' },
      { goalAmount: 1 },
    ]) {
      expect(
        allocationConfirmationDecision(
          allocationConfirmationKey({ ...draft, ...changed }, [entry]),
          key,
        ),
      ).toBe('warn')
    }
    expect(
      allocationConfirmationDecision(
        allocationConfirmationKey(draft, [{ ...entry, id: 'new' }]),
        key,
      ),
    ).toBe('warn')
    // Editing and undoing clears the acknowledgement even if the values match again.
    expect(allocationConfirmationDecision(key, undefined)).toBe('warn')
  })

  test('warning does not touch cash or goals; explicit confirmation permits a second income', () => {
    const state = createEmptyFinancialState(dateISO)
    for (const pocket of state.pockets) pocket.balance = 0
    state.rules = [
      {
        id: 'prima',
        title: 'Prima',
        category: 'Prestaciones',
        kind: 'income',
        amount: draft.amount,
        pocketId: 'operating',
        frequency: 'once',
        startDateISO: dateISO,
        active: true,
      },
    ]
    state.goals = [
      {
        id: 'goal',
        title: 'Moto',
        targetAmount: 2000000,
        pocketId: 'remunerated',
        createdAtISO: dateISO,
        status: 'active',
      },
    ]
    const occurrenceKey = `prima:${dateISO}`
    const paid = setOccurrencePaid(
      state,
      occurrenceKey,
      true,
      ruleOccurrenceEventFor(state, occurrenceKey)!,
      true,
      dateISO,
    )
    const before = JSON.stringify(paid)
    const key = allocationConfirmationKey(
      draft,
      possibleRecordedIncome(paid.ledger ?? [], draft.amount, dateISO),
    )!
    expect(allocationConfirmationDecision(key, undefined)).toBe('warn')
    expect(JSON.stringify(paid)).toBe(before)
    expect(allocationConfirmationDecision(key, key)).toBe('proceed')
    const result = applyIncomeAllocation(
      paid,
      { amount: draft.amount, dateISO, goal: { goalId: draft.goalId, amount: draft.goalAmount } },
      { debtRecordId: 'd', transferId: 't' },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.state.pockets.map((p) => p.balance)).toEqual([1600000, 400000])
    expect(JSON.stringify(paid)).toBe(before)
  })
})
