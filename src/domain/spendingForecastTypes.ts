import type { DailyProjectionPoint } from './types'

export interface HabitCategory {
  category: string
  weekly: number
}
export interface SpendingHabits {
  weeks: number
  categories: HabitCategory[]
}
export interface SpendingForecast {
  points: DailyProjectionPoint[]
  lowestPoint: DailyProjectionPoint
  projectedEndTotal: number
  estimatedSpending: number
  categories: { category: string; amount: number }[]
  weeks: number
}
