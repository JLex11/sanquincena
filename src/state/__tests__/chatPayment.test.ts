import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import { parseChatMessage } from '../../domain/chat/parse'
import { resolveCandidates } from '../../domain/chat/resolve'
import { expensePaymentEvent, setOccurrencePaid } from '../../domain/occurrencePayment'
import { correctPayment, removeRecording } from '../../domain/recordedEdit'
import { ruleOccurrenceEventFor } from '../../domain/ruleOccurrence'
import { createChatActions } from '../chatActions'
import { createRegisterPaidRule } from '../registerPaidRule'

const todayISO = '2026-12-14'
const key = `rent:${todayISO}`

function scenario(fail = false) {
  let state = createEmptyFinancialState(todayISO)
  state.pockets[0]!.balance = -755000
  state.pockets[1]!.balance = 4200000
  state.pockets[1]!.name = 'Reserva'
  state.rules = [
    {
      id: 'rent',
      title: 'Arriendo',
      category: 'Casa',
      amount: 900000,
      pocketId: 'operating',
      frequency: 'monthly',
      dayOfMonth: 14,
      startDateISO: todayISO,
      kind: 'expense',
      active: true,
    },
  ]
  const unused = (): never => {
    throw Error('unexpected action')
  }
  const actions = createChatActions(
    {
      currentFinancialState: () => state,
      toggleOccurrencePaid: (id, paid, affect, date, _choice, _category, pocket) => {
        if (fail) return { ok: false, error: 'No guardado' }
        const event = ruleOccurrenceEventFor(state, id)!
        state = setOccurrencePaid(
          state,
          id,
          !!paid,
          pocket ? expensePaymentEvent(state, event, pocket) : event,
          affect,
          date ?? todayISO,
        )
        return { ok: true }
      },
      upsertRule: (input) => {
        const rule = { ...input, id: 'lunch', active: true }
        state = { ...state, rules: [...state.rules, rule] }
        return rule
      },
      registerPaidRule: createRegisterPaidRule(
        () => state,
        (next) => {
          if (fail) throw new Error('No guardado')
          state = next
        },
        todayISO,
        () => 'lunch',
      ),
      removeRecording: (id) => {
        const previous = state
        state = removeRecording(state, id, todayISO)
        return state !== previous ? { ok: true } : { ok: false, error: 'No se pudo borrar' }
      },
      deleteRule: unused,
      reverseLastOccurrencePartialPayment: unused,
      markReceivableCollected: unused,
      transferBetweenPockets: unused,
      undoDebtInstallment: unused,
    },
    todayISO,
  )
  function candidate(text: string) {
    return resolveCandidates(
      parseChatMessage(text, { todayISO, pockets: state.pockets }).candidates,
      { state, todayISO },
    )[0]!
  }
  return {
    actions,
    candidate,
    balances: () => state.pockets.map((p) => p.balance),
    read: () => state,
    correct: () => {
      state = correctPayment(
        state,
        key,
        { title: 'Arriendo', amount: 875000, category: 'Casa', pocketId: 'remunerated' },
        todayISO,
      )
    },
  }
}

test('the assistant pays just this rent from Reserva, then protects a manual correction', () => {
  const { actions, candidate, balances, read, correct } = scenario()
  const rent = candidate('pagué el arriendo desde Reserva')
  const result = actions.execute(rent)
  expect(result.ok).toBe(true)
  expect(balances()).toEqual([-755000, 3300000])
  expect(read().rules[0]!.pocketId).toBe('operating')
  expect(read().paidOccurrenceSnapshots?.[key]?.category).toBe('Casa')
  expect(actions.execute(rent).ok).toBe(false)
  correct()
  expect(actions.undo(result.receipt!).ok).toBe(false)
  expect(balances()).toEqual([-755000, 3325000])
})

test('a failed payment creates no receipt and no change to balances', () => {
  const { actions, candidate, balances } = scenario(true)
  expect(actions.execute(candidate('pagué el arriendo desde Reserva'))).toEqual({
    ok: false,
    error: 'No guardado',
  })
  expect(balances()).toEqual([-755000, 4200000])
})

test('a failed paid registration leaves no separate pending rule, balance change or receipt', () => {
  const { actions, candidate, read } = scenario(true)
  const before = read()
  const result = actions.execute(candidate('gasté 18000 en almuerzo desde Reserva'))
  expect(result.ok).toBe(false)
  expect(result.receipt).toBeUndefined()
  expect(read()).toBe(before)
  expect(read().rules.map((rule) => rule.id)).toEqual(['rent'])
  expect(read().pockets[1]!.balance).toBe(4_200_000)
})

test('negative balance requires a separate confirmation tied to the actual balance', () => {
  const { actions, candidate, balances, read } = scenario()
  const rent = candidate('pagué el arriendo')
  const review = actions.execute(rent).review!
  expect(review.message).toContain('1.655.000')
  expect(balances()).toEqual([-755000, 4200000])
  read().pockets[0]!.balance += 5000
  const second = actions.execute(rent, review.key)
  expect(second.review?.key).not.toBe(review.key)
  expect(second.ok).toBe(false)
  const result = actions.execute(rent, second.review!.key)
  expect(balances()).toEqual([-1650000, 4200000])
  expect(actions.undo(result.receipt!).ok).toBe(true)
  expect(balances()).toEqual([-750000, 4200000])
})

test('one-off chat payments use the manual reversal and cannot be undone twice', () => {
  const { actions, candidate, balances, read } = scenario()
  const lunch = candidate('gasté 18000 en almuerzo desde Reserva')
  const result = actions.execute(lunch)
  expect(actions.execute(lunch).ok).toBe(false)
  expect(candidate('gasté 18000 en almuerzo desde Reserva')).toMatchObject({
    duplicateEntryId: read().ledger?.[0]?.id,
  })
  expect(balances()).toEqual([-755000, 4182000])
  expect(actions.undo(result.receipt!).ok).toBe(true)
  expect(actions.undo(result.receipt!).ok).toBe(false)
  expect(balances()).toEqual([-755000, 4200000])
  expect(read().rules.map((r) => r.id)).toEqual(['rent'])
  expect(read().ledger?.at(-1)?.kind).toBe('rule_payment_reversal')
})
