import type { MovementCardMetaPart, MovementCardModel } from '../../../domain/chat/session'
import type { ChatCandidate, MovementDraft } from '../../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../../domain/format'
import { frequencyShortLabel } from '../../../domain/frequency'
import type { Pocket } from '../../../domain/types'

export type {
  MovementCardAmountTone,
  MovementCardMetaPart,
  MovementCardModel,
} from '../../../domain/chat/session'

/** Minimal pocket shape needed to label a movement card. */
export type PocketLike = Pick<Pocket, 'id' | 'name'>

/** Active pockets, or a state-like object carrying them. */
export type MovementCardPocketsInput =
  | readonly PocketLike[]
  | { pockets: readonly PocketLike[] }

/**
 * Movement card content plus the pocket it moves money in. The pocket fields
 * are optional so models built without the active pockets (older stored
 * turns) keep rendering exactly as before.
 */
export interface AssistantMovementCardModel extends MovementCardModel {
  /** «Bolsillo Operativa» when the active pocket is known. */
  pocketLabel?: string
  /** The pocket was not stated in the text and a default was assumed. */
  pocketAssumed?: boolean
}

function pocketList(pockets: MovementCardPocketsInput | undefined): readonly PocketLike[] | undefined {
  if (pockets === undefined) return undefined
  return 'pockets' in pockets ? pockets.pockets : pockets
}

function frequencyLabel(frequency: MovementDraft['frequency']): string | undefined {
  // The card omits the meta part entirely when the movement does not repeat.
  return frequency === 'once' ? undefined : frequencyShortLabel(frequency)
}

function metaParts(
  draft: MovementDraft,
  isPaid: boolean,
  dateLabel: string,
  dateKnown: boolean,
  pocketLabel?: string,
  pocketAssumed = false,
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

  // The pocket rides in metaParts so it survives stored turns; an assumed
  // pocket says so explicitly instead of looking stated.
  if (pocketLabel) {
    parts.push({ text: pocketLabel, muted: pocketAssumed })
    if (pocketAssumed) parts.push({ text: 'asumido', muted: true })
  }

  return parts
}

export function movementCardModel(
  candidate: ChatCandidate,
  todayISO: string,
  pockets?: MovementCardPocketsInput,
): AssistantMovementCardModel {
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

  // A mark-paid candidate carries no pocket of the rule, so only a fresh
  // movement draft can label its pocket honestly.
  const knownPocket = isPaid ? undefined : pocketList(pockets)?.find((pocket) => pocket.id === draft.pocketId)
  const pocketLabel = knownPocket ? `Bolsillo ${knownPocket.name}` : undefined
  const pocketAssumed = pocketLabel !== undefined && draft.provenance.pocket === 'default'

  return {
    amountLabel: amount === undefined ? '—' : formatCOP(amount),
    amountTone:
      amount === undefined ? 'muted' : !isPaid && draft.kind === 'income' ? 'positive' : 'neutral',
    title,
    titleMuted: isPaid ? candidate.ruleTitle.trim().length === 0 : !draft.title?.trim(),
    metaParts: metaParts(draft, isPaid, dateLabel, dateKnown, pocketLabel, pocketAssumed),
    kindAssumed: !isPaid && draft.provenance.kind === 'default',
    ...(pocketLabel !== undefined ? { pocketLabel, pocketAssumed } : {}),
  }
}
