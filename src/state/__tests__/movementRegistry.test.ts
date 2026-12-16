import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import { createMemoryStore, type SyncKeyValueStore } from '../../storage/kv'
import { collectionIdsForReceipt, previouslyLinkedPaymentCount } from '../availableCollectionLinks'
import {
  clearMovementRegistry,
  clearRegisteredMovementsByKind,
  findRegisteredDuplicate,
  MOVEMENT_REGISTRY_KEY,
  MOVEMENT_REGISTRY_MAX_ENTRIES,
  type MovementRegistryDeps,
  type RegisteredMovementInput,
  recordRegisteredMovement,
  registeredCollectionIds,
  removeRegisteredCollection,
  removeRegisteredMovement,
} from '../movementRegistry'

const NOW = '2026-12-05T12:00:00.000Z'
const NOW_MS = Date.parse(NOW)
const DAY_MS = 86_400_000

interface Harness {
  store: SyncKeyValueStore
  deps: MovementRegistryDeps
  setNow: (ms: number) => void
  advanceDays: (days: number) => void
}

function setup(): Harness {
  const store = createMemoryStore()
  let nowMs = NOW_MS
  return {
    store,
    deps: { store, now: () => new Date(nowMs) },
    setNow(ms: number) {
      nowMs = ms
    },
    advanceDays(days: number) {
      nowMs += days * DAY_MS
    },
  }
}

function record(harness: Harness, overrides: Partial<RegisteredMovementInput> = {}): void {
  recordRegisteredMovement(
    {
      strongKey: 'receipt:exito:2026-12-04:45000:',
      softKey: 'receipt:exito:45000:2026-12-04',
      amount: -45000,
      occurredAtISO: '2026-12-04',
      partyKey: 'exito',
      sourceKind: 'receipt',
      sourceId: 'receipt-1',
      ...overrides,
    },
    harness.deps,
  )
}

