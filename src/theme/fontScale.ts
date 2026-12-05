import { AccessibilityControl } from 'app-accessibilitycontrol'

export interface ScalableTypography {
  readonly fontSize: number
  readonly lineHeight: number
  readonly fontWeight: string
}

const MIN_FONT_SCALE = 1
const MAX_FONT_SCALE = 1.3
const FALLBACK_FONT_SCALE = 1

/**
 * Clamps a device font scale to a range the layouts can absorb.
 * Non-finite values (NaN, Infinity) fall back to 1.
 */
export function clampFontScale(value: number): number {
  if (!Number.isFinite(value)) return FALLBACK_FONT_SCALE
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, value))
}

/**
 * Returns a new typography map with scaled, rounded font sizes and line heights.
 * Font weights and the base map are left untouched.
 */
export function scaleTypography<T extends Record<string, ScalableTypography>>(
  base: T,
  scale: number,
): T {
  const factor = Number.isFinite(scale) ? scale : FALLBACK_FONT_SCALE
  return Object.fromEntries(
    Object.entries(base).map(([key, value]) => [
      key,
      {
        ...value,
        fontSize: Math.round(value.fontSize * factor),
        lineHeight: Math.round(value.lineHeight * factor),
      },
    ]),
  ) as T
}

let control: AccessibilityControl | undefined
let cachedFontScale: number | undefined

/**
 * Reads the device font scale once and caches the clamped value.
 * Returns 1 when the native module is unavailable or the read fails.
 */
export function getDeviceFontScale(): number {
  if (cachedFontScale !== undefined) return cachedFontScale
  try {
    control ??= new AccessibilityControl()
    cachedFontScale = clampFontScale(control.getFontScale())
  } catch {
    return FALLBACK_FONT_SCALE
  }
  return cachedFontScale
}
