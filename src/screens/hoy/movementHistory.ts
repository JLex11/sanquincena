import { buildQueryLedger } from '../../domain/chat/query/ledger'
import { expenseCategory } from '../../domain/expenseCategory'
import { reversedLedgerIds } from '../../domain/ledger'
import { pocketName } from '../../domain/pockets'
import type { FinancialState, TimelineEvent } from '../../domain/types'

function searchable(text: string) {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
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
      case 'card_purchase':
      case 'receivable_disbursement':
      case 'receivable_collection':
        return true
    }
  }
  return false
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
  const reversed = reversedLedgerIds(state)
  const months = new Set([todayISO.slice(0, 7)])
  // Reuse the assistant's economic amounts so paying a card does not count the purchase twice.
  const { entries } = buildQueryLedger(state, '0001-01-01', todayISO, 'paid', todayISO)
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
    const category = item.signedAmount < 0 ? expenseCategory(item.category) : item.category
    const title = item.title.trim() || (item.signedAmount < 0 ? 'Gasto' : 'Ingreso')
    months.add(item.dateISO.slice(0, 7))
    return [
      {
        id,
        date: item.dateISO,
        title,
        category,
        account,
        amount: item.signedAmount,
        occurrenceKey: key ? (links.get(key) ?? historicalKey) : undefined,
        search: searchable(
          [title, category, account, category === 'Alimentación' ? 'comida' : ''].join(' '),
        ),
      },
    ]
  })
  rows.sort((a, b) => b.date.localeCompare(a.date))
  return { months: [...months].sort().reverse(), rows }
}

export function filterHistory(
  history: ReturnType<typeof movementHistory>,
  month: string,
  query: string,
) {
  const term = searchable(query)
  let expenses = 0
  let income = 0
  const rows = history.rows.filter((row) => {
    if ((month !== 'all' && !row.date.startsWith(month)) || !row.search.includes(term)) return false
    if (row.amount < 0) expenses -= row.amount
    else income += row.amount
    return true
  })
  return { rows, expenses, income }
}
