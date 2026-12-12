import type { QueryReferenceKind, QuerySpec } from './query/types'
import type { ChatReceipt } from './receipt'

export const CHAT_HISTORY_SCHEMA_VERSION = 1 as const

/** Older conversations are dropped once the archive reaches this size. */
export const MAX_ARCHIVED_CONVERSATIONS = 20

/** Same cap the live conversation keeps in memory. */
export const MAX_CONVERSATION_TURNS = 30

export type MovementCardAmountTone = 'neutral' | 'positive' | 'muted'

export interface MovementCardMetaPart {
  text: string
  muted: boolean
  /** Missing on older snapshots. Muted also covers missing data, not just assumptions. */
  assumed?: boolean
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

/**
 * Persisted turn. Answers keep their query instead of the rendered card so the
 * history stays small and can be rebuilt against the current store.
 */
export type ChatStoredTurn =
  | { id: string; kind: 'user'; text: string }
  | {
      id: string
      kind: 'answer'
      query: QuerySpec
      queryText: string
      reference?: QueryReferenceKind
    }
  | {
      id: string
      kind: 'receipt'
      receipt: ChatReceipt
      label: string
      undone: boolean
      /** Loaded from the archive: the card is a record, not an action. */
      historical?: boolean
      movement?: MovementCardModel
    }
  | {
      id: string
      kind: 'note'
      tone?: 'neutral' | 'warning' | 'error'
      title: string
      body: string
    }
  | { id: string; kind: 'receipts'; itemIds: string[] }

export interface ChatStoredConversation {
  id: string
  title: string
  startedAtISO: string
  updatedAtISO: string
  turns: ChatStoredTurn[]
}

export interface ChatHistoryDocument {
  schemaVersion: typeof CHAT_HISTORY_SCHEMA_VERSION
  active: ChatStoredConversation | null
  /** Newest first. */
  archived: ChatStoredConversation[]
}

/** Compact row used by the inline history section. */
export interface ChatHistoryEntry {
  id: string
  title: string
  updatedAtISO: string
  turnCount: number
}

const MAX_TITLE_LENGTH = 60

/** First user message, collapsed to one line. */
export function conversationTitleFromTurns(turns: readonly ChatStoredTurn[]): string {
  for (const turn of turns) {
    if (turn.kind !== 'user') continue
    const text = turn.text.replace(/\s+/g, ' ').trim()
    if (text === '') continue
    return [...text].slice(0, MAX_TITLE_LENGTH).join('')
  }
  return 'Consulta'
}
