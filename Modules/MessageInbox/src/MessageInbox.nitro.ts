import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/MessageInbox'

@iOS({ language: 'swift', implementation: { className: 'HybridMessageInbox' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMessageInbox' } })
export declare class MessageInbox extends HybridObject {
  public constructor()
  /** False on iOS, where third-party notifications cannot be read. */
  isSupported(): boolean
  /** Whether the user granted notification access in system settings. */
  hasNotificationAccess(): boolean
  /** Opens the system screen where notification access is granted. */
  openNotificationAccessSettings(): void
  /** Enables or disables capture; persisted for the native service. */
  setCaptureEnabled(enabled: boolean): void
  /** JSON array of allowed Android package names, persisted for the service. */
  setAllowedPackagesJson(packagesJson: string): void
  /** Drains and returns a JSON array of MessageEnvelope-shaped messages. */
  takeCapturedMessages(): string
  /** Fired when a new notification was captured while JS is alive. */
  setOnMessagesCaptured(callback: () => void): void
  clearOnMessagesCaptured(): void
  /** Fired when the main Activity resumes, so the queue can be drained. */
  setOnAppResumed(callback: () => void): void
  clearOnAppResumed(): void
  /** Discards the native pending queue. */
  clearCapturedMessages(): void
}