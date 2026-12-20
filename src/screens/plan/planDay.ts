import type { DailyProjectionPoint, TimelineEvent } from '../../domain/types'
import { buildDayMovements } from '../resumen/dayMovements'

/** Events are the selected date's bucket from indexTimelineEventsByDate. */
export function planDay(
  points: readonly DailyProjectionPoint[],
  index: number,
  currentBalance: number,
  events: readonly TimelineEvent[],
  includesHabits: boolean,
  originalPoints: readonly DailyProjectionPoint[] = points,
) {
  const point = points[index]
  if (!point) return null
  const previous = points[index - 1]?.total ?? Math.round(currentBalance)
  const change = point.total - previous
  // Timeline balances exclude cumulative habit estimates. Compare daily deltas
  // against the original series so yesterday's estimate isn't charged again.
  const day = buildDayMovements({
    points: originalPoints,
    index,
    events,
    startingTotal: currentBalance,
  })
  if (!day || day.dateISO !== point.dateISO) return null
  const baseChange =
    originalPoints[index]!.total - (originalPoints[index - 1]?.total ?? Math.round(currentBalance))
  const estimated = includesHabits && change < baseChange
  if (day.net !== baseChange || (!estimated && change !== baseChange)) {
    return { change, label: 'Cambio previsto' }
  }
  const { rows } = day
  if (!rows.length) return { change, label: estimated ? 'Gasto estimado' : 'Sin cambios' }
  const movements = rows.filter((row) => row.source !== 'yield')
  if (!movements.length)
    return { change, label: estimated ? 'Rendimientos y gasto estimado' : 'Rendimientos' }
  if (estimated) return { change, label: 'Movimientos y gasto estimado' }
  if (movements.length === 1) {
    const title = movements[0]!.title
    return { change, label: rows.length === 1 ? title : `${title} y rendimientos` }
  }
  return { change, label: `${rows.length} movimientos` }
}
