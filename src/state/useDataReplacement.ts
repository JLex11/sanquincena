import { MessageInbox } from 'app-messageinbox'
import type { FinancialState } from '../domain/types'
import { vehicleStoredFileNames } from '../domain/vehicleDocuments'
import { createDefaultLocalModelSettings } from '../storage/localModelRepository'
import { clearChatHistory } from './chatHistory'
import { useFinancialActions, useFinancialState } from './financialSelectors'
import { useInbox } from './InboxStore'
import { useLocalModel } from './LocalModelStore'
import { clearClosingLiveSession } from './liveSession'
import { clearMovementRegistry } from './movementRegistry'
import { clearPocketQrFiles, deletePocketQrFile } from './pocketQrFiles'
import { useReceipts } from './ReceiptStore'
import { useResetRecurrence } from './RecurrenceStore'
import { clearTransferMemory } from './transferMemory'

function attachedFiles(state: FinancialState) {
  return [
    ...state.pockets.flatMap((pocket) => (pocket.qrFileName ? [pocket.qrFileName] : [])),
    ...(state.vehicles ?? []).flatMap(vehicleStoredFileNames),
  ]
}

/** These providers live below the financial store and own separate MMKV documents. */
export function useDataReplacement() {
  const financial = useFinancialActions()
  const previous = useFinancialState()
  const { clearAll } = useReceipts()
  const { resetInbox } = useInbox()
  const resetRecurrence = useResetRecurrence()
  const model = useLocalModel()

  function clearRelatedData(resetSettings: boolean) {
    clearChatHistory()
    clearClosingLiveSession()
    clearAll(resetSettings)
    clearMovementRegistry()
    clearTransferMemory()
    resetRecurrence?.()
    model.clearMisses()
  }

  function resetAllData() {
    financial.resetFinancialData()
    clearRelatedData(true)
    resetInbox()
    const defaults = createDefaultLocalModelSettings()
    model.setEnabled(defaults.enabled)
    model.setModelConfig(defaults.modelUrl, defaults.expectedSha256)
    void clearPocketQrFiles()
    const inbox = new MessageInbox()
    if (inbox.isSupported()) {
      inbox.setCaptureEnabled(false)
      inbox.setSmsCaptureEnabled(false)
      inbox.clearCapturedMessages()
      inbox.takeSharedTexts()
      inbox.cancelAllInboxPrompts()
      inbox.takeInboxPromptActions()
    }
  }

  function importBackup(raw: string) {
    const result = financial.importBackup(raw)
    if (!result.ok) return result
    clearRelatedData(false)
    const kept = new Set(attachedFiles(result.state))
    for (const file of attachedFiles(previous)) {
      if (!kept.has(file)) void deletePocketQrFile(file)
    }
    return result
  }

  return { resetAllData, importBackup }
}
