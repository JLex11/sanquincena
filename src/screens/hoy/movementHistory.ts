import { buildQueryLedger } from '../../domain/chat/query/ledger'
import { debtGroupForEntry } from '../../domain/debtGroup'
import { expenseCategory } from '../../domain/expenseCategory'
import { formatSpanishDate } from '../../domain/format'
import { reversedLedgerIds } from '../../domain/ledger'
import { pocketName } from '../../domain/pockets'
import { activeReceivableCollections } from '../../domain/receivable'
import type { FinancialState, TimelineEvent } from '../../domain/types'
import { receivableActivity } from './todayActivity'

function searchable(text: string) {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function searchTerms(query: string) {
  return searchable(query)
    .replace(/([+−-]?)\$\s*(?=\d)/g, '$1')
    .split(/\s+/)
    .filter(Boolean)
    .map((term) => {
      if (!/^[+−-]?\d+(?:[.,]\d{3})*$/.test(term))
        return (row: HistoryRow) => row.search.includes(term)
      const signed = /^[+−-]/.test(term)
      const amount = Number(term.replace(/[.,]/g, '').replace('−', '-'))
      return (row: HistoryRow) => {
        const displayed = row.refund ?? row.amount
        return (
          (signed ? displayed : Math.abs(displayed)) === amount ||
          (!signed && row.search.split(' ').includes(term))
        )
      }
    })
}

/** Keep the home screen cheap even when there are years of movements. */
export function hasMovementHistory(state: FinancialState, todayISO: string) {
  const ledger = state.ledger ?? []
  const reversed = reversedLedgerIds(state)
  for (let i = ledger.length - 1; i >= 0; i--) {
    const entry = ledger[i]!
    if (entry.effectiveDateISO > todayISO || reversed.has(entry.id) || !entry.amount) continue
    switch (entry.kind) {
      case 'debt_payment':
        if ((entry.coveredPurchasePrincipal ?? 0) >= Math.abs(entry.amount)) continue
        return true
      case 'rule_payment':
      case 'expense_refund':
      case 'card_purchase':
      case 'receivable_disbursement':
      case 'receivable_collection':
        return true
    }
  }
  return false
}

type CollectionPart = { id: string; title: string; amount: number; receivableId?: string }

function collectionParts(state: FinancialState) {
  const parts = new Map<string, CollectionPart[]>()
  for (const account of state.receivables) {
    for (const record of activeReceivableCollections(account)) {
      if (!record.id.startsWith('split:')) continue
      const group = parts.get(record.id) ?? []
      group.push({
        id: `account:${account.id}`,
        receivableId: account.id,
        title: account.title,
        amount: record.amount,
      })
      parts.set(record.id, group)
    }
  }
  return parts
}

function collectionBreakdown(
  parts: CollectionPart[] | undefined,
  amount: number,
  extra: number,
): CollectionPart[] | undefined {
  if (!parts?.length) return
  if (parts.reduce((sum, part) => sum + part.amount, 0) + extra !== amount) return
  return extra ? [...parts, { id: 'extra', title: 'Ingreso extra', amount: extra }] : parts
}

/** Only use the timeline for links. The paid ledger owns dates, titles and amounts. */
export function movementHistory(
  state: FinancialState,
  todayISO: string,
  events: readonly TimelineEvent[],
) {
  const links = new Map<string, string>()
  for (const event of events) {
    if (event.source === 'rule') links.set(event.key, event.key)
    if (event.source === 'card_purchase' && event.cardPlanId && event.debtId)
      links.set(`card:${event.debtId}:${event.cardPlanId}`, event.key)
  }
  const byId = new Map((state.ledger ?? []).map((entry) => [entry.id, entry]))
  const recurring = new Set(
    state.rules.filter((rule) => rule.frequency !== 'once').map((rule) => rule.id),
  )
  const parts = collectionParts(state)
  const accounts = new Map(state.receivables.map((row) => [row.id, row]))
  const reversed = reversedLedgerIds(state)
  const months = new Set([todayISO.slice(0, 7)])
  // Reuse the assistant's economic amounts so paying a card does not count the purchase twice.
  const { entries } = buildQueryLedger(
    state,
    '0001-01-01',
    todayISO,
    'paid',
    todayISO,
    undefined,
    'activity',
  )
  const rows = entries.reverse().flatMap((item) => {
    const id = item.ledgerEntryId
    if (!id || item.isReversal || reversed.has(id) || !item.signedAmount) return []
    const origin = byId.get(id)
    if (!origin) return []
    const cardId = origin.cardDebtId
    const key =
      origin.kind === 'card_purchase'
        ? `card:${cardId}:${origin.sourceRecordId}`
        : origin.occurrenceKey
    const historicalKey =
      origin.kind === 'rule_payment' &&
      key &&
      state.paidOccurrenceKeys[key] &&
      state.paidOccurrenceSnapshots?.[key]
        ? key
        : undefined
    const account = cardId
      ? (state.debts.find((d) => d.id === cardId)?.name ?? 'Tarjeta')
      : item.pocketId
        ? pocketName(state, item.pocketId)
        : ''
    const receivable = receivableActivity(state, origin, accounts)
    const category =
      receivable?.concept ??
      (item.signedAmount < 0 ? expenseCategory(item.category) : item.category)
    const title =
      receivable?.title || item.title.trim() || (item.signedAmount < 0 ? 'Gasto' : 'Ingreso')
    const breakdown =
      origin.kind === 'receivable_collection' && origin.sourceRecordId
        ? collectionBreakdown(
            parts.get(origin.sourceRecordId),
            item.signedAmount,
            receivable?.economicAmount ?? 0,
          )
        : undefined
    months.add(item.dateISO.slice(0, 7))
    return [
      {
        id,
        recurring: !!origin.sourceId && recurring.has(origin.sourceId),
        debtGroupId: origin.kind === 'debt_payment' ? debtGroupForEntry(state, origin) : undefined,
        date: item.dateISO,
        title,
        category,
        account,
        breakdown,
        amount: item.signedAmount,
        economicAmount: receivable?.economicAmount ?? item.signedAmount,
        receivableId: receivable?.receivableId,
        refund: undefined as number | undefined,
        occurrenceKey: key ? (links.get(key) ?? historicalKey) : undefined,
        search: searchable(
          [
            title,
            category,
            account,
            item.dateISO,
            formatSpanishDate(item.dateISO, 'monthYear'),
            category === 'Alimentación' ? 'comida' : '',
            breakdown?.map((part) => part.title).join(' '),
          ].join(' '),
        ),
      },
    ]
  })
  // The query already reduced the purchase. Keep the actual return visible without counting it as income.
  for (const entry of byId.values()) {
    if (
      entry.kind !== 'expense_refund' ||
      entry.effectiveDateISO > todayISO ||
      reversed.has(entry.id)
    )
      continue
    const original = byId.get(entry.sourceRecordId ?? '')
    const account = original?.occurrenceKey
      ? state.paidOccurrenceSnapshots?.[original.occurrenceKey]?.pocketId
      : undefined
    const name = account ? pocketName(state, account) : ''
    months.add(entry.effectiveDateISO.slice(0, 7))
    rows.push({
      id: entry.id,
      recurring: false,
      debtGroupId: undefined,
      date: entry.effectiveDateISO,
      title: entry.title,
      category: entry.category,
      account: name,
      breakdown: undefined,
      amount: 0,
      economicAmount: 0,
      receivableId: undefined,
      refund: entry.amount,
      occurrenceKey: undefined,
      search: searchable(
        [
          entry.title,
          entry.category,
          name,
          entry.effectiveDateISO,
          formatSpanishDate(entry.effectiveDateISO, 'monthYear'),
        ].join(' '),
      ),
    })
  }
  rows.sort((a, b) => b.date.localeCompare(a.date))
  return { months: [...months].sort().reverse(), rows }
}

export type HistoryRow = ReturnType<typeof movementHistory>['rows'][number]
export interface HistoryRange {
  startISO: string
  endISO: string
}

export function filterHistory(
  history: ReturnType<typeof movementHistory>,
  month: string | HistoryRange,
  query: string,
) {
  const terms = searchTerms(query)
  let outside = 0
  let expenses = 0
  let income = 0
  const rows = history.rows.filter((row) => {
    const inPeriod =
      typeof month === 'string'
        ? month === 'all' || row.date.startsWith(month)
        : row.date >= month.startISO && row.date <= month.endISO
    if (!inPeriod && !terms.length) return false
    if (!terms.every((matches) => matches(row))) return false
    if (!inPeriod) {
      outside++
      return false
    }
    if (row.economicAmount < 0) expenses -= row.economicAmount
    else income += row.economicAmount
    return true
  })
  return { rows, expenses, income, outside }
}

export function duplicateGroups(rows: readonly HistoryRow[], groups: readonly string[][]) {
  if (!groups.length) return []
  const byId = new Map(rows.map((row) => [row.id, row]))
  return groups
    .map((group) =>
      group.flatMap((id) => {
        const row = byId.get(id)
        return row?.occurrenceKey ? [row] : []
      }),
    )
    .filter((group) => group.length > 1)
}
