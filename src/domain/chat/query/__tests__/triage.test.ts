import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { daysInTwelveMonthHorizon } from '../../../format'
import { projectCashFlow } from '../../../projection'
import type { TriageSnapshot } from '../types'
import { interpretChatMessage } from '../../interpret'

const TODAY = '2026-12-09'

function fixture() {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  const operating = state.pockets.find((pocket) => pocket.id === 'operating')
  if (operating) operating.balance = 1_000_000
  const projection = projectCashFlow(state, {
    startDateISO: TODAY,
    horizonDays: daysInTwelveMonthHorizon(TODAY),
  })
  return { state, projection }
}

function triage(overrides: Partial<TriageSnapshot> = {}): TriageSnapshot {
  return {
    inboxLoaded: true,
    receiptsLoaded: true,
    inbox: [
      { id: 'i1', title: 'Bancolombia', amount: 45_000, dateISO: '2026-12-08', status: 'review' },
      { id: 'i2', title: 'Nequi', amount: 10_000, dateISO: '2026-12-07', status: 'pending' },
      { id: 'i3', title: 'Davivienda', amount: 20_000, dateISO: '2026-12-06', status: 'pending' },
      {
        id: 'i4',
        title: 'Banco de Bogotá',
        amount: 30_000,
        dateISO: '2026-12-05',
        status: 'pending',
      },
    ],
    receipts: [
      { id: 'r1', title: 'Éxito', amount: 120_000, dateISO: '2026-12-09', status: 'review' },
    ],
    ...overrides,
  }
}

function interpret(text: string, snapshot: TriageSnapshot | null = triage()) {
  const { state, projection } = fixture()
  return interpretChatMessage(text, {
    state,
    todayISO: TODAY,
    projection,
    triage: snapshot ?? undefined,
  })
}

describe('triage queries', () => {
  test('answers the inbox chip prompt with a preview and a review caption', () => {
    const result = interpret('¿Qué mensajes tengo en la bandeja?')
    expect(result.parsed.intent).toBe('query_inbox')
    expect(result.query?.kind).toBe('inbox')
    expect(result.answer?.kind).toBe('inbox')
    if (result.answer?.kind === 'inbox') {
      expect(result.answer.total).toBe(4)
      expect(result.answer.items.map((item) => item.id)).toEqual(['i1', 'i2', 'i3'])
      expect(result.answer.hasMore).toBe(true)
      expect(result.answer.caption).toBe('4 mensajes por revisar · 1 requiere revisión')
    }
  })

  test('answers the receipts chip prompt', () => {
    const result = interpret('¿Qué comprobantes tengo por revisar?')
    expect(result.parsed.intent).toBe('query_receipts')
    expect(result.query?.kind).toBe('receipts')
    expect(result.answer?.kind).toBe('receipts')
    if (result.answer?.kind === 'receipts') {
      expect(result.answer.total).toBe(1)
      expect(result.answer.items[0]?.title).toBe('Éxito')
      expect(result.answer.hasMore).toBe(false)
    }
  })

  test('routes pending wording by noun: mensaje/comprobante stay triage, bare pending is upcoming', () => {
    expect(interpret('¿Qué mensaje sigue pendiente?').query?.kind).toBe('inbox')
    expect(interpret('¿Qué comprobante sigue pendiente?').query?.kind).toBe('receipts')
    expect(interpret('¿Qué sigue pendiente?').query?.kind).toBe('upcoming')
    expect(interpret('¿Qué tengo pendiente?').query?.kind).toBe('upcoming')
  })

  test('answers empty snapshots with zero totals instead of failing', () => {
    const empty = interpret('¿Qué mensajes tengo en la bandeja?', triage({ inbox: [] }))
    expect(empty.answer?.kind).toBe('inbox')
    if (empty.answer?.kind === 'inbox') {
      expect(empty.answer.total).toBe(0)
      expect(empty.answer.items).toEqual([])
      expect(empty.answer.caption).toBe('Nada por revisar en la bandeja.')
    }
  })

  test('clarifies while the snapshot is missing or still loading', () => {
    expect(interpret('¿Qué mensajes tengo en la bandeja?', null).answer?.kind).toBe('clarify')
    expect(
      interpret('¿Qué comprobantes tengo por revisar?', triage({ receiptsLoaded: false })).answer
        ?.kind,
    ).toBe('clarify')
  })
})
