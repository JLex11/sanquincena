import { amountAtRatio, sliderMaximum, THUMB_SIZE } from '../../components/ui/amountSliderMath'

// Below 15%, even a 320pt track leaves less than a finger's width for the entire balance.
export function needsFineTransfer(source: number, destination: number) {
  return source >= 1 && source < (source + destination) * 0.15
}

export function stepTransfer(amount: number, source: number, direction: 1 | -1) {
  const limit = sliderMaximum(0, Math.floor(source))
  const step = Math.max(1, Math.round(limit / 10))
  return Math.max(0, Math.min(limit, amount + direction * step))
}

export function transferReserve(source: number, remaining: number, amount: number) {
  const free = Math.max(0, Math.min(remaining, source))
  const reserved = Math.max(0, source - free)
  const used = Math.min(reserved, Math.max(0, amount - free))
  return { reserved, used }
}

/** Moving the divider left takes money out of the source, never out of the destination. */
export function transferAmountAt(x: number, width: number, source: number, destination: number) {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(width) ||
    width <= THUMB_SIZE ||
    source < 1 ||
    destination < 0
  )
    return null
  const available = sliderMaximum(0, Math.floor(source))
  const remaining = ((x - THUMB_SIZE / 2) / (width - THUMB_SIZE)) * (source + destination)
  const fraction = (source - remaining) / available
  return amountAtRatio(fraction, available)
}

export function transferPreview(sourceBalance: number, destinationBalance: number, amount: number) {
  // Match the whole-peso amount recorded by createPocketTransfer, retaining accrued cents.
  const pesos = Math.round(amount)
  return {
    sourceAfter: sourceBalance - pesos,
    destinationAfter: destinationBalance + pesos,
    // A negative destination cannot be represented as a share of the two balances.
    showBars: destinationBalance >= 0 && sourceBalance >= pesos,
  }
}

/** Values for rendering the divider: past the source balance the bar freezes at
 * the last valid amount (an empty source) instead of unhinging the layout. */
export function transferRenderAmounts(
  sourceBalance: number,
  destinationBalance: number,
  amount: number,
) {
  const pesos = Math.round(amount)
  return {
    sourceAfter: Math.max(0, sourceBalance - pesos),
    destinationAfter: destinationBalance + pesos,
  }
}
