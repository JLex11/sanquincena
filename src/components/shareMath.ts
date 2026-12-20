export function sharePercent(amount: number, total: number, multiple: boolean): string {
  const percent = (amount / total) * 100
  if (percent < 0.1) return '<0,1 %'
  if (multiple && percent >= 99.95) return '>99,9 %'
  return `${Number(percent.toFixed(1)).toString().replace('.', ',')} %`
}

/** Match the actual widths, including sub-percent balances. */
export function shareIndexAt(x: number, width: number, segments: readonly { balance: number }[]) {
  if (!Number.isFinite(x) || !Number.isFinite(width) || width <= 0 || !segments.length) return null
  const total = segments.reduce((sum, s) => sum + s.balance, 0)
  if (total <= 0) return null
  const position = (x / width) * total
  let edge = 0
  for (const [index, segment] of segments.entries()) {
    edge += segment.balance
    if (position < edge) return index
  }
  return segments.length - 1
}
