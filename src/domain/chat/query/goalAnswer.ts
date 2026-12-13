import { formatCOP, formatSpanishDate } from '../../format'
import { buildGoalProgress, type GoalProgress, goalContributionPlan } from '../../goals'
import type { ResolvedPayCycle } from '../../payCycle'
import type { FinancialState, Goal } from '../../types'
import { normalizeText } from '../normalize'
import type { ChatAnswer, QuerySpec } from './types'

const genericNames = new Set([
  '',
  'meta',
  'metas',
  'mi meta',
  'la meta',
  'ahorro',
  'ahorros',
  'meta de ahorro',
  'metas de ahorro',
])

function chooseGoal(goals: Goal[], missing?: string): ChatAnswer {
  const names = goals.map((goal) => goal.title)
  return {
    kind: 'clarify',
    title: missing ? 'Meta no encontrada' : '¿Cuál meta quieres consultar?',
    body: missing
      ? `No encontré «${missing}». Puedes consultar ${names.join(', ')}.`
      : 'Elige una para ver el cálculo por separado.',
    suggestions: goals.map((goal, index) => ({
      label:
        names.indexOf(goal.title) === names.lastIndexOf(goal.title)
          ? goal.title
          : `${index + 1}. ${goal.title} · ${formatCOP(goal.targetAmount)}`,
      patch: { category: goal.title, pocketId: goal.pocketId },
    })),
  }
}

function progressNote(item: GoalProgress, todayISO: string, nextISO: string): string {
  const { remaining, vehicleAdvice, goal, paydaysRemaining, requiredPerPayday } = item
  if (!remaining) return vehicleAdvice ?? 'Meta cumplida.'
  if (!goal.targetDateISO)
    return 'Define una fecha en Plan → Metas para calcular el aporte por cobro.'
  const deadline = formatSpanishDate(goal.targetDateISO)
  if (!paydaysRemaining) {
    const date =
      goal.targetDateISO < todayISO
        ? `La fecha objetivo pasó el ${deadline}.`
        : `Tu fecha objetivo es el ${deadline}.`
    return `${date} Ya no quedan cobros. Completa ${formatCOP(remaining)} hoy.`
  }
  const nextDate = nextISO === todayISO ? 'hoy' : `el ${formatSpanishDate(nextISO)}`
  const quota = requiredPerPayday
    ? `Aparta ${formatCOP(Math.ceil(requiredPerPayday))} ${nextDate}`
    : (vehicleAdvice ?? 'Aporte cubierto')
  const count = paydaysRemaining === 1 ? 'Queda 1 cobro' : `Quedan ${paydaysRemaining} cobros`
  return `${count} hasta el ${deadline}. ${quota}. ${item.onTrack ? 'Vas al día.' : 'Vas por debajo del ritmo previsto.'}`
}

function earlierGoal(
  item: GoalProgress,
  state: FinancialState,
  todayISO: string,
  cycle: ResolvedPayCycle,
): ChatAnswer | undefined {
  if (!item.remaining || !item.paydaysRemaining) return undefined
  const { goal, paydaysRemaining } = item
  const dates = cycle.upcomingPaydaysISO.filter((date) =>
    goal.vehicleRuleId ? date >= todayISO : date > todayISO,
  )
  const earlier = dates[paydaysRemaining - 2]
  // Reuse the same ledger credits when today's vehicle contribution was partially made.
  const revised = earlier
    ? buildGoalProgress(
        [{ ...goal, targetDateISO: earlier }],
        state.pockets,
        cycle,
        todayISO,
        state.ledger,
      )[0]
    : undefined
  const amount = Math.ceil(revised?.requiredPerPayday ?? item.remaining)
  const next = Math.ceil(item.requiredPerPayday ?? 0)
  const when = dates[0] === todayISO ? 'hoy' : 'en el próximo cobro'
  const action = amount ? `aparta ${formatCOP(amount)} ${when}` : 'ya cubriste el aporte de hoy'
  const difference = amount > next ? ` Son ${formatCOP(amount - next)} adicionales.` : ''
  return {
    kind: 'metric',
    title: goal.title,
    overline: earlier ? 'Aporte para adelantar la meta' : 'Para completarla hoy',
    amount,
    caption: earlier
      ? `Para terminar el ${formatSpanishDate(earlier)}, un cobro antes, ${action}.${difference}`
      : 'Solo queda un cobro. Para terminar antes, tendrías que cubrir todo el faltante hoy.',
    secondary: { label: 'Falta por ahorrar', amount: item.remaining },
    detail: { kind: 'goals', rows: [] },
    filter: {},
  }
}

