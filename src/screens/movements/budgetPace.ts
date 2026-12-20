import { sliderMaximum } from '../../components/ui/amountSliderMath'
import { daysInMonth } from '../../domain/format'

export function budgetPace(todayISO: string, spent: number, limit: number) {
  const [year, month, day] = todayISO.split('-').map(Number) as [number, number, number]
  const days = daysInMonth(year, month)
  const remainingDays = days - day + 1
  const expected = Math.round((limit * day) / days)
  const remaining = limit - spent
  const daily = Math.floor(Math.max(0, remaining) / remainingDays)
  let status: 'unset' | 'over' | 'exhausted' | 'ahead' | 'ok' = 'ok'
  if (limit <= 0) status = 'unset'
  else if (remaining < 0) status = 'over'
  else if (remaining === 0) status = 'exhausted'
  else if (spent > expected) status = 'ahead'
  return { day, days, remainingDays, expected, remaining, daily, status }
}

export function budgetScale(limit: number, spent: number): number {
  const target = limit === 0 ? spent * 2 : Math.max(limit * 1.5, spent + spent / 10)
  if (target === 0) return 500_000
  const step = 10 ** Math.max(0, Math.floor(Math.log10(target)) - 1)
  return sliderMaximum(limit, Math.ceil(target / step) * step)
}
