import { expect, test } from 'bun:test'
import { identityFor as inboxIdentity } from '../../domain/inbox/dedupe'
import type { TransactionObservation } from '../../domain/inbox/types'
import { identityFor as receiptIdentity } from '../../domain/receipt/identity'
import type { ReceiptObservation } from '../../domain/receipt/types'
import { createMemoryStore } from '../../storage/kv'
import {
  findRegisteredDuplicate,
  recordRegisteredMovement,
  removeRegisteredMovement,
} from '../movementRegistry'

const date = '2026-12-05'
const receipt: ReceiptObservation = {
  kind: 'purchase',
  direction: 'expense',
  amount: 45000,
  currency: 'COP',
  occurredAtISO: date,
  dateSource: 'document',
  merchant: 'Almacenes Éxito',
  confidence: 0.95,
  evidence: {},
  warnings: [],
}
const inbox: TransactionObservation = {
  issuerId: 'bancolombia',
  type: 'purchase',
  direction: 'expense',
  amount: 45000,
  currency: 'COP',
  occurredAtISO: date,
  dateSource: 'message',
  merchant: 'Almacenes Exito',
  isInstallment: false,
  confidence: 0.95,
  evidence: { amount: { start: 0, end: 5 } },
  warnings: [],
}

test('receipt and inbox identities cross-match by signed amount, date and merchant in either order', () => {
  for (const source of ['receipt', 'inbox'] as const) {
    const deps = { store: createMemoryStore(), now: () => new Date('2026-12-05T12:00:00Z') }
    const sourceIdentity = source === 'receipt' ? receiptIdentity(receipt) : inboxIdentity(inbox)
    const otherIdentity = source === 'receipt' ? inboxIdentity(inbox) : receiptIdentity(receipt)
    expect(sourceIdentity.strongKey).not.toBe(otherIdentity.strongKey)
    recordRegisteredMovement(
      {
        ...sourceIdentity,
        sourceKind: source,
        sourceId: 'original',
        amount: -45000,
        occurredAtISO: date,
        partyKey: 'Almacenes Éxito',
      },
      deps,
    )
    const query = {
      ...otherIdentity,
      amount: -45000,
      occurredAtISO: date,
      partyKey: 'Almacenes Exito',
    }
    expect(findRegisteredDuplicate(query, deps)).toMatchObject({
      sourceKind: source,
      sourceId: 'original',
    })
    expect(findRegisteredDuplicate({ ...query, amount: 45000 }, deps)).toBeUndefined()
    expect(findRegisteredDuplicate({ ...query, amount: -45001 }, deps)).toBeUndefined()
    expect(findRegisteredDuplicate({ ...query, occurredAtISO: '2026-12-07' }, deps)).toBeUndefined()
    expect(findRegisteredDuplicate({ ...query, partyKey: 'Otro comercio' }, deps)).toBeUndefined()
    removeRegisteredMovement(source, 'original', deps)
    expect(findRegisteredDuplicate(query, deps)).toBeUndefined()
  }
})

test('missing counterparty cannot trigger the registry fallback across unrelated identities', () => {
  const deps = { store: createMemoryStore(), now: () => new Date('2026-12-05T12:00:00Z') }
  recordRegisteredMovement(
    {
      ...receiptIdentity(receipt),
      sourceKind: 'receipt',
      sourceId: 'r',
      amount: -45000,
      occurredAtISO: date,
      partyKey: receipt.merchant,
    },
    deps,
  )
  expect(
    findRegisteredDuplicate({ ...inboxIdentity(inbox), amount: -45000, occurredAtISO: date }, deps),
  ).toBeUndefined()
})