export function buildGoalAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  cycle: ResolvedPayCycle,
): ChatAnswer {
  const active = (state.goals ?? []).filter((goal) => goal.status === 'active')
  const completed = (state.goals ?? []).filter((goal) => goal.status === 'done')
  const wanted = normalizeText(spec.category ?? '').text
  const named = !genericNames.has(wanted)
  const matches = (goal: Goal) => normalizeText(goal.title).text === wanted
  let candidates = active
  if (spec.pocketId) candidates = active.filter((goal) => goal.pocketId === spec.pocketId)
  else if (named) candidates = active.filter(matches)
  if (!candidates.length) {
    const finished = completed.find((goal) =>
      spec.pocketId ? goal.pocketId === spec.pocketId : named && matches(goal),
    )
    if (finished || (!active.length && completed.length && !named && !spec.pocketId)) {
      return {
        kind: 'clarify',
        title: finished
          ? `${finished.title} · Meta finalizada`
          : 'Todas tus metas están finalizadas',
        body: finished
          ? `El objetivo era ${formatCOP(finished.targetAmount)}. Ya no requiere aportes.`
          : 'Puedes consultar las metas completadas en Plan → Metas.',
        suggestions: [],
      }
    }
    if (!active.length)
      return {
        kind: 'clarify',
        title: 'Sin metas activas',
        body: 'Crea una en Plan → Metas para ver cuánto te falta.',
        suggestions: [],
      }
    if (named && !spec.pocketId)
      candidates = active.filter((goal) => normalizeText(goal.title).text.includes(wanted))
    if (!candidates.length) return chooseGoal(active, spec.category || 'esa meta')
  }
  if (candidates.length > 1 && (named || spec.goalView === 'pace')) return chooseGoal(candidates)
  const progress = buildGoalProgress(candidates, state.pockets, cycle, todayISO, state.ledger)
  const single = progress.length === 1 ? progress[0] : undefined
  const plan = goalContributionPlan(progress, cycle, todayISO)
  const estimate =
    cycle.source === 'estimated' && plan.pending.some((item) => item.paydaysRemaining !== null)
      ? 'Ciclo estimado. Configura tus días de pago en Preferencias.'
      : undefined
  if (single && spec.goalView === 'pace') {
    const faster = earlierGoal(single, state, todayISO, cycle)
    if (faster?.kind === 'metric') return { ...faster, footnote: estimate }
  }

  const saved = spec.goalView === 'saved'
  const contribution = spec.goalView === 'contribution' && !plan.undatedOnly
  const urgent = plan.urgent.length > 0
  const amountFor = (item: GoalProgress) => {
    if (contribution) return Math.ceil(urgent ? item.remaining : (item.requiredPerPayday ?? 0))
    return Math.round(saved ? item.saved : item.remaining)
  }
  const rows = (contribution ? plan.selected : progress).map((item) => ({
    id: item.goal.id,
    label: item.goal.title,
    amount: amountFor(item),
  }))
  const amount = contribution ? plan.total : rows.reduce((sum, row) => sum + row.amount, 0)
  const remaining = Math.round(progress.reduce((sum, item) => sum + item.remaining, 0))
  const reserved = Math.round(progress.reduce((sum, item) => sum + item.saved, 0))
  const title = single?.goal.title ?? `${progress.length} metas`
  const overline = saved
    ? 'Ahorrado'
    : contribution
      ? urgent
        ? 'Completa hoy'
        : 'Próximo aporte'
      : 'Falta por ahorrar'
  let caption: string
  if (single) {
    caption = `Has ahorrado ${formatCOP(single.saved)} de ${formatCOP(single.target)} (${Math.round(single.progress * 100)}%). ${progressNote(single, todayISO, plan.date)}`
  } else if (plan.undatedOnly) {
    caption = 'Define fechas objetivo en Plan → Metas para calcular los aportes por cobro.'
  } else if (!plan.pending.length) {
    caption = 'Todas tus metas activas tienen el dinero completo.'
  } else if (urgent) {
    caption = `Completa ${formatCOP(plan.total)} hoy. Ya no quedan cobros para ${plan.urgent.map((item) => item.goal.title).join(', ')}.`
  } else if (!plan.total) {
    caption = 'Ya cubriste el aporte de hoy.'
  } else {
    caption = `Aparta ${formatCOP(plan.total)} el ${formatSpanishDate(plan.date)} para las metas con fecha.`
  }
  return {
    kind: 'metric',
    title,
    overline,
    amount,
    caption,
    secondary:
      saved || contribution
        ? { label: 'Falta por ahorrar', amount: remaining }
        : { label: 'Ahorrado', amount: reserved },
    detail: { kind: 'goals', rows: single ? [] : rows },
    footnote: estimate,
    filter: {},
  }
}
