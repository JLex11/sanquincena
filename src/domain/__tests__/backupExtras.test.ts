import { describe, expect, test } from 'bun:test'
import { createSampleFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { RECURRENCE_SCHEMA_VERSION, type RecurrenceDocument } from '../recurrence/types'
import type { BackupTransferMemoryRow } from '../types'

const TODAY = '2026-12-23'

describe('backup extras compatibility', () => {
  test('imports legacy backups without profileName, recurrence, or transferMemory', () => {
    const state = createSampleFinancialState(TODAY)
    const raw = exportBackupJson(state)
    const imported = importBackupJson(raw)
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    expect(imported.profileName).toBeUndefined()
    expect(imported.recurrence).toBeUndefined()
    expect(imported.transferMemory).toBeUndefined()
  })

  test('round-trips profileName, recurrence decisions, and transferMemory', () => {
    const state = createSampleFinancialState(TODAY)
    const recurrence: RecurrenceDocument = {
      schemaVersion: RECURRENCE_SCHEMA_VERSION,
      decisions: {
        'netflix|expense|monthly': {
          kind: 'snooze',
          atISO: '2026-12-01',
          untilISO: '2026-12-08',
        },
        'arriendo|expense|monthly': { kind: 'dismiss', atISO: '2026-12-02' },
      },
    }
    const transferMemory: BackupTransferMemoryRow[] = [
      { account: 'bancolombia:12345678901', name: 'María Pérez' },
      { account: 'nequi:3001234567', sourceId: 'in-1', links: ['record:c-1'] },
    ]

    const raw = exportBackupJson(state, undefined, {
      profileName: '  Alexander  ',
      recurrence,
      transferMemory,
    })
    const imported = importBackupJson(raw)
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    expect(imported.profileName).toBe('Alexander')
    expect(imported.recurrence).toEqual(recurrence)
    expect(imported.transferMemory).toEqual(transferMemory)
  })

  test('drops malformed auxiliary entries without rejecting the financial state', () => {
    const state = createSampleFinancialState(TODAY)
    const raw = JSON.stringify({
      schemaVersion: state.schemaVersion,
      exportedAt: `${TODAY}T12:00:00.000Z`,
      state,
      profileName: 123,
      recurrence: {
        schemaVersion: RECURRENCE_SCHEMA_VERSION,
        decisions: {
          valid: { kind: 'dismiss', atISO: '2026-12-05' },
          badCalendarDate: { kind: 'dismiss', atISO: '2026-02-31' },
        },
      },
      transferMemory: [
        { account: 'nequi:3001234567', name: 'Carlos' },
        { account: 'bad', name: 'X' },
      ],
    })
    const imported = importBackupJson(raw)
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    expect(imported.profileName).toBeUndefined()
    expect(imported.recurrence).toEqual({
      schemaVersion: RECURRENCE_SCHEMA_VERSION,
      decisions: { valid: { kind: 'dismiss', atISO: '2026-12-05' } },
    })
    expect(imported.transferMemory).toEqual([{ account: 'nequi:3001234567', name: 'Carlos' }])
  })
})
