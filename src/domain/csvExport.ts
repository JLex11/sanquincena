import type { FinancialState, LedgerEntry, LedgerEntryKind } from './types'

export interface CsvExportFilter {
  fromISO?: string
  toISO?: string
  pocketId?: string
  categoryId?: string
  year?: number
}

export interface CsvExportResult {
  csv: string
  rowCount: number
  suggestedFileName: string
}

const UTF8_BOM = '\uFEFF'
const HEADERS = [
  'Fecha',
  'Fecha registro',
  'Tipo',
  'Título',
  'Categoría',
  'Monto',
  'Bolsillo',
  'Afecta saldo',
  'ID',
  'Reversa de',
  'Estimada',
] as const

const KIND_LABELS: Record<LedgerEntryKind, string> = {
  opening_balance: 'Saldo inicial',
  rule_payment: 'Movimiento',
  rule_payment_reversal: 'Reverso de movimiento',
  expense_refund: 'Reembolso',
  expense_refund_reversal: 'Reverso de reembolso',
  card_purchase: 'Compra con tarjeta',
  card_purchase_reversal: 'Reverso de compra con tarjeta',
  debt_payment: 'Pago de deuda',
  debt_payment_reversal: 'Reverso de pago de deuda',
  receivable_disbursement: 'Préstamo otorgado',
  receivable_disbursement_reversal: 'Reverso de préstamo',
  receivable_collection: 'Cobro recibido',
  receivable_collection_reversal: 'Reverso de cobro',
  pocket_transfer: 'Transferencia',
  yield_accrual: 'Rendimiento',
  balance_adjustment: 'Ajuste de saldo',
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value)
  // Neutralize spreadsheet formula prefixes on text cells only, preserving numeric signs (e.g. -45000).
  const text = typeof value === 'string' && /^[=+\-@]/.test(raw) ? `'${raw}` : raw
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`
  }
  return text
}

function formatPocketNames(entry: LedgerEntry, pocketNames: ReadonlyMap<string, string>): string {
  const ids = Object.entries(entry.pocketDeltas ?? {})
    .filter(([, delta]) => delta !== 0)
    .map(([id]) => pocketNames.get(id) ?? id)
  return ids.join(' / ')
}

function matchesFilter(entry: LedgerEntry, filter: CsvExportFilter | undefined): boolean {
  if (!filter) return true
  if (filter.year !== undefined) {
    if (!entry.effectiveDateISO.startsWith(`${filter.year}-`)) return false
  }
  if (filter.fromISO !== undefined && entry.effectiveDateISO < filter.fromISO) return false
  if (filter.toISO !== undefined && entry.effectiveDateISO > filter.toISO) return false
  if (filter.pocketId !== undefined && filter.pocketId !== '') {
    const delta = entry.pocketDeltas?.[filter.pocketId]
    if (delta === undefined || delta === 0) return false
  }
  if (filter.categoryId !== undefined && filter.categoryId.trim() !== '') {
    if (entry.category.trim().toLowerCase() !== filter.categoryId.trim().toLowerCase()) return false
  }
  return true
}

function buildFileName(todayISO: string, filter: CsvExportFilter | undefined): string {
  if (filter?.year !== undefined && Number.isInteger(filter.year)) {
    return `sanquincena-movimientos-${filter.year}.csv`
  }
  if (filter?.fromISO && filter?.toISO) {
    return `sanquincena-movimientos-${filter.fromISO}-${filter.toISO}.csv`
  }
  if (filter?.fromISO) return `sanquincena-movimientos-desde-${filter.fromISO}.csv`
  if (filter?.toISO) return `sanquincena-movimientos-hasta-${filter.toISO}.csv`
  const year = /^\d{4}/.test(todayISO) ? todayISO.slice(0, 4) : 'export'
  return `sanquincena-movimientos-${year}.csv`
}

export function exportMovementsCsv(
  state: FinancialState,
  todayISO: string,
  filter?: CsvExportFilter,
): CsvExportResult {
  const pocketNames = new Map<string, string>()
  for (const pocket of state.pockets) {
    pocketNames.set(pocket.id, pocket.name)
  }

  const entries = (state.ledger ?? [])
    .filter((entry) => matchesFilter(entry, filter))
    .slice()
    .sort((a, b) => {
      const byEffective = a.effectiveDateISO.localeCompare(b.effectiveDateISO)
      if (byEffective !== 0) return byEffective
      const byRecorded = a.recordedDateISO.localeCompare(b.recordedDateISO)
      if (byRecorded !== 0) return byRecorded
      return a.id.localeCompare(b.id)
    })

  const lines: string[] = [HEADERS.map(escapeCsvCell).join(',')]
  for (const entry of entries) {
    const row = [
      entry.effectiveDateISO,
      entry.recordedDateISO,
      KIND_LABELS[entry.kind] ?? entry.kind,
      entry.title,
      entry.category,
      entry.amount,
      formatPocketNames(entry, pocketNames),
      entry.cashAffected ? 'Sí' : 'No',
      entry.id,
      entry.reversesId ?? '',
      entry.estimatedDate ? 'Sí' : 'No',
    ]
    lines.push(row.map(escapeCsvCell).join(','))
  }

  return {
    csv: `${UTF8_BOM}${lines.join('\r\n')}`,
    rowCount: entries.length,
    suggestedFileName: buildFileName(todayISO, filter),
  }
}
