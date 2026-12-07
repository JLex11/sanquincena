import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/SystemAssistant'

@iOS({ language: 'swift', implementation: { className: 'HybridSystemAssistant' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSystemAssistant' } })
export declare class SystemAssistant extends HybridObject {
  public constructor()
  /** True when the platform exposes the system assistant bridge. */
  isSupported(): boolean
  /** Publishes the latest pure Read-Model snapshot JSON for native assistants. */
  publishSnapshotJson(snapshotJson: string): void
  /** Drains and returns a JSON array of pending AssistantCommandV1 objects. */
  takePendingCommandsJson(): string
  /** Discards any queued native assistant commands. */
  clearPendingCommands(): void
  /** Fired when a new command is enqueued while the JS runtime is alive. */
  setOnCommandsEnqueued(callback: () => void): void
  clearOnCommandsEnqueued(): void
  /** Fired when the main app resumes so any queued commands can be drained. */
  setOnAppResumed(callback: () => void): void
  clearOnAppResumed(): void
}
