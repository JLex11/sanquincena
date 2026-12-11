import { formatCOP } from '../format'
import { describeRuleSchedule, frequencyLabel } from '../frequency'
import type { MovementFrequency, MovementRule } from '../types'

export interface DetectedSalarySource {
  ruleId: string
  title: string
  amount: number
  frequency: MovementFrequency
  monthlyEquivalent: number
  score: number
}

const SALARY_TITLE = /(salario|sueldo|n[oó]mina|quincena)/i
const EXCLUDED_TITLE =
  /(arriendo|renta|venta|bono|reembolso|devoluci[oó]n|prima|cesant|inter[eé]s|dividendo|rendimiento|subsidio)/i
const TRANSPORT_ONLY_TITLE = /^\s*auxilio/i

/** Monthly equivalent of a recurring rule amount. */
export function monthlyEquivalent(rule: Pick<MovementRule, 'frequency' | 'amount'>): number {
  const amount = Number.isFinite(rule.amount) ? Math.max(0, rule.amount) : 0
  switch (rule.frequency) {
    case 'once':
      return Math.round(amount)
    case 'weekly':
      return Math.round((amount * 52) / 12)
    case 'biweekly':
      return Math.round((amount * 26) / 12)
    case 'semimonthly':
      return Math.round(amount * 2)
    case 'monthly':
      return Math.round(amount)
    case 'semiannual':
      return Math.round(amount / 6)
    case 'annual':
      return Math.round(amount / 12)
    case 'monthly_buffer':
      return 0
  }
}

function scoreRule(rule: MovementRule): number {
  if (rule.kind !== 'income') return 0
  if (rule.category === 'Prestaciones') return 0
  if (EXCLUDED_TITLE.test(rule.title)) return 0
  if (TRANSPORT_ONLY_TITLE.test(rule.title)) return 0
  const salaryTitle = SALARY_TITLE.test(rule.title)
  // Salary is recurring; a one-off payment is a bonus, settlement or extra
  // income and must not become the base of the benefits calculation.
  if (rule.frequency === 'once') return 0

  let score = 0
  if (salaryTitle) score += 3
  if (rule.frequency === 'semimonthly' || rule.frequency === 'monthly') score += 1
  if (rule.category === 'Ingresos') score += 1
  return score
}

/**
 * Finds income rules that look like the user's salary. The result is ordered by
 * confidence so the setup sheet can preselect the strongest candidates and let
 * the user untick the rest.
 */
export function detectSalarySources(rules: ReadonlyArray<MovementRule>): DetectedSalarySource[] {
  return rules
    .map((rule) => {
      const score = scoreRule(rule)
      return {
        ruleId: rule.id,
        title: rule.title,
        amount: rule.amount,
        frequency: rule.frequency,
        monthlyEquivalent: monthlyEquivalent(rule),
        score,
      }
    })
    .filter((source) => source.score > 0 && source.monthlyEquivalent > 0)
    .sort((a, b) => b.score - a.score || b.monthlyEquivalent - a.monthlyEquivalent)
}

/**
 * Default selection for the onboarding card: all sources with the strongest
 * evidence. Two payroll rules (quincena 1 and 2) usually share the same score
 * and are summed; a rent or a one-off income scores lower and is left out.
 */
export function selectDetectedSalary(
  sources: ReadonlyArray<DetectedSalarySource>,
): DetectedSalarySource[] {
  if (sources.length === 0) return []
  const maxScore = Math.max(...sources.map((source) => source.score))
  return sources.filter((source) => source.score === maxScore)
}

export function sumSalarySources(sources: ReadonlyArray<DetectedSalarySource>): number {
  return Math.round(sources.reduce((total, source) => total + source.monthlyEquivalent, 0))
}

/**
 * Human-readable explanation of how a detected source becomes the monthly
 * salary. Shows the per-payment amount and the multiplier so a semimonthly
 * rule is not mistaken for a monthly one.
 */
export function describeSalarySource(source: DetectedSalarySource, rule?: MovementRule): string {
  const schedule = rule ? describeRuleSchedule(rule) : frequencyLabel(source.frequency)
  const basis = source.frequency === 'monthly' ? 'al mes' : 'por pago'
  const monthly =
    source.monthlyEquivalent !== source.amount
      ? ` → ${formatCOP(source.monthlyEquivalent)}/mes`
      : ''
  return `${source.title}: ${formatCOP(source.amount)} ${basis} · ${schedule}${monthly}`
}

export function salaryFromRuleIds(
  rules: ReadonlyArray<MovementRule>,
  ruleIds: ReadonlyArray<string>,
): number {
  const ids = new Set(ruleIds)
  return Math.round(
    rules
      .filter((rule) => ids.has(rule.id))
      .reduce((total, rule) => total + monthlyEquivalent(rule), 0),
  )
}

/** Earliest start date among the selected salary rules. */
export function salaryStartDate(
  rules: ReadonlyArray<MovementRule>,
  ruleIds: ReadonlyArray<string>,
): string | undefined {
  const ids = new Set(ruleIds)
  const dates = rules.filter((rule) => ids.has(rule.id)).map((rule) => rule.startDateISO)
  if (dates.length === 0) return undefined
  return dates.sort()[0]
}
