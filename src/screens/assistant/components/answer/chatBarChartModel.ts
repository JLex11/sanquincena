import type { TrendChartMode } from './answerLabels'

/**
 * Total height of one month column in the assistant bar chart.
 *
 * A column stacks the optional amount line (single-series modes only), the
 * plot area, the selection underline and the month label, separated by the
 * column gap. The short-series row and the scrolling long chart share this
 * formula so both branches keep the same column geometry.
 */
export function chatBarColumnHeight({
  mode,
  plotHeight,
  labelLineHeight,
  markerHeight,
  gap,
}: {
  mode: TrendChartMode
  plotHeight: number
  labelLineHeight: number
  markerHeight: number
  gap: number
}): number {
  const valueLineHeight = mode === 'both' ? 0 : labelLineHeight
  // 'both' stacks bars, underline and label; single modes add the amount line.
  const children = mode === 'both' ? 3 : 4
  return plotHeight + valueLineHeight + labelLineHeight + markerHeight + gap * (children - 1)
}
