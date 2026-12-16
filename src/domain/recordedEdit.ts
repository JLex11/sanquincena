import { expenseCategory } from './expenseCategory'
import { findOpenOccurrencePayment, ledgerCashDelta, ledgerPrimaryPocketId } from './ledger'
import { setOccurrencePaid } from './occurrencePayment'
import { getPocket, totalPocketBalance } from './pockets'
import { isValidISODate } from './recurrence/cadence'
import { deleteRuleFromState } from './ruleLifecycle'
import { buildRuleOccurrenceEvent } from './ruleOccurrence'
import type { FinancialState, MovementRule, TimelineEvent } from './types'

/** A historical receipt can fall outside the dates projected by Plan. */
export function historicalPayment(state: FinancialState, key: string): TimelineEvent | undefined {
  const snapshot = state.paidOccurrenceSnapshots?.[key]
  if (!snapshot || !state.paidOccurrenceKeys[key] || key[key.length - 11] !== ':') return
  const ruleId = key.slice(0, -11)
  const originalDateISO = key.slice(-10)
  if (!isValidISODate(originalDateISO)) return
  return {
    key,
    id: key,
    source: 'rule',
    dateISO: snapshot.paidAtISO ?? snapshot.scheduledDateISO,
    originalDateISO,
    scheduledDateISO: snapshot.scheduledDateISO,
    ruleId: state.rules.some((rule) => rule.id === ruleId) ? ruleId : undefined,
    title: snapshot.title,
    amount: snapshot.amount,
    kind: snapshot.kind,
    category: snapshot.category,
    pocketId: snapshot.pocketId,
    paid: true,
    skipped: false,
    isException: Boolean(state.exceptions[key]),
    balanceAfter: 0,
  }
}

export type RecordingEdit = Pick<MovementRule, 'title' | 'amount' | 'pocketId' | 'category'>

function recording(state: FinancialState, key: string) {
  const snapshot = state.paidOccurrenceSnapshots?.[key]
  const adjustment = state.paidOccurrenceAdjustments?.[key]
  if (
    !state.paidOccurrenceKeys[key] ||
    !snapshot ||
    !adjustment ||
    snapshot.vehicleId ||
    state.paidOccurrencePartials?.[key]?.length ||
    state.exceptions[key]
  )
    return
  const rule = state.rules.find(
    (item) => item.frequency === 'once' && `${item.id}:${item.startDateISO}` === key,
  )
  if (!rule?.active || rule.vehicleId || rule.kind !== snapshot.kind) return
  const source = getPocket(state, snapshot.pocketId)
  if (!source || source.archived || adjustment.pocketId !== source.id) return
  const payment = findOpenOccurrencePayment(state, key)
  if (
    !payment ||
    payment.estimatedDate ||
    payment.vehicleId ||
    payment.amount !== snapshot.amount ||
    (payment.cashAffected && ledgerPrimaryPocketId(payment) !== source.id) ||
    adjustment.amount !== ledgerCashDelta(payment) ||
    adjustment.amount !== (payment.cashAffected ? snapshot.amount : 0)
  )
    return
  return {
    rule: {
      ...rule,
      title: snapshot.title,
      amount: Math.abs(snapshot.amount),
      pocketId: source.id,
      category: snapshot.category,
    },
    payment,
  }
}

export function editableRecording(state: FinancialState, key: string): MovementRule | undefined {
  return recording(state, key)?.rule
}

/** Apply both entries in the original period. Only the final state is published. */
export function editRecording(
  state: FinancialState,
  key: string,
  edit: RecordingEdit,
  todayISO: string,
): FinancialState {
  const current = recording(state, key)
  if (!current || !isValidISODate(todayISO) || current.payment.effectiveDateISO > todayISO)
    return state
  const { rule, payment } = current
  const target = getPocket(state, edit.pocketId)
  const title = edit.title.trim()
  if (
    !target ||
    target.archived ||
    !title ||
    !Number.isSafeInteger(edit.amount) ||
    edit.amount <= 0
  )
    return state
  const category = rule.kind === 'expense' ? expenseCategory(edit.category) : edit.category.trim()
  if (
    rule.title === title &&
    rule.amount === edit.amount &&
    rule.pocketId === target.id &&
    rule.category === category
  )
    return state
  const replacement = { ...rule, title, category, amount: edit.amount, pocketId: target.id }
  const event = buildRuleOccurrenceEvent(replacement, rule.startDateISO)
  if (!event) return state
  const reversed = setOccurrencePaid(
    state,
    key,
    false,
    undefined,
    true,
    payment.effectiveDateISO,
    todayISO,
  )
  const next = setOccurrencePaid(
    {
      ...reversed,
      rules: reversed.rules.map((item) => (item.id === rule.id ? replacement : item)),
    },
    key,
    true,
    event,
    payment.cashAffected,
    payment.effectiveDateISO,
    todayISO,
  )
  return safeBalances(next) ? next : state
}

function safeBalances(state: FinancialState) {
  return (
    state.pockets.every((pocket) => Math.abs(pocket.balance) <= Number.MAX_SAFE_INTEGER) &&
    Math.abs(totalPocketBalance(state)) <= Number.MAX_SAFE_INTEGER
  )
}

export function removeRecording(
  state: FinancialState,
  key: string,
  todayISO: string,
): FinancialState {
  const current = recording(state, key)
  if (!current || !isValidISODate(todayISO) || current.payment.effectiveDateISO > todayISO)
    return state
  const reversed = setOccurrencePaid(
    state,
    key,
    false,
    undefined,
    true,
    current.payment.effectiveDateISO,
    todayISO,
  )
  return safeBalances(reversed) ? deleteRuleFromState(reversed, current.rule.id) : state
}
