import { daysInMonth, formatCOP, formatSpanishDate } from '../format'
import { normalizeSemimonthlyDays } from '../frequency'
import type { MovementRule } from '../types'
import type { ChatSlot, MovementDraft } from './types'

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

const FREQUENCY_LABELS: Record<MovementDraft['frequency'], string> = {
  once: '',
  weekly: 'semanal',
  // Semimonthly means twice a month (15 and 30), not every 14 days.
  semimonthly: 'quincenal',
  biweekly: 'cada 14 días',
  monthly: 'mensual',
  semiannual: 'semestral',
  annual: 'anual',
  monthly_buffer: 'colchón mensual',
}

export type RuleDraft = Omit<MovementRule, 'id' | 'active'>

function isValidISODate(value: string | undefined): value is string {
  if (!value) return false
  const match = ISO_DATE_RE.exec(value)
  if (!match) return false
  const year = Number.parseInt(match[1]!, 10)
  const month = Number.parseInt(match[2]!, 10)
  const day = Number.parseInt(match[3]!, 10)
  if (month < 1 || month > 12) return false
  return day >= 1 && day <= daysInMonth(year, month)
}

function startDay(startDateISO: string): number {
  return Number.parseInt(startDateISO.slice(8, 10), 10)
}

/**
 * Returns the slots that block execution, in a stable order so the UI can ask
 * for the first missing value without reordering between renders.
 */
export function validateDraft(draft: MovementDraft): ChatSlot[] {
  const missing: ChatSlot[] = []
  if (!Number.isFinite(draft.amount) || (draft.amount ?? 0) <= 0) {
    missing.push('amount')
  }
  if (!isValidISODate(draft.startDateISO)) {
    missing.push('startDate')
  }
  if (
    draft.frequency === 'monthly' ||
    draft.frequency === 'semiannual' ||
    draft.frequency === 'annual' ||
    draft.frequency === 'monthly_buffer'
  ) {
    const day = draft.dayOfMonth
    if (!Number.isInteger(day) || day! < 1 || day! > 31) {
      missing.push('frequency')
    }
  }
  return missing
}

/**
 * Converts a validated draft into the shape accepted by `upsertRule`.
 * Mirrors MovimientoFormSheet: monthly-style rules keep a day of month,
 * semiannual rules repeat six months after the starting month, and semimonthly
 * rules carry two payment days instead of a single day of month.
 */
export function toRuleInput(draft: MovementDraft, todayISO: string): RuleDraft {
  const startDateISO = isValidISODate(draft.startDateISO) ? draft.startDateISO : todayISO
  const usesDayOfMonth =
    draft.frequency === 'monthly' ||
    draft.frequency === 'semiannual' ||
    draft.frequency === 'annual' ||
    draft.frequency === 'monthly_buffer'
  const dayOfMonth = usesDayOfMonth
    ? Math.min(Math.max(Math.trunc(draft.dayOfMonth ?? startDay(startDateISO)), 1), 31)
    : undefined

  const month = Number.parseInt(startDateISO.slice(5, 7), 10)
  const semiannualMonths =
    draft.frequency === 'semiannual'
      ? ([month, ((month + 5) % 12) + 1] as [number, number])
      : undefined
  const semimonthlyDays =
    draft.frequency === 'semimonthly' ? normalizeSemimonthlyDays(draft.semimonthlyDays) : undefined

  return {
    title: draft.title?.trim() || (draft.kind === 'expense' ? 'Gasto' : 'Ingreso'),
    kind: draft.kind,
    amount: Math.max(0, Math.round(draft.amount ?? 0)),
    frequency: draft.frequency,
    startDateISO,
    ...(dayOfMonth !== undefined ? { dayOfMonth } : {}),
    ...(semiannualMonths !== undefined ? { semiannualMonths } : {}),
    ...(semimonthlyDays !== undefined ? { semimonthlyDays } : {}),
    pocketId: draft.pocketId,
    category: draft.category?.trim() ?? '',
  }
}

/** One-line label for suggestion cards: "Gasto $45.000 · Almuerzo · hoy · mensual". */
export function buildDraftLabel(draft: MovementDraft, todayISO: string): string {
  const fallbackTitle = draft.kind === 'expense' ? 'Gasto' : 'Ingreso'
  const title = draft.title?.trim() || draft.category?.trim()
  const parts: string[] = [
    `${fallbackTitle} ${draft.amount !== undefined ? formatCOP(draft.amount) : 'sin monto'}`,
    ...(title ? [title] : []),
    draft.startDateISO
      ? draft.startDateISO === todayISO
        ? 'hoy'
        : formatSpanishDate(
            draft.startDateISO,
            draft.startDateISO.slice(0, 4) === todayISO.slice(0, 4) ? 'short' : 'medium',
          )
      : 'sin fecha',
  ]
  const frequency = FREQUENCY_LABELS[draft.frequency]
  if (frequency) parts.push(frequency)
  return parts.join(' · ')
}
