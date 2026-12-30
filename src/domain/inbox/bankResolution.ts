import { generateDebtSchedule } from '../amortization'
import { exactCombinations } from '../collectionSplit'
import {
  allDebtGroupPayments,
  currentDebtEntries,
  debtGroupForEntry,
  undoDebtPayment,
} from '../debtGroup'
import { transferPartyKey } from '../debtParties'
import { recordDebtInstallment } from '../debtPayment'
import { addDaysISO, formatCOP, formatSpanishDate } from '../format'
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
import { applyPocketDeltas, OPERATING_POCKET_ID, pocketAccountLast4, pocketName } from '../pockets'
import { createPocketTransfer } from '../pocketTransfer'
import { normalizeDebtorKey } from '../receivable'
import { isValidISODate } from '../recurrence/cadence'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'
import { ruleOccurrenceDatesBetween } from '../ruleSchedule'
import type { FinancialState, LedgerEntry } from '../types'
import { matchCreditCardForObservation } from './cardMatch'
import { matchPocketForObservation } from './pocketMatch'
import type { TransactionObservation } from './types'

export type BankMatch =
  | {
      kind: 'debt'
      id: string
      title: string
      detail: string
      debtId: string
      creditor?: string
      partyMatch?: boolean
      dueDateISO: string
      pocketId: string
      suggested: boolean
      dueAmount: number
      maximum: number
      parts?: { id: string; amount: number }[]
    }
  | {
      kind: 'existing'
      id: string
      title: string
      detail: string
      payments?: { entryId: string; title: string; amount: number; dateISO: string }[]
    }
  | { kind: 'scheduled' | 'refund'; id: string; title: string; detail: string }
  | { kind: 'transfer'; id: string; title: string; detail: string; from: string; to: string }
