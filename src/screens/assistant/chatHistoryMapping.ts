import type { ChatAnswer, QuerySpec } from '../../domain/chat/query/types'
import type { ChatStoredTurn } from '../../domain/chat/session'
import { queryDependsOnTriage } from './catalog/sessionPolicy'
import type { AssistantTurn } from './chatSessionTypes'

export const MAX_QUERY_HISTORY = 5

function periodKey(period: QuerySpec['period']) {
  return period ? [period.id, period.startISO, period.endISO, period.direction] : null
}

/**
 * Identity of a query for history dedupe. Built from the resolved fields in a
 * fixed order so equivalent specs that differ only in key order or period
 * label still collapse into one entry.
 */
export function queryHistoryKey(query: QuerySpec): string {
  if (query.kind === 'compound')
    return JSON.stringify([
      query.kind,
      query.overflow ?? false,
      query.queries?.map(queryHistoryKey),
    ])
  return JSON.stringify([
    query.kind,
    query.dailySpending ?? false,
    query.topic ?? null,
    query.toolText ?? null,
    query.selectionId ?? null,
    query.whatIfAmount ?? query.hypotheticalAmount ?? null,
    query.whatIfMode ?? query.hypotheticalMode ?? null,
    query.debtName ?? null,
    query.goalView ?? null,
    query.vehicleView ?? null,
    query.vehicleExpense ?? null,
    periodKey(query.period),
    query.movementKind ?? null,
    query.category ?? null,
    query.search ?? null,
    query.pocketId ?? null,
    query.horizonDays ?? null,
    query.grouping ?? null,
    query.minAmount ?? null,
    query.maxAmount ?? null,
    query.limit ?? null,
    query.sortBy ?? null,
    query.sourceFilter ?? null,
    query.excludeCategory ?? null,
    query.scope ?? null,
    query.compare ?? null,
    periodKey(query.comparePeriod),
    query.explicitNet ?? false,
    query.measure ?? null,
  ])
}

/** Drops derived and transient fields before a turn reaches MMKV. */
export function toStoredTurns(turns: readonly AssistantTurn[]): ChatStoredTurn[] {
  return turns.map((turn) => {
    switch (turn.kind) {
      case 'user':
        return { id: turn.id, kind: 'user', text: turn.text }
      case 'answer': {
        // Cloud clarify cards store a placeholder `{ kind: 'balance' }` query;
        // persist them as plain notes so restarting the app never turns a
        // clarification prompt into a fake "Saldo actual" card.
        if (turn.answer.kind === 'clarify' && turn.query.kind === 'balance') {
          return {
            id: turn.id,
            kind: 'note',
            title: turn.answer.title,
            body: turn.answer.body,
          }
        }
        const stored: Extract<ChatStoredTurn, { kind: 'answer' }> = {
          id: turn.id,
          kind: 'answer',
          query: turn.query,
          queryText: turn.queryText,
        }
        if (turn.reference !== undefined) stored.reference = turn.reference
        return stored
      }
      case 'receipt': {
        const stored: Extract<ChatStoredTurn, { kind: 'receipt' }> = {
          id: turn.id,
          kind: 'receipt',
          receipt: turn.receipt,
          label: turn.label,
          undone: turn.undone,
        }
        if (turn.historical === true) stored.historical = true
        if (turn.movement !== undefined) stored.movement = turn.movement
        return stored
      }
      case 'note': {
        const stored: Extract<ChatStoredTurn, { kind: 'note' }> = {
          id: turn.id,
          kind: 'note',
          title: turn.title,
          body: turn.body,
        }
        if (turn.tone !== undefined) stored.tone = turn.tone
        return stored
      }
      case 'receipts':
        return { id: turn.id, kind: 'receipts', itemIds: [...turn.itemIds] }
      default:
        throw new Error('Turno de chat desconocido.')
    }
  })
}

export type RebuildAnswer = (query: QuerySpec) => ChatAnswer

/**
 * Rebuilds a stored conversation against the current store. Answers are
 * recomputed from their query, so the history never shows stale money.
 */
export function fromStoredTurns(
  turns: readonly ChatStoredTurn[],
  rebuild: RebuildAnswer,
  stateRevision: number,
  options?: { historical?: boolean; triageRevision?: string },
): AssistantTurn[] {
  const result: AssistantTurn[] = []
  for (const turn of turns) {
    if (turn.kind === 'answer') {
      try {
        result.push({
          id: turn.id,
          kind: 'answer',
          answer: rebuild(turn.query),
          query: turn.query,
          queryText: turn.queryText,
          stateRevision,
          ...(queryDependsOnTriage(turn.query) && options?.triageRevision !== undefined
            ? { triageRevision: options.triageRevision }
            : {}),
          ...(turn.reference !== undefined ? { reference: turn.reference } : {}),
        })
      } catch {
        result.push({
          id: turn.id,
          kind: 'note',
          tone: 'warning',
          title: 'Respuesta no disponible',
          body: 'No se pudo reconstruir esta respuesta con los datos actuales.',
        })
      }
      continue
    }
    if (turn.kind === 'receipt') {
      result.push({
        ...turn,
        ...(options?.historical === true ? { historical: true } : {}),
      })
      continue
    }
    result.push(turn)
  }
  return result
}

/** Newest query first, so follow-ups and references keep working after a reload. */
export function restoreQueryContext(turns: readonly AssistantTurn[]): {
  lastQuery: QuerySpec | null
  history: QuerySpec[]
} {
  const history: QuerySpec[] = []
  const seen = new Set<string>()
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]
    if (turn?.kind !== 'answer') continue
    const key = queryHistoryKey(turn.query)
    if (seen.has(key)) continue
    seen.add(key)
    history.push(turn.query)
    if (history.length >= MAX_QUERY_HISTORY) break
  }
  return { lastQuery: history[0] ?? null, history }
}

/** Turn ids are unique across conversations and across loads. */
export function createTurnPrefix(): string {
  return Math.random().toString(36).slice(2, 8)
}
