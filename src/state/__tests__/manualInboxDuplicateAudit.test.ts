import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import type { DraftCandidate } from '../../domain/chat/types'
import { setOccurrencePaid } from '../../domain/occurrencePayment'
import { ruleOccurrenceEventFor } from '../../domain/ruleOccurrence'
import { createMemoryStore } from '../../storage/kv'
import { createChatActions } from '../chatActions'
import { findRegisteredDuplicate } from '../movementRegistry'

test('inbox-origin chat action can register an already paid manual movement when registry has no record', () => {
  const date = '2026-12-05'
  let state = createEmptyFinancialState(date)
  state.pockets[0]!.balance = 100000
  state.rules = [
    {
      id: 'manual',
      title: 'Exito',
      kind: 'expense',
      amount: 45000,
      frequency: 'once',
      startDateISO: date,
      pocketId: 'operating',
      category: 'Mercado',
      active: true,
    },
  ]
  const manualKey = `manual:${date}`
  state = setOccurrencePaid(
    state,
    manualKey,
    true,
    ruleOccurrenceEventFor(state, manualKey)!,
    true,
    date,
  )
  const registry = { store: createMemoryStore(), now: () => new Date('2026-12-05T12:00:00Z') }
  expect(
    findRegisteredDuplicate({ amount: -45000, occurredAtISO: date, partyKey: 'Exito' }, registry),
  ).toBeUndefined()

  const unused = (): never => {
    throw new Error('unexpected action')
  }
  const actions = createChatActions(
    {
      currentFinancialState: () => state,
      upsertRule: (input) => {
        const rule = { ...input, id: 'inbox', active: true }
        state = { ...state, rules: [...state.rules, rule] }
        return rule
      },
      payRuleOccurrence: (id, day) => {
        const key = `${id}:${day}`
        state = setOccurrencePaid(state, key, true, ruleOccurrenceEventFor(state, key)!, true, date)
        return { ok: true }
      },
      deleteRule: unused,
      toggleOccurrencePaid: unused,
      removeRecording: unused,
      reverseLastOccurrencePartialPayment: unused,
      markReceivableCollected: unused,
      undoDebtInstallment: unused,
      transferBetweenPockets: unused,
    },
    date,
  )
  const candidate: DraftCandidate = {
    id: 'inbox-confirm',
    intent: 'create_movement',
    score: 1,
    missing: [],
    label: 'Gasto Exito',
    registrationMode: 'register_and_pay',
    draft: {
      kind: 'expense',
      title: 'Exito',
      amount: 45000,
      frequency: 'once',
      startDateISO: date,
      category: 'Mercado',
      pocketId: 'operating',
      provenance: {},
      ambiguousAmount: false,
    },
  }
  expect(actions.execute(candidate, undefined, 'chat').ok).toBe(false)
  expect(state.pockets[0]!.balance).toBe(55000)
  expect(actions.execute(candidate, undefined, 'inbox').ok).toBe(true)
  expect(state.pockets[0]!.balance).toBe(10000)
  expect(
    state.ledger?.filter((entry) => entry.kind === 'rule_payment' && entry.amount === -45000),
  ).toHaveLength(2)
})
