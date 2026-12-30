import { MessageInbox } from 'app-messageinbox'
import type { RecurrenceDocument } from '../domain/recurrence/types'
import type { BackupTransferMemoryRow, FinancialState } from '../domain/types'
import { vehicleStoredFileNames } from '../domain/vehicleDocuments'
import { createDefaultLocalModelSettings } from '../storage/localModelRepository'
import { useCloudAssistant } from './CloudAssistantStore'
import { clearChatHistory } from './chatHistory'
import { useFinancialActions, useFinancialState } from './financialSelectors'
import { useInbox } from './InboxStore'
import { useLocalModel } from './LocalModelStore'
import { clearClosingLiveSession } from './liveSession'
import { clearMovementRegistry } from './movementRegistry'
import { useProfileRegistry } from './ProfileStore'
import { clearPocketQrFiles, deletePocketQrFile } from './pocketQrFiles'
import { useReceipts } from './ReceiptStore'
import { useReplaceRecurrence, useResetRecurrence } from './RecurrenceStore'
import { clearTransferMemory, replaceTransferMemory } from './transferMemory'

function attachedFiles(state: FinancialState) {
  return [
    ...state.pockets.flatMap((pocket) => (pocket.qrFileName ? [pocket.qrFileName] : [])),
    ...(state.vehicles ?? []).flatMap(vehicleStoredFileNames),
  ]
}

export interface DataReplacementDeps {
  hasOtherProfile?: boolean
  previous: FinancialState
  financial: {
    resetFinancialData: () => void
    importBackup: (raw: string) =>
      | {
          ok: true
          state: FinancialState
          profileName?: string
          recurrence?: RecurrenceDocument
          transferMemory?: BackupTransferMemoryRow[]
        }
      | { ok: false; error: string }
  }
  clearChatHistory: () => void
  clearClosingLiveSession: () => void
  clearReceipts: (resetSettings: boolean) => void
  clearMovementRegistry: () => void
  clearTransferMemory: () => void
  replaceTransferMemory: (rows: readonly BackupTransferMemoryRow[]) => void
  resetRecurrence?: () => void
  replaceRecurrence?: (document: RecurrenceDocument) => void
  resetInbox: () => void
  clearModelMisses: () => void
  resetLocalModelSettings: () => void
  resetCloudAssistantSettings?: () => void
  clearPocketQrFiles: () => void
  deletePocketQrFile: (fileName: string) => void
  resetNativeInbox: () => void
}

export function createDataReplacement(deps: DataReplacementDeps) {
  const preserveSharedStores = deps.hasOtherProfile === true

  function clearRelatedData(resetSettings: boolean) {
    deps.clearChatHistory()
    deps.clearClosingLiveSession()
    if (!preserveSharedStores) {
      deps.clearReceipts(resetSettings)
      deps.clearMovementRegistry()
      deps.clearTransferMemory()
    }
    deps.resetRecurrence?.()
    deps.clearModelMisses()
  }

  function resetAllData() {
    deps.financial.resetFinancialData()
    clearRelatedData(true)
    if (preserveSharedStores) {
      for (const file of attachedFiles(deps.previous)) {
        deps.deletePocketQrFile(file)
      }
      return
    }
    deps.resetInbox()
    deps.resetLocalModelSettings()
    deps.resetCloudAssistantSettings?.()
    deps.clearPocketQrFiles()
    deps.resetNativeInbox()
  }

  function importBackup(raw: string) {
    const result = deps.financial.importBackup(raw)
    if (!result.ok) return result
    clearRelatedData(false)
    if (!preserveSharedStores) {
      if (result.recurrence !== undefined) {
        deps.replaceRecurrence?.(result.recurrence)
      }
      if (result.transferMemory !== undefined && result.transferMemory.length > 0) {
        deps.replaceTransferMemory(result.transferMemory)
      }
      deps.resetInbox()
    } else if (result.recurrence !== undefined) {
      deps.replaceRecurrence?.(result.recurrence)
    }
    const kept = new Set(attachedFiles(result.state))
    for (const file of attachedFiles(deps.previous)) {
      if (!kept.has(file)) deps.deletePocketQrFile(file)
    }
    return result
  }

  return { resetAllData, importBackup }
}

/** These providers live below the financial store and own separate MMKV documents. */
export function useDataReplacement() {
  const financial = useFinancialActions()
  const previous = useFinancialState()
  const { hasBothProfiles } = useProfileRegistry()
  const { clearAll } = useReceipts()
  const { resetInbox } = useInbox()
  const resetRecurrence = useResetRecurrence()
  const replaceRecurrence = useReplaceRecurrence()
  const model = useLocalModel()
  const cloudAssistant = useCloudAssistant()

  return createDataReplacement({
    hasOtherProfile: hasBothProfiles,
    previous,
    financial,
    clearChatHistory,
    clearClosingLiveSession,
    clearReceipts: clearAll,
    clearMovementRegistry,
    clearTransferMemory,
    replaceTransferMemory,
    resetRecurrence,
    replaceRecurrence,
    resetInbox,
    clearModelMisses: () => model.clearMisses(),
    resetLocalModelSettings: () => {
      const defaults = createDefaultLocalModelSettings()
      model.setEnabled(defaults.enabled)
      model.setModelConfig(defaults.modelUrl, defaults.expectedSha256)
    },
    resetCloudAssistantSettings: () => cloudAssistant.resetSettings(),
    clearPocketQrFiles: () => {
      void clearPocketQrFiles()
    },
    deletePocketQrFile: (file) => {
      void deletePocketQrFile(file)
    },
    resetNativeInbox: () => {
      const inbox = new MessageInbox()
      if (inbox.isSupported()) {
        inbox.setCaptureEnabled(false)
        inbox.setSmsCaptureEnabled(false)
        inbox.clearCapturedMessages()
        inbox.takeSharedTexts()
        inbox.cancelAllInboxPrompts()
        inbox.takeInboxPromptActions()
      }
    },
  })
}