describe('movementRegistry', () => {
  test('a repeated notification identifies every debt payment until the link is removed or a payment reversed', () => {
    const harness = setup()
    const state = createEmptyFinancialState('2026-12-04')
    const identity = { strongKey: 'transfer-24', softKey: 'bank-transfer-24' }
    const entryIds = ['one', 'two']
    state.ledger = entryIds.map((id, i) => ({
      id,
      kind: 'debt_payment',
      amount: i === 0 ? -200000 : -220000,
      effectiveDateISO: '2026-12-03',
      recordedDateISO: '2026-12-03',
      title: id,
      category: 'Deudas',
      cashAffected: false,
      pocketDeltas: {},
    }))
    const collectionIds = collectionIdsForReceipt({
      kind: 'bank_match',
      bank: { kind: 'existing', entryId: 'one', entryIds, direction: 'expense' },
      summary: '',
      affectsCash: false,
    })
    record(harness, {
      ...identity,
      sourceKind: 'inbox',
      sourceId: 'transfer',
      amount: -420000,
      collectionIds,
    })
    expect(registeredCollectionIds(harness.deps)).toEqual(['bank:expense:one', 'bank:expense:two'])
    expect(previouslyLinkedPaymentCount(state, identity, 420000, harness.deps)).toBe(2)
    expect(previouslyLinkedPaymentCount(state, identity, 410000, harness.deps)).toBe(0)
    const reversal = {
      ...state.ledger[1]!,
      id: 'reverse',
      kind: 'debt_payment_reversal' as const,
      reversesId: 'two',
      amount: 220000,
    }
    expect(
      previouslyLinkedPaymentCount(
        { ...state, ledger: [...state.ledger, reversal] },
        identity,
        420000,
        harness.deps,
      ),
    ).toBe(0)
    removeRegisteredMovement('inbox', 'transfer', harness.deps)
    expect(previouslyLinkedPaymentCount(state, identity, 420000, harness.deps)).toBe(0)
    expect(registeredCollectionIds(harness.deps)).toEqual([])
  })
  test('reversing a split from the account releases only its own bank message', () => {
    const harness = setup()
    const { deps } = harness
    record(harness, {
      sourceKind: 'inbox',
      sourceId: 'sms',
      strongKey: 'bank',
      collectionIds: ['record:split:danilo'],
    })
    record(harness, {
      sourceKind: 'inbox',
      sourceId: 'other',
      strongKey: 'other',
      collectionIds: ['a', 'b'],
    })
    expect(findRegisteredDuplicate({ strongKey: 'bank' }, deps)).toBeDefined()
    removeRegisteredCollection('split:danilo', deps)
    expect(findRegisteredDuplicate({ strongKey: 'bank' }, deps)).toBeUndefined()
    expect(registeredCollectionIds(deps)).toEqual(['a', 'b'])
  })
  test('a transfer reserves both manual collections until unlinked', () => {
    const harness = setup()
    record(harness, {
      sourceKind: 'inbox',
      sourceId: 'bank',
      amount: 420000,
      collectionIds: ['first', 'second'],
    })
    expect(registeredCollectionIds(harness.deps)).toEqual(['first', 'second'])
    removeRegisteredMovement('inbox', 'bank', harness.deps)
    expect(registeredCollectionIds(harness.deps)).toEqual([])
  })
  test('matches an exact strong key', () => {
    const harness = setup()
    record(harness, {
      strongKey: 'bancolombia:ref:ABC',
      softKey: 'bancolombia:purchase:45000:1234::2026-12-04',
    })

    const match = findRegisteredDuplicate({ strongKey: 'bancolombia:ref:ABC' }, harness.deps)

    expect(match?.sourceKind).toBe('receipt')
    expect(match?.sourceId).toBe('receipt-1')
  })

  test('matches an exact soft key when the strong key is absent', () => {
    const harness = setup()
    record(harness)

    const match = findRegisteredDuplicate(
      { softKey: 'receipt:exito:45000:2026-12-04' },
      harness.deps,
    )

    expect(match?.sourceId).toBe('receipt-1')
  })

  test('falls back to amount, date within one day and a shared counterparty', () => {
    const harness = setup()
    record(harness, { strongKey: undefined, softKey: undefined })

    const sameDay = findRegisteredDuplicate(
      { amount: -45000, occurredAtISO: '2026-12-04', partyKey: 'exito' },
      harness.deps,
    )
    expect(sameDay?.sourceId).toBe('receipt-1')

    const nextDay = findRegisteredDuplicate(
      { amount: -45000, occurredAtISO: '2026-12-05', partyKey: 'exito chapinero' },
      harness.deps,
    )
    expect(nextDay?.sourceId).toBe('receipt-1')
  })

  test('accepts containment in either direction', () => {
    const harness = setup()
    record(harness, {
      strongKey: undefined,
      softKey: undefined,
      partyKey: 'exito chapinero',
    })

    expect(
      findRegisteredDuplicate(
        { amount: -45000, occurredAtISO: '2026-12-04', partyKey: 'exito' },
        harness.deps,
      )?.sourceId,
    ).toBe('receipt-1')
    expect(
      findRegisteredDuplicate(
        { amount: -45000, occurredAtISO: '2026-12-04', partyKey: 'exito chapinero norte' },
        harness.deps,
      )?.sourceId,
    ).toBe('receipt-1')
  })

  test('rejects the fallback when either counterparty is empty', () => {
    const harness = setup()
    record(harness, { strongKey: undefined, softKey: undefined, partyKey: '' })

    expect(
      findRegisteredDuplicate(
        { amount: -45000, occurredAtISO: '2026-12-04', partyKey: 'exito' },
        harness.deps,
      ),
    ).toBeUndefined()

    record(harness, {
      strongKey: undefined,
      softKey: undefined,
      partyKey: 'exito',
      sourceId: 'receipt-2',
    })
    expect(
      findRegisteredDuplicate(
        { amount: -45000, occurredAtISO: '2026-12-04', partyKey: '' },
        harness.deps,
      ),
    ).toBeUndefined()
  })

  test('rejects the fallback for different counterparties', () => {
    const harness = setup()
    record(harness, { strongKey: undefined, softKey: undefined, partyKey: 'exito' })

    expect(
      findRegisteredDuplicate(
        { amount: -45000, occurredAtISO: '2026-12-04', partyKey: 'carulla' },
        harness.deps,
      ),
    ).toBeUndefined()
  })

  test('rejects the fallback when amount or date do not agree', () => {
    const harness = setup()
    record(harness, { strongKey: undefined, softKey: undefined })

    expect(
      findRegisteredDuplicate(
        { amount: -45001, occurredAtISO: '2026-12-04', partyKey: 'exito' },
        harness.deps,
      ),
    ).toBeUndefined()
    expect(
      findRegisteredDuplicate(
        { amount: -45000, occurredAtISO: '2026-12-06', partyKey: 'exito' },
        harness.deps,
      ),
    ).toBeUndefined()
  })

  test('expires records after the retention window', () => {
    const harness = setup()
    record(harness)

    harness.advanceDays(44)
    expect(
      findRegisteredDuplicate({ strongKey: 'receipt:exito:2026-12-04:45000:' }, harness.deps),
    ).toBeDefined()

    harness.advanceDays(2)
    expect(
      findRegisteredDuplicate({ strongKey: 'receipt:exito:2026-12-04:45000:' }, harness.deps),
    ).toBeUndefined()
  })

  test('keeps only the newest entries up to the cap', () => {
    const harness = setup()
    for (let index = 0; index < MOVEMENT_REGISTRY_MAX_ENTRIES + 1; index += 1) {
      harness.setNow(NOW_MS + index)
      record(harness, {
        strongKey: `key-${index}`,
        softKey: undefined,
        partyKey: '',
        sourceId: `source-${index}`,
      })
    }

    expect(findRegisteredDuplicate({ strongKey: 'key-0' }, harness.deps)).toBeUndefined()
    expect(findRegisteredDuplicate({ strongKey: 'key-1' }, harness.deps)).toBeDefined()
    expect(
      findRegisteredDuplicate({ strongKey: `key-${MOVEMENT_REGISTRY_MAX_ENTRIES}` }, harness.deps),
    ).toBeDefined()
  })

  test('round-trips through a memory store and clears on demand', () => {
    const first = setup()
    record(first, { partyKey: 'Éxito Chapinero!' })

    // A new service instance reading the same store models an app restart.
    const deps = { store: first.store, now: () => new Date(NOW_MS) }

    const match = findRegisteredDuplicate(
      { amount: -45000, occurredAtISO: '2026-12-04', partyKey: 'exito' },
      deps,
    )
    expect(match?.sourceId).toBe('receipt-1')
    expect(match?.partyKey).toBe('exitochapinero')

    clearMovementRegistry(deps)
    expect(
      findRegisteredDuplicate({ strongKey: 'receipt:exito:2026-12-04:45000:' }, deps),
    ).toBeUndefined()
    expect(deps.store.getString(MOVEMENT_REGISTRY_KEY)).toContain('"records":[]')
  })

  test('does not match the same key with the opposite sign', () => {
    const harness = setup()
    record(harness, {
      strongKey: 'bancolombia:ref:ABC',
      softKey: 'bancolombia:purchase:45000:1234::2026-12-04',
    })

    expect(
      findRegisteredDuplicate({ strongKey: 'bancolombia:ref:ABC', amount: 45000 }, harness.deps),
    ).toBeUndefined()
  })

  test('ignores invalid calendar dates and short party keys', () => {
    const harness = setup()
    record(harness, {
      strongKey: undefined,
      softKey: undefined,
      amount: -45000,
      occurredAtISO: '2026-02-31',
      partyKey: 'ex',
    })

    expect(
      findRegisteredDuplicate(
        { amount: -45000, occurredAtISO: '2026-12-04', partyKey: 'exito' },
        harness.deps,
      ),
    ).toBeUndefined()
  })

  test('removes a source record after undo and clears one source kind', () => {
    const harness = setup()
    record(harness, { sourceKind: 'receipt', sourceId: 'receipt-1' })
    record(harness, {
      sourceKind: 'inbox',
      sourceId: 'inbox-1',
      strongKey: 'bancolombia:ref:XYZ',
      softKey: 'bancolombia:soft:XYZ',
    })

    removeRegisteredMovement('receipt', 'receipt-1', harness.deps)
    expect(
      findRegisteredDuplicate({ strongKey: 'receipt:exito:2026-12-04:45000:' }, harness.deps),
    ).toBeUndefined()

    clearRegisteredMovementsByKind('inbox', harness.deps)
    expect(
      findRegisteredDuplicate({ strongKey: 'bancolombia:ref:XYZ' }, harness.deps),
    ).toBeUndefined()
  })

  test('replaces a previous record from the same source', () => {
    const harness = setup()
    record(harness)
    record(harness, {
      strongKey: 'receipt:exito:2026-12-04:99000:',
      softKey: 'receipt:exito:99000:2026-12-04',
      amount: -99000,
    })

    expect(
      findRegisteredDuplicate({ strongKey: 'receipt:exito:2026-12-04:45000:' }, harness.deps),
    ).toBeUndefined()
    expect(
      findRegisteredDuplicate({ strongKey: 'receipt:exito:2026-12-04:99000:' }, harness.deps)
        ?.amount,
    ).toBe(-99000)
  })

  test('excludes the source that is being re-confirmed', () => {
    const harness = setup()
    record(harness)

    expect(
      findRegisteredDuplicate(
        {
          strongKey: 'receipt:exito:2026-12-04:45000:',
          excludeSource: { kind: 'receipt', id: 'receipt-1' },
        },
        harness.deps,
      ),
    ).toBeUndefined()
  })

  test('ignores malformed stored data instead of throwing', () => {
    const store = createMemoryStore({ [MOVEMENT_REGISTRY_KEY]: '{not json' })
    const deps = { store, now: () => new Date(NOW_MS) }

    expect(
      findRegisteredDuplicate({ strongKey: 'receipt:exito:2026-12-04:45000:' }, deps),
    ).toBeUndefined()
    recordRegisteredMovement(
      {
        amount: -45000,
        occurredAtISO: '2026-12-04',
        sourceKind: 'inbox',
        sourceId: 'item-1',
      },
      deps,
    )
    expect(
      findRegisteredDuplicate({ amount: -45000, occurredAtISO: '2026-12-04' }, deps),
    ).toBeUndefined()
  })
})
