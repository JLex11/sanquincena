import './mockNitro'
import { describe, expect, test } from 'bun:test'
import type { ChatHistoryEntry } from '../../../../../domain/chat/session'

const {
  historyCountLabel,
  historyEntryAccessibilityLabel,
  historyEntryDateISO,
  historyEntryDateLabel,
  historyTurnCountLabel,
} = await import('../../ConversationHistorySheet')

function makeEntry(overrides: Partial<ChatHistoryEntry> = {}): ChatHistoryEntry {
  return {
    id: 'chat-1',
    title: 'Gastos de diciembre',
    updatedAtISO: '2026-12-09T12:34:56.000Z',
    turnCount: 4,
    ...overrides,
  }
}

describe('history entry dates', () => {
  test('extracts the calendar day from a stored timestamp', () => {
    expect(historyEntryDateISO('2026-12-09T12:34:56.000Z')).toBe('2026-12-09')
    expect(historyEntryDateISO('2026-12-09')).toBe('2026-12-09')
  })

  test('formats the day in Spanish and degrades gracefully', () => {
    expect(historyEntryDateLabel('2026-12-09T12:34:56.000Z')).toBe('9 Dic 2026')
    expect(historyEntryDateLabel('not-a-date')).toBe('Fecha desconocida')
    expect(historyEntryDateLabel('2026-13-40T00:00:00.000Z')).toBe('Fecha desconocida')
    expect(historyEntryDateLabel('')).toBe('Fecha desconocida')
  })
})

describe('history turn and count labels', () => {
  test('pluralizes turn counts', () => {
    expect(historyTurnCountLabel(0)).toBe('0 turnos')
    expect(historyTurnCountLabel(1)).toBe('1 turno')
    expect(historyTurnCountLabel(4)).toBe('4 turnos')
    expect(historyTurnCountLabel(Number.NaN)).toBe('0 turnos')
    expect(historyTurnCountLabel(-3)).toBe('0 turnos')
  })

  test('pluralizes the saved conversation count', () => {
    expect(historyCountLabel(0)).toBe('0 conversaciones guardadas')
    expect(historyCountLabel(1)).toBe('1 conversación guardada')
    expect(historyCountLabel(3)).toBe('3 conversaciones guardadas')
  })
})

describe('history entry accessibility', () => {
  test('announces the title, date, turns and resume action', () => {
    const label = historyEntryAccessibilityLabel(makeEntry())
    expect(label).toContain('Gastos de diciembre')
    expect(label).toContain('9 Dic 2026')
    expect(label).toContain('4 turnos')
    expect(label).toContain('Reanudar')
  })
})
