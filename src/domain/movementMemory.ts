import type { MovementTemplate } from './movementTemplates'
import type { FinancialState, MovementKind } from './types'

export interface RecordedAmountSuggestion {
  amount: number
  dateISO: string
  title: string
}

const WORD_CHAR_RE = /[a-z0-9]/

function normalize(value: string): string {
  return value.trim().toLowerCase()
}

/** Whole-word containment so "gas" never matches "gastos". */
function containsWholeWord(haystack: string, needle: string): boolean {
  if (needle === '') return false
  let from = 0
  while (from <= haystack.length - needle.length) {
    const index = haystack.indexOf(needle, from)
    if (index === -1) return false
    const before = index === 0 ? '' : haystack[index - 1]
    const after = haystack[index + needle.length] ?? ''
    const startsWord = before === '' || !WORD_CHAR_RE.test(before)
    const endsWord = after === '' || !WORD_CHAR_RE.test(after)
    if (startsWord && endsWord) return true
    from = index + 1
  }
  return false
}

/**
 * Last amount actually recorded for the same kind, category and title, read
 * from the append-only ledger. An exact title wins; otherwise a whole-word
 * match lets a template reuse payments of older, longer rule names
 * ("Arriendo vivienda" → "Arriendo"). It is money that really moved, not a
 * plan.
 */
export function findLastRecordedAmount(
  state: FinancialState,
  options: { kind: MovementKind; category: string; title: string },
): RecordedAmountSuggestion | undefined {
  const title = normalize(options.title)
  if (title === '') return undefined
  const category = normalize(options.category)
  const ledger = state.ledger ?? []
  let exact: RecordedAmountSuggestion | undefined
  let partial: RecordedAmountSuggestion | undefined

  for (const entry of ledger) {
    if (entry.kind !== 'rule_payment') continue
    if (!Number.isFinite(entry.amount) || entry.amount === 0) continue
    if (entry.amount > 0 !== (options.kind === 'income')) continue
    if (category !== '' && normalize(entry.category) !== category) continue
    const entryTitle = normalize(entry.title)
    if (entryTitle !== title && !containsWholeWord(entryTitle, title)) continue

    const candidate: RecordedAmountSuggestion = {
      amount: Math.abs(entry.amount),
      dateISO: entry.effectiveDateISO,
      title: entry.title,
    }
    if (entryTitle === title) {
      if (!exact || candidate.dateISO >= exact.dateISO) exact = candidate
    } else if (!partial || candidate.dateISO >= partial.dateISO) {
      partial = candidate
    }
  }

  return exact ?? partial
}

/**
 * Amount a contextual form starts with. Fixed templates prefill the last
 * recorded amount; variable ones start empty and let the user apply it with a
 * tap, so a bill that changes is never auto-committed.
 */
export function suggestedTemplateAmount(
  state: FinancialState,
  template: MovementTemplate,
  title: string,
): number {
  if (template.amountIsVariable === true) return 0
  return (
    findLastRecordedAmount(state, {
      kind: template.kind,
      category: template.category,
      title,
    })?.amount ?? 0
  )
}
