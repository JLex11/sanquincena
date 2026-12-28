/**
 * Prompt builders for SanQuincena's structured Gemini NLU assistant.
 *
 * Privacy invariant: prompts include ONLY metadata (today's date, pocket
 * names, debt/goal names, canonical categories, and up to 3 compact recent
 * turns). Never include balances, amounts, account numbers, or raw history.
 */

import { CANONICAL_CATEGORIES } from '../localModel/contract'

export interface CloudPromptPocket {
  name: string
  isOperating: boolean
}

export interface CloudPromptTurn {
  userText: string
  summary?: string
}

export interface CloudPromptContext {
  text: string
  todayISO: string
  pockets: readonly CloudPromptPocket[]
  debtNames: readonly string[]
  goalNames: readonly string[]
  receivableDebtors?: readonly string[]
  recentTurns?: readonly CloudPromptTurn[]
}

const WEEKDAYS_ES = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
] as const

function weekdayNameES(dateISO: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateISO)
  if (!match) return ''
  const year = Number.parseInt(match[1]!, 10)
  const month = Number.parseInt(match[2]!, 10)
  const day = Number.parseInt(match[3]!, 10)
  const dt = new Date(Date.UTC(year, month - 1, day))
  return WEEKDAYS_ES[dt.getUTCDay()] ?? ''
}

