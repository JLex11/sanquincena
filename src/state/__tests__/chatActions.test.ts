import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import type { MovementDraft } from '../../domain/chat/types'
import type { MovementRule } from '../../domain/types'
import {
  applyChatUndo,
  type ChatUndo,
  firstProjectedOccurrenceKey,
  registrationOccurrenceKey,
} from '../chatActions'

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return {
    kind: 'expense',
    title: 'Almuerzo',
    amount: 50_000,
    frequency: 'once',
    startDateISO: '2026-12-04',
    pocketId: 'operating',
    category: 'Comida',
    provenance: {},
    ambiguousAmount: false,
    ...overrides,
  }
}

function rule(overrides: Partial<MovementRule> = {}): MovementRule {
  return {
    id: 'rule-1',
    title: 'Almuerzo',
    kind: 'expense',
    amount: 50_000,
    frequency: 'once',
    startDateISO: '2026-12-04',
    pocketId: 'operating',
    category: 'Comida',
    active: true,
    ...overrides,
  }
}

describe('registrationOccurrenceKey', () => {
  test('a one-time draft pays its own start date', () => {
    expect(
      registrationOccurrenceKey(
        rule({ id: 'once-1' }),
        draft({ frequency: 'once', startDateISO: '2026-12-04' }),
        'once-1:2026-12-20',
      ),
    ).toBe('once-1:2026-12-04')
  })

  test('a recurring draft uses the first occurrence produced by the projection', () => {
    expect(
      registrationOccurrenceKey(
        rule({ id: 'monthly-1', frequency: 'monthly', dayOfMonth: 20 }),
        draft({ frequency: 'monthly', dayOfMonth: 20 }),
        'monthly-1:2026-12-20',
      ),
    ).toBe('monthly-1:2026-12-20')
  })

  test('a recurring draft without a projected occurrence falls back to its start date', () => {
    expect(
      registrationOccurrenceKey(
        rule({ id: 'monthly-2', frequency: 'monthly', dayOfMonth: 20 }),
        draft({ frequency: 'monthly', dayOfMonth: 20 }),
        undefined,
      ),
    ).toBe('monthly-2:2026-12-04')
  })

  test('ignores a projected key that belongs to another rule', () => {
    expect(
      registrationOccurrenceKey(
        rule({ id: 'monthly-3', frequency: 'monthly', dayOfMonth: 20 }),
        draft({ frequency: 'monthly', dayOfMonth: 20 }),
        'other-rule:2026-12-20',
      ),
    ).toBe('monthly-3:2026-12-04')
  })
})

describe('firstProjectedOccurrenceKey', () => {
  test('finds the first occurrence even when the chosen day is later than today', () => {
    const state = createEmptyFinancialState('2026-12-04')
    state.rules.push(
      rule({ id: 'rent', frequency: 'monthly', startDateISO: '2026-12-04', dayOfMonth: 20 }),
    )
    expect(firstProjectedOccurrenceKey(state, 'rent', '2026-12-04')).toBe('rent:2026-12-20')
  })

  test('moves to the next month when the chosen day already passed', () => {
    const state = createEmptyFinancialState('2026-12-04')
    state.rules.push(
      rule({ id: 'rent', frequency: 'monthly', startDateISO: '2026-12-04', dayOfMonth: 2 }),
    )
    expect(firstProjectedOccurrenceKey(state, 'rent', '2026-12-04')).toBe('rent:2027-01-02')
  })

  test('returns the start date for a one-time rule', () => {
    const state = createEmptyFinancialState('2026-12-04')
    state.rules.push(rule({ id: 'once', frequency: 'once', startDateISO: '2026-12-04' }))
    expect(firstProjectedOccurrenceKey(state, 'once', '2026-12-04')).toBe('once:2026-12-04')
  })
})

