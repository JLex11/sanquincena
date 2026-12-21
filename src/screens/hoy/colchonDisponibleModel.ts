import type { ThemePalette } from '../../theme/tokens'
import type { SpendingRow, SpendingRowId } from './spendingSummary'

export type ColchonDisponibleId = Extract<
  SpendingRowId,
  'metas' | 'colchon' | 'pagos' | 'disponible'
>

export interface ColchonDisponibleSegment {
  id: ColchonDisponibleId
  /** Index of the breakdown row this segment stands for. */
  rowIndex: number
  /** Positive COP taken from that row. */
  balance: number
  /** Row label, reused verbatim as the accessible segment name. */
  label: string
}

/**
 * Mirrors the Hoy breakdown rows as one share-bar segment per listed deduction
 * plus the free remainder of the balance. Returns null when the rows list no
 * deductions or when the remainder is negative ('faltante'): the bar only
 * splits a balance that fits, never a deficit.
 */
export function colchonDisponibleSegments(
  rows: readonly SpendingRow[],
): ColchonDisponibleSegment[] | null {
  if (rows.some((row) => row.id === 'faltante')) return null
  const segments: ColchonDisponibleSegment[] = []
  rows.forEach((row, rowIndex) => {
    if (!isSegmentId(row.id)) return
    const balance = row.id === 'disponible' ? row.amount : -row.amount
    if (balance <= 0) return
    segments.push({ id: row.id, rowIndex, balance, label: row.label })
  })
  return segments.length > 0 ? segments : null
}

function isSegmentId(id: SpendingRowId): id is ColchonDisponibleId {
  return id === 'metas' || id === 'colchon' || id === 'pagos' || id === 'disponible'
}

/**
 * Stable color per concept: amber is the colchón already drawn in Plan's floor
 * line, green the free money, the neutral gray of Hoy's expense legend the
 * pending payments and tertiary what is set aside for goals.
 */
export function colchonDisponibleColor(colors: ThemePalette, id: ColchonDisponibleId) {
  switch (id) {
    case 'metas':
      return colors.tertiary
    case 'colchon':
      return colors.warning
    case 'pagos':
      return colors.onSurfaceVariant
    case 'disponible':
      return colors.primary
  }
}
