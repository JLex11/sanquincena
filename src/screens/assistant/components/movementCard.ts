import type { ChatReceipt } from '../../../domain/chat/receipt'
import type { MovementCardMetaPart, MovementCardModel } from '../../../domain/chat/session'
import type { ChatCandidate, MovementDraft, SlotSource } from '../../../domain/chat/types'
import { expenseCategory } from '../../../domain/expenseCategory'
import { formatCOP, formatSpanishDate } from '../../../domain/format'
import { frequencyShortLabel } from '../../../domain/frequency'
import type { FinancialState, Pocket } from '../../../domain/types'

export type {
  MovementCardAmountTone,
  MovementCardMetaPart,
  MovementCardModel,
} from '../../../domain/chat/session'

/** Minimal pocket shape needed to label a movement card. */
export type PocketLike = Pick<Pocket, 'id' | 'name'>

/** Active pockets, or a state-like object carrying them. */
export type MovementCardPocketsInput = readonly PocketLike[] | { pockets: readonly PocketLike[] }

function pocketList(
  pockets: MovementCardPocketsInput | undefined,
): readonly PocketLike[] | undefined {
  if (pockets === undefined) return undefined
  return 'pockets' in pockets ? pockets.pockets : pockets
}

function metaPart(text: string, source?: SlotSource): MovementCardMetaPart {
  return { text, muted: false, assumed: source !== 'explicit' }
}

function metaParts(
  draft: MovementDraft,
  isPaid: boolean,
  dateLabel: string,
  pocketName?: string,
): MovementCardMetaPart[] {
  const parts = isPaid
    ? [
        metaPart(
          pocketName ?? 'Pago programado',
          pocketName ? draft.provenance.pocket : 'matched_rule',
        ),
        metaPart(dateLabel, draft.provenance.startDate),
      ]
    : [
        draft.category
          ? metaPart(
              draft.kind === 'expense' ? expenseCategory(draft.category) : draft.category,
              draft.provenance.category,
            )
          : { text: 'Sin categoría', muted: true },
        draft.startDateISO
          ? metaPart(dateLabel, draft.provenance.startDate)
          : { text: 'Sin fecha', muted: true },
        metaPart(frequencyShortLabel(draft.frequency), draft.provenance.frequency),
      ]
  if (!isPaid && pocketName) parts.push(metaPart(pocketName, draft.provenance.pocket))
  return parts
}

export function movementCardModel(
  candidate: ChatCandidate,
  todayISO: string,
  pockets?: MovementCardPocketsInput,
): MovementCardModel {
  const isPaid = candidate.intent === 'mark_paid'
  const draft = candidate.draft
  const amount = draft.amount
  const title = isPaid ? candidate.ruleTitle : draft.title?.trim() || 'Sin nombre'
  const dateISO =
    isPaid && draft.provenance.startDate !== 'explicit'
      ? candidate.occurrenceDateISO
      : draft.startDateISO
  const dateLabel = dateISO
    ? dateISO === todayISO
      ? 'hoy'
      : formatSpanishDate(
          dateISO,
          dateISO.slice(0, 4) === todayISO.slice(0, 4) ? 'short' : 'medium',
        )
    : 'Sin fecha'

  const knownPocket = pocketList(pockets)?.find((pocket) => pocket.id === draft.pocketId)

  return {
    amountLabel:
      amount === undefined
        ? 'Sin monto'
        : formatCOP(amount, { signed: !isPaid && draft.kind === 'income' }),
    amountTone:
      amount === undefined ? 'muted' : !isPaid && draft.kind === 'income' ? 'positive' : 'neutral',
    title,
    titleMuted: isPaid ? candidate.ruleTitle.trim().length === 0 : !draft.title?.trim(),
    metaParts: metaParts(draft, isPaid, dateLabel, knownPocket?.name),
    kindAssumed: !isPaid && draft.provenance.kind !== 'explicit',
  }
}

export function movementMetaLabel(parts: readonly MovementCardMetaPart[]): string {
  return parts.map((part) => part.text).join(' · ')
}

/** An existing payment always opens its occurrence, even if the rule repeats. */
export function receiptTarget(
  receipt: ChatReceipt,
  state: Pick<FinancialState, 'rules' | 'paidOccurrenceKeys'>,
  stale: boolean,
): { ruleId: string; occurrenceKey?: string } | undefined {
  const { undo, ruleId } = receipt
  if (!ruleId) return
  const occurrenceKey =
    undo.kind === 'register_and_pay' || undo.kind === 'unpay_occurrence'
      ? undo.occurrenceKey
      : stale
        ? receipt.markPaid?.occurrenceKey
        : undefined
  if (!occurrenceKey) return stale ? undefined : { ruleId }
  if (
    stale &&
    !state.paidOccurrenceKeys[occurrenceKey] &&
    !state.rules.some((rule) => rule.id === ruleId && rule.active)
  )
    return
  return { ruleId, occurrenceKey }
}

export function receiptTitle(receipt: ChatReceipt, movement?: MovementCardModel): string {
  if (receipt.operation) return receipt.operation.label
  const kind = movement?.amountTone === 'positive' ? 'Ingreso' : 'Gasto'
  switch (receipt.undo.kind) {
    case 'register_and_pay':
      if (movement?.amountTone === 'positive') return 'Ingreso recibido'
      return movement ? `${kind} registrado y pagado` : 'Registrado y pagado'
    case 'delete_rule':
      return movement ? `${kind} registrado` : 'Registrado'
    case 'undo_settlement':
      return 'Abono registrado'
    case 'uncollect_receivable':
      return 'Cobrado'
    case 'undo_debt_installment':
      return 'Cuota pagada'
    case 'unpay_occurrence':
      return 'Pagado'
    case 'reverse_transfer':
      return 'Transferencia'
  }
}

/** Keep each chip truthful: only one field changes. Scale choices have their own confirmation gate. */
export function movementAlternatives(
  selected: ChatCandidate,
  alternatives: readonly ChatCandidate[],
): { label: string; candidate: ChatCandidate }[] {
  if (selected.intent !== 'create_movement') return []
  const base = selected.draft
  const choices: { label: string; candidate: ChatCandidate }[] = []
  for (const candidate of alternatives) {
    if (candidate.intent !== 'create_movement') continue
    const draft = candidate.draft
    if (
      draft.title !== base.title ||
      draft.category !== base.category ||
      draft.startDateISO !== base.startDateISO ||
      draft.pocketId !== base.pocketId ||
      candidate.registrationMode !== selected.registrationMode
    )
      continue
    const kind = draft.kind !== base.kind
    const frequency = draft.frequency !== base.frequency
    const amount = draft.amount !== base.amount
    if ([kind, frequency, amount].filter(Boolean).length !== 1) continue
    if (amount && (draft.ambiguousAmount || base.ambiguousAmount || draft.amount === undefined))
      continue
    const value = draft.amount === undefined ? '' : formatCOP(draft.amount)
    const text = kind
      ? [draft.kind === 'income' ? 'Ingreso' : 'Gasto', value].filter(Boolean).join(' de ')
      : frequency
        ? draft.frequency === 'monthly'
          ? 'Cada mes'
          : draft.frequency === 'once'
            ? 'Una sola vez'
            : frequencyShortLabel(draft.frequency)
        : value
    choices.push({ label: `¿${text}?`, candidate })
  }
  return choices
}
