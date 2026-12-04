import { describe, expect, test } from 'bun:test'
import type { AnswerEvent } from '../../../../../domain/chat/query/types'
import {
  EVENT_PREVIEW_COUNT,
  eventAmountLabel,
  eventDateLabel,
  eventFilter,
  recordStatusBadgeTone,
  recordStatusLabel,
  scopeBadgeTone,
  scopeLabel,
  shareBarWidth,
  sharePercent,
} from '../answerLabels'

function makeEvent(overrides: Partial<AnswerEvent> = {}): AnswerEvent {
  return {
    key: 'event-1',
    dateISO: '2026-12-24',
    title: 'Mercado',
    category: 'Comida',
    amount: 45_000,
    kind: 'expense',
    source: 'rule',
    recordStatus: 'paid',
    unknownAmount: false,
    ...overrides,
  }
}

describe('answerLabels', () => {
  test('labels paid and registered scopes only', () => {
    expect(scopeLabel('paid')).toBe('Pagado')
    expect(scopeLabel('registered')).toBe('Registrado')
    expect(scopeLabel('all')).toBeUndefined()
    expect(scopeLabel(undefined)).toBeUndefined()
    expect(scopeBadgeTone('paid')).toBe('primary')
    expect(scopeBadgeTone('registered')).toBe('warning')
    expect(scopeBadgeTone('all')).toBeUndefined()
  })

  test('labels event record status', () => {
    expect(recordStatusLabel('paid')).toBe('Pagado')
    expect(recordStatusLabel('pending')).toBe('Pendiente')
    expect(recordStatusBadgeTone('paid')).toBe('primary')
    expect(recordStatusBadgeTone('pending')).toBe('warning')
  })

  test('signs event amounts by kind and hides unknown amounts', () => {
    expect(eventAmountLabel(makeEvent({ kind: 'expense', amount: 45_000 }))).toBe('-$45.000')
    expect(eventAmountLabel(makeEvent({ kind: 'income', amount: 45_000 }))).toBe('+$45.000')
    expect(eventAmountLabel(makeEvent({ amount: 0, kind: 'expense', unknownAmount: true }))).toBe(
      '—',
    )
  })

  test('formats short dates and marks estimated ones', () => {
    expect(eventDateLabel(makeEvent({ dateISO: '2026-12-04' }))).toBe('04 Dic')
    expect(eventDateLabel(makeEvent({ dateISO: '2026-12-04', estimatedDate: true }))).toBe(
      '04 Dic · est.',
    )
  })

  test('clamps shares for the bar and percentage label', () => {
    expect(sharePercent(0.333)).toBe(33)
    expect(sharePercent(1)).toBe(100)
    expect(sharePercent(1.4)).toBe(100)
    expect(sharePercent(-0.2)).toBe(0)
    expect(sharePercent(Number.NaN)).toBe(0)
    expect(shareBarWidth(0.333)).toBe('33.3%')
    expect(shareBarWidth(1)).toBe('100%')
    expect(shareBarWidth(2)).toBe('100%')
    expect(shareBarWidth(Number.NaN)).toBe('0%')
  })

  test('narrows an event filter to a single day and record status', () => {
    const base = {
      category: 'General',
      pocketId: 'operating' as const,
      scope: 'paid' as const,
    }
    const filter = eventFilter(
      makeEvent({
        category: 'Transporte',
        recordStatus: 'pending',
        kind: 'income',
        source: 'receivable',
        dateISO: '2026-12-31',
      }),
      base,
    )

    expect(filter).toEqual({
      category: 'Transporte',
      pocketId: 'operating',
      scope: 'registered',
      kind: 'income',
      source: 'receivable',
      period: { startISO: '2026-12-31', endISO: '2026-12-31' },
    })
  })

  test('keeps the five-row event preview contract', () => {
    expect(EVENT_PREVIEW_COUNT).toBe(5)
  })
})
