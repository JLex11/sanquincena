import { Haptics } from 'app-haptics'

export type HapticImpact = 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'
export type HapticNotification = 'success' | 'warning' | 'error'

let available: boolean | undefined

/**
 * Haptics are best effort: the module disables itself when the platform cannot
 * vibrate, when the user turned system touch feedback off, or when the native
 * object is not registered (tests). Callers never need to guard.
 */
function ready(): boolean {
  if (available !== undefined) return available
  try {
    available = Haptics.isSupported()
  } catch {
    available = false
  }
  return available
}

function run(play: () => void): void {
  if (!ready()) return
  try {
    play()
  } catch {
    // Availability is decided once by isSupported(); a single failed tick
    // (a transient native error) must not silence haptics for the session.
  }
}

/** Confirms a surface opening, a selection or a light interaction. */
export function hapticImpact(kind: HapticImpact = 'light'): void {
  run(() => Haptics.impact(kind))
}

/** Confirms a completed or failed operation. */
export function hapticNotification(kind: HapticNotification): void {
  run(() => Haptics.notification(kind))
}

/** Ticks between discrete values, such as a segment change. */
export function hapticSelection(): void {
  run(() => Haptics.selection())
}
