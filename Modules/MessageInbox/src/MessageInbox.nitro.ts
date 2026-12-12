import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/MessageInbox'

/** Text shared into the app from the Android share sheet. */
export interface SharedText {
  text: string
  /** ISO timestamp of when the share happened. */
  sharedAtISO: string
}

/** An installed Android app that can receive SMS (for example Google Messages). */
export interface MessagingApp {
  /** Package name, used as the capture source identifier. */
  packageName: string
  /** App label shown in the settings list. */
  label: string
  /** True for the system default SMS handler. */
  isDefault: boolean
}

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
  /**
   * Installed apps that can receive SMS, so the settings list only offers real
   * SMS handlers. Empty on iOS, where notifications cannot be read either.
   */
  listMessagingApps(): MessagingApp[]
  /** Whether the app can read SMS directly (the runtime permission is granted). */
  hasSmsPermission(): boolean
  /**
   * Asks for the SMS permission. When Android already stopped showing the
   * dialog, opens the app settings instead.
   */
  requestSmsPermission(): void
  /** Enables or disables the native SMS receiver; persisted for the broadcast. */
  setSmsCaptureEnabled(enabled: boolean): void
  /** True when this runtime belongs to the :inboxaction confirmation Activity. */
  isInboxActionLaunch(): boolean
  /** JSON `{ itemId, action }` that launched the confirmation sheet, or `{}`. */
  getInboxActionRequest(): string
  /** Finishes the :inboxaction confirmation sheet. No-op in the main process. */
  finishInboxAction(): void
  /** Opens SanQuincena on the inbox sheet. */
  openInbox(): void
  /**
   * Posts one notification per registrable movement plus the grouped summary.
   * Ignored while the app is on screen or the user turned the prompts off.
   *
   * Android owns the summary count and lines through its posted registry (the
   * main process is the only writer), so summaryJson describes the batch for
   * platforms that build the group themselves.
   */
  publishInboxPrompts(promptsJson: string, summaryJson: string): void
  /**
   * Removes the posted prompts for these item ids and rebuilds the group
   * summary with what is still waiting. JSON array of strings.
   */
  cancelInboxPrompts(itemIdsJson: string): void
  /** Removes every posted prompt. */
  cancelAllInboxPrompts(): void
  /** Drains queued prompt actions. JSON array of `{ itemId, action }`. */
  takeInboxPromptActions(): string
  /** Fired when a prompt action waits for the live runtime. */
  setOnInboxPromptActions(callback: () => void): void
  clearOnInboxPromptActions(): void
  /** Whether Android will show the inbox prompts (permission and channel). */
  canPostInboxPrompts(): boolean
  /** Asks for the Android 13+ notification permission. */
  requestInboxPromptPermission(): void
  /** True when notifications or the prompts channel are blocked by the user. */
  areInboxPromptsBlocked(): boolean
  /** Consumes the inbox request left by tapping a prompt body. */
  takeOpenInboxRequest(): boolean
  /** Fired when a prompt body opened the app while the runtime is alive. */
  setOnOpenInboxRequested(callback: () => void): void
  clearOnOpenInboxRequested(): void

  /** Drains texts shared via ACTION_SEND text/plain. JSON array of SharedText. */
  takeSharedTexts(): string
  /** Fired when a text is shared while JS is alive. */
  setOnSharedTextsAvailable(callback: () => void): void
  clearOnSharedTextsAvailable(): void
}