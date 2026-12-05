import { describe, expect, test } from 'bun:test'
import { parseFollowUp } from '../followUp'
import type { QuerySpec } from '../types'

const TODAY = '2026-12-04'

const BASE: QuerySpec = {
  kind: 'movements',
  movementKind: 'expense',
  scope: 'paid',
  period: {
    id: 'this_month',
    startISO: '2026-12-01',
    endISO: '2026-12-04',
    label: 'Diciembre',
    direction: 'current',
  },
  category: 'Comida',
}

function patch(text: string, lastQuery: QuerySpec = BASE): Partial<QuerySpec> | null {
  return parseFollowUp(text, lastQuery, TODAY)
}

function merged(text: string, lastQuery: QuerySpec = BASE): QuerySpec | null {
  const result = patch(text, lastQuery)
  return result === null ? null : { ...lastQuery, ...result }
}

describe('parseFollowUp: eligibility', () => {
  test('only follows up movement-style queries', () => {
    for (const kind of ['movements', 'breakdown', 'trend', 'events', 'upcoming'] as const) {
      expect(patch('y el mes pasado', { ...BASE, kind })).not.toBeNull()
    }

    for (const kind of ['balance', 'debts', 'receivables', 'projection'] as const) {
      expect(patch('y el mes pasado', { ...BASE, kind })).toBeNull()
    }
  })
})

describe('parseFollowUp: period', () => {
  test('moves to the previous month without losing other filters', () => {
    const result = patch('y el mes pasado')

    expect(result?.period).toEqual({
      id: 'last_month',
      startISO: '2026-11-01',
      endISO: '2026-11-30',
      label: 'Mes pasado',
      direction: 'past',
    })
    expect(result).not.toHaveProperty('scope')
    expect(result).not.toHaveProperty('category')
    expect(result).not.toHaveProperty('movementKind')

    const combined = merged('y el mes pasado')
    expect(combined?.scope).toBe('paid')
    expect(combined?.category).toBe('Comida')
    expect(combined?.movementKind).toBe('expense')
  })
})

describe('parseFollowUp: category and pocket', () => {
  test('patches the category without replacing the period', () => {
    const result = patch('y en comida')
    expect(result).toEqual({ category: 'Comida' })
    expect(result).not.toHaveProperty('period')

    const combined = merged('y en comida')
    expect(combined?.period).toEqual(BASE.period)
  })

  test('reads a bare category after "solo"', () => {
    expect(patch('solo transporte')).toEqual({ category: 'Transporte' })
  })

  test('patches the pocket from a pocket alias', () => {
    expect(patch('y en la remunerada')).toEqual({ pocketId: 'remunerated' })
  })
})

describe('parseFollowUp: scope', () => {
  test('"solo lo pagado" narrows to paid', () => {
    expect(patch('solo lo pagado')).toEqual({ scope: 'paid' })
  })

  test('"incluye pendientes" widens to all', () => {
    expect(patch('incluye pendientes')).toEqual({ scope: 'all' })
  })

  test('"y los pendientes" switches to registered', () => {
    expect(patch('y los pendientes')).toEqual({ scope: 'registered' })
  })

  test('"solo pendientes" also reads as registered', () => {
    expect(patch('solo pendientes')).toEqual({ scope: 'registered' })
  })
})

describe('parseFollowUp: movement kind', () => {
  test('"y los ingresos" switches to income', () => {
    expect(patch('y los ingresos')).toEqual({ movementKind: 'income' })
  })

  test('"solo gastos" switches to expense', () => {
    expect(patch('solo gastos')).toEqual({ movementKind: 'expense' })
  })
})

