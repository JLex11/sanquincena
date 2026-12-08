import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Reminders'

@iOS({ language: 'swift', implementation: { className: 'HybridReminders' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridReminders' } })
export declare class Reminders extends HybridObject {
  public constructor()

  /** False only when the platform cannot schedule local notifications. */
  isSupported(): boolean

  /** Whether the user allowed notifications for the app. */
  hasPermission(): boolean

  /** Asks for the system notification permission or opens its settings. */
  requestPermission(): void

  /** Opens the OS notification settings for this app (permanent denial recovery). */
  openNotificationSettings(): void

  /** Replaces every scheduled reminder with the JSON plan (Reminder[]). */
  sync(planJson: string): void

  /** Cancels every scheduled reminder. */
  cancelAll(): void

  /** Deep link carried by the notification that opened the app, or "". */
  takeOpenedDeepLink(): string

  /** Action payload (JSON) carried by the notification action that opened the app, or "". */
  takeOpenedAction(): string

  /** Fired when the app resumes, so JS can drain the opened deep link. */
  setOnReminderOpened(callback: () => void): void
  clearOnReminderOpened(): void
}