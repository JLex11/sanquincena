import { expenseCategory, UNCATEGORIZED } from './expenseCategory'
import { economicEntriesOverlappingRange, ledgerPrimaryPocketId, reversedLedgerIds } from './ledger'
import { addDaysISO, isValidISODate } from './recurrence/cadence'
import type { FinancialState } from './types'

export interface CaptureHint {
  title: string
  category?: string
  pocketId?: string
}
export interface CaptureHistory {
  match: (title: string) => CaptureHint | undefined
  suggestions: (prefix: string) => CaptureHint[]
}

const cache = new WeakMap<FinancialState, { todayISO: string; history: CaptureHistory }>()
const generic =
  /^(?:compra(?: con tarjeta)?|pago|comprobante|gasto(?: ocasional)?|otro(?: gasto| movimiento)?|movimiento|sin (?:nombre|comercio)|tarjeta de credito|pago tarjeta de credito)$/
const banking =
  /^(?:transferencia|retiro|devolucion|reembolso|consignacion|abono)\b|\b(?:ref|referencia|autorizacion|cuenta|tarjeta|nit|factura|trx|transaccion)\s*\d/

function normalize(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u0302\u0308]/g, '')
    .normalize('NFC')
    .replace(/[^a-z0-9ñ+]+/g, ' ')
    .trim()
}

function identity(title: string) {
  if (title.length > 80 || /[•●]|\*+\s*\d|\d{4,}|@|:\/\//.test(title)) return
  const key = normalize(title).replace(/\s+(?:sas|s a s|s a|ltda)$/, '')
  if (key.length < 2 || !/[a-zñ]/.test(key) || generic.test(key) || banking.test(key)) return
  return key
}

// A burst of purchases on one date is one observation. Conflicting values on
// that date invalidate only their field, regardless of ledger insertion order.
function preference(days: CaptureHint[], field: 'category' | 'pocketId') {
  const latest = days[0]?.[field]
  if (!latest || days[1]?.[field] !== latest) return
  const recent = days.slice(0, 5)
  return recent.filter((day) => day[field] === latest).length > recent.length / 2
    ? latest
    : undefined
}

function buildHistory(state: FinancialState, todayISO: string): CaptureHistory {
  const start = addDaysISO(todayISO, -89)
  const groups = new Map<string, Map<string, CaptureHint>>()
  const rules = new Map(state.rules.map((rule) => [rule.id, rule]))
  const pockets = new Set(state.pockets.filter((p) => !p.archived).map((p) => p.id))
  const reversed = reversedLedgerIds(state)
  for (const entry of start ? economicEntriesOverlappingRange(state, start, todayISO) : []) {
    if (
      entry.kind !== 'rule_payment' ||
      !entry.cashAffected ||
      entry.amount >= 0 ||
      !Number.isSafeInteger(entry.amount) ||
      entry.vehicleId ||
      entry.reversesId ||
      entry.estimatedDate ||
      reversed.has(entry.id) ||
      !isValidISODate(entry.effectiveDateISO)
    )
      continue
    const rule = rules.get(entry.sourceId ?? entry.occurrenceKey?.slice(0, -11) ?? '')
    if (rule?.frequency !== 'once' || rule.kind !== 'expense' || rule.vehicleId) continue
    const title = entry.title.trim().replace(/\s+/g, ' ')
    const key = identity(title)
    if (!key) continue
    const category = expenseCategory(entry.category)
    const pocketId = ledgerPrimaryPocketId(entry)
    const byDate = groups.get(key) ?? new Map<string, CaptureHint>()
    groups.set(key, byDate)
    const day = byDate.get(entry.effectiveDateISO)
    if (day) {
      if (day.category !== category) delete day.category
      if (day.pocketId !== pocketId) delete day.pocketId
    } else byDate.set(entry.effectiveDateISO, { title, category, pocketId })
  }
  const ranked = Array.from(groups, ([key, byDate]) => {
    const dates = Array.from(byDate.keys()).sort().reverse()
    return { key, days: dates.map((date) => byDate.get(date)!), last: dates[0]! }
  })
    .filter((group) => group.days.length >= 2)
    .sort(
      (a, b) =>
        b.days.length - a.days.length || b.last.localeCompare(a.last) || a.key.localeCompare(b.key),
    )
  const hints = new Map<string, CaptureHint>()
  for (const { key, days } of ranked) {
    const category = preference(days, 'category')
    const pocketId = preference(days, 'pocketId')
    const hint: CaptureHint = { title: days[0]!.title }
    if (category && category !== UNCATEGORIZED) hint.category = category
    if (pocketId && pockets.has(pocketId)) hint.pocketId = pocketId
    hints.set(key, hint)
  }
  return {
    match: (title) => hints.get(identity(title) ?? ''),
    suggestions: (prefix) => {
      const query = normalize(prefix)
      if (!query && prefix.trim()) return []
      const result: CaptureHint[] = []
      for (const [key, hint] of hints) {
        if (query && !key.startsWith(query)) continue
        result.push(hint)
        if (result.length === 3) break
      }
      return result
    },
  }
}

export function captureHistory(state: FinancialState, todayISO: string): CaptureHistory {
  const cached = cache.get(state)
  if (cached?.todayISO === todayISO) return cached.history
  const history = buildHistory(state, todayISO)
  cache.set(state, { todayISO, history })
  return history
}