describe('applyChatUndo', () => {
  test('keeps the existing delete_rule behavior', () => {
    const calls: string[] = []
    applyChatUndo(
      { kind: 'delete_rule', ruleId: 'rule-1' },
      {
        deleteRule: (ruleId) => calls.push(`delete:${ruleId}`),
        toggleOccurrencePaid: (key, paid) => {
          calls.push(`pay:${key}:${String(paid)}`)
          return { ok: true }
        },
        markReceivableCollected: (receivableId, collected) =>
          calls.push(`collect:${receivableId}:${String(collected)}`),
        undoDebtInstallment: (debtId) => {
          calls.push(`undoDebt:${debtId}`)
          return { ok: true }
        },
        transferBetweenPockets: ({ from, to, amount }) => {
          calls.push(`transfer:${from}:${to}:${amount}`)
          return { ok: true }
        },
      },
    )
    expect(calls).toEqual(['delete:rule-1'])
  })

  test('keeps the existing unpay_occurrence behavior', () => {
    const calls: string[] = []
    applyChatUndo(
      { kind: 'unpay_occurrence', occurrenceKey: 'rule-1:2026-12-04' },
      {
        deleteRule: (ruleId) => calls.push(`delete:${ruleId}`),
        toggleOccurrencePaid: (key, paid) => {
          calls.push(`pay:${key}:${String(paid)}`)
          return { ok: true }
        },
        markReceivableCollected: (receivableId, collected) =>
          calls.push(`collect:${receivableId}:${String(collected)}`),
        undoDebtInstallment: (debtId) => {
          calls.push(`undoDebt:${debtId}`)
          return { ok: true }
        },
        transferBetweenPockets: ({ from, to, amount }) => {
          calls.push(`transfer:${from}:${to}:${amount}`)
          return { ok: true }
        },
      },
    )
    expect(calls).toEqual(['pay:rule-1:2026-12-04:false'])
  })

  test('undoes only the newest installment when partial payments exist', () => {
    const calls: string[] = []
    applyChatUndo(
      { kind: 'unpay_occurrence', occurrenceKey: 'rule-1:2026-12-04' },
      {
        deleteRule: (ruleId) => calls.push(`delete:${ruleId}`),
        toggleOccurrencePaid: (key, paid) => {
          calls.push(`pay:${key}:${String(paid)}`)
          return { ok: true }
        },
        reverseLastOccurrencePartialPayment: (key) => {
          calls.push(`reverseLast:${key}`)
          return { ok: true }
        },
        markReceivableCollected: (receivableId, collected) =>
          calls.push(`collect:${receivableId}:${String(collected)}`),
        undoDebtInstallment: (debtId) => {
          calls.push(`undoDebt:${debtId}`)
          return { ok: true }
        },
        transferBetweenPockets: ({ from, to, amount }) => {
          calls.push(`transfer:${from}:${to}:${amount}`)
          return { ok: true }
        },
      },
    )
    // The chat added only the newest installment; manual partials survive.
    expect(calls).toEqual(['reverseLast:rule-1:2026-12-04'])
  })

  test('a failed partial reversal never removes previous installments', () => {
    const calls: string[] = []
    applyChatUndo(
      { kind: 'unpay_occurrence', occurrenceKey: 'rule-1:2026-12-04' },
      {
        deleteRule: (ruleId) => calls.push(`delete:${ruleId}`),
        toggleOccurrencePaid: (key, paid) => {
          calls.push(`pay:${key}:${String(paid)}`)
          return { ok: true }
        },
        reverseLastOccurrencePartialPayment: (key) => {
          calls.push(`reverseLast:${key}`)
          return { ok: false, error: 'none' }
        },
        markReceivableCollected: (receivableId, collected) =>
          calls.push(`collect:${receivableId}:${String(collected)}`),
        undoDebtInstallment: (debtId) => {
          calls.push(`undoDebt:${debtId}`)
          return { ok: true }
        },
        transferBetweenPockets: ({ from, to, amount }) => {
          calls.push(`transfer:${from}:${to}:${amount}`)
          return { ok: true }
        },
      },
    )
    expect(calls).toEqual(['reverseLast:rule-1:2026-12-04'])
  })

  test('a combined registration unpaids first and then deletes the rule', () => {
    const undo: ChatUndo = {
      kind: 'register_and_pay',
      ruleId: 'rule-1',
      occurrenceKey: 'rule-1:2026-12-04',
    }
    const calls: string[] = []
    applyChatUndo(undo, {
      deleteRule: (ruleId) => calls.push(`delete:${ruleId}`),
      toggleOccurrencePaid: (key, paid) => {
        calls.push(`pay:${key}:${String(paid)}`)
        return { ok: true }
      },
      markReceivableCollected: (receivableId, collected) =>
        calls.push(`collect:${receivableId}:${String(collected)}`),
      undoDebtInstallment: (debtId) => {
        calls.push(`undoDebt:${debtId}`)
        return { ok: true }
      },
      transferBetweenPockets: ({ from, to, amount }) => {
        calls.push(`transfer:${from}:${to}:${amount}`)
        return { ok: true }
      },
    })
    expect(calls).toEqual(['pay:rule-1:2026-12-04:false', 'delete:rule-1'])
  })

  test('still deletes the rule when the payment was already gone', () => {
    const paid = new Set<string>()
    const calls: string[] = []
    applyChatUndo(
      { kind: 'register_and_pay', ruleId: 'rule-1', occurrenceKey: 'rule-1:2026-12-04' },
      {
        deleteRule: (ruleId) => calls.push(`delete:${ruleId}`),
        toggleOccurrencePaid: (key, value) => {
          if (value === true) paid.add(key)
          else paid.delete(key)
          calls.push(`pay:${key}:${String(value)}`)
          return { ok: true }
        },
        markReceivableCollected: (receivableId, collected) =>
          calls.push(`collect:${receivableId}:${String(collected)}`),
        undoDebtInstallment: (debtId) => {
          calls.push(`undoDebt:${debtId}`)
          return { ok: true }
        },
        transferBetweenPockets: ({ from, to, amount }) => {
          calls.push(`transfer:${from}:${to}:${amount}`)
          return { ok: true }
        },
      },
    )
    expect(paid.size).toBe(0)
    expect(calls).toEqual(['pay:rule-1:2026-12-04:false', 'delete:rule-1'])
  })

  test('uncollects a receivable without crediting operating again', () => {
    const calls: string[] = []
    applyChatUndo(
      { kind: 'uncollect_receivable', receivableId: 'rec-1' },
      {
        deleteRule: (ruleId) => calls.push(`delete:${ruleId}`),
        toggleOccurrencePaid: (key, paid) => {
          calls.push(`pay:${key}:${String(paid)}`)
          return { ok: true }
        },
        markReceivableCollected: (receivableId, collected, addToOperating) =>
          calls.push(`collect:${receivableId}:${String(collected)}:${String(addToOperating)}`),
        undoDebtInstallment: (debtId) => {
          calls.push(`undoDebt:${debtId}`)
          return { ok: true }
        },
        transferBetweenPockets: ({ from, to, amount }) => {
          calls.push(`transfer:${from}:${to}:${amount}`)
          return { ok: true }
        },
      },
    )
    expect(calls).toEqual(['collect:rec-1:false:false'])
  })

  test('reverses a debt installment by debt id', () => {
    const calls: string[] = []
    applyChatUndo(
      { kind: 'undo_debt_installment', debtId: 'debt-1' },
      {
        deleteRule: (ruleId) => calls.push(`delete:${ruleId}`),
        toggleOccurrencePaid: (key, paid) => {
          calls.push(`pay:${key}:${String(paid)}`)
          return { ok: true }
        },
        markReceivableCollected: (receivableId, collected) =>
          calls.push(`collect:${receivableId}:${String(collected)}`),
        undoDebtInstallment: (debtId) => {
          calls.push(`undoDebt:${debtId}`)
          return { ok: true }
        },
        transferBetweenPockets: ({ from, to, amount }) => {
          calls.push(`transfer:${from}:${to}:${amount}`)
          return { ok: true }
        },
      },
    )
    expect(calls).toEqual(['undoDebt:debt-1'])
  })

  test('reverses a pocket transfer in the opposite direction', () => {
    const calls: string[] = []
    applyChatUndo(
      { kind: 'reverse_transfer', from: 'operating', to: 'remunerated', amount: 200_000 },
      {
        deleteRule: (ruleId) => calls.push(`delete:${ruleId}`),
        toggleOccurrencePaid: (key, paid) => {
          calls.push(`pay:${key}:${String(paid)}`)
          return { ok: true }
        },
        markReceivableCollected: (receivableId, collected) =>
          calls.push(`collect:${receivableId}:${String(collected)}`),
        undoDebtInstallment: (debtId) => {
          calls.push(`undoDebt:${debtId}`)
          return { ok: true }
        },
        transferBetweenPockets: ({ from, to, amount }) => {
          calls.push(`transfer:${from}:${to}:${amount}`)
          return { ok: true }
        },
      },
    )
    expect(calls).toEqual(['transfer:remunerated:operating:200000'])
  })
})
