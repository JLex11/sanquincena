import { describe, expect, test } from 'bun:test'
import { RECURRENCE_SCHEMA_VERSION, type RecurrenceDocument } from '../../domain/recurrence/types'
import { createMemoryStore } from '../kv'
import {
  emptyRecurrenceDocument,
  loadRecurrenceDocument,
  RECURRENCE_KEY,
  saveRecurrenceDocument,
} from '../recurrenceRepository'

describe('recurrenceRepository', () => {
  test('loads an empty document when the key is absent', () => {
    const store = createMemoryStore()
    expect(loadRecurrenceDocument(store)).toEqual(emptyRecurrenceDocument())
  })

  test('round-trips snooze, dismiss and accept decisions', () => {
    const store = createMemoryStore()
    const document: RecurrenceDocument = {
      schemaVersion: RECURRENCE_SCHEMA_VERSION,
      decisions: {
        'netflix|expense|monthly': {
          kind: 'snooze',
          atISO: '2026-12-05',
          untilISO: '2026-12-12',
        },
        'arriendo|expense|monthly': { kind: 'dismiss', atISO: '2026-12-05' },
        'salario|income|monthly': {
          kind: 'accept',
          atISO: '2026-12-05',
          ruleId: 'rule-1',
        },
      },
    }

    saveRecurrenceDocument(store, document)
    expect(loadRecurrenceDocument(store)).toEqual(document)
  })

  test('drops malformed decisions and unknown schema versions', () => {
    const store = createMemoryStore()
    store.set(
      RECURRENCE_KEY,
      JSON.stringify({
        schemaVersion: RECURRENCE_SCHEMA_VERSION,
        decisions: {
          valid: { kind: 'dismiss', atISO: '2026-12-05' },
          badKind: { kind: 'later', atISO: '2026-12-05' },
          badDate: { kind: 'dismiss', atISO: '05/12/2026' },
          invalidCalendarDate: { kind: 'dismiss', atISO: '2026-02-31' },
          nullValue: null,
        },
      }),
    )

    expect(loadRecurrenceDocument(store)).toEqual({
      schemaVersion: RECURRENCE_SCHEMA_VERSION,
      decisions: { valid: { kind: 'dismiss', atISO: '2026-12-05' } },
    })

    store.set(RECURRENCE_KEY, JSON.stringify({ schemaVersion: 99, decisions: {} }))
    expect(loadRecurrenceDocument(store)).toEqual(emptyRecurrenceDocument())
  })

  test('keeps only the normalized decision fields when saving', () => {
    const store = createMemoryStore()
    saveRecurrenceDocument(store, {
      schemaVersion: RECURRENCE_SCHEMA_VERSION,
      decisions: {
        valid: {
          kind: 'snooze',
          atISO: '2026-12-05',
          untilISO: '2026-12-12',
          ruleId: 'ignored-on-snooze',
        },
        invalid: { kind: 'dismiss', atISO: 'not-a-date' },
      },
    })

    expect(loadRecurrenceDocument(store)).toEqual({
      schemaVersion: RECURRENCE_SCHEMA_VERSION,
      decisions: {
        valid: {
          kind: 'snooze',
          atISO: '2026-12-05',
          untilISO: '2026-12-12',
          ruleId: 'ignored-on-snooze',
        },
      },
    })
  })
})
