import type { IconName } from '../../assets/icons'
import { formatSpanishDate } from '../../domain/format'

const SAFE_DATE_CACHE = new Map<string, string>()

function safeFormatDate(dateISO: string, style: 'short' | 'medium'): string {
  const key = `${style}:${dateISO}`
  const cached = SAFE_DATE_CACHE.get(key)
  if (cached !== undefined) return cached
  let formatted = dateISO
  try {
    formatted = formatSpanishDate(dateISO, style)
  } catch {
    formatted = dateISO
  }
  SAFE_DATE_CACHE.set(key, formatted)
  return formatted
}

/** Short lowercase Spanish date ("28 nov"), matching the Por cobrar design copy. */
export function receivableShortDate(dateISO: string): string {
  return safeFormatDate(dateISO, 'short').toLowerCase()
}

/** Medium lowercase Spanish date ("28 nov 2026"). */
export function receivableMediumDate(dateISO: string): string {
  return safeFormatDate(dateISO, 'medium').toLowerCase()
}

/** Tile icon for an account concept: banknote by default, house for rent, moto for vehicle dues. */
export function receivableTileIcon(title: string): IconName {
  const label = title.toLowerCase()
  if (/\b(moto|motocicleta|soat|veh[ií]culo)\b/.test(label)) return 'moto'
  if (/\b(arriendo|alquiler|vivienda|casa|hogar|hipoteca)\b/.test(label)) return 'house'
  return 'receivable'
}

/** Percentage label with one decimal max and Spanish comma ("37,5 %", "100 %"). */
export function receivablePercentLabel(collected: number, total: number): string {
  const safeTotal = Math.max(0, Math.round(total))
  const pct =
    safeTotal > 0 ? Math.max(0, Math.min(100, (Math.max(0, collected) / safeTotal) * 100)) : 0
  const rounded = Math.round(pct * 10) / 10
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',')
  return `${text} %`
}
