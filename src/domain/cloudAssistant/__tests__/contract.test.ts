import { describe, expect, test } from 'bun:test'
import { parseAndValidateCloudOutput } from '../contract'

describe('parseAndValidateCloudOutput', () => {
  test('accepts a query with custom ISO date range and merchant search', () => {
    const result = parseAndValidateCloudOutput(
      JSON.stringify({
        kind: 'query',
        query: {
          queryKind: 'movements',
          movementKind: 'expense',
          search: 'Rappi',
          startISO: '2026-12-25',
          endISO: '2026-12-25',
          periodLabel: 'Antier',
          category: null,
          pocket: '',
        },
      }),
    )

    expect(result.ok).toBe(true)
    if (result.ok && result.data.kind === 'query') {
      expect(result.data.query.queryKind).toBe('movements')
      expect(result.data.query.search).toBe('Rappi')
      expect(result.data.query.startISO).toBe('2026-12-25')
      expect(result.data.query.category).toBeUndefined()
      expect(result.data.query.pocket).toBeUndefined()
    }
  })

  test('accepts clarify output with suggestion queries and strips markdown fences', () => {
    const result = parseAndValidateCloudOutput(`\`\`\`json
{
  "kind": "clarify",
  "clarify": {
    "title": "¿Saldo o deudas?",
    "body": "En Colombia débito puede referirse a tu cuenta o a tus deudas.",
    "suggestions": [
      { "label": "Saldo operativa", "query": { "queryKind": "balance", "pocket": "Operativa" } },
      { "label": "Ver deudas", "query": { "queryKind": "debts" } }
    ]
  }
}
\`\`\``)

    expect(result.ok).toBe(true)
    if (result.ok && result.data.kind === 'clarify') {
      expect(result.data.suggestions?.length).toBe(2)
      expect(result.data.suggestions?.[1]?.query?.queryKind).toBe('debts')
    }
  })

  test('accepts valid movement action output', () => {
    const result = parseAndValidateCloudOutput({
      kind: 'action',
      action: {
        intent: 'create_movement',
        movementKind: 'expense',
        title: 'Almuerzo Corral',
        amount: 32000,
        category: 'Comida',
        dateISO: '2026-12-27',
        paid: true,
      },
    })

    expect(result.ok).toBe(true)
    if (result.ok && result.data.kind === 'action') {
      expect(result.data.action.amount).toBe(32000)
      expect(result.data.action.paid).toBe(true)
    }
  })

  test('rejects invalid ISO date, reversed range, non-positive amount, and unknown keys', () => {
    expect(
      parseAndValidateCloudOutput({
        kind: 'query',
        query: { queryKind: 'movements', startISO: '2026-02-30' },
      }).ok,
    ).toBe(false)

    expect(
      parseAndValidateCloudOutput({
        kind: 'query',
        query: { queryKind: 'movements', startISO: '2026-12-27', endISO: '2026-12-25' },
      }).ok,
    ).toBe(false)

    expect(
      parseAndValidateCloudOutput({
        kind: 'action',
        action: { intent: 'create_movement', amount: -5000 },
      }).ok,
    ).toBe(false)

    expect(
      parseAndValidateCloudOutput({
        kind: 'query',
        query: { queryKind: 'movements', bogus: true },
      }).ok,
    ).toBe(false)
  })
})
