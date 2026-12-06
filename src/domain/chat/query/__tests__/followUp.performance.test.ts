import { describe, expect, test } from 'bun:test'
import { parseFollowUp } from '../followUp'
import type { QuerySpec } from '../types'

const TODAY = '2026-12-05'

const BASE: QuerySpec = {
  kind: 'movements',
  movementKind: 'expense',
  scope: 'paid',
  period: {
    id: 'this_month',
    startISO: '2026-12-01',
    endISO: '2026-12-05',
    label: 'Diciembre',
    direction: 'current',
  },
  category: 'Comida',
}

describe('parseFollowUp — bordes y estabilidad', () => {
  test('empty, whitespace and emoji are not follow-ups', () => {
    expect(parseFollowUp('', BASE, TODAY)).toBeNull()
    expect(parseFollowUp('   ', BASE, TODAY)).toBeNull()
    expect(parseFollowUp('🍔', BASE, TODAY)).toBeNull()
  })

  test('a new registration is never a follow-up', () => {
    expect(parseFollowUp('gasté 45 mil', BASE, TODAY)).toBeNull()
    expect(parseFollowUp('pague el arriendo ayer', BASE, TODAY)).toBeNull()
  })

  test('comparison strips its target and keeps the category', () => {
    expect(parseFollowUp('compáralo con el mes pasado en comida', BASE, TODAY)).toEqual({
      compare: 'previous_period',
      category: 'Comida',
    })
    expect(
      parseFollowUp('compáralo con el mismo mes del año pasado en transporte', BASE, TODAY),
    ).toEqual({ compare: 'same_period_last_year', category: 'Transporte' })
  })

  test('repeated calls with the same input are identical', () => {
    const text = 'compáralo con el mismo mes del año pasado en comida'
    expect(parseFollowUp(text, BASE, TODAY)).toEqual(parseFollowUp(text, BASE, TODAY))
  })

  test('a 10 KB registration-like text is rejected quickly and safely', () => {
    const text = 'gasté 45 mil en comida '.repeat(500)
    expect(parseFollowUp(text, BASE, TODAY)).toBeNull()
  })
})
