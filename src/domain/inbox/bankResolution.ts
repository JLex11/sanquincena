import { addDaysISO, formatSpanishDate } from '../format'
import {
  appendLedgerEntry,
  findOpenOccurrencePayment,
  ledgerPrimaryPocketId,
  refundTotals,
  reversedLedgerIds,
} from '../ledger'
import {
  occurrencePartialPayments,
  reverseLastOccurrencePartialPayment,
  setOccurrencePaid,
  summarizeOccurrencePayments,
} from '../occurrencePayment'
import { applyPocketDeltas, pocketAccountLast4, pocketName } from '../pockets'
import { createPocketTransfer } from '../pocketTransfer'
import { isValidISODate } from '../recurrence/cadence'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'
import { ruleOccurrenceDatesBetween } from '../ruleSchedule'
import type { FinancialState } from '../types'
import { matchCreditCardForObservation } from './cardMatch'
import { matchPocketForObservation } from './pocketMatch'
import type { TransactionObservation } from './types'

export type BankMatch =
  | { kind: 'existing' | 'scheduled' | 'refund'; id: string; title: string; detail: string }
  | { kind: 'transfer'; id: string; title: string; detail: string; from: string; to: string }
export type BankReceipt = {
  kind: BankMatch['kind']
  entryId: string
  direction: TransactionObservation['direction']
  reconciledAt?: string
}
export type BankRequest = {
  match: BankMatch
  observation: TransactionObservation
  affectsCash: boolean
}
type Failure = { ok: false; error: string }
export type BankResult = Failure | { ok: true; state: FinancialState; receipt: BankReceipt }
const stale: Failure = { ok: false, error: 'El movimiento cambió. Vuelve a revisar el mensaje.' }
export function bankLinkKey(entryId: string, direction: TransactionObservation['direction']) {
  return `bank:${direction}:${entryId}`
}

