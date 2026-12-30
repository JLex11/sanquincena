import { expenseCategory } from './expenseCategory'
import {
  findOpenOccurrencePayment,
  ledgerCashDelta,
  ledgerPrimaryPocketId,
  refundTotals,
  reversedLedgerIds,
} from './ledger'
import { setOccurrencePaid } from './occurrencePayment'
import { getPocket, pocketImpact, totalPocketBalance } from './pockets'
import { isValidISODate } from './recurrence/cadence'
import { deleteRuleFromState } from './ruleLifecycle'
import type { FinancialState, LedgerEntry, MovementRule, Pocket, TimelineEvent } from './types'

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

/** Omitting the replacement previews a reversal. Reconciled money stays put. */
export function paymentChanges(
  state: FinancialState,
  key: string,
  replacement?: Pick<RecordingEdit, 'amount' | 'pocketId'>,
) {
  const adjustment = state.paidOccurrenceAdjustments?.[key]
  if (!adjustment?.amount) return []
  const changes = new Map([[adjustment.pocketId, -adjustment.amount]])
  if (replacement) {
    const { pocketId, amount } = replacement
    changes.set(pocketId, (changes.get(pocketId) ?? 0) + Math.sign(adjustment.amount) * amount)
  }
  return Array.from(changes).flatMap(([id, delta]) => {
    const pocket = getPocket(state, id)
    return pocket && delta ? [{ pocket, ...pocketImpact(pocket, delta) }] : []
  })
}

function editableRuleForPayment(
  state: FinancialState,
  key: string,
  payment: LedgerEntry,
  rule: MovementRule | undefined,
  source: Pocket | undefined,
) {
  const snapshot = state.paidOccurrenceSnapshots?.[key]
  const adjustment = state.paidOccurrenceAdjustments?.[key]
  if (
    !state.paidOccurrenceKeys[key] ||
    !snapshot ||
    !adjustment ||
    snapshot.vehicleId ||
    snapshot.paidDateEstimated ||
    state.paidOccurrencePartials?.[key]?.length
  )
    return
  if (!rule?.active || rule.vehicleId || rule.kind !== snapshot.kind) return
  if (rule.frequency === 'once') {
    if (state.exceptions[key] || key !== `${rule.id}:${rule.startDateISO}`) return
  } else if (state.exceptions[key]?.skipped) return
  if (!source || source.archived || adjustment.pocketId !== source.id) return
  if (
    key[key.length - 11] !== ':' ||
    !isValidISODate(key.slice(-10)) ||
    refundTotals(state).has(payment.id) ||
    payment.estimatedDate ||
    payment.effectiveDateISO !== snapshot.paidAtISO ||
    payment.vehicleId ||
    payment.amount !== snapshot.amount ||
    (payment.cashAffected && ledgerPrimaryPocketId(payment) !== source.id) ||
    adjustment.amount !== ledgerCashDelta(payment) ||
    adjustment.amount !== (payment.cashAffected ? snapshot.amount : 0)
  )
    return
  return {
    ...rule,
    title: snapshot.title,
    amount: Math.abs(snapshot.amount),
    pocketId: source.id,
    category: snapshot.category,
  }
}

/** Scan newest first, resolving each occurrence once without rescanning the ledger per row. */
export function* editableLedgerPayments(
  state: FinancialState,
  include: (entry: LedgerEntry) => boolean,
) {
  const rules = new Map(state.rules.map((rule) => [rule.id, rule]))
  const pockets = new Map(state.pockets.map((pocket) => [pocket.id, pocket]))
  const reversed = reversedLedgerIds(state)
  const seen = new Set<string>()
  const entries = state.ledger ?? []
  for (let index = entries.length - 1; index >= 0; index--) {
    const payment = entries[index]!
    const key = payment.occurrenceKey
    if (payment.kind !== 'rule_payment' || !key || reversed.has(payment.id) || seen.has(key))
      continue
    seen.add(key)
    if (!include(payment)) continue
    const snapshot = state.paidOccurrenceSnapshots?.[key]
    if (!snapshot) continue
    const rule = editableRuleForPayment(
      state,
      key,
      payment,
      rules.get(key.slice(0, -11)),
      pockets.get(snapshot.pocketId),
    )
    if (rule) yield { payment, rule, key }
  }
}

function recording(state: FinancialState, key: string, allowRecurring = false) {
  const event = historicalPayment(state, key)
  if (!event?.ruleId) return
  const base = state.rules.find((item) => item.id === event.ruleId)
  if (!base || (!allowRecurring && base.frequency !== 'once')) return
  const payment = findOpenOccurrencePayment(state, key)
  if (!payment) return
  const rule = editableRuleForPayment(state, key, payment, base, getPocket(state, event.pocketId))
  if (rule) return { rule, payment, event }
}

export function editableRecording(state: FinancialState, key: string): MovementRule | undefined {
  return recording(state, key)?.rule
}

export function editablePayment(state: FinancialState, key: string): MovementRule | undefined {
  return recording(state, key, true)?.rule
}

/** Apply both entries in the original period. Only the final state is published. */
export function editRecording(
  state: FinancialState,
  key: string,
  edit: RecordingEdit,
  todayISO: string,
): FinancialState {
  if (!editableRecording(state, key)) return state
  return correctPayment(state, key, edit, todayISO)
}

export function correctPayment(
  state: FinancialState,
  key: string,
  edit: RecordingEdit,
  todayISO: string,
): FinancialState {
  const current = recording(state, key, true)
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
  const event = {
    ...current.event,
    title,
    category,
    pocketId: target.id,
    amount: rule.kind === 'expense' ? -edit.amount : edit.amount,
  }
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
      rules:
        rule.frequency === 'once'
          ? reversed.rules.map((item) => (item.id === rule.id ? replacement : item))
          : reversed.rules,
    },
    key,
    true,
    event,
    payment.cashAffected,
    payment.effectiveDateISO,
    todayISO,
    payment.fromCommitment,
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

/** A fresh receipt offsets the linked reversal without erasing either audit entry. */
export function restorePayment(
  state: FinancialState,
  before: FinancialState,
  key: string,
  todayISO: string,
) {
  const current = recording(before, key, true)
  const last = state.ledger?.at(-1)
  if (
    !current ||
    state.paidOccurrenceKeys[key] ||
    last?.kind !== 'rule_payment_reversal' ||
    last.reversesId !== current.payment.id ||
    last.occurrenceKey !== key ||
    !isValidISODate(todayISO) ||
    current.payment.effectiveDateISO > todayISO
  )
    return state
  const position = before.rules.findIndex((rule) => rule.id === current.rule.id)
  const original = before.rules[position]!
  const existing = state.rules.find((rule) => rule.id === original.id)
  if (existing ? existing !== original : original.frequency !== 'once') return state
  const rules = existing
    ? state.rules
    : [...state.rules.slice(0, position), original, ...state.rules.slice(position)]
  const next = setOccurrencePaid(
    { ...state, rules },
    key,
    true,
    current.event,
    current.payment.cashAffected,
    current.payment.effectiveDateISO,
    todayISO,
    current.payment.fromCommitment,
  )
  return safeBalances(next) ? next : state
}
