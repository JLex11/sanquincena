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