export function bankMatches(
  state: FinancialState,
  obs: TransactionObservation,
  excluded: readonly string[] = [],
): BankMatch[] {
  const { amount, occurredAtISO: date, direction, type } = obs
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    obs.currency !== 'COP' ||
    !isValidISODate(date)
  )
    return []
  const signed = direction === 'income' ? amount : -amount
  const pocket = matchPocketForObservation(state.pockets, obs)
  const card = matchCreditCardForObservation(state.debts, obs)
  const credit = obs.cardKind === 'credit' && type === 'purchase'
  const reversed = reversedLedgerIds(state)
  const refunds = refundTotals(state)
  const matches: BankMatch[] = []
  const transfer = type === 'transfer_in' || type === 'transfer_out'
  let recordedTransfer = false
  const refundStart = addDaysISO(date, -90)
  for (const entry of state.ledger ?? []) {
    if (reversed.has(entry.id) || entry.reversesId || entry.estimatedDate) continue
    const id = entry.id
    const origin = ledgerPrimaryPocketId(entry)
    const name = origin ? pocketName(state, origin) : ''
    if (
      type === 'refund' &&
      entry.kind === 'rule_payment' &&
      entry.amount < 0 &&
      entry.cashAffected &&
      entry.effectiveDateISO >= refundStart &&
      entry.effectiveDateISO <= date &&
      -entry.amount - (refunds.get(id) ?? 0) >= amount &&
      origin &&
      (!pocket || pocket.id === origin) &&
      state.pockets.some((p) => p.id === origin && !p.archived)
    ) {
      if (
        -entry.amount - (refunds.get(id) ?? 0) === amount ||
        (obs.merchant && entry.title.toLowerCase() === obs.merchant.toLowerCase())
      )
        matches.push({
          kind: 'refund',
          id,
          title: entry.title,
          detail: `${formatSpanishDate(entry.effectiveDateISO, 'short')} · ${name}`,
        })
    }
    if (entry.effectiveDateISO !== date) continue
    if (
      transfer &&
      entry.kind === 'pocket_transfer' &&
      entry.cashAffected &&
      Object.entries(entry.pocketDeltas).some(
        ([key, delta]) => delta === signed && (!pocket || key === pocket.id),
      )
    ) {
      recordedTransfer = true
      if (!excluded.includes(bankLinkKey(id, direction)))
        matches.push({
          kind: 'existing',
          id,
          title: entry.title,
          detail: 'Transferencia entre bolsillos',
        })
      continue
    }
    if (entry.amount !== signed || excluded.includes(bankLinkKey(id, direction))) continue
    const eligible =
      type === 'card_payment'
        ? card && entry.kind === 'debt_payment' && entry.sourceId === card.id
        : credit
          ? card && entry.kind === 'card_purchase' && entry.cardDebtId === card.id
          : entry.kind === 'rule_payment' && (!pocket || origin === pocket.id)
    if (eligible)
      matches.push({
        kind: 'existing',
        id,
        title: entry.title,
        detail: credit || type === 'card_payment' ? (card?.name ?? 'Tarjeta') : name || 'Historial',
      })
  }
  if (type === 'refund' || type === 'card_payment' || credit) return matches
  if (transfer && !recordedTransfer && pocket && obs.counterpartyAccount) {
    const others = state.pockets.filter(
      (p) => !p.archived && pocketAccountLast4(p) === obs.counterpartyAccount?.slice(-4),
    )
    const other = others.length === 1 ? others[0] : undefined
    if (other && other.id !== pocket.id && !matches.some((m) => m.kind === 'existing')) {
      const [from, to] = direction === 'income' ? [other, pocket] : [pocket, other]
      matches.push({
        kind: 'transfer',
        id: JSON.stringify([from.id, to.id]),
        from: from.id,
        to: to.id,
        title: `${from.name} → ${to.name}`,
        detail: 'El saldo total no cambia',
      })
    }
  }
  const start = addDaysISO(date, -30),
    end = addDaysISO(date, 5)
  const keys = new Set(
    Object.keys(state.exceptions).filter((key) => state.exceptions[key]?.overrideDateISO),
  )
  for (const rule of state.rules) {
    if (
      !rule.active ||
      rule.kind !== direction ||
      rule.vehicleId ||
      (pocket && pocket.id !== rule.pocketId)
    )
      continue
    for (const day of ruleOccurrenceDatesBetween(rule, start, end)) keys.add(`${rule.id}:${day}`)
  }
  for (const id of keys) {
    if (state.paidOccurrenceKeys[id]) continue
    const event = ruleOccurrenceEventFor(state, id)
    if (
      !event ||
      event.skipped ||
      event.kind !== direction ||
      event.scheduledDateISO < start ||
      event.scheduledDateISO > end ||
      event.scheduledDateISO < (state.pendingSinceISO ?? state.anchorDateISO)
    )
      continue
    if (
      !state.rules.some((r) => r.id === event.ruleId && r.active && !r.vehicleId) ||
      state.goals?.some((g) => g.vehicleRuleId === event.ruleId)
    )
      continue
    if (
      (pocket && event.pocketId !== pocket.id) ||
      !state.pockets.some((p) => p.id === event.pocketId && !p.archived)
    )
      continue
    const remaining = summarizeOccurrencePayments(state, id).remainingAmount ?? event.amount
    if (remaining === signed)
      matches.push({
        kind: 'scheduled',
        id,
        title: event.title,
        detail: `${formatSpanishDate(event.scheduledDateISO, 'short')} · ${pocketName(state, event.pocketId)}`,
      })
  }
  return matches
}

