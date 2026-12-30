import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  type ChatHistoryDocument,
  type ChatHistoryEntry,
  type ChatStoredConversation,
  type ChatStoredTurn,
  conversationTitleFromTurns,
  MAX_ARCHIVED_CONVERSATIONS,
  MAX_CONVERSATION_TURNS,
} from '../domain/chat/session'
import type { ProfileId } from '../domain/profiles'
import {
  CHAT_HISTORY_KEY,
  emptyChatHistoryDocument,
  loadChatHistoryDocument,
  saveChatHistoryDocument,
} from '../storage/chatHistoryRepository'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import { createProfileScopedStore } from '../storage/profileRepository'

let baseStore: SyncKeyValueStore | null = null
let activeChatProfile: ProfileId = 'personal'
const scopedStores = new Map<ProfileId, SyncKeyValueStore>()

function chatHistoryStore(): SyncKeyValueStore {
  baseStore ??= createMMKVStore('sanquincena.chat')
  let scoped = scopedStores.get(activeChatProfile)
  if (!scoped) {
    scoped = createProfileScopedStore(baseStore, activeChatProfile, [CHAT_HISTORY_KEY])
    scopedStores.set(activeChatProfile, scoped)
  }
  return scoped
}

export function setActiveChatProfile(profileId: ProfileId): void {
  activeChatProfile = profileId
}

let generation = 0
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useChatGeneration() {
  return useSyncExternalStore(subscribe, () => generation)
}

/** Discard mounted sessions too, otherwise their next save restores erased turns. */
export function clearChatHistory(store = chatHistoryStore()): void {
  saveChatHistoryDocument(store, emptyChatHistoryDocument())
  generation++
  for (const listener of listeners) listener()
}

function newConversationId(nowISO: string): string {
  return `chat-${nowISO}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Creates or updates the active conversation. The title is locked once a real
 * user message exists: the live list trims old turns, and losing the first
 * message must not rename the conversation.
 */
export function saveActiveConversation(
  doc: ChatHistoryDocument,
  turns: readonly ChatStoredTurn[],
  nowISO: string,
): ChatHistoryDocument {
  const trimmed = turns.slice(-MAX_CONVERSATION_TURNS)
  if (trimmed.length === 0) {
    if (doc.active === null) return doc
    return { ...doc, active: null }
  }
  const existing = doc.active
  const keepTitle =
    existing !== null && existing.title.trim() !== '' && existing.title !== 'Consulta'
  return {
    ...doc,
    active: {
      id: existing?.id ?? newConversationId(nowISO),
      title: keepTitle ? existing.title : conversationTitleFromTurns(trimmed),
      startedAtISO: existing?.startedAtISO ?? nowISO,
      updatedAtISO: nowISO,
      turns: trimmed,
    },
  }
}

/** Moves the active conversation to the archive; the archive keeps its date. */
export function archiveActiveConversation(doc: ChatHistoryDocument): ChatHistoryDocument {
  const active = doc.active
  if (active === null || active.turns.length === 0) {
    return doc.active === null ? doc : { ...doc, active: null }
  }
  const archived = [active, ...doc.archived.filter((item) => item.id !== active.id)]
    .sort((a, b) => b.updatedAtISO.localeCompare(a.updatedAtISO))
    .slice(0, MAX_ARCHIVED_CONVERSATIONS)
  return { ...doc, active: null, archived }
}

/** Archives the current conversation and reopens an older one. */
export function loadArchivedConversation(
  doc: ChatHistoryDocument,
  id: string,
): { document: ChatHistoryDocument; conversation: ChatStoredConversation | null } {
  const conversation = doc.archived.find((item) => item.id === id)
  if (conversation === undefined) {
    return { document: doc, conversation: null }
  }
  // Remove the target before archiving the current conversation so the cap
  // cannot drop the row the person just selected.
  const withoutTarget: ChatHistoryDocument = {
    ...doc,
    archived: doc.archived.filter((item) => item.id !== id),
  }
  const archivedDoc = archiveActiveConversation(withoutTarget)
  return {
    document: { ...archivedDoc, active: conversation },
    conversation,
  }
}

export function deleteArchivedConversations(
  doc: ChatHistoryDocument,
  id?: string,
): ChatHistoryDocument {
  if (doc.archived.length === 0) return doc
  const archived = id === undefined ? [] : doc.archived.filter((item) => item.id !== id)
  return archived.length === doc.archived.length ? doc : { ...doc, archived }
}

export interface ChatHistory {
  active: ChatStoredConversation | null
  entries: ChatHistoryEntry[]
  saveActive: (turns: readonly ChatStoredTurn[]) => void
  archiveActive: (turns: readonly ChatStoredTurn[]) => void
  getArchived: (id: string) => ChatStoredConversation | null
  resumeArchived: (id: string) => ChatStoredConversation | null
  clearArchived: (id?: string) => void
}

export function useChatHistory(store?: SyncKeyValueStore): ChatHistory {
  const sessionGeneration = useRef(generation)
  const storeRef = useRef<SyncKeyValueStore | null>(null)
  if (storeRef.current === null) {
    storeRef.current = store ?? chatHistoryStore()
  }
  const [doc, setDoc] = useState<ChatHistoryDocument>(() =>
    loadChatHistoryDocument(storeRef.current!),
  )
  const docRef = useRef(doc)
  docRef.current = doc

  const commit = useCallback((next: ChatHistoryDocument) => {
    if (sessionGeneration.current !== generation || next === docRef.current) return
    docRef.current = next
    saveChatHistoryDocument(storeRef.current!, next)
    setDoc(next)
  }, [])

  const saveActive = useCallback(
    (turns: readonly ChatStoredTurn[]) => {
      commit(saveActiveConversation(docRef.current, turns, new Date().toISOString()))
    },
    [commit],
  )

  const archiveActive = useCallback(
    (turns: readonly ChatStoredTurn[]) => {
      const nowISO = new Date().toISOString()
      const withTurns = saveActiveConversation(docRef.current, turns, nowISO)
      commit(archiveActiveConversation(withTurns))
    },
    [commit],
  )

  const getArchived = useCallback(
    (id: string) => docRef.current.archived.find((item) => item.id === id) ?? null,
    [],
  )

  const resumeArchived = useCallback(
    (id: string) => {
      const { document, conversation } = loadArchivedConversation(docRef.current, id)
      if (conversation === null) return null
      commit(document)
      return conversation
    },
    [commit],
  )

  const clearArchived = useCallback(
    (id?: string) => {
      commit(deleteArchivedConversations(docRef.current, id))
    },
    [commit],
  )

  const entries = useMemo<ChatHistoryEntry[]>(
    () =>
      doc.archived.map((conversation) => ({
        id: conversation.id,
        title: conversation.title,
        updatedAtISO: conversation.updatedAtISO,
        turnCount: conversation.turns.length,
      })),
    [doc.archived],
  )

  return {
    active: doc.active,
    entries,
    saveActive,
    archiveActive,
    getArchived,
    resumeArchived,
    clearArchived,
  }
}
