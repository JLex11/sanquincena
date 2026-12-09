import { BackdropBlur } from 'app-backdropblur'

let instance: BackdropBlur | undefined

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
