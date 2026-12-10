import type { ChatCandidate, MovementDraft } from '../../../domain/chat/types'
import { addDaysISO, formatCOP } from '../../../domain/format'
import { TIGHT_AVAILABLE_COP } from '../../../domain/safeToSpend'
import type { MovementFrequency, MovementKind, PocketId } from '../../../domain/types'

export const CHAT_MAX_BUBBLE_WIDTH = '86%'

/** Window-space top-left corner of the live preview when the person committed it. */
export interface ChatCardFlight {
  x: number
  y: number
}

interface CardFrame {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Translation that puts a freshly inserted receipt where the preview card was,
 * so the receipt can animate up into its place. Returns null while the row has
 * not been laid out yet, so the caller can wait a frame instead of jumping.
 */
export function flightOffset(from: ChatCardFlight, to: CardFrame): { x: number; y: number } | null {
  if (to.width <= 0 || to.height <= 0) return null
  return { x: from.x - to.x, y: from.y - to.y }
}

export const CHAT_BUTTON_SIZE = 44
export const CHAT_INPUT_LINE_HEIGHT = 24
export const CHAT_INPUT_MAX_LINES = 4

/**
 * Estimated wrapped lines for the composer text. Paragraphs split on explicit
 * newlines; each paragraph wraps at roughly `charsPerLine` characters.
 */
export function estimateComposerLines(value: string, charsPerLine = 32): number {
  const perLine = Math.max(1, Math.floor(charsPerLine))
  let lines = 0
  for (const paragraph of value.split('\n')) {
    lines += Math.max(1, Math.ceil(paragraph.length / perLine))
  }
  return Math.max(1, lines)
}

/**
 * Height of the multiline composer input. A larger system font scale both
 * raises the line height and fits fewer characters per line, so the box grows
 * instead of clipping the text. Capped at CHAT_INPUT_MAX_LINES lines.
 */
export function composerInputHeight(value: string, fontScale = 1, charsPerLine = 32): number {
  const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1
  const effectiveCharsPerLine = Math.max(8, Math.floor(charsPerLine / scale))
  const lines = Math.min(CHAT_INPUT_MAX_LINES, estimateComposerLines(value, effectiveCharsPerLine))
  return lines * CHAT_INPUT_LINE_HEIGHT * scale
}

/** True when the candidate warning says a matching movement may already exist. */
export function hasDuplicateWarning(candidate: ChatCandidate): boolean {
  if (candidate.intent !== 'create_movement') return false
  const warning = candidate.warning
  return warning !== undefined && /ya existe|duplicad/i.test(warning)
}

/**
 * The two COP scales a bare ambiguous amount can mean («45» → $45.000 / $45),
 * preferred (×1000) scale first. Empty when the amount is not ambiguous.
 */
export function amountScaleVariantAmounts(draft: MovementDraft): number[] {
  if (!draft.ambiguousAmount || draft.amount === undefined || draft.amount <= 0) return []
  const bare =
    draft.amount % 1000 === 0 && draft.amount >= 1000 ? draft.amount / 1000 : draft.amount
  if (bare < 1 || bare > 999) return []
  return [...new Set([bare * 1000, bare])]
}

export interface CarouselFrameLike {
  x: number
  width: number
}

/**
 * Which carousel edges still have content beyond the viewport, from the
 * window frames of the container and its first/last cards.
 */
export function carouselEdges(
  container: CarouselFrameLike | null | undefined,
  first: CarouselFrameLike | null | undefined,
  last: CarouselFrameLike | null | undefined,
  threshold = 4,
): { left: boolean; right: boolean } {
  if (!container || container.width <= 0) return { left: false, right: true }
  const canScrollLeft = !first || first.width <= 0 || first.x < container.x - threshold
  const canScrollRight =
    !last || last.width <= 0 || last.x + last.width > container.x + container.width + threshold
  return { left: canScrollLeft, right: canScrollRight }
}

/** Minimal saved-rule shape the form-save check needs. */
export interface SavedRuleLike {
  id: string
  active: boolean
  kind: string
  amount: number
  pocketId: string
  title: string
  startDateISO: string
  /** Real rules always carry a category; optional for older fixtures. */
  category?: string
}

function normalizeForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** True when two titles are the same once accents/case are folded, or one contains the other. */
export function titlesAreSimilar(a: string, b: string): boolean {
  const na = normalizeForMatch(a)
  const nb = normalizeForMatch(b)
  if (na === '' || nb === '') return false
  if (na === nb) return true
  const [shorter, longer] = na.length <= nb.length ? [na, nb] : [nb, na]
  return shorter.length >= 3 && longer.includes(shorter)
}

/**
 * Finds a rule created after the form opened (its id was not known then) that
 * matches the preview draft. Strict on purpose — the preview invalidates only
 * when kind and pocket match, the amount matches whenever the draft had one,
 * and title (similar) or category agrees. A shared date alone never matches,
 * so unrelated rules saved meanwhile cannot clear a live preview.
 */
export function findNewSavedRule(
  draft: MovementDraft,
  rules: readonly SavedRuleLike[],
  knownRuleIds: ReadonlySet<string>,
): SavedRuleLike | undefined {
  const draftCategory =
    draft.category !== undefined ? normalizeForMatch(draft.category) : ''
  return rules.find((rule) => {
    if (knownRuleIds.has(rule.id) || !rule.active) return false
    if (rule.kind !== draft.kind || rule.pocketId !== draft.pocketId) return false
    if (draft.amount !== undefined && rule.amount !== draft.amount) return false
    const titleMatches =
      draft.title !== undefined && titlesAreSimilar(draft.title, rule.title)
    const ruleCategory = rule.category !== undefined ? normalizeForMatch(rule.category) : ''
    const categoryMatches = draftCategory !== '' && ruleCategory === draftCategory
    return titleMatches || categoryMatches
  })
}

/** Stable key for a suggestion so edited drafts do not remount the whole card. */
export function candidateIdentity(candidate: ChatCandidate): string {
  const draft = candidate.draft
  return [
    candidate.intent,
    candidate.intent === 'mark_paid' ? candidate.ruleId : '',
    candidate.intent === 'mark_paid' ? candidate.occurrenceKey : '',
    draft.kind,
    draft.amount ?? '',
    draft.frequency,
    draft.startDateISO ?? '',
    draft.title ?? '',
    draft.category ?? '',
    draft.pocketId,
  ].join('|')
}

/** Movement examples offered by the empty-state intro card. */
export const INTRO_PROMPTS = [
  'Gasté 45.000 en almuerzo',
  'Me llegó el salario',
  'Pagué el arriendo',
  'Cada mes pago internet',
] as const

/** A tappable prompt chip: it only fills the composer, it never sends itself. */
export interface ContextChip {
  id: string
  label: string
  prompt: string
}

export interface ContextChipInput {
  /** Label for the next due payment chip, when one is known today or soon. */
  paymentLabel?: string | null
  pendingReceipts?: number
  pendingInbox?: number
}

/**
 * Up to three contextual chips for the empty composer, in priority order:
 * next payment, balance this cycle, then the pending-triage count.
 */
export function buildContextChips(input: ContextChipInput): ContextChip[] {
  const chips: ContextChip[] = []
  const paymentLabel = input.paymentLabel?.trim()
  if (paymentLabel) {
    chips.push({ id: 'payment', label: paymentLabel, prompt: '¿Qué sigue pendiente?' })
  }
  chips.push({
    id: 'balance',
    label: '¿Cómo voy esta quincena?',
    prompt: '¿Cómo voy esta quincena?',
  })
  const receipts = input.pendingReceipts ?? 0
  if (receipts > 0) {
    chips.push({
      id: 'receipts',
      label: receipts === 1 ? '1 comprobante por revisar' : `${receipts} comprobantes por revisar`,
      prompt: '¿Qué comprobantes tengo por revisar?',
    })
  }
  const inbox = input.pendingInbox ?? 0
  if (inbox > 0) {
    chips.push({
      id: 'inbox',
      label: inbox === 1 ? '1 mensaje en bandeja' : `${inbox} mensajes en bandeja`,
      prompt: '¿Qué mensajes tengo en la bandeja?',
    })
  }
  return chips.slice(0, 3)
}

/** Minimal last-turn shape the next-step row needs. */
export interface NextStepTurnInfo {
  turnKind?: string
  undoKind?: string
  queryKind?: string
  answerKind?: string
}

const CAN_SPEND_CHIP: ContextChip = {
  id: 'can-spend',
  label: '¿Cuánto puedo gastar ahora?',
  prompt: '¿Cuánto puedo gastar ahora?',
}
const PENDING_CHIP: ContextChip = {
  id: 'pending',
  label: '¿Qué sigue pendiente?',
  prompt: '¿Qué sigue pendiente?',
}
const COMPARE_CHIP: ContextChip = {
  id: 'compare',
  label: 'Comparar con mes pasado',
  prompt: 'Comparar con mes pasado',
}

/**
 * One or two follow-ups under the latest turn: after an expense/income receipt
 * ask what is safe to spend, after paying an occurrence ask what is pending,
 * and after a movements/breakdown answer offer the previous-month comparison.
 */
export function buildNextStepChips(
  info: NextStepTurnInfo | null | undefined,
): ContextChip[] {
  if (!info) return []
  if (info.turnKind === 'receipt') {
    if (info.undoKind === 'unpay_occurrence') return [PENDING_CHIP]
    if (info.undoKind === 'register_and_pay') return [CAN_SPEND_CHIP, PENDING_CHIP]
    if (info.undoKind === 'delete_rule') return [CAN_SPEND_CHIP]
    return []
  }
  if (info.turnKind === 'answer') {
    const isMovements =
      info.queryKind === 'movements' ||
      info.queryKind === 'breakdown' ||
      info.answerKind === 'breakdown' ||
      info.answerKind === 'events'
    return isMovements ? [COMPARE_CHIP] : []
  }
  return []
}

/** Fields the inline draft editor can override without opening the full form. */
export interface InlineDraftOverride {
  kind?: MovementKind
  startDateISO?: string
  frequency?: MovementFrequency
  pocketId?: PocketId
  category?: string
}

/** The three frequencies offered inline; full recurrence stays in the form. */
export const INLINE_FREQUENCY_OPTIONS: readonly {
  value: MovementFrequency
  label: string
}[] = [
  { value: 'once', label: 'Una vez' },
  { value: 'monthly', label: 'Cada mes' },
  { value: 'semimonthly', label: 'Quincenal' },
]

export interface QuickDateOption {
  id: 'today' | 'yesterday' | 'tomorrow'
  label: string
  dateISO: string
}

/** Hoy / Ayer / Mañana relative to the given today. */
export function quickDateOptions(todayISO: string): QuickDateOption[] {
  return [
    { id: 'today', label: 'Hoy', dateISO: todayISO },
    { id: 'yesterday', label: 'Ayer', dateISO: addDaysISO(todayISO, -1) },
    { id: 'tomorrow', label: 'Mañana', dateISO: addDaysISO(todayISO, 1) },
  ]
}

function dayOfMonthOf(dateISO: string | undefined): number | undefined {
  if (!dateISO) return undefined
  const day = Number(dateISO.slice(8, 10))
  return Number.isInteger(day) && day >= 1 && day <= 31 ? day : undefined
}

/**
 * Applies an inline override to a draft. Overridden slots become explicit so
 * the card stops calling them assumed, and a recurring frequency gains or
 * refreshes its day of month from the (possibly overridden) start date.
 */
export function applyInlineOverride(
  draft: MovementDraft,
  override: InlineDraftOverride | undefined,
): MovementDraft {
  if (!override) return draft
  const next: MovementDraft = { ...draft, provenance: { ...draft.provenance } }
  if (override.kind !== undefined) {
    next.kind = override.kind
    next.provenance.kind = 'explicit'
  }
  if (override.startDateISO !== undefined) {
    next.startDateISO = override.startDateISO
    next.provenance.startDate = 'explicit'
  }
  if (override.frequency !== undefined) {
    next.frequency = override.frequency
    next.provenance.frequency = 'explicit'
  }
  if (override.pocketId !== undefined) {
    next.pocketId = override.pocketId
    next.provenance.pocket = 'explicit'
  }
  if (override.category !== undefined) {
    next.category = override.category
    next.provenance.category = 'explicit'
  }
  if (next.frequency === 'once') {
    next.dayOfMonth = undefined
  } else if (
    (override.frequency !== undefined && override.frequency !== draft.frequency) ||
    override.startDateISO !== undefined
  ) {
    const day = dayOfMonthOf(next.startDateISO)
    if (day !== undefined) next.dayOfMonth = day
  } else if (next.dayOfMonth === undefined) {
    const day = dayOfMonthOf(next.startDateISO)
    if (day !== undefined) next.dayOfMonth = day
  }
  return next
}

/** Applies an inline override to a movement candidate; mark-paid is untouched. */
export function applyInlineOverrideToCandidate(
  candidate: ChatCandidate,
  override: InlineDraftOverride | undefined,
): ChatCandidate {
  if (!override || candidate.intent !== 'create_movement') return candidate
  return { ...candidate, draft: applyInlineOverride(candidate.draft, override) }
}

/** Session key for an override: the base candidate identity plus the typed text. */
export function inlineOverrideKey(candidate: ChatCandidate, text: string): string {
  return `${candidateIdentity(candidate)}::${text.trim()}`
}

/**
 * Non-blocking safe-to-spend warning for an expense draft with a valid amount.
 * Exceeding the available amount breaks the floor; landing under the tight
 * threshold still warns with the remaining available figure.
 */
export function safeToSpendWarningForExpense(args: {
  intent?: string
  kind?: string
  amount?: number
  available: number
}): string | undefined {
  if (args.intent !== undefined && args.intent !== 'create_movement') return undefined
  if (args.kind !== 'expense') return undefined
  const amount = args.amount
  if (amount === undefined || !Number.isFinite(amount) || amount <= 0) return undefined
  if (!Number.isFinite(args.available)) return undefined
  if (amount > args.available) {
    return `Supera tu disponible seguro (${formatCOP(args.available)})`
  }
  const remaining = args.available - amount
  if (remaining < TIGHT_AVAILABLE_COP) {
    return `Deja tu disponible en ${formatCOP(remaining)}`
  }
  return undefined
}

/** A category with the kind it was seen with, counted by {@link rankCategories}. */
export interface CategoryEntryLike {
  category: string
  kind: MovementKind
}

/** Most used categories for a kind, most frequent first, capped at the limit. */
export function rankCategories(
  entries: readonly CategoryEntryLike[],
  kind: MovementKind,
  limit = 6,
): string[] {
  const counts = new Map<string, { label: string; count: number }>()
  for (const entry of entries) {
    if (entry.kind !== kind) continue
    const label = entry.category.trim()
    if (label === '') continue
    const key = normalizeForMatch(label)
    const current = counts.get(key)
    if (current) current.count += 1
    else counts.set(key, { label, count: 1 })
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, Math.max(0, limit))
    .map((item) => item.label)
}
