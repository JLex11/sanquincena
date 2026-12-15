import type { SegmentedOption } from '../../components/ui'
import { formatCOP } from '../../domain/format'
import { describePaymentDays, frequencyLabel } from '../../domain/frequency'
import type { ResolvedPayCycle } from '../../domain/payCycle'
import type { MovementRule } from '../../domain/types'
import type { PerfilTabId } from '../../navigation/types'

export type { PerfilTabId }

export const PERFIL_TABS: readonly PerfilTabId[] = ['preferencias', 'captura', 'perfil']

export const TAB_OPTIONS: ReadonlyArray<SegmentedOption<PerfilTabId>> = [
  { value: 'preferencias', label: 'General' },
  { value: 'captura', label: 'Captura' },
  { value: 'perfil', label: 'Datos' },
]

export function perfilTabIndex(tab: PerfilTabId): number {
  return PERFIL_TABS.indexOf(tab)
}

export function profilePanels(contentWidth: number, split: boolean) {
  const gutter = Math.max(0, (contentWidth - 1120) / 2)
  const menuWidth = split ? Math.min(360, Math.round(contentWidth * 0.4)) : 0
  return { gutter, menuWidth, panelWidth: contentWidth - 2 * gutter - menuWidth }
}

export function tabFromRouteParam(param: unknown): PerfilTabId {
  return param === 'perfil' || param === 'captura' ? param : 'preferencias'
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
    Math.abs(translationX) >= 4 && Math.abs(translationX) > Math.abs(translationY) * 1.25
  const velocityDominant =
    Math.abs(translationX) >= 4 &&
    Math.abs(velocityX) >= 120 &&
    Math.abs(velocityX) > Math.abs(velocityY) * 1.35 &&
    Math.sign(velocityX) === Math.sign(translationX)
  return distanceDominant || velocityDominant
}

/**
 * Whether a touch started inside the pager area (away from the screen
 * edges). In Android, locationInAttachedView() returns the current
 * ACTION_MOVE position, so reconstruct the start from translation.
 */
export function isInsidePagerGestureZone(
  locationX: number,
  translationX: number,
  pageWidth: number,
  edgeInset = 16,
): boolean {
  if (pageWidth <= edgeInset * 2) return false
  const startX = locationX - translationX
  return startX >= edgeInset && startX <= pageWidth - edgeInset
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
  originIndex?: number
  projectionSeconds?: number
}): number {
  const { offsetX, velocityX, width, count, originIndex } = input
  const projection = input.projectionSeconds ?? 0.18
  const projected = pagerIndexForOffset(offsetX + velocityX * projection, width, count)
  if (originIndex !== undefined) {
    const minIndex = Math.max(0, originIndex - 1)
    const maxIndex = Math.min(count - 1, originIndex + 1)
    return Math.min(maxIndex, Math.max(minIndex, projected))
  }
  return projected
}

export type PaydayChoice = '15/30' | '30' | '15' | 'custom'

export function paydaySetting(cycle: ResolvedPayCycle, rules: readonly MovementRule[]) {
  const rule = rules.find((item) => item.id === cycle.ruleId)
  if (rule) {
    const cadence =
      cycle.days.length > 0
        ? `${cycle.days.length === 1 ? 'Día' : 'Días'} ${cycle.days.join(' y ')}`
        : frequencyLabel(rule.frequency)
    return {
      title: rule.title,
      subtitle: `${formatCOP(rule.amount)} · ${cadence}`,
      ruleId: rule.id,
    }
  }
  return {
    title: 'Días de pago',
    subtitle: cycle.source === 'estimated' ? 'Por configurar' : describePaymentDays(cycle.days),
    ruleId: undefined,
  }
}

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
