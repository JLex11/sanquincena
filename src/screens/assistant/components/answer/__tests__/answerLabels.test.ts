import { describe, expect, test } from 'bun:test'
import type { AnswerEvent } from '../../../../../domain/chat/query/types'
import {
  canMarkEventPaid,
  EVENT_PREVIEW_COUNT,
  eventAmountLabel,
  eventDateLabel,
  eventFilter,
  eventScheduledLabel,
  eventStatusBadgeTone,
  eventStatusLabel,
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

describe('eventScheduledLabel', () => {
  test('labels a scheduled date that differs from the effective date', () => {
    expect(
      eventScheduledLabel(makeEvent({ dateISO: '2026-12-04', scheduledDateISO: '2026-12-01' })),
    ).toBe('Programado 01 Dic')
  })

  test('omits the label when the scheduled date matches the effective date', () => {
    expect(
      eventScheduledLabel(makeEvent({ dateISO: '2026-12-01', scheduledDateISO: '2026-12-01' })),
    ).toBeUndefined()
  })

  test('omits the label when the scheduled date is missing or invalid', () => {
    expect(eventScheduledLabel(makeEvent())).toBeUndefined()
    expect(
      eventScheduledLabel(makeEvent({ dateISO: '2026-12-04', scheduledDateISO: '01/12/2026' })),
    ).toBeUndefined()
    expect(
      eventScheduledLabel(makeEvent({ dateISO: '2026-12-04', scheduledDateISO: '2026-13-40' })),
    ).toBeUndefined()
  })
})

describe('canMarkEventPaid', () => {
  test('allows pending rule events', () => {
    expect(canMarkEventPaid(makeEvent({ recordStatus: 'pending', source: 'rule' }))).toBe(true)
  })

  test('rejects paid rule events and non-rule sources', () => {
    expect(canMarkEventPaid(makeEvent({ recordStatus: 'paid', source: 'rule' }))).toBe(false)
    expect(canMarkEventPaid(makeEvent({ recordStatus: 'pending', source: 'debt' }))).toBe(false)
    expect(canMarkEventPaid(makeEvent({ recordStatus: 'pending', source: 'receivable' }))).toBe(
      false,
    )
  })

  test('rejects events without a key', () => {
    expect(canMarkEventPaid(makeEvent({ recordStatus: 'pending', source: 'rule', key: '' }))).toBe(
      false,
    )
    expect(
      canMarkEventPaid(makeEvent({ recordStatus: 'pending', source: 'rule', key: '   ' })),
    ).toBe(false)
  })
})

describe('eventStatusLabel', () => {
  test('labels overdue pending events as Atrasado', () => {
    expect(eventStatusLabel(makeEvent({ recordStatus: 'pending' }))).toBe('Pendiente')
    expect(eventStatusLabel(makeEvent({ recordStatus: 'pending', overdue: true }))).toBe('Atrasado')
    expect(eventStatusLabel(makeEvent({ recordStatus: 'paid' }))).toBe('Pagado')
  })

  test('never labels a paid event as overdue', () => {
    expect(eventStatusLabel(makeEvent({ recordStatus: 'paid', overdue: true }))).toBe('Pagado')
  })

  test('uses the error tone only for overdue pending events', () => {
    expect(eventStatusBadgeTone(makeEvent({ recordStatus: 'paid' }))).toBe('primary')
    expect(eventStatusBadgeTone(makeEvent({ recordStatus: 'pending' }))).toBe('warning')
    expect(eventStatusBadgeTone(makeEvent({ recordStatus: 'pending', overdue: true }))).toBe(
      'error',
    )
    expect(eventStatusBadgeTone(makeEvent({ recordStatus: 'paid', overdue: true }))).toBe('primary')
  })
})

describe('canMarkEventPaid · overdue', () => {
  test('keeps the mark-paid action for overdue rules', () => {
    expect(
      canMarkEventPaid(makeEvent({ recordStatus: 'pending', source: 'rule', overdue: true })),
    ).toBe(true)
  })
})
