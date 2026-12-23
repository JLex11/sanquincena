import { AccessibilityControl } from 'app-accessibilitycontrol'

export interface MotionTimingTokens {
  readonly stateChange: number
  readonly selectionSlide: number
  readonly surfaceEnter: number
  readonly surfaceExit: number
  readonly sharedElement: number
}

let control: AccessibilityControl | undefined
let cachedReducedMotion: boolean | undefined

/**
 * Reads the device reduce-motion preference once and caches the result.
 * Returns false when the native module or method is unavailable, or if reading fails.
 */
export function getDeviceReducedMotion(): boolean {
  if (cachedReducedMotion !== undefined) return cachedReducedMotion
  try {
    control ??= new AccessibilityControl()
    const reader = (control as { isReduceMotionEnabled?: () => boolean }).isReduceMotionEnabled
    if (typeof reader !== 'function') return false
    cachedReducedMotion = reader.call(control) === true
  } catch {
    return false
  }
  return cachedReducedMotion
}

/**
 * Returns a motion token map with zero durations when reduced motion is enabled,
 * preserving the original curve tokens and object shape.
 */
export function resolveMotion<T extends MotionTimingTokens>(base: T, reducedMotion: boolean): T {
  if (!reducedMotion) return base
  return {
    ...base,
    stateChange: 0,
    selectionSlide: 0,
    surfaceEnter: 0,
    surfaceExit: 0,
    sharedElement: 0,
  }
}
