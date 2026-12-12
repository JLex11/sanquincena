import { formatCOP, formatSpanishDate } from '../format'
import type { InboxActionView } from './actionable'
import { inboxPromptEligibility } from './actionable'
import type { InboxItem } from './inboxItem'
import { ISSUER_LABELS } from './issuers'

/** Android posts these strings verbatim; every sensitive word stays in the private copy. */
export interface InboxPromptCopy {
  itemId: string
  /** Private title, e.g. `Gasto · $45.900`. */
  title: string
  /** Private text, e.g. `D1 · Se descontará de «Nequi»`. */
  text: string
  /** Private expanded line: date and issuing bank. */
  detail: string
  /** Shown on the lock screen instead of the title. */
  publicTitle: string
  /** Shown on the lock screen instead of the text. */
  publicText: string
}

/** Private grouped summary plus its lock-screen replacement. */
export interface InboxPromptSummary {
  title: string
  text: string
  publicTitle: string
  publicText: string
  /** One private line per prompt, newest first, for the grouped inbox style. */
  lines: string[]
}

export interface InboxPromptBatch {
  prompts: InboxPromptCopy[]
  summary: InboxPromptSummary
}

export interface InboxPromptSource {
  item: InboxItem
  view: InboxActionView
}

export const INBOX_PROMPT_PUBLIC_TITLE = 'SanQuincena'

function typeHeadline(view: InboxActionView): string {
  const type = view.observation?.type
  switch (type) {
    case 'income':
      return 'Ingreso'
    case 'withdrawal':
      return 'Retiro'
    case 'transfer_out':
      return 'Transferencia'
    case 'transfer_in':
      return 'Transferencia recibida'
    case 'card_payment':
      return 'Pago de tarjeta'
    case 'refund':
      return 'Devolución'
    default:
      return 'Gasto'
  }
}

function installmentLabel(count: number): string {
  return count === 1 ? '1 cuota' : `${count} cuotas`
}

function pocketPhrase(name: string | undefined, direction: 'expense' | 'income'): string {
  if (name === undefined) {
    return direction === 'income' ? 'al bolsillo operativo' : 'del bolsillo operativo'
  }
  return direction === 'income' ? `a «${name}»` : `de «${name}»`
}

/** What pressing Registrar will do, in one sentence with no extra data. */
export function inboxPromptEffect(view: InboxActionView): string {
  if (view.cardPurchase && view.matchedCard !== undefined) {
    return `Se cargará a ${view.matchedCard.name} · ${installmentLabel(view.installmentsTotal)}`
  }
  if (view.cardPayment && view.matchedCard !== undefined) {
    return `Se aplicará a ${view.matchedCard.name}`
  }
  const observation = view.observation
  if (observation === undefined || !view.affectsCash) {
    return 'Solo historial · tu saldo no cambia'
  }
  const phrase = pocketPhrase(view.matchedPocket?.name, observation.direction)
  return observation.direction === 'income' ? `Se sumará ${phrase}` : `Se descontará ${phrase}`
}

/** Name shown before the effect: the movement title the inbox would register. */
export function inboxPromptSubject(view: InboxActionView): string {
  const title = view.draft?.title ?? view.observation?.merchant
  if (title !== undefined && title.trim() !== '') return title.trim()
  return typeHeadline(view)
}

/**
 * Builds the private and lock-screen copy for one registrable item. Returns
 * null when the item must wait in the in-app inbox.
 */
export function buildInboxPrompt(source: InboxPromptSource): InboxPromptCopy | null {
  const { item, view } = source
  if (!inboxPromptEligibility(item, view).eligible) return null
  const observation = view.observation
  if (observation === undefined) return null
  const headline = `${typeHeadline(view)} · ${formatCOP(observation.amount)}`
  const text = `${inboxPromptSubject(view)} · ${inboxPromptEffect(view)}`
  return {
    itemId: item.id,
    title: headline,
    text,
    detail: `${formatSpanishDate(observation.occurredAtISO, 'medium')} · ${ISSUER_LABELS[observation.issuerId]}`,
    publicTitle: INBOX_PROMPT_PUBLIC_TITLE,
    publicText: 'Tienes un movimiento por confirmar',
  }
}

function countLabel(count: number): string {
  return count === 1 ? '1 movimiento por confirmar' : `${count} movimientos por confirmar`
}

/**
 * Groups the eligible items into one batch: each notification plus the summary
 * Android shows when several are pending. Returns null when nothing is left.
 */
export function buildInboxPromptBatch(
  sources: readonly InboxPromptSource[],
): InboxPromptBatch | null {
  const seen = new Set<string>()
  const prompts: InboxPromptCopy[] = []
  for (const source of [...sources].sort((left, right) =>
    right.item.createdAtISO.localeCompare(left.item.createdAtISO),
  )) {
    if (seen.has(source.item.id)) continue
    const prompt = buildInboxPrompt(source)
    if (prompt === null) continue
    seen.add(source.item.id)
    prompts.push(prompt)
  }
  if (prompts.length === 0) return null
  const count = prompts.length
  return {
    prompts,
    summary: {
      title: countLabel(count),
      text: 'Toca para revisar la bandeja',
      publicTitle: INBOX_PROMPT_PUBLIC_TITLE,
      publicText: countLabel(count),
      lines: prompts.map((prompt) => `${prompt.title} · ${prompt.text}`),
    },
  }
}
