import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/SidebarBack'

@iOS({ language: 'swift', implementation: { className: 'HybridSidebarBack' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSidebarBack' } })
export declare class SidebarBack extends HybridObject {
  public constructor()
  /**
   * Enables or disables the predictive-back callback on the host Activity's
   * back dispatcher. While enabled it wins over the navigation stacks'
   * callbacks (see HybridSidebarBack for the re-registration trick), so the
   * sidebar receives the system back gesture's progress instead of the stack
   * animating a screen underneath it. Android-only no-op elsewhere.
   */
  setEnabled(enabled: boolean): void
  /** Fired on every predictive-back frame: progress 0..1, edge 'left' | 'right' | 'none'. */
  setOnBackProgress(callback: (progress: number, swipeEdge: string) => void): void
  clearOnBackProgress(): void
  /** Fired when an in-progress predictive gesture is cancelled (finger lifted short). */
  setOnBackCancelled(callback: () => void): void
  clearOnBackCancelled(): void
  /** Fired when the gesture commits (or the back button is pressed) while enabled. */
  setOnBackCommitted(callback: () => void): void
  clearOnBackCommitted(): void
}
