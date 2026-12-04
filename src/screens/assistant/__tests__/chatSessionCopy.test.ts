import { describe, expect, test } from 'bun:test'
import { parseChatMessage } from '../../../domain/chat/parse'
import { hasUsefulParse, missingSlotCopy } from '../chatSessionCopy'

const options = { todayISO: '2026-12-04' }

describe('hasUsefulParse', () => {
  test('ignores a stray keystroke without entities', () => {
    expect(hasUsefulParse(parseChatMessage('g', options), 'g')).toBe(false)
  })

  test('shows suggestions as soon as there is a kind, amount or category', () => {
    expect(hasUsefulParse(parseChatMessage('gaste', options), 'gaste')).toBe(true)
    expect(hasUsefulParse(parseChatMessage('45 mil', options), '45 mil')).toBe(true)
    expect(hasUsefulParse(parseChatMessage('arriendo', options), 'arriendo')).toBe(true)
  })

  test('falls back to a minimum length for unknown titles', () => {
    expect(hasUsefulParse(parseChatMessage('abcdefg', options), 'abcdefg')).toBe(false)
    expect(hasUsefulParse(parseChatMessage('abcdefgh', options), 'abcdefgh')).toBe(true)
  })
})

describe('missingSlotCopy', () => {
  test('explains every blocking slot in Spanish', () => {
    expect(missingSlotCopy('amount').title).toBe('Falta el monto')
    expect(missingSlotCopy('title').title).toBe('Falta el nombre')
    expect(missingSlotCopy('startDate').title).toBe('Falta la fecha')
    expect(missingSlotCopy('frequency').title).toBe('Falta la frecuencia')
    expect(missingSlotCopy('category').title).toBe('Falta la categoría')
    expect(missingSlotCopy('pocket').title).toBe('Falta el bolsillo')
    expect(missingSlotCopy('kind').title).toBe('Falta el tipo')
  })
})
