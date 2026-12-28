import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { interpretChatMessage } from '../../chat/interpret'
import type { FinancialState } from '../../types'
import {
  extractPersonalCategoryAlias,
  extractPersonalEntityAlias,
  extractPersonalPocketAlias,
  MAX_PERSONAL_ALIASES,
  removePersonalAlias,
  resolvePersonalEntityAlias,
  upsertPersonalAlias,
} from '../personalAliases'

const TODAY = '2026-12-27'

function makeState(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state.pockets = [
    { id: 'operating', name: 'Operativa', balance: 500_000, rateEA: 0, createdAtISO: TODAY },
    { id: 'nequi', name: 'Nequi', balance: 250_000, rateEA: 0, createdAtISO: TODAY },
  ]
  return state
}

describe('personalAliases (Nivel 2)', () => {
  test('extracts personal category alias only for unknown terms', () => {
    const learned = extractPersonalCategoryAlias(
      {
        intent: 'create_movement',
        movementKind: 'expense',
        title: 'Arepazo',
        category: 'Comida',
        amount: 18_000,
      },
      1000,
    )
    expect(learned).toEqual({
      id: 'cat:arepazo',
      alias: 'arepazo',
      kind: 'category',
      target: 'Comida',
      hits: 1,
      createdAt: 1000,
      lastUsedAt: 1000,
    })

    // Built-in lexicon words are skipped
    expect(
      extractPersonalCategoryAlias({
        intent: 'create_movement',
        title: 'Almuerzo',
        category: 'Comida',
      }),
    ).toBeNull()
    expect(
      extractPersonalCategoryAlias({
        intent: 'create_movement',
        title: 'Corrientazo',
        category: 'Comida',
      }),
    ).toBeNull()
    expect(
      extractPersonalCategoryAlias({
        intent: 'create_movement',
        title: 'Uber',
        category: 'Transporte',
      }),
    ).toBeNull()

    // Stopwords are skipped
    expect(
      extractPersonalCategoryAlias({
        intent: 'create_movement',
        title: 'gasto',
        category: 'Variables',
      }),
    ).toBeNull()
  })

  test('extracts personal pocket nickname when built-in pocket matcher misses', () => {
    const state = makeState()
    const alias = extractPersonalPocketAlias('saldo de la negra', 'Nequi', state, 2000)
    expect(alias).toEqual({
      id: 'pocket:negra',
      alias: 'negra',
      kind: 'pocket',
      target: 'nequi',
      hits: 1,
      createdAt: 2000,
      lastUsedAt: 2000,
    })

    // Already recognized by built-in findPockets
    expect(extractPersonalPocketAlias('saldo de nequi', 'Nequi', state, 2000)).toBeNull()
  })

  test('injects personal aliases into interpretChatMessage end-to-end', () => {
    const state = makeState()
    const categoryAlias = extractPersonalCategoryAlias(
      {
        intent: 'create_movement',
        title: 'arepazo',
        category: 'Comida',
      },
      1000,
    )!
    const pocketAlias = extractPersonalPocketAlias('saldo de la negra', 'Nequi', state, 2000)!

    const expense = interpretChatMessage('gasté 18k en arepazo', {
      state,
      todayISO: TODAY,
      personalAliases: [categoryAlias, pocketAlias],
    })
    expect(expense.candidates[0]?.draft.category).toBe('Comida')

    const balance = interpretChatMessage('saldo de la negra', {
      state,
      todayISO: TODAY,
      personalAliases: [categoryAlias, pocketAlias],
    })
    expect(balance.query?.kind).toBe('balance')
    expect(balance.query?.pocketId).toBe('nequi')
  })

  test('supports upsert hit increment, LRU cap, and removal', () => {
    const base = {
      kind: 'category' as const,
      target: 'Comida',
      hits: 1,
    }
    let list = upsertPersonalAlias([], {
      ...base,
      id: 'cat:corrientazo',
      alias: 'corrientazo',
      createdAt: 1,
      lastUsedAt: 1,
    })
    list = upsertPersonalAlias(list, {
      ...base,
      id: 'cat:corrientazo',
      alias: 'corrientazo',
      createdAt: 5,
      lastUsedAt: 10,
    })
    expect(list).toHaveLength(1)
    expect(list[0]?.hits).toBe(2)
    expect(list[0]?.createdAt).toBe(1)

    for (let i = 0; i < MAX_PERSONAL_ALIASES + 5; i += 1) {
      list = upsertPersonalAlias(list, {
        ...base,
        id: `cat:a${i}`,
        alias: `alias${i}`,
        createdAt: 100 + i,
        lastUsedAt: 100 + i,
      })
    }
    expect(list).toHaveLength(MAX_PERSONAL_ALIASES)

    const removed = removePersonalAlias(list, list[0]!.id)
    expect(removed).toHaveLength(MAX_PERSONAL_ALIASES - 1)
  })

  test('learns and resolves personal entity nicknames', () => {
    const learned = extractPersonalEntityAlias('cuanto me debe el mono', 'Juan Pablo', 3000)
    expect(learned).toEqual({
      id: 'entity:mono',
      alias: 'mono',
      kind: 'entity',
      target: 'Juan Pablo',
      hits: 1,
      createdAt: 3000,
      lastUsedAt: 3000,
    })
    expect(extractPersonalEntityAlias('cuanto me debe pablo', 'Juan Pablo', 3000)).toBeNull()
    expect(resolvePersonalEntityAlias('mono', learned ? [learned] : [])).toBe('Juan Pablo')
    expect(resolvePersonalEntityAlias('otro', learned ? [learned] : [])).toBeUndefined()
  })
})
