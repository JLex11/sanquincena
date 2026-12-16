import type { CaptureHint } from '../../domain/captureHistory'
import { findNearestOccurrence } from '../../domain/chat/resolve'
import { expensePaymentEvent } from '../../domain/occurrencePayment'
import { alreadyRecorded } from '../../domain/paymentDuplicates'
import { ruleOccurrenceEventFor } from '../../domain/ruleOccurrence'
import { isRuleOccurrence } from '../../domain/ruleSchedule'
import type { FinancialState, MovementKind, MovementRule } from '../../domain/types'

interface ScheduledMatch {
  paymentPocketId?: string
  key: string
  dateISO: string
  title: string
  exactName: boolean
}

/** A suggestion only. A different title is acceptable exclusively on the exact due date. */
export function scheduledMatch(
  state: FinancialState,
  input: Pick<MovementRule, 'title' | 'amount' | 'kind' | 'pocketId'>,
  dateISO: string,
): ScheduledMatch | undefined {
  const name = input.title.trim().toLowerCase()
  if (!Number.isFinite(input.amount) || input.amount <= 0) return
  const signedAmount = input.kind === 'income' ? input.amount : -input.amount
  const candidates = new Map<string, ScheduledMatch>()
  const otherPockets = new Map<string, ScheduledMatch>()

  function consider(key: string) {
    if (
      state.paidOccurrenceKeys[key] ||
      state.paidOccurrenceSnapshots?.[key] ||
      state.paidOccurrencePartials?.[key]?.length ||
      state.exceptions[key]?.skipped
    )
      return
    const event = ruleOccurrenceEventFor(state, key)
    if (!event || event.amount !== signedAmount || event.kind !== input.kind) return
    const exactName = !!name && event.title.trim().toLowerCase() === name
    if (!exactName && event.scheduledDateISO !== dateISO) return
    const match = { key, dateISO: event.scheduledDateISO, title: event.title, exactName }
    if (event.pocketId === input.pocketId) candidates.set(key, match)
    else if (
      exactName &&
      event.scheduledDateISO === dateISO &&
      expensePaymentEvent(state, event, input.pocketId)
    )
      otherPockets.set(key, { ...match, paymentPocketId: input.pocketId })
  }

  const moved = new Map<string, string[]>()
  for (const exception of Object.values(state.exceptions)) {
    if (exception.overrideDateISO !== dateISO || exception.originalDateISO === dateISO) continue
    const keys = moved.get(exception.ruleId) ?? []
    keys.push(`${exception.ruleId}:${exception.originalDateISO}`)
    moved.set(exception.ruleId, keys)
  }
  for (const rule of state.rules) {
    if (!rule.active || rule.kind !== input.kind) continue
    const overrides = moved.get(rule.id)
    if (overrides) for (const key of overrides) consider(key)
    const key = `${rule.id}:${dateISO}`
    const exception = state.exceptions[key]
    if (rule.amount !== input.amount && exception?.overrideAmount !== input.amount) continue
    if (isRuleOccurrence(rule, dateISO) && (exception?.overrideDateISO ?? dateISO) === dateISO) {
      // A paid or skipped payday must never suggest paying the next fortnight instead.
      consider(key)
      continue
    }
    if (
      rule.pocketId !== input.pocketId ||
      overrides ||
      !name ||
      rule.title.trim().toLowerCase() !== name
    )
      continue
    const occurrence = findNearestOccurrence(rule, state, dateISO)
    if (occurrence) consider(occurrence.key)
  }
  const matches = [...candidates.values()]
  if (!matches.length && otherPockets.size === 1) return otherPockets.values().next().value
  if (matches.length <= 1) return matches[0]
  const exact = matches.filter((match) => match.exactName && match.dateISO === dateISO)
  return exact.length === 1 ? exact[0] : undefined
}

export { alreadyRecorded }

/** Keep suggestions separate from the draft so changing the title undoes only learned values. */
export function captureDefaults(
  state: FinancialState,
  input: Pick<MovementRule, 'title' | 'amount' | 'kind' | 'pocketId'> & {
    category: string
    categoryEdited: boolean
    pocketEdited: boolean
  },
  dateISO: string,
  hint?: CaptureHint,
) {
  let pocketId = input.pocketId
  if (hint?.pocketId && !input.pocketEdited && hint.pocketId !== pocketId) {
    // Never hide a scheduled payment or duplicate that the original pocket would surface.
    if (
      !scheduledMatch(state, input, dateISO)?.exactName &&
      !alreadyRecorded(state, input, dateISO)
    )
      pocketId = hint.pocketId
  }
  return {
    pocketId,
    category:
      input.categoryEdited || input.category.trim() ? input.category : (hint?.category ?? ''),
  }
}

/** Recorded entries can become scheduled when a future date is selected. */
export function recordedMovement(
  kind: MovementKind,
  title: string,
  future: boolean,
  card: boolean,
) {
  const noun = kind === 'income' ? 'ingreso' : 'gasto'
  return {
    title: title.trim() || (card ? 'Compra' : kind === 'income' ? 'Ingreso' : 'Gasto'),
    heading: card ? 'Compra con tarjeta' : `${future ? 'Programar' : 'Nuevo'} ${noun}`,
    action: card ? 'Guardar compra' : `${future ? 'Programar' : 'Guardar'} ${noun}`,
    paymentStatus: future || card ? ('pending' as const) : ('paid' as const),
  }
}
