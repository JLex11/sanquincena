import { BackdropBlur } from 'app-backdropblur'
import type { ViewRef } from 'nitro-ui-renderer'

let instance: BackdropBlur | undefined

export function attachComposerBlur(
  source: ViewRef,
  target: ViewRef,
  cornerRadius: number,
  dark: boolean,
) {
  instance ??= new BackdropBlur()
  const blur = instance
  blur.attachBlur(source, target, 14, cornerRadius, dark)
  return () => blur.detachBlur(target)
}

/**
 * Blurred snapshot of the current screen for the sidebar backdrop. Resolves
 * to a JPEG file path, or '' when capture is unavailable. Call it before
 * showing the overlay that must not appear in the snapshot.
 */
export function captureBlurredBackdrop(radius: number): Promise<string> {
  try {
    instance ??= new BackdropBlur()
    return instance.captureBlurredBackdrop(radius)
  } catch {
    return Promise.resolve('')
  }
}
