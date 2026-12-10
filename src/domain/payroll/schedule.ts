import { addDaysISO } from '../format'
import type {
  MovementRule,
  OccurrencePartialPayment,
  PayrollProfile,
  PayrollScheduledRule,
} from '../types'
import { payoutsBetween } from './calculate'
import { isPayrollRule } from './normalize'
import type { PayrollInputs, PayrollPayout } from './types'

const SCHEDULE_HORIZON_DAYS = 400
const PAYROLL_CATEGORY = 'Prestaciones'

export interface PayrollSchedulePlan {
  scheduled: PayrollScheduledRule[]
  upserts: MovementRule[]
  deleteRuleIds: string[]
  dismissedPeriodKeys: string[]
  skippedPast: number
  skippedPaid: number
  skippedDeleted: number
  skippedPartial: number
}

function ruleTitle(payout: PayrollPayout): string {
  const year = payout.accrualStartISO.slice(0, 4)
  switch (payout.concept) {
    case 'prima_junio':
      return `Prima de servicios · jun ${year}`
    case 'prima_diciembre':
      return `Prima de servicios · dic ${year}`
    case 'intereses':
      return `Intereses cesantías ${year}`
    case 'cesantias':
      return `Cesantías ${year}`
  }
}

function matchesConcept(rule: MovementRule, payout: PayrollPayout): boolean {
  if (rule.kind !== 'income') return false
  if (payout.concept === 'intereses') return /inter[eé]s/i.test(rule.title)
  return /prima/i.test(rule.title)
}

function deterministicRuleId(payout: PayrollPayout): string {
  return `payroll-${payout.periodKey}`
}

function sameRuleShape(rule: MovementRule, next: MovementRule): boolean {
  return (
    rule.title === next.title &&
    rule.kind === next.kind &&
    rule.amount === next.amount &&
    rule.frequency === next.frequency &&
    rule.startDateISO === next.startDateISO &&
    rule.pocketId === next.pocketId &&
    rule.category === next.category
  )
}

function isEnabled(profile: PayrollProfile, payout: PayrollPayout): boolean {
  if (payout.concept === 'intereses') return profile.schedule.intereses
  if (payout.concept === 'prima_junio' || payout.concept === 'prima_diciembre') {
    return profile.schedule.prima
  }
  return false
}

function isConceptEnabled(
  profile: PayrollProfile,
  concept: PayrollScheduledRule['concept'],
): boolean {
  return concept === 'intereses' ? profile.schedule.intereses : profile.schedule.prima
}

/**
 * Builds the rule changes needed to keep the calendar in sync with the
 * employment profile. It never touches paid occurrences and respects manual
 * amount edits made by the user.
 */
