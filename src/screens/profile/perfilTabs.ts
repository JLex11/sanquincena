import type { SegmentedOption } from '../../components/ui'
import { formatCOP } from '../../domain/format'
import { describePaymentDays, frequencyLabel } from '../../domain/frequency'
import type { ResolvedPayCycle } from '../../domain/payCycle'
import type { MovementRule } from '../../domain/types'
import type { PerfilTabId } from '../../navigation/types'

export type { PerfilTabId }

export const TAB_OPTIONS: ReadonlyArray<SegmentedOption<PerfilTabId>> = [
  { value: 'preferencias', label: 'General' },
  { value: 'captura', label: 'Captura' },
  { value: 'perfil', label: 'Datos' },
]

export function profileLayout(contentWidth: number, split: boolean) {
  const gutter = Math.max(0, (contentWidth - 1120) / 2)
  const menuWidth = split ? Math.min(360, Math.round(contentWidth * 0.4)) : 0
  return { gutter, menuWidth }
}

export function tabFromRouteParam(param: unknown): PerfilTabId {
  return param === 'perfil' || param === 'captura' ? param : 'preferencias'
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
