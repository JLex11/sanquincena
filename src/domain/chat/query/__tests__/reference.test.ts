import { describe, expect, test } from 'bun:test'
import { resolveQueryReference } from '../reference'
import type { QueryPeriod, QuerySpec } from '../types'

const TODAY = '2026-12-04'

function period(
  id: QueryPeriod['id'],
  startISO: string,
  endISO: string,
  label: string,
  direction: QueryPeriod['direction'] = 'current',
): QueryPeriod {
  return { id, startISO, endISO, label, direction }
}

function spec(overrides: Partial<QuerySpec> = {}): QuerySpec {
  return {
    kind: 'movements',
    movementKind: 'expense',
    scope: 'paid',
    period: period('this_month', '2026-12-01', TODAY, 'Diciembre'),
    category: 'Comida',
    ...overrides,
  }
}

const NOVEMBER = spec({
  period: period('last_month', '2026-11-01', '2026-11-30', 'Mes pasado', 'past'),
})

describe('resolveQueryReference: recall', () => {
  test('returns the query two turns back', () => {
    const history = [spec(), NOVEMBER]
    expect(resolveQueryReference('vuelve a la anterior', history, TODAY)).toEqual({
      kind: 'recall',
      query: NOVEMBER,
    })
  })

  test('accepts the full phrase and politeness variants', () => {
    const history = [spec(), NOVEMBER]
    for (const text of [
      'vuelve a la consulta anterior',
      'regresa a la anterior',
      'la anterior',
      'lo anterior',
      'muéstrame la anterior',
      'y la anterior por favor',
    ]) {
      expect(resolveQueryReference(text, history, TODAY)).toEqual({
        kind: 'recall',
        query: NOVEMBER,
      })
    }
  })

  test('needs a second history entry', () => {
    expect(resolveQueryReference('la anterior', [spec()], TODAY)).toBeNull()
    expect(resolveQueryReference('la anterior', [], TODAY)).toBeNull()
  })
})

describe('resolveQueryReference: events', () => {
  test('reads the last query as a movement list', () => {
    const last = spec({ compare: 'previous_period' })
    const result = resolveQueryReference('muéstrame eso', [last], TODAY)

    expect(result?.kind).toBe('events')
    if (result?.kind !== 'events') return
    expect(result.query.kind).toBe('events')
    expect(result.query.compare).toBeUndefined()
    expect(result.query.period).toEqual(last.period)
    expect(result.query.category).toBe('Comida')
  })

  test('accepts every reference-only phrase', () => {
    for (const text of [
      'eso',
      'muéstrame eso',
      'ver eso',
      'detalle de eso',
      'los movimientos de eso',
    ]) {
      const result = resolveQueryReference(text, [spec()], TODAY)
      expect(result?.kind).toBe('events')
      if (result?.kind === 'events') expect(result.query.kind).toBe('events')
    }
  })

  test('rejects a last query that is not movement-style', () => {
    expect(resolveQueryReference('eso', [spec({ kind: 'balance' })], TODAY)).toBeNull()
    expect(resolveQueryReference('eso', [], TODAY)).toBeNull()
  })

  test('never mutates the history entry', () => {
    const last = spec({ compare: 'previous_period' })
    const before = JSON.stringify(last)
    resolveQueryReference('eso', [last], TODAY)
    expect(JSON.stringify(last)).toBe(before)
  })
})

describe('resolveQueryReference: compare_previous', () => {
  test('compares the last two movement queries', () => {
    const current = spec()
    const result = resolveQueryReference('compáralo con la anterior', [current, NOVEMBER], TODAY)

    expect(result).toEqual({
      kind: 'compare_previous',
      current,
      previous: NOVEMBER,
    })
  })

  test('accepts every comparison phrase', () => {
    const history = [spec(), NOVEMBER]
    for (const text of [
      'compara con la anterior',
      'compáralo con la anterior',
      'compáralo con la consulta anterior',
      'comparado con la anterior',
      'frente a la anterior',
      'versus la anterior',
      'contra la anterior',
    ]) {
      const result = resolveQueryReference(text, history, TODAY)
      expect(result?.kind).toBe('compare_previous')
    }
  })

  test('needs two movement-style entries', () => {
    expect(resolveQueryReference('compáralo con la anterior', [spec()], TODAY)).toBeNull()
    expect(
      resolveQueryReference(
        'compáralo con la anterior',
        [spec(), spec({ kind: 'balance' })],
        TODAY,
      ),
    ).toBeNull()
    expect(
      resolveQueryReference(
        'compáralo con la anterior',
        [spec({ kind: 'debts' }), NOVEMBER],
        TODAY,
      ),
    ).toBeNull()
  })
})

describe('resolveQueryReference: safety', () => {
  test('rejects amounts and registration verbs', () => {
    const history = [spec(), NOVEMBER]
    expect(resolveQueryReference('gasté 50 mil', history, TODAY)).toBeNull()
    expect(resolveQueryReference('anota la anterior', history, TODAY)).toBeNull()
    expect(resolveQueryReference('pagué eso', history, TODAY)).toBeNull()
    expect(resolveQueryReference('registra la anterior', history, TODAY)).toBeNull()
    expect(resolveQueryReference('', history, TODAY)).toBeNull()
  })

  test('does not steal period comparisons from followUp', () => {
    const history = [spec(), NOVEMBER]
    expect(resolveQueryReference('compáralo con el mes anterior', history, TODAY)).toBeNull()
    expect(resolveQueryReference('compáralo con el mes pasado', history, TODAY)).toBeNull()
    expect(resolveQueryReference('y el mes pasado', history, TODAY)).toBeNull()
  })
})
