import type { SegmentedOption } from '../../components/ui'
import type { PerfilTabId } from '../../navigation/types'

export type { PerfilTabId }

export const PERFIL_TABS: readonly PerfilTabId[] = ['perfil', 'preferencias', 'captura']

export const TAB_OPTIONS: ReadonlyArray<SegmentedOption<PerfilTabId>> = [
  { value: 'perfil', label: 'Perfil' },
  { value: 'preferencias', label: 'Preferencias' },
  { value: 'captura', label: 'Captura' },
]

export function perfilTabIndex(tab: PerfilTabId): number {
  return PERFIL_TABS.indexOf(tab)
}

export function tabFromRouteParam(param: unknown): PerfilTabId {
  return param === 'preferencias' || param === 'captura' ? param : 'perfil'
}

/**
 * Whether a horizontal pan should be claimed as a tab swipe: the motion must
 * be clearly horizontal so vertical scrolling and taps keep their gestures.
 */
export function shouldBeginTabSwipe(
  translationX: number,
  translationY: number,
  velocityX: number,
  velocityY: number,
): boolean {
  const distanceDominant =
    Math.abs(translationX) >= 16 && Math.abs(translationX) > Math.abs(translationY) * 1.4
  const velocityDominant =
    Math.abs(translationX) >= 16 && Math.abs(velocityX) > Math.abs(velocityY) * 1.5
  return distanceDominant || velocityDominant
}

/**
 * Decides the target tab index when a swipe ends. Swipe left advances,
 * swipe right goes back; the gesture must travel far enough or fast enough.
 */
export function decideSwipeTab(input: {
  translationX: number
  velocityX: number
  currentIndex: number
  tabCount: number
}): number {
  const { translationX, velocityX, currentIndex, tabCount } = input
  if (tabCount <= 1 || translationX === 0) return currentIndex
  const byDistance = Math.abs(translationX) >= 72
  const byVelocity =
    Math.abs(translationX) >= 16 &&
    Math.abs(velocityX) >= 500 &&
    Math.sign(velocityX) === Math.sign(translationX)
  if (!byDistance && !byVelocity) return currentIndex
  const delta = translationX < 0 ? 1 : -1
  return Math.min(tabCount - 1, Math.max(0, currentIndex + delta))
}

/**
 * Continuous pager math. Offsets are row translations in points: page i
 * rests at -i * width, so valid resting offsets run from
 * -(count - 1) * width to 0.
 */
export function rubberBandOffset(
  offsetX: number,
  minOffsetX: number,
  maxOffsetX: number,
  factor = 0.35,
): number {
  if (offsetX > maxOffsetX) return maxOffsetX + (offsetX - maxOffsetX) * factor
  if (offsetX < minOffsetX) return minOffsetX + (offsetX - minOffsetX) * factor
  return offsetX
}

export function pagerIndexForOffset(offsetX: number, width: number, count: number): number {
  if (width <= 0 || count <= 0) return 0
  const index = Math.round(-offsetX / width)
  return Math.min(count - 1, Math.max(0, index))
}

/**
 * Settle target when a drag ends: project the release offset by the fling
 * velocity (points/second) and snap to the nearest page.
 */
export function resolvePagerTarget(input: {
  offsetX: number
  velocityX: number
  width: number
  count: number
  projectionSeconds?: number
}): number {
  const { offsetX, velocityX, width, count } = input
  const projection = input.projectionSeconds ?? 0.18
  return pagerIndexForOffset(offsetX + velocityX * projection, width, count)
}

export type PaydayChoice = '15/30' | '30' | '15' | 'custom'

export function paydayChoiceForDays(days: readonly number[]): PaydayChoice {
  if (days.length === 0) return '15/30'
  if (days.length === 2 && days[0] === 15 && days[1] === 30) return '15/30'
  if (days.length === 1 && days[0] === 30) return '30'
  if (days.length === 1 && days[0] === 15) return '15'
  return 'custom'
}

export function daysForPaydayChoice(choice: Exclude<PaydayChoice, 'custom'>): readonly number[] {
  return choice === '15/30' ? [15, 30] : choice === '30' ? [30] : [15]
}
