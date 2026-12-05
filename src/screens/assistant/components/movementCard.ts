import type { ChatCandidate, MovementDraft } from '../../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../../domain/format'

export type MovementCardAmountTone = 'neutral' | 'positive' | 'muted'

export interface MovementCardMetaPart {
  text: string
  muted: boolean
}

/**
 * Content of the movement card: the live preview and the receipt render the
 * same fields, so committing only changes the overline, the state glyph and the
 * actions while the card keeps its shape.
 */
export interface MovementCardModel {
  amountLabel: string
  amountTone: MovementCardAmountTone
  title: string
  titleMuted: boolean
  metaParts: MovementCardMetaPart[]
  /** The kind was inferred from the text instead of stated. */
  kindAssumed: boolean
}

function frequencyLabel(frequency: MovementDraft['frequency']): string | undefined {
  switch (frequency) {
    case 'weekly':
      return 'semanal'
    case 'biweekly':
      return 'quincenal'
    case 'monthly':
      return 'mensual'
    case 'semiannual':
      return 'semestral'
    case 'monthly_buffer':
      return 'colchón'
    case 'once':
      return undefined
  }
}

function metaParts(
  draft: MovementDraft,
  isPaid: boolean,
  dateLabel: string,
  dateKnown: boolean,
): MovementCardMetaPart[] {
  if (isPaid) {
    return [
      { text: 'Pago programado', muted: false },
      { text: dateLabel, muted: !dateKnown },
    ]
  }

  const parts: MovementCardMetaPart[] = [
    draft.category
      ? { text: draft.category, muted: false }
      : { text: 'Sin categoría', muted: true },
    { text: dateLabel, muted: !dateKnown },
  ]

  if (draft.frequency === 'once') {
    if (draft.provenance.frequency === 'default') {
      parts.push({ text: 'única', muted: true })
    }
  } else {
    const label = frequencyLabel(draft.frequency)
    if (label) {
      parts.push({ text: label, muted: draft.provenance.frequency !== 'explicit' })
    }
  }

  return parts
}

export function movementCardModel(candidate: ChatCandidate, todayISO: string): MovementCardModel {
  const isPaid = candidate.intent === 'mark_paid'
  const draft = candidate.draft
  const amount = draft.amount
  const title = isPaid ? candidate.ruleTitle : draft.title?.trim() || 'Sin nombre'
  const dateISO = isPaid ? candidate.occurrenceDateISO : draft.startDateISO
  const dateKnown = dateISO !== undefined && (isPaid || draft.provenance.startDate !== 'default')
  const dateLabel = dateISO
    ? dateISO === todayISO
      ? 'hoy'
      : formatSpanishDate(
          dateISO,
          dateISO.slice(0, 4) === todayISO.slice(0, 4) ? 'short' : 'medium',
        )
    : 'Sin fecha'

  return {
    amountLabel: amount === undefined ? '—' : formatCOP(amount),
    amountTone:
      amount === undefined ? 'muted' : !isPaid && draft.kind === 'income' ? 'positive' : 'neutral',
    title,
    titleMuted: isPaid ? candidate.ruleTitle.trim().length === 0 : !draft.title?.trim(),
    metaParts: metaParts(draft, isPaid, dateLabel, dateKnown),
    kindAssumed: !isPaid && draft.provenance.kind === 'default',
  }
}