export function resolveBankMatch(
  state: FinancialState,
  request: BankRequest,
  today: string,
  transferId: string,
  excluded: readonly string[] = [],
): BankResult {
  const { observation: obs, affectsCash } = request
  const match = bankMatches(state, obs, excluded).find(
    (m) =>
      m.kind === request.match.kind &&
      m.id === request.match.id &&
      m.title === request.match.title &&
      m.detail === request.match.detail,
  )
  if (!match || obs.occurredAtISO > today) return stale
  let next = state
  if (match.kind === 'scheduled') {
    const event = ruleOccurrenceEventFor(state, match.id)
    if (!event) return stale
    next = setOccurrencePaid(state, match.id, true, event, affectsCash, obs.occurredAtISO, today)
    if (next === state || !next.paidOccurrenceKeys[match.id]) return stale
  } else if (match.kind === 'transfer') {
    if (!affectsCash) return stale
    const result = createPocketTransfer(
      state,
      { from: match.from, to: match.to, amount: obs.amount, dateISO: obs.occurredAtISO },
      transferId,
      today,
    )
    if (!result.ok) return result
    next = result.state
  } else if (match.kind === 'refund') {
    const original = state.ledger?.find((e) => e.id === match.id)
    const pocket = original && ledgerPrimaryPocketId(original)
    if (!original || !pocket) return stale
    const deltas = affectsCash ? { [pocket]: obs.amount } : {}
    next = appendLedgerEntry(
      { ...state, pockets: applyPocketDeltas(state.pockets, deltas) },
      {
        kind: 'expense_refund',
        amount: obs.amount,
        pocketDeltas: deltas,
        cashAffected: affectsCash,
        title: `Devolución · ${original.title}`,
        category: original.category,
        effectiveDateISO: obs.occurredAtISO,
        recordedDateISO: today,
        sourceRecordId: original.id,
      },
    )
  }
  const entryId = match.kind === 'existing' ? match.id : next.ledger?.at(-1)?.id
  if (!entryId) return stale
  return {
    ok: true,
    state: next,
    receipt: {
      kind: match.kind,
      entryId,
      direction: obs.direction,
      reconciledAt: state.lastReconciledAt,
    },
  }
}

export function undoBankMatch(
  state: FinancialState,
  receipt: BankReceipt,
  today: string,
): Failure | { ok: true; state: FinancialState } {
  if (receipt.kind === 'existing') return { ok: true, state }
  const entry = state.ledger?.find((e) => e.id === receipt.entryId)
  if (!entry || reversedLedgerIds(state).has(entry.id)) return stale
  if (receipt.kind === 'scheduled' && entry.kind === 'rule_payment' && entry.occurrenceKey) {
    const key = entry.occurrenceKey
    if (findOpenOccurrencePayment(state, key)?.id !== entry.id || refundTotals(state).has(entry.id))
      return stale
    if (occurrencePartialPayments(state, key).length)
      return reverseLastOccurrencePartialPayment(state, key, today)
    const next = setOccurrencePaid(state, key, false, undefined, true, today)
    return next === state ? stale : { ok: true, state: next }
  }
  const transfer =
    receipt.kind === 'transfer' && entry.kind === 'pocket_transfer' && !entry.reversesId
  if (!transfer && !(receipt.kind === 'refund' && entry.kind === 'expense_refund')) return stale
  if (receipt.reconciledAt !== state.lastReconciledAt && entry.cashAffected)
    return {
      ok: false,
      error: 'El saldo ya fue conciliado. Revisa tus bolsillos antes de corregirlo.',
    }
  const deltas = Object.fromEntries(
    Object.entries(entry.pocketDeltas).map(([key, amount]) => [key, -amount]),
  )
  if (Object.keys(deltas).some((id) => !state.pockets.some((p) => p.id === id && !p.archived)))
    return stale
  const next = appendLedgerEntry(
    {
      ...state,
      pockets: applyPocketDeltas(state.pockets, deltas),
      transfers: transfer
        ? state.transfers.filter((t) => t.id !== entry.sourceId)
        : state.transfers,
    },
    {
      kind: transfer ? 'pocket_transfer' : 'expense_refund_reversal',
      effectiveDateISO: today,
      recordedDateISO: today,
      amount: -entry.amount,
      pocketDeltas: deltas,
      cashAffected: entry.cashAffected,
      title: `Deshacer · ${entry.title}`,
      category: entry.category,
      reversesId: entry.id,
    },
  )
  return { ok: true, state: next }
}
