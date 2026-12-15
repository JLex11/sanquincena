import { describe, expect, test } from 'bun:test'
import {
  type ChatHistoryDocument,
  type ChatStoredTurn,
  MAX_ARCHIVED_CONVERSATIONS,
} from '../../domain/chat/session'
import {
  emptyChatHistoryDocument,
  loadChatHistoryDocument,
  saveChatHistoryDocument,
} from '../../storage/chatHistoryRepository'
import { createMemoryStore } from '../../storage/kv'
import {
  archiveActiveConversation,
  clearChatHistory,
  deleteArchivedConversations,
  loadArchivedConversation,
  saveActiveConversation,
} from '../chatHistory'

const NOW = '2026-12-06T12:00:00.000Z'
const LATER = '2026-12-06T13:00:00.000Z'

function userTurn(id: string, text: string): ChatStoredTurn {
  return { id, kind: 'user', text }
}

function activeDocument(text: string, nowISO = NOW): ChatHistoryDocument {
  return saveActiveConversation(emptyChatHistoryDocument(), [userTurn('t1', text)], nowISO)
}

describe('history deletion', () => {
  const archived = archiveActiveConversation(activeDocument('A'))
  const second = archiveActiveConversation(
    saveActiveConversation(archived, [userTurn('b', 'B')], LATER),
  )
  const doc = saveActiveConversation(second, [userTurn('c', 'C')], LATER)

  test('reset clears both archived and current conversations after reopening', () => {
    const store = createMemoryStore()
    saveChatHistoryDocument(store, doc)
    expect(loadChatHistoryDocument(store).archived).toHaveLength(2)
    expect(loadChatHistoryDocument(store).active?.title).toBe('C')
    clearChatHistory(store)
    expect(loadChatHistoryDocument(store)).toEqual(emptyChatHistoryDocument())
  })

  test('targeted deletion preserves the other conversations and the active one', () => {
    const next = deleteArchivedConversations(doc, archived.archived[0]!.id)
    expect(next.archived.map((entry) => entry.title)).toEqual(['B'])
    expect(next.active).toBe(doc.active)
    expect(deleteArchivedConversations(next, 'missing')).toBe(next)
  })
})

describe('saveActiveConversation', () => {
  test('creates the active conversation and derives its title', () => {
    const doc = activeDocument('Gasté 45.000 en almuerzo')
    expect(doc.active).toMatchObject({
      title: 'Gasté 45.000 en almuerzo',
      startedAtISO: NOW,
      updatedAtISO: NOW,
    })
    expect(doc.active?.id.startsWith('chat-')).toBe(true)
    expect(doc.archived).toEqual([])
  })

  test('reuses id and start date, and locks the title after the first message', () => {
    const first = activeDocument('Primer mensaje')
    const second = saveActiveConversation(first, [userTurn('t2', 'Otro mensaje')], LATER)

    expect(second.active?.id).toBe(first.active?.id)
    expect(second.active?.startedAtISO).toBe(NOW)
    expect(second.active?.updatedAtISO).toBe(LATER)
    expect(second.active?.title).toBe('Primer mensaje')
  })

  test('clears the active conversation when there are no turns', () => {
    const doc = activeDocument('Hola')
    expect(saveActiveConversation(doc, [], LATER).active).toBeNull()
  })

  test('returns the same doc when there is nothing to clear', () => {
    const empty = emptyChatHistoryDocument()
    expect(saveActiveConversation(empty, [], LATER)).toBe(empty)
  })
})

describe('archiveActiveConversation', () => {
  test('moves the active conversation to the archive', () => {
    const doc = activeDocument('Hola')
    const archived = archiveActiveConversation(doc)

    expect(archived.active).toBeNull()
    expect(archived.archived).toHaveLength(1)
    expect(archived.archived[0]!.id).toBe(doc.active!.id)
  })

  test('keeps at most MAX_ARCHIVED_CONVERSATIONS, newest first', () => {
    let doc = emptyChatHistoryDocument()
    for (let index = 0; index < MAX_ARCHIVED_CONVERSATIONS + 4; index += 1) {
      const nowISO = new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString()
      doc = saveActiveConversation(doc, [userTurn(`t${index}`, `Mensaje ${index}`)], nowISO)
      doc = archiveActiveConversation(doc)
    }

    expect(doc.archived).toHaveLength(MAX_ARCHIVED_CONVERSATIONS)
    const dates = doc.archived.map((item) => item.updatedAtISO)
    expect(dates).toEqual([...dates].sort((a, b) => b.localeCompare(a)))
  })
})

describe('loadArchivedConversation', () => {
  test('archives the current conversation and reopens the selected one', () => {
    let doc = activeDocument('Anterior')
    doc = archiveActiveConversation(doc)
    doc = saveActiveConversation(doc, [userTurn('t2', 'Actual')], LATER)
    const previousId = doc.archived[0]!.id

    const result = loadArchivedConversation(doc, previousId)

    expect(result.conversation?.id).toBe(previousId)
    expect(result.document.active?.id).toBe(previousId)
    expect(result.document.archived.map((item) => item.id)).not.toContain(previousId)
    expect(result.document.archived[0]?.title).toBe('Actual')
  })

  test('does not archive anything when the id is unknown', () => {
    const doc = activeDocument('Hola')
    const result = loadArchivedConversation(doc, 'missing')

    expect(result.conversation).toBeNull()
    expect(result.document).toBe(doc)
  })
})

describe('deleteArchivedConversations', () => {
  test('clears the archive and keeps the active conversation', () => {
    let doc = activeDocument('Anterior')
    doc = archiveActiveConversation(doc)
    doc = saveActiveConversation(doc, [userTurn('t2', 'Actual')], LATER)

    const cleared = deleteArchivedConversations(doc)
    expect(cleared.archived).toEqual([])
    expect(cleared.active?.title).toBe('Actual')
  })
})
