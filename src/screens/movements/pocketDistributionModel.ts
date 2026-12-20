import type { Pocket } from '../../domain/types'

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

/** Compare with the same clamped centers used by the native anchor. */
export function carouselIndexAt(offset: number, viewport: number, stride: number, count: number) {
  const travel = count * stride - viewport
  if (count < 2 || travel <= 1 || viewport <= 0 || !Number.isFinite(offset)) return null
  const edge = Math.min(travel, Math.max(0, 1.5 * stride - viewport / 2)) / 2
  if (offset <= edge) return 0
  if (offset >= travel - edge) return count - 1
  return Math.floor((offset + viewport / 2) / stride)
}

export function pocketDistribution(active: readonly Pocket[], selectedId?: string) {
  const positive = active.filter((p) => p.balance > 0)
  if (active.length < 2 || !positive.length) return null
  const total = positive.reduce((sum, p) => sum + p.balance, 0)
  const basis = active.some((p) => p.balance < 0) ? 'de los saldos positivos' : 'del saldo'
  const segments = positive.map(({ id, name, balance }) => {
    const percent = (balance / total) * 100
    const share =
      percent < 0.1
        ? '<0,1 %'
        : positive.length > 1 && percent >= 99.95
          ? '>99,9 %'
          : `${Number(percent.toFixed(1)).toString().replace('.', ',')} %`
    return { id, name, balance, share, basis }
  })
  const selected = segments.find((p) => p.id === selectedId)
  return { segments, selected }
}
