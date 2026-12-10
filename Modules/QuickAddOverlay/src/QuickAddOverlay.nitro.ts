import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/QuickAddOverlay'

@iOS({ language: 'swift', implementation: { className: 'HybridQuickAddOverlay' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridQuickAddOverlay' } })
export declare class QuickAddOverlay extends HybridObject {
  public constructor()
  /** True when this runtime belongs to the translucent quick-add Activity. */
  isOverlayLaunch(): boolean
  /** True while the foreground overlay service is running. */
  isOverlayRunning(): boolean
  /** Whether the app can draw over other apps. */
  canDrawOverlays(): boolean
  /** Whether Android will show the foreground-service notification. */
  hasNotificationPermission(): boolean
  /** Requests the Android 13+ notification permission. */
  requestNotificationPermission(): void
  /** Opens the system screen where the user grants the overlay permission. */
  openOverlaySettings(): void
  /** Starts the floating bubble service. */
  startOverlay(hidden: boolean): void
  /** Updates the native bubble colors when the app theme changes. */
  setBubbleTheme(isDark: boolean, background: string, foreground: string): void
  /** Stops the floating bubble service. */
  stopOverlay(): void
  /** Finishes the translucent quick-add Activity. */
  finishOverlay(): void
  /** Tells the service that the menu is on screen, so it hides the native bubble. */
  notifyOverlayReady(): void
  /** Reports whether SanQuincena itself is on screen. */
  setAppForeground(foreground: boolean): void
  /** Where the bubble was, as JSON, so the menu can anchor to it. */
  getAnchor(): string
  showToast(message: string): void
  /** Registers a callback fired when the main app resumes, to reload its store. */
  setOnMainAppResumed(callback: () => void): void
  clearOnMainAppResumed(): void
  /** Drains launcher shortcut ids queued for JS. JSON array of strings. */
  takePendingShortcutAction(): string
  /** Fired when a launcher shortcut is tapped while JS is alive. */
  setOnShortcutFired(callback: () => void): void
  clearOnShortcutFired(): void
}
