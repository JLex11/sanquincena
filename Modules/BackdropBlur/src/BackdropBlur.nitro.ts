import { Android, iOS, type HybridObject } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/BackdropBlur'

@iOS({ language: 'swift', implementation: { className: 'HybridBackdropBlur' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBackdropBlur' } })
export declare class BackdropBlur extends HybridObject {
  public constructor()

  /** Target is an empty, non-interactive view outside the source subtree. */
  attachBlur(source: View, target: View, radius: number, cornerRadius: number, dark: boolean): void
  detachBlur(target: View): void

  /**
   * Captures the current window content, downscales and blurs it, and writes
   * a JPEG to the app cache directory. `radius` is the blur radius in dp of
   * the original screen. Resolves to the absolute file path, or '' when the
   * capture is unavailable. Call it before showing any overlay that must not
   * appear in the snapshot.
   */
  captureBlurredBackdrop(radius: number): Promise<string>
}
