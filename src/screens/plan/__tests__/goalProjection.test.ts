import { describe, expect, test } from 'bun:test'
import { addDaysISO } from '../../../domain/format'
import { buildGoalProgress } from '../../../domain/goals'
import type { ResolvedPayCycle } from '../../../domain/payCycle'
import type { Goal } from '../../../domain/types'
import { goalTimeline, projectGoal } from '../goalProjection'

const today = '2026-02-15'
const cycle: ResolvedPayCycle = {
  source: 'manual',
  days: [15, 30],
  previousPaydayISO: '2026-01-30',
  previousPaydaysISO: ['2026-01-30'],
  nextPaydayISO: today,
  daysUntilNextPayday: 0,
  upcomingPaydaysISO: [today, '2026-02-28', '2026-03-15', '2026-03-30', '2026-04-15'],
}

function scenario(overrides: Partial<Goal> = {}, balance = 250_000, calendar = cycle) {
  const goal: Goal = {
    id: 'goal',
    title: 'Viaje',
    targetAmount: 1_000_000,
    targetDateISO: '2026-03-17',
    pocketId: 'pocket',
    createdAtISO: '2026-01-01',
    status: 'active',
    ...overrides,
  }
  const pocket = {
    id: goal.pocketId,
    name: goal.title,
    balance,
    rateEA: 0,
    createdAtISO: goal.createdAtISO,
  }
  const item = buildGoalProgress([goal], [pocket], calendar, today)[0]!
  const timeline = goalTimeline(item, calendar, today)
  return { item, timeline, project: (amount: number) => projectGoal(item, timeline, amount) }
}

describe('proyección de metas', () => {
  test('respeta febrero, conserva el objetivo y acota el último aporte al faltante', () => {
    const { timeline, project } = scenario()
    expect(timeline).toMatchObject({ suggested: 375_000, maximum: 750_000, dueCount: 2 })
    expect(project(timeline.suggested).finish).toBe('2026-03-15')
    expect(project(800_000).finish).toBe('2026-02-28')
    expect(project(300_000).points).toEqual([
      { date: '2026-02-28', saved: 550_000, deadline: false, reached: false },
      { date: '2026-03-15', saved: 850_000, deadline: true, reached: false },
      { date: '2026-03-30', saved: 1_000_000, deadline: false, reached: true },
      { date: '2026-04-15', saved: 1_000_000, deadline: false, reached: false },
    ])
  })

  test('sin aporte conserva el ahorro y sin fechas suficientes no inventa el cierre', () => {
    const { project } = scenario()
    const idle = project(0)
    expect(idle.count).toBeNull()
    expect(idle.finish).toBeUndefined()
    expect(idle.points.map((point) => point.saved)).toEqual([250_000, 250_000, 250_000, 250_000])
    const slow = project(50_000)
    expect(slow.count).toBe(15)
    expect(slow.finish).toBeUndefined()
    expect(slow.points.at(-1)).toMatchObject({ saved: 450_000, reached: false })
  })

  test('una meta vencida permite completar hoy sin duplicar el cobro de hoy', () => {
    const { timeline, project } = scenario({ targetDateISO: '2026-02-10' })
    expect(timeline).toMatchObject({ immediate: true, suggested: 750_000, dueCount: 0 })
    expect(project(timeline.suggested).finish).toBe(today)
    expect(project(375_000).finish).toBe('2026-02-28')
  })

  test('la meta vinculada a la moto incluye la cuota pendiente de hoy', () => {
    const { timeline, project } = scenario({ vehicleRuleId: 'soat' })
    expect(timeline.suggested).toBe(250_000)
    expect(project(250_000).points[0]).toMatchObject({ date: today, saved: 500_000 })
    expect(project(250_000).finish).toBe('2026-03-15')
  })

  test('un abono parcial de la moto no reduce las cuotas futuras al faltante de hoy', () => {
    const { item } = scenario({ vehicleRuleId: 'soat' })
    const partial = goalTimeline({ ...item, requiredPerPayday: 25_000 }, cycle, today)
    expect(partial.suggested).toBe(250_000)
    const paid = goalTimeline({ ...item, requiredPerPayday: 0 }, cycle, today)
    expect(paid.dates[0]).toBe('2026-02-28')
    expect(paid.suggested).toBe(375_000)
  })

  test('sin fecha propone seis aportes y respeta el fin del calendario', () => {
    const { timeline, project } = scenario({ targetDateISO: undefined })
    expect(timeline.suggested).toBe(125_000)
    expect(project(timeline.suggested).finish).toBeUndefined()
    expect(project(timeline.suggested).count).toBe(6)
  })

  test('sin fecha objetivo no marca un vencimiento y cubre primero el saldo negativo', () => {
    const { timeline, project } = scenario({ targetDateISO: undefined }, -400_000)
    expect(timeline.dueCount).toBeNull()
    const { points } = project(350_000)
    expect(points.some((point) => point.deadline)).toBe(false)
    expect(points.map((point) => point.saved)).toEqual([0, 300_000, 650_000, 1_000_000])
  })

  test('resume plazos largos sin duplicar las marcas ni perder la fecha de llegada', () => {
    const dates = Array.from({ length: 100 }, (_, i) => addDaysISO(today, (i + 1) * 7))
    const { project } = scenario({ targetDateISO: dates[30] }, 0, {
      ...cycle,
      upcomingPaydaysISO: dates,
    })
    const { points, finish } = project(10_000)
    expect(points).toHaveLength(24)
    expect(points.filter((point) => point.deadline)).toHaveLength(1)
    expect(points.find((point) => point.deadline)?.date).toBe(dates[30])
    expect(points.some((point) => point.reached)).toBe(false)
    expect(finish).toBe(dates[99])
    const faster = project(50_000)
    expect(faster.points.map((p) => p.date)).toEqual(points.map((p) => p.date))
    expect(faster.points.filter((p) => p.reached)).toHaveLength(1)
    expect(faster.points.at(-1)?.saved).toBe(1_000_000)
  })

  test('conserva la marca exacta y el orden para cualquier fecha en un calendario largo', () => {
    const dates = Array.from({ length: 260 }, (_, i) => addDaysISO(today, (i + 1) * 7))
    for (const date of dates) {
      const { project } = scenario({ targetDateISO: date }, 0, {
        ...cycle,
        upcomingPaydaysISO: dates,
      })
      const { points } = project(0)
      expect(points.find((p) => p.deadline)?.date).toBe(date)
      expect(points.every((p, i) => !i || p.date > points[i - 1]!.date)).toBe(true)
    }
  })
})