export function buildPayrollSchedulePlan(input: {
  profile: PayrollProfile
  rules: ReadonlyArray<MovementRule>
  paidOccurrenceKeys: Record<string, boolean>
  paidOccurrencePartials?: Record<string, OccurrencePartialPayment[]>
  todayISO: string
  inputs: PayrollInputs
}): PayrollSchedulePlan {
  const { profile, rules, paidOccurrenceKeys, paidOccurrencePartials, todayISO, inputs } = input
  const horizonEndISO = addDaysISO(todayISO, SCHEDULE_HORIZON_DAYS)
  type ScheduledPayout = PayrollPayout & { concept: PayrollScheduledRule['concept'] }
  const payouts = payoutsBetween({ ...inputs, asOfISO: todayISO }, todayISO, horizonEndISO).filter(
    (payout): payout is ScheduledPayout =>
      payout.concept === 'prima_junio' ||
      payout.concept === 'prima_diciembre' ||
      payout.concept === 'intereses',
  )

  const existingByPeriod = new Map(profile.scheduled.map((entry) => [entry.periodKey, entry]))
  const dismissed = new Set(profile.dismissedPeriodKeys)
  const nextDismissed = new Set(dismissed)
  const scheduled: PayrollScheduledRule[] = []
  const upserts: MovementRule[] = []
  const deleteRuleIds: string[] = []
  let skippedPast = 0
  let skippedPaid = 0
  let skippedDeleted = 0
  let skippedPartial = 0

  const isPaid = (rule: MovementRule): boolean =>
    paidOccurrenceKeys[`${rule.id}:${rule.startDateISO}`] === true

  const hasPartials = (rule: MovementRule): boolean =>
    (paidOccurrencePartials?.[`${rule.id}:${rule.startDateISO}`]?.length ?? 0) > 0

  for (const payout of payouts) {
    if (!isEnabled(profile, payout)) continue
    if (dismissed.has(payout.periodKey)) continue
    const existing = existingByPeriod.get(payout.periodKey)
    const existingRule = existing ? rules.find((rule) => rule.id === existing.ruleId) : undefined
    const title = ruleTitle(payout)

    if (existingRule && isPaid(existingRule)) {
      skippedPaid += 1
      scheduled.push(existing!)
      continue
    }

    if (existingRule && existing && hasPartials(existingRule)) {
      // A partially paid occurrence keeps its frozen scheduled entry: no
      // upsert and no manualOverride rewrite while money is still missing.
      // (A partial occurrence is not in paidOccurrenceKeys, so it must never
      // be treated as paid/deleted here.)
      skippedPartial += 1
      scheduled.push(existing)
      continue
    }

    if (
      existingRule &&
      existing &&
      (existing.manualOverride === true ||
        existingRule.amount !== existing.syncedAmount ||
        existingRule.startDateISO !== existing.dateISO)
    ) {
      scheduled.push({
        ...existing!,
        amount: existingRule.amount,
        dateISO: existingRule.startDateISO,
        manualOverride: true,
      })
      continue
    }

    if (!existingRule) {
      if (existing) {
        // The user deleted this rule from Movimientos. Do not resurrect it on
        // every sync; remember the dismissal until they explicitly re-add it.
        nextDismissed.add(payout.periodKey)
        skippedDeleted += 1
        continue
      }
      if (payout.payDateISO < todayISO) {
        skippedPast += 1
        continue
      }
    }

    if (existingRule) {
      const next: MovementRule = {
        ...existingRule,
        title,
        kind: 'income',
        amount: payout.amount,
        frequency: 'once',
        startDateISO: payout.payDateISO,
        pocketId: profile.schedule.pocketId,
        category: PAYROLL_CATEGORY,
        active: true,
      }
      if (!sameRuleShape(existingRule, next)) upserts.push(next)
      scheduled.push({
        periodKey: payout.periodKey,
        concept: payout.concept,
        ruleId: existingRule.id,
        amount: payout.amount,
        dateISO: payout.payDateISO,
        syncedAmount: payout.amount,
      })
      continue
    }

    const adopted = rules.find(
      (rule) =>
        rule.frequency === 'once' &&
        rule.startDateISO === payout.payDateISO &&
        matchesConcept(rule, payout) &&
        !profile.scheduled.some((entry) => entry.ruleId === rule.id),
    )
    if (adopted) {
      const manualOverride = adopted.amount !== payout.amount
      scheduled.push({
        periodKey: payout.periodKey,
        concept: payout.concept,
        ruleId: adopted.id,
        amount: adopted.amount,
        dateISO: adopted.startDateISO,
        syncedAmount: adopted.amount,
        ...(manualOverride ? { manualOverride: true } : {}),
      })
      continue
    }

    const rule: MovementRule = {
      id: deterministicRuleId(payout),
      title,
      kind: 'income',
      amount: payout.amount,
      frequency: 'once',
      startDateISO: payout.payDateISO,
      pocketId: profile.schedule.pocketId,
      category: PAYROLL_CATEGORY,
      active: true,
    }
    upserts.push(rule)
    scheduled.push({
      periodKey: payout.periodKey,
      concept: payout.concept,
      ruleId: rule.id,
      amount: payout.amount,
      dateISO: payout.payDateISO,
      syncedAmount: payout.amount,
    })
  }

  const keptByPeriod = new Map<string, PayrollScheduledRule>()
  for (const entry of scheduled) keptByPeriod.set(entry.periodKey, entry)
  for (const entry of profile.scheduled) {
    if (keptByPeriod.has(entry.periodKey)) continue
    const rule = rules.find((item) => item.id === entry.ruleId)
    if (rule && hasPartials(rule)) {
      keptByPeriod.set(entry.periodKey, entry)
      continue
    }
    if (rule && isPaid(rule)) {
      keptByPeriod.set(entry.periodKey, entry)
      continue
    }
    if (!isConceptEnabled(profile, entry.concept)) {
      // Only remove rules this module generated. A rule the user created and
      // we adopted must survive when the concept is turned off; keep its entry
      // so re-enabling can adopt it again instead of creating a duplicate.
      if (rule && isPayrollRule(rule)) {
        deleteRuleIds.push(rule.id)
      } else if (rule) {
        keptByPeriod.set(entry.periodKey, entry)
      }
      continue
    }
    if (!rule) {
      // The rule was deleted outside the module. Mark the payment as dismissed
      // and let the detail sheet offer an explicit "re-add". The main payout
      // loop may have already counted it.
      if (!nextDismissed.has(entry.periodKey)) {
        nextDismissed.add(entry.periodKey)
        skippedDeleted += 1
      }
      continue
    }
    keptByPeriod.set(entry.periodKey, entry)
  }

  return {
    scheduled: [...keptByPeriod.values()].sort((a, b) => a.dateISO.localeCompare(b.dateISO)),
    upserts,
    deleteRuleIds: [...new Set(deleteRuleIds)],
    dismissedPeriodKeys: [...nextDismissed],
    skippedPast,
    skippedPaid,
    skippedDeleted,
    skippedPartial,
  }
}

export { PAYROLL_CATEGORY }
