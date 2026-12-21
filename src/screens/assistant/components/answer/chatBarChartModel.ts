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

/** Peak month total (income + expense) across the series, floored at 1. */
export function chatBarStackScale(
  months: ReadonlyArray<{ income: number; expense: number }>,
): number {
  let max = 0
  for (const month of months) {
    const income = Number.isFinite(month.income) && month.income > 0 ? month.income : 0
    const expense = Number.isFinite(month.expense) && month.expense > 0 ? month.expense : 0
    max = Math.max(max, income + expense)
  }
  return max > 0 ? max : 1
}

export interface ChatBarStackHeights {
  /** Full stacked bar height; 0 when the month has no data (caller draws the zero stub). */
  bar: number
  /** Income segment on top. */
  income: number
  /** Expense segment below; whatever the income segment leaves. */
  expense: number
  /** Finite month total the bar is proportional to. */
  total: number
}

/**
 * Stacked bar geometry for the 'both' mode, mirroring Historial: one column
 * whose height is the month total relative to the peak total, income on top
 * and expense below, split by each series' share of the total.
 */
export function chatBarStackHeights({
  income,
  expense,
  maxValue,
  plotHeight,
  minBarHeight,
}: {
  income: number
  expense: number
  maxValue: number
  plotHeight: number
  minBarHeight: number
}): ChatBarStackHeights {
  const safe = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0)
  const incomeValue = safe(income)
  const total = incomeValue + safe(expense)
  const peak = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 1
  if (total <= 0 || !(plotHeight > 0)) {
    return { bar: 0, income: 0, expense: 0, total: 0 }
  }
  const bar = Math.max(minBarHeight, Math.round((total / peak) * plotHeight))
  const incomeHeight = incomeValue > 0 ? Math.round((incomeValue / total) * bar) : 0
  return { bar, income: incomeHeight, expense: Math.max(0, bar - incomeHeight), total }
}
