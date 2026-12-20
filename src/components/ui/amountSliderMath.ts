export const THUMB_SIZE = 22

// Match MoneyInput's 12-digit limit. The suggested maximum is a guide, not a cap.
export function sliderMaximum(value: number, suggestedMax: number): number {
  return Math.min(999_999_999_999, Math.max(1, Math.round(suggestedMax), Math.round(value)))
}

export function sliderAmount(
  x: number,
  width: number,
  maximum: number,
  referenceAmount?: number,
): number | null {
  if (width <= THUMB_SIZE || !Number.isFinite(width) || !Number.isFinite(x)) return null
  const travel = width - THUMB_SIZE
  const offset = x - THUMB_SIZE / 2
  if (referenceAmount !== undefined && offset > 0 && offset < travel) {
    const marker = (travel * referenceAmount) / maximum
    if (Math.abs(offset - marker) <= 5) return referenceAmount
  }
  return amountAtRatio(offset / travel, maximum)
}

export function amountAtRatio(ratio: number, maximum: number): number {
  if (ratio <= 0) return 0
  if (ratio >= 1) return maximum
  // Round drags to readable increments while leaving exact pesos to the keyboard.
  const step = 10 ** Math.max(0, Math.floor(Math.log10(maximum / 100)))
  return Math.min(maximum, Math.round((ratio * maximum) / step) * step)
}