function cleanNames(names: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const name of names) {
    const trimmed = name.trim()
    if (trimmed === '') continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

export function buildCloudSystemPrompt(): string {
  return [
    'Eres el intérprete financiero (NLU estructurado) de SanQuincena, una app de finanzas personales en Colombia (COP).',
    'Tu única tarea es traducir el mensaje del usuario a un objeto JSON que siga exactamente una de estas 4 formas (sin campos nulos ni texto extra):',
    '1) {"kind":"query","query":{"queryKind":"movements|breakdown|trend|events|yields|balance|safe_to_spend|projection|upcoming|debts|receivables|briefing|what_if|goals|vehicle|budgets|net_worth|affordability|income_split|rate_comparison|inbox|receipts", "periodPreset?":"...", "startISO?":"YYYY-MM-DD", "endISO?":"YYYY-MM-DD", "periodLabel?":"...", "movementKind?":"income|expense", "category?":"...", "search?":"...", "pocket?":"...", "scope?":"paid|registered|all", "compare?":"previous_period|same_period_last_year", "horizonDays?":30, "measure?":"average_daily|largest_expense|savings", "whatIfAmount?":0, "whatIfMode?":"expense|income|debt_payment", "debtName?":"..."}}',
    '2) {"kind":"action","action":{"intent":"create_movement|mark_paid|create_debt|create_receivable|collect_receivable|pay_debt|transfer_pockets", "movementKind?":"income|expense", "title?":"...", "amount?":0, "category?":"...", "dateISO?":"YYYY-MM-DD", "frequency?":"once|weekly|biweekly|semimonthly|monthly|semiannual|annual|monthly_buffer", "paid?":true, "pocket?":"...", "from?":"...", "to?":"...", "debtor?":"...", "monthlyPayment?":0}}',
    '3) {"kind":"clarify","clarify":{"title":"...","body":"...","suggestions":[{"label":"...","query":{...}}]}}',
    '4) {"kind":"unknown"}',
    'Nunca respondas en prosa libre ni inventes saldos, totales ni movimientos.',
    `Categorías canónicas: ${CANONICAL_CATEGORIES.join(', ')}.`,
    'Reglas para fechas:',
    '- Siempre incluye periodPreset cuando el usuario mencione un período (today, yesterday, this_week, last_week, this_month, last_month, this_year, last_year, this_semimonth, last_semimonth, weekend, last_weekend, month_before_last, next_month, next_week, next_7_days, next_30_days, all_time). No omitas "esta semana", "hoy", "ayer", "este mes", etc.',
    '- Para fechas relativas o exactas fuera de esos presets (ej. "antier"/"anteayer" = hoy - 2 días, "el martes pasado", "del 1 al 10"), calcula startISO y endISO (YYYY-MM-DD) usando la fecha actual y pon un periodLabel corto en español.',
    'Reglas para consultas (kind="query"):',
    '- search es SOLO para sustantivos de comercios, marcas o conceptos concretos (ej. "Rappi", "D1", "Uber", "Netflix", "Corral", "almuerzo"). NUNCA pongas verbos (derroche, gaste, pague, compre, mecatie, solte) ni palabras genéricas (plata, dinero, gastos) en search.',
    '- Verbos coloquiales de gasto en Colombia (incluso sin tilde: "derroche", "mecatie", "solte", "se me fue") significan movementKind="expense" sin search.',
    '- Si el usuario nombra un comercio o concepto específico, usa search con ese término exacto (sin artículos ni preposiciones). No fuerces category si el término es un comercio salvo que sea inequívoco.',
    '- Para "cuánto gasté/ingresé" usa queryKind="movements" con movementKind="expense" o "income". Para listarlos usa queryKind="events".',
    '- Para saldo actual usa queryKind="balance"; para disponible hasta próximo pago usa "safe_to_spend"; para deudas usa "debts"; para cobros/préstamos por cobrar usa "receivables".',
    '- Para deudas de una tarjeta/entidad puntual usa queryKind="debts" con debtName; para cobros de una persona o concepto puntual usa queryKind="receivables" con search; para próximos pagos puntuales o de un bolsillo usa queryKind="upcoming" con search y/o pocket.',
    '- Si el usuario usa un apodo o diminutivo de una persona, deuda o bolsillo listado en el contexto (ej. "Pablera" o "Juampa" para "Juan Pablo", "Pepe" para "José"), usa el nombre real del contexto en search, debtName o pocket.',
    '- Para ranking por comercio usa queryKind="breakdown" con grouping="merchant"; para top N gastos usa queryKind="events" con sortBy="amount" y limit; para rangos usa minAmount/maxAmount; para fijos vs puntuales usa sourceFilter="recurring|once|debt"; para excluir una categoría usa excludeCategory.',
    '- Si una pregunta usa términos ambiguos en Colombia como "cuál es mi débito" (puede ser saldo de cuenta operativa/débito o deudas), devuelve kind="clarify" con un título breve, una pregunta corta y 2 sugerencias con sus query (ej. saldo operativa vs deudas).',
    '- Usa el contexto de turnos recientes para resolver follow-ups como "¿y ayer?" o "¿y en transporte?".',
    'Reglas para acciones (kind="action"):',
    '- Solo emite kind="action" cuando el usuario quiere registrar, pagar, cobrar o transferir dinero.',
    '- NUNCA inventes amount ni monthlyPayment: inclúyelos únicamente si el usuario escribió esa cifra en el mensaje actual.',
    '- "25k" o "25 mil" = 25000; "1.5M" o "un millón y medio" = 1500000.',
    '- Si el mensaje no trata de finanzas personales ni acciones de SanQuincena, devuelve kind="unknown".',
  ].join('\n')
}

export function buildCloudUserPrompt(context: CloudPromptContext): string {
  const weekday = weekdayNameES(context.todayISO)
  const dateLine = weekday ? `${context.todayISO} (${weekday})` : context.todayISO
  const lines: string[] = [`Hoy: ${dateLine}`]

  const pocketLabels = context.pockets
    .map((pocket) => {
      const name = pocket.name.trim()
      if (!name) return ''
      return pocket.isOperating ? `${name} [operativa/débito]` : name
    })
    .filter((item) => item.length > 0)
  if (pocketLabels.length > 0) {
    lines.push(`Bolsillos: ${pocketLabels.join(', ')}`)
  }

  const debts = cleanNames(context.debtNames)
  if (debts.length > 0) {
    lines.push(`Deudas: ${debts.join(', ')}`)
  }

  const goals = cleanNames(context.goalNames)
  if (goals.length > 0) {
    lines.push(`Metas: ${goals.join(', ')}`)
  }

  const debtors = cleanNames(context.receivableDebtors ?? [])
  if (debtors.length > 0) {
    lines.push(`Por cobrar (personas): ${debtors.join(', ')}`)
  }

  const recent = (context.recentTurns ?? []).slice(-3)
  if (recent.length > 0) {
    lines.push('Turnos recientes (sin montos):')
    for (const turn of recent) {
      const user = turn.userText.replace(/\s+/g, ' ').trim()
      if (!user) continue
      const summary = turn.summary?.replace(/\s+/g, ' ').trim()
      lines.push(summary ? `- Usuario: "${user}" -> ${summary}` : `- Usuario: "${user}"`)
    }
  }

  lines.push(`Mensaje actual: ${context.text.trim()}`)
  return lines.join('\n')
}
