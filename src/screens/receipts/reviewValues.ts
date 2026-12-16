import type { MovementDraft } from '../../domain/chat/types'
import { isValidISODate } from '../../domain/inbox/dates'
import type { MovementKind, PocketId } from '../../domain/types'

export interface ReviewValues {
  title: string
  kind: MovementKind
  amount: number
  date: string
  category: string
  pocketId: PocketId
  affectsCash: boolean
  useMatchedCard: boolean
}

export type ReviewEdits = Partial<ReviewValues>
export type ReviewErrors = Partial<Record<'amount' | 'date' | 'title' | 'confirm', string>>

// Only actual edits are kept in state. Fresh readings can replace any other
// field, including the default balance effect derived from the effective date.
export function mergeReview(
  reading: Omit<ReviewValues, 'affectsCash' | 'useMatchedCard'>,
  edits: ReviewEdits,
  anchorDateISO: string,
  defaults?: (title: string) => Pick<ReviewEdits, 'category' | 'pocketId'> | undefined,
): ReviewValues {
  const date = edits.date ?? reading.date
  const hint =
    reading.kind === 'expense' && edits.kind !== 'income'
      ? defaults?.(edits.title ?? reading.title)
      : undefined
  return {
    ...reading,
    category: hint?.category ?? reading.category,
    pocketId: hint?.pocketId ?? reading.pocketId,
    useMatchedCard: true,
    affectsCash: date >= anchorDateISO,
    ...edits,
  }
}

export function reviewErrors(values: ReviewValues): ReviewErrors {
  const errors: ReviewErrors = {}
  if (!values.title.trim()) errors.title = 'Escribe un nombre para el movimiento.'
  if (!Number.isFinite(values.amount) || values.amount <= 0)
    errors.amount = 'El monto debe ser mayor a $0.'
  if (!isValidISODate(values.date)) errors.date = 'Elige una fecha válida.'
  return errors
}

export function confirmedDraft(values: ReviewValues, edits: ReviewEdits): MovementDraft {
  const source = (key: keyof ReviewValues) => (edits[key] === undefined ? 'default' : 'explicit')
  return {
    kind: values.kind,
    title: values.title.trim(),
    amount: values.amount,
    frequency: 'once',
    startDateISO: values.date,
    category: values.category.trim(),
    pocketId: values.pocketId,
    provenance: {
      kind: source('kind'),
      title: source('title'),
      amount: source('amount'),
      frequency: 'default',
      startDate: source('date'),
      category: source('category'),
      pocket: source('pocketId'),
    },
    ambiguousAmount: false,
  }
}