export type BankReceipt = {
  kind: BankMatch['kind']
  entryId: string
  entryIds?: string[]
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

export function bankDebtReversed(state: FinancialState, receipt?: BankReceipt) {
  if (receipt?.kind === 'debt') {
    if (!reversedLedgerIds(state).has(receipt.entryId)) return false
    const groupId = debtGroupForEntry(state, receipt.entryId)
    return !groupId || allDebtGroupPayments(state, groupId).every((row) => row.payment.reversed)
  }
  if (receipt?.kind !== 'existing') return false
  const ids = new Set(Array.isArray(receipt.entryIds) ? receipt.entryIds : [receipt.entryId])
  return !!state.ledger?.some(
    (e) => e.kind === 'debt_payment_reversal' && e.reversesId && ids.has(e.reversesId),
  )
}

export function bankMatches(
  state: FinancialState,
  obs: TransactionObservation,
  excluded: readonly string[] = [],
  includeManualDebts = false,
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
  const outgoing = type === 'transfer_out' && direction === 'expense'
  const partyKey = outgoing ? transferPartyKey(state, obs.merchant, obs.counterpartyAccount) : ''
  const creditors = new Map(
    outgoing ? state.debts.map((debt) => [debt.id, debt.creditor] as const) : [],
  )
  const paidDebts = new Set<string>()
  const previousDay = outgoing ? addDaysISO(date, -1) : date
  type Payment = { entry: LedgerEntry; amount: number; creditor?: string }
  const payments = new Map<string, Payment[]>()
  const linked = new Set(excluded)
  let recordedTransfer = false
  const refundStart = addDaysISO(date, -90)
  for (const entry of state.ledger ?? []) {
    if (reversed.has(entry.id) || entry.reversesId || entry.estimatedDate) continue
    if (entry.kind === 'debt_payment' && debtGroupForEntry(state, entry)) continue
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
    if (outgoing && entry.kind === 'debt_payment' && entry.sourceId) {
      const creditor = creditors.get(entry.sourceId)
      const key = normalizeDebtorKey(creditor ?? '')
      if (key && partyKey !== '' && key !== partyKey) continue
      if (
        (entry.effectiveDateISO === date || entry.effectiveDateISO === previousDay) &&
        Number.isSafeInteger(entry.amount) &&
        entry.amount < 0 &&
        entry.amount >= signed &&
        !linked.has(bankLinkKey(id, direction))
      ) {
        const group = payments.get(key) ?? []
        group.push({ entry, amount: -entry.amount, creditor })
        payments.set(key, group)
      }
      continue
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
    if (entry.amount !== signed) continue
    if (excluded.includes(bankLinkKey(id, direction))) continue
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
  for (const rows of payments.values()) {
    rows.sort((a, b) => b.entry.effectiveDateISO.localeCompare(a.entry.effectiveDateISO))
    const singles = rows.filter((p) => p.amount === amount).map((p) => [p])
    const groups = exactCombinations(
      rows.filter((p) => p.amount < amount),
      amount,
      6,
    )
    for (const group of [...singles, ...(groups ?? [])]) {
      const origins = new Set(group.map((p) => ledgerPrimaryPocketId(p.entry)).filter(Boolean))
      if (origins.size > 1) continue
      const [origin] = origins
      const name = origin ? pocketName(state, origin) : ''
      const parts = group.map(({ entry, amount }) => {
        if (entry.sourceId && entry.effectiveDateISO === date) paidDebts.add(entry.sourceId)
        return { entryId: entry.id, title: entry.title, amount, dateISO: entry.effectiveDateISO }
      })
      const [first] = parts
      const dates = [...new Set(parts.map((p) => formatSpanishDate(p.dateISO, 'short')))].reverse()
      const account =
        pocket && origin && origin !== pocket.id
          ? `Registrado en ${name} · Aviso de ${pocket.name}`
          : name || 'Pago de deuda'
      matches.push({
        kind: 'existing',
        id: parts.length === 1 ? first.entryId : JSON.stringify(parts.map((p) => p.entryId)),
        title: parts.length === 1 ? first.title : `${parts.length} pagos registrados`,
        detail: [group[0]?.creditor, dates.join(' – '), account].filter(Boolean).join(' · '),
        payments: parts,
      })
    }
  }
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
  if (outgoing && !recordedTransfer) {
    const hasAlternative = matches.some((m) => m.kind === 'existing' || m.kind === 'transfer')
    const choices: Extract<BankMatch, { kind: 'debt' }>[] = []
    for (const debt of state.debts) {
      if (!debt.active || debt.balance <= 0 || paidDebts.has(debt.id)) continue
      const row = generateDebtSchedule(debt, debt.scheduleStartDateISO ?? state.anchorDateISO, 1)
        .rows[0]
      if (!row || row.payment <= 0) continue
      const suggested = !hasAlternative && partyKey === '' && amount === row.payment
      const due = formatSpanishDate(row.dateISO, 'short')
      choices.push({
        kind: 'debt',
        id: JSON.stringify([
          debt.id,
          row.dateISO,
          row.startingBalance,
          row.interest,
          row.payment,
          debt.name,
          debt.creditor,
          debt.payments?.length ?? 0,
          amount,
          date,
        ]),
        debtId: debt.id,
        creditor: debt.creditor,
        dueDateISO: row.dateISO,
        pocketId: pocket?.id ?? OPERATING_POCKET_ID,
        suggested,
        dueAmount: row.payment,
        maximum: row.startingBalance + row.interest,
        title: `${debt.creditor ?? 'Cuota'} · ${debt.name}`,
        detail:
          amount === row.payment
            ? `${due} · ${formatCOP(amount)}`
            : amount < row.payment
              ? `Quedan ${formatCOP(row.payment - amount)} para el ${due}`
              : `Cuota del ${due} · ${formatCOP(row.payment)}`,
      })
    }
    if (choices.reduce((total, choice) => total + choice.maximum, 0) >= amount) {
      const totals = new Map<string, { due: number; maximum: number }>()
      for (const choice of choices) {
        if (!choice.creditor) continue
        const key = normalizeDebtorKey(choice.creditor)
        const total = totals.get(key) ?? { due: 0, maximum: 0 }
        total.due += choice.dueAmount
        total.maximum += choice.maximum
        totals.set(key, total)
      }
      for (const choice of choices) {
        if (hasAlternative || !choice.creditor) continue
        const key = normalizeDebtorKey(choice.creditor)
        const total = totals.get(key)!
        if (partyKey === '' ? total.due === amount : key === partyKey && total.maximum >= amount) {
          choice.suggested = true
          choice.partyMatch = true
        }
      }
      matches.push(...choices.filter((c) => includeManualDebts || c.suggested))
    }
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
  const choices = bankMatches(state, obs, excluded, request.match.kind === 'debt')
  const match = choices.find(
    (m) =>
      m.kind === request.match.kind &&
      m.id === request.match.id &&
      m.title === request.match.title &&
      m.detail === request.match.detail,
  )
  if (!match || obs.occurredAtISO > today) return stale
  let next = state
  const entryIds: string[] = []
  if (match.kind === 'existing' && match.payments) {
    if (
      request.match.kind !== 'existing' ||
      JSON.stringify(request.match.payments) !== JSON.stringify(match.payments)
    )
      return stale
    entryIds.push(...match.payments.map((p) => p.entryId))
  } else if (match.kind === 'debt') {
    if (
      request.match.kind !== 'debt' ||
      request.match.suggested !== match.suggested ||
      request.match.partyMatch !== match.partyMatch
    )
      return stale
    const { parts, pocketId } = request.match
    if (
      parts !== undefined &&
      (!Array.isArray(parts) ||
        parts.length < 2 ||
        parts.length > state.debts.length ||
        parts[0]?.id !== match.id ||
        allDebtGroupPayments(state, transferId).length)
    )
      return stale
    const allocations = parts ?? [{ id: match.id, amount: obs.amount }]
    let left = obs.amount
    const seen = new Set<string>()
    for (const part of allocations) {
      const debt = choices.find((choice) => choice.kind === 'debt' && choice.id === part?.id)
      if (
        debt?.kind !== 'debt' ||
        seen.has(debt.debtId) ||
        !Number.isSafeInteger(part.amount) ||
        part.amount <= 0 ||
        part.amount > debt.maximum ||
        part.amount > left
      )
        return stale
      seen.add(debt.debtId)
      left -= part.amount
      const result = recordDebtInstallment(
        next,
        debt.debtId,
        today,
        parts ? `${transferId}:${entryIds.length}` : transferId,
        debt.dueDateISO,
        affectsCash,
        part.amount,
        {
          paidDateISO: obs.occurredAtISO,
          pocketId,
          ...(parts ? { groupId: transferId } : {}),
        },
      )
      if (!result.ok) return result
      const entry = result.state.ledger?.at(-1)
      if (!entry || entry.amount !== -part.amount) return stale
      entryIds.push(entry.id)
      next = result.state
    }
    if (left !== 0) return { ok: false, error: 'Reparte el monto completo de la transferencia.' }
  } else if (match.kind === 'scheduled') {
    const event = ruleOccurrenceEventFor(state, match.id)
    if (!event) return stale
    next = setOccurrencePaid(
      state,
      match.id,
      true,
      event,
      affectsCash,
      obs.occurredAtISO,
      today,
      true,
    )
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
  const entryId = entryIds[0] ?? (match.kind === 'existing' ? match.id : next.ledger?.at(-1)?.id)
  if (!entryId) return stale
  return {
    ok: true,
    state: next,
    receipt: {
      kind: match.kind,
      entryId,
      ...(entryIds.length > 1 ? { entryIds } : {}),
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
  const group =
    receipt.kind === 'debt' && receipt.entryIds
      ? currentDebtEntries(state, receipt.entryIds)
      : undefined
  if (
    receipt.kind === 'debt' &&
    receipt.entryIds &&
    (!group || receipt.entryId !== receipt.entryIds[0])
  )
    return stale
  const entry = group?.[0] ?? state.ledger?.find((e) => e.id === receipt.entryId)
  if (entry && !group && debtGroupForEntry(state, entry)) return stale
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
  if (receipt.reconciledAt !== state.lastReconciledAt && entry.cashAffected)
    return {
      ok: false,
      error: 'El saldo ya fue conciliado. Revisa tus bolsillos antes de corregirlo.',
    }
  if (
    receipt.kind === 'debt' &&
    entry.kind === 'debt_payment' &&
    entry.sourceId &&
    entry.sourceRecordId
  )
    return undoDebtPayment(
      state,
      entry.sourceId,
      today,
      entry.sourceRecordId,
      group?.map((e) => e.id),
    )
  const transfer =
    receipt.kind === 'transfer' && entry.kind === 'pocket_transfer' && !entry.reversesId
  if (!transfer && !(receipt.kind === 'refund' && entry.kind === 'expense_refund')) return stale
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
