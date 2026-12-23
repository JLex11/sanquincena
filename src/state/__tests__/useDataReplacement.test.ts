import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, createSampleFinancialState } from '../../domain/backup'
import type { RecurrenceDocument } from '../../domain/recurrence/types'
import type { BackupTransferMemoryRow, FinancialState } from '../../domain/types'

const { mock } = (await import('bun:test')) as unknown as {
  mock: { module: (specifier: string, factory: () => unknown) => void }
}
mock.module('app-messageinbox', () => ({ MessageInbox: class {} }))
mock.module('app-receiptscanner', () => ({ ReceiptScanner: class {} }))
mock.module('app-localassistantmodel', () => ({ LocalAssistantModel: class {} }))

const { createDataReplacement } = await import('../useDataReplacement')

function makeDeps(options: {
  previous?: FinancialState
  importResult?:
    | {
        ok: true
        state: FinancialState
        profileName?: string
        recurrence?: RecurrenceDocument
        transferMemory?: BackupTransferMemoryRow[]
      }
    | { ok: false; error: string }
}) {
  const calls: string[] = []
  const deletedFiles: string[] = []
  const restoredRecurrence: RecurrenceDocument[] = []
  const restoredTransfers: BackupTransferMemoryRow[][] = []
  const previous = options.previous ?? createSampleFinancialState('2026-03-15')
  const importResult = options.importResult ?? {
    ok: true,
    state: createEmptyFinancialState('2026-03-15'),
  }

  const actions = createDataReplacement({
    previous,
    financial: {
      resetFinancialData: () => calls.push('resetFinancialData'),
      importBackup: () => {
        calls.push('importBackup')
        return importResult
      },
    },
    clearChatHistory: () => calls.push('clearChatHistory'),
    clearClosingLiveSession: () => calls.push('clearClosingLiveSession'),
    clearReceipts: (resetSettings) => calls.push(`clearReceipts:${resetSettings}`),
    clearMovementRegistry: () => calls.push('clearMovementRegistry'),
    clearTransferMemory: () => calls.push('clearTransferMemory'),
    replaceTransferMemory: (rows) => {
      calls.push('replaceTransferMemory')
      restoredTransfers.push([...rows])
    },
    resetRecurrence: () => calls.push('resetRecurrence'),
    replaceRecurrence: (doc) => {
      calls.push('replaceRecurrence')
      restoredRecurrence.push(doc)
    },
    resetInbox: () => calls.push('resetInbox'),
    clearModelMisses: () => calls.push('clearModelMisses'),
    resetLocalModelSettings: () => calls.push('resetLocalModelSettings'),
    clearPocketQrFiles: () => calls.push('clearPocketQrFiles'),
    deletePocketQrFile: (file) => deletedFiles.push(file),
    resetNativeInbox: () => calls.push('resetNativeInbox'),
  })

  return { actions, calls, deletedFiles, restoredRecurrence, restoredTransfers }
}

describe('useDataReplacement', () => {
  test('importBackup clears related stores and resets inbox on success', () => {
    const previous = createSampleFinancialState('2026-03-15')
    previous.pockets[0] = { ...previous.pockets[0], qrFileName: 'old-qr.png' }
    const next = createSampleFinancialState('2026-03-15')
    next.pockets[0] = { ...next.pockets[0], qrFileName: 'kept-qr.png' }
    previous.pockets[1] = { ...previous.pockets[1], qrFileName: 'kept-qr.png' }

    const { actions, calls, deletedFiles } = makeDeps({
      previous,
      importResult: { ok: true, state: next },
    })

    const result = actions.importBackup('{}')
    expect(result.ok).toBe(true)
    expect(calls).toEqual([
      'importBackup',
      'clearChatHistory',
      'clearClosingLiveSession',
      'clearReceipts:false',
      'clearMovementRegistry',
      'clearTransferMemory',
      'resetRecurrence',
      'clearModelMisses',
      'resetInbox',
    ])
    expect(deletedFiles).toEqual(['old-qr.png'])
  })

  test('importBackup leaves auxiliary stores untouched on failure', () => {
    const { actions, calls, deletedFiles } = makeDeps({
      importResult: { ok: false, error: 'Respaldo inválido' },
    })

    const result = actions.importBackup('invalid')
    expect(result).toEqual({ ok: false, error: 'Respaldo inválido' })
    expect(calls).toEqual(['importBackup'])
    expect(deletedFiles).toEqual([])
  })

  test('importBackup restores recurrence and transferMemory when present', () => {
    const recurrence: RecurrenceDocument = {
      schemaVersion: 1,
      decisions: { 'netflix|expense|monthly': { kind: 'dismiss', atISO: '2026-12-01' } },
    }
    const transferMemory: BackupTransferMemoryRow[] = [{ account: 'nequi:3001234567', name: 'Ana' }]
    const { actions, calls, restoredRecurrence, restoredTransfers } = makeDeps({
      importResult: {
        ok: true,
        state: createEmptyFinancialState('2026-03-15'),
        recurrence,
        transferMemory,
      },
    })

    const result = actions.importBackup('{}')
    expect(result.ok).toBe(true)
    expect(calls).toContain('replaceRecurrence')
    expect(calls).toContain('replaceTransferMemory')
    expect(restoredRecurrence).toEqual([recurrence])
    expect(restoredTransfers).toEqual([transferMemory])
  })

  test('resetAllData resets financial, related stores, inbox, model, QR files, and native inbox', () => {
    const { actions, calls } = makeDeps({})
    actions.resetAllData()
    expect(calls).toEqual([
      'resetFinancialData',
      'clearChatHistory',
      'clearClosingLiveSession',
      'clearReceipts:true',
      'clearMovementRegistry',
      'clearTransferMemory',
      'resetRecurrence',
      'clearModelMisses',
      'resetInbox',
      'resetLocalModelSettings',
      'clearPocketQrFiles',
      'resetNativeInbox',
    ])
  })
})
