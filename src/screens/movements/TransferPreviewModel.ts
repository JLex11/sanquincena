import { amountAtRatio, sliderMaximum, THUMB_SIZE } from '../../components/ui/amountSliderMath'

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
