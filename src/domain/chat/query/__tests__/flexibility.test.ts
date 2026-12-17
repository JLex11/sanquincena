import { describe, expect, test } from 'bun:test'
import { parseChatMessage } from '../../parse'
import { parseFollowUp } from '../followUp'
import { parseQueryPeriod } from '../period'
import type { QuerySpec } from '../types'

const TODAY = '2026-12-17'

describe('flexible periods (Fase 1)', () => {
  test('parses monthless current-month day ranges with explicit prepositions', () => {
    const p1 = parseQueryPeriod('del 5 al 12', TODAY)
    expect(p1).toEqual({
      id: 'custom',
      startISO: '2026-12-05',
      endISO: '2026-12-12',
      label: '5–12 dic',
      direction: 'past',
    })

    const p2 = parseQueryPeriod('entre el 3 y el 17', TODAY)
    expect(p2?.startISO).toBe('2026-12-03')
    expect(p2?.endISO).toBe('2026-12-17')
  })

  test('does not mistake money or unit ranges for day ranges', () => {
    expect(parseQueryPeriod('entre 5 y 10 mil', TODAY)).toBeNull()
    expect(parseQueryPeriod('de 3 a 6 cuotas', TODAY)).toBeNull()
  })

  test('parses anteayer, semana antepasada, ultimas N semanas and ultimos N meses', () => {
    expect(parseQueryPeriod('anteayer', TODAY)).toEqual({
      id: 'custom',
      startISO: '2026-12-15',
      endISO: '2026-12-15',
      label: 'Anteayer',
      direction: 'past',
    })
    expect(parseQueryPeriod('antier', TODAY)?.startISO).toBe('2026-12-15')

    const twoWeeksAgo = parseQueryPeriod('semana antepasada', TODAY)
    expect(twoWeeksAgo?.startISO).toBe('2026-11-30')
    expect(twoWeeksAgo?.endISO).toBe('2026-12-06')

    const last2Weeks = parseQueryPeriod('ultimas 2 semanas', TODAY)
    expect(last2Weeks?.startISO).toBe('2026-12-04')
    expect(last2Weeks?.endISO).toBe('2026-12-17')
    expect(last2Weeks?.label).toBe('Últimas 2 semanas')

    const last3Months = parseQueryPeriod('ultimos 3 meses', TODAY)
    expect(last3Months?.startISO).toBe('2026-10-01')
    expect(last3Months?.endISO).toBe('2026-12-17')
    expect(last3Months?.label).toBe('Últimos 3 meses')
  })
})

describe('orthogonal query parsing (Fase 1)', () => {
  test('keeps breakdown when combining grafica + por categoria + period', () => {
    const parsed = parseChatMessage('gráfica de gastos por categoría de la semana pasada', {
      todayISO: TODAY,
    })
    expect(parsed.query?.kind).toBe('breakdown')
    expect(parsed.query?.movementKind).toBe('expense')
    expect(parsed.query?.period?.id).toBe('last_week')
  })

  test('routes explicit list requests to events with their requested period', () => {
    const parsed = parseChatMessage('lista de gastos de la semana pasada', {
      todayISO: TODAY,
    })
    expect(parsed.query?.kind).toBe('events')
    expect(parsed.query?.movementKind).toBe('expense')
    expect(parsed.query?.period?.id).toBe('last_week')
  })

  test('allows query nouns with numeric day ranges without rejecting as registration', () => {
    const parsed = parseChatMessage('gastos del 5 al 12', { todayISO: TODAY })
    expect(parsed.query?.kind).toBe('movements')
    expect(parsed.query?.movementKind).toBe('expense')
    expect(parsed.query?.period?.startISO).toBe('2026-12-05')
    expect(parsed.query?.period?.endISO).toBe('2026-12-12')
  })
})

describe('flexible follow-ups (Fase 1)', () => {
  const BASE: QuerySpec = {
    kind: 'movements',
    movementKind: 'expense',
    scope: 'paid',
    period: {
      id: 'this_month',
      startISO: '2026-12-01',
      endISO: '2026-12-17',
      label: 'Diciembre',
      direction: 'current',
    },
  }

  test('accepts numeric periods in follow-ups while still rejecting money amounts', () => {
    const daysPatch = parseFollowUp('últimos 15 días', BASE, TODAY)
    expect(daysPatch?.period?.label).toBe('Últimos 15 días')

    const rangePatch = parseFollowUp('mejor del 5 al 12', BASE, TODAY)
    expect(rangePatch?.period?.startISO).toBe('2026-12-05')
    expect(rangePatch?.period?.endISO).toBe('2026-12-12')

    const weeksPatch = parseFollowUp('últimas 2 semanas', BASE, TODAY)
    expect(weeksPatch?.period?.label).toBe('Últimas 2 semanas')

    // Money amounts must still be rejected as follow-ups.
    expect(parseFollowUp('50 mil comida', BASE, TODAY)).toBeNull()
    expect(parseFollowUp('20k ayer', BASE, TODAY)).toBeNull()
  })

  test('switches cleanly to breakdown or events in a follow-up', () => {
    expect(parseFollowUp('por categoría', BASE, TODAY)).toEqual({ kind: 'breakdown' })
    expect(parseFollowUp('desglose', BASE, TODAY)).toEqual({ kind: 'breakdown' })
    expect(parseFollowUp('en lista', BASE, TODAY)).toEqual({ kind: 'events' })
  })

  test('clears stale comparison when patching period', () => {
    const comparing: QuerySpec = {
      ...BASE,
      compare: 'previous_period',
    }
    const patch = parseFollowUp('mejor la semana pasada', comparing, TODAY)
    expect(patch?.period?.id).toBe('last_week')
    expect(patch?.compare).toBeUndefined()
    expect('compare' in (patch ?? {})).toBe(true)
  })
})
