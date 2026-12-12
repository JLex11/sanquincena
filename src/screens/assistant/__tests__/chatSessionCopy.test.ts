import { describe, expect, test } from 'bun:test'
import { parseChatMessage } from '../../../domain/chat/parse'
import {
  clarifyChipOptions,
  clarifyProgress,
  clarifySlotPlaceholder,
  hasUsefulParse,
  missingSlotCopy,
  unavailableIntentCopy,
} from '../chatSessionCopy'

const options = { todayISO: '2026-12-04' }

describe('clarifyProgress', () => {
  test('counts only understood fields and the remaining slots', () => {
    const draft = parseChatMessage('almuerzo 45 mil', options).candidates[0]!.draft
    const progress = clarifyProgress(
      {
        ...draft,
        title: 'Almuerzo',
        provenance: {
          title: 'explicit',
          amount: 'explicit',
          pocket: 'default',
          category: 'history',
        },
      },
      ['startDate', 'frequency'],
      'Operativa',
    )
    expect(progress.completed).toBe(2)
    expect(progress.total).toBe(4)
    expect(progress.summary).toContain('Almuerzo')
    expect(progress.summary).toContain('45.000')
    expect(progress.summary).not.toContain('Operativa')
  })
  test('does not count a missing field as confirmed', () => {
    expect(clarifyProgress(undefined, ['amount'])).toEqual({ summary: '', completed: 0, total: 1 })
  })
})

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

describe('clarifyChipOptions', () => {
  test('offers relative dates for a missing start date', () => {
    expect(clarifyChipOptions('startDate').map((chip) => chip.label)).toEqual([
      'Hoy',
      'Ayer',
      'Mañana',
    ])
    expect(clarifyChipOptions('startDate').map((chip) => chip.insertText)).toEqual([
      'hoy',
      'ayer',
      'mañana',
    ])
  })

  test('offers a one-off, monthly and semimonthly choice for frequency', () => {
    expect(clarifyChipOptions('frequency').map((chip) => chip.label)).toEqual([
      'Una vez',
      'Cada mes',
      'Quincenal',
    ])
  })

  test('amount and title focus the composer with a slot placeholder', () => {
    expect(clarifyChipOptions('amount')[0]?.insertText).toBeUndefined()
    expect(clarifyChipOptions('amount')[0]?.placeholder).toBe('Ej.: 45 mil')
    expect(clarifyChipOptions('title')[0]?.placeholder).toBe('Ej.: almuerzo')
    expect(clarifySlotPlaceholder('amount')).toContain('45')
  })
})

describe('unavailableIntentCopy', () => {
  test('does not contradict the transfer handoff card', () => {
    const copy = unavailableIntentCopy('transfer_pockets')
    expect(copy.title).not.toContain('Todavía no puedo transferir')
    expect(copy.body).toContain('cuánto')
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