describe('parseFollowUp: kind', () => {
  test('"grafico" and "tendencia" switch to a trend', () => {
    expect(patch('grafico')).toEqual({ kind: 'trend' })
    expect(patch('tendencia')).toEqual({ kind: 'trend' })
  })

  test('"muéstrame los movimientos" switches to events', () => {
    expect(patch('muéstrame los movimientos')).toEqual({ kind: 'events' })
  })

  test('keeps the existing movement kind when switching views', () => {
    const combined = merged('grafico')
    expect(combined?.kind).toBe('trend')
    expect(combined?.movementKind).toBe('expense')
  })

  test('leaves comparison mode when switching to a list or chart', () => {
    const comparing: QuerySpec = { ...BASE, compare: 'previous_period' }
    expect(patch('muéstrame los movimientos', comparing)).toEqual({
      kind: 'events',
      compare: undefined,
    })
    expect(patch('grafico', comparing)).toEqual({ kind: 'trend', compare: undefined })
  })
})

describe('parseFollowUp: comparison', () => {
  test('"compáralo con el mes anterior" compares, it does not change the period', () => {
    const result = patch('compáralo con el mes anterior')
    expect(result).toEqual({ compare: 'previous_period' })
    expect(result).not.toHaveProperty('period')
  })

  test('"compáralo con el mismo mes del año pasado" compares year over year', () => {
    expect(patch('compáralo con el mismo mes del año pasado')).toEqual({
      compare: 'same_period_last_year',
    })
  })

  test('accepts "frente al" as a comparison marker', () => {
    expect(patch('frente al mes pasado')).toEqual({ compare: 'previous_period' })
  })

  test('combines a comparison with another patch', () => {
    const result = patch('compáralo con el mes pasado en comida')
    expect(result?.compare).toBe('previous_period')
    expect(result?.category).toBe('Comida')
    expect(result).not.toHaveProperty('period')
  })
})

describe('parseFollowUp: combined patches', () => {
  test('"y el mes pasado en comida" patches period and category', () => {
    const result = patch('y el mes pasado en comida')
    expect(result?.period?.id).toBe('last_month')
    expect(result?.period?.startISO).toBe('2026-11-01')
    expect(result?.period?.endISO).toBe('2026-11-30')
    expect(result?.category).toBe('Comida')
  })
})

describe('parseFollowUp: unsafe input returns null', () => {
  test('rejects registrations with an amount', () => {
    expect(patch('gasté 50 mil en comida')).toBeNull()
  })

  test('rejects registration verbs', () => {
    expect(patch('anota mercado')).toBeNull()
    expect(patch('pagué el arriendo')).toBeNull()
  })

  test('rejects a bare registration-like fragment', () => {
    expect(patch('compra pan')).toBeNull()
    expect(patch('pago arriendo')).toBeNull()
  })

  test('rejects a category introduced as a new item', () => {
    expect(patch('y el arriendo')).toBeNull()
  })

  test('rejects empty input', () => {
    expect(patch('')).toBeNull()
    expect(patch('   ')).toBeNull()
  })

  test('does not treat a full question as a follow-up', () => {
    expect(patch('cuánto gasté en comida')).toBeNull()
    expect(patch('qué pagos vienen')).toBeNull()
    expect(patch('cómo voy')).toBeNull()
  })

  test('has no opinion on unsupported query kinds', () => {
    expect(patch('y el mes pasado', { kind: 'balance' })).toBeNull()
  })
})

describe('parseFollowUp: preservation', () => {
  test('patching the scope keeps the period and category', () => {
    const combined = merged('solo lo pagado')
    expect(combined?.scope).toBe('paid')
    expect(combined?.period).toEqual(BASE.period)
    expect(combined?.category).toBe('Comida')
  })

  test('patching the period keeps the scope and category', () => {
    const combined = merged('y el mes pasado')
    expect(combined?.period?.id).toBe('last_month')
    expect(combined?.scope).toBe('paid')
    expect(combined?.category).toBe('Comida')
  })

  test('never mutates the previous query', () => {
    const before = JSON.stringify(BASE)
    patch('y el mes pasado en comida')
    patch('solo lo pagado')
    expect(JSON.stringify(BASE)).toBe(before)
  })
})
