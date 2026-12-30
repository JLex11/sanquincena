import {
  advanceYearMonth,
  clampPaymentDay,
  estimateMonthlyPayment,
  generateDebtSchedule,
  nextPaymentMonthStart,
  openInstallment,
} from './amortization'
import { businessPayrollProjectedEvents } from './businessPayroll/projection'
import {
  applyPrincipalToDebt,
  debtMonthlyFees,
  debtScheduleTotal,
  usesVariableCardSchedule,
} from './cardBilling'
import { addDaysISO, clampDayOfMonth, daysBetweenISO } from './format'
import { occurrenceTerms } from './occurrenceTerms'
import { DEFAULT_REMUNERATED_POCKET_ID, OPERATING_POCKET_ID } from './pockets'
import { eaToDailyRate, eaToMonthlyRate } from './rates'
import {
  isReceivablePartiallyCollected,
  receivableCollectedAmount,
  receivableRemainingAmount,
} from './receivable'
import { isRuleOccurrence, resolveRuleCopAmount, ruleOccurrenceDatesBetween } from './ruleSchedule'
import type {
  DailyProjectionPoint,
  Debt,
  FinancialState,
  FloorBreachAlert,
  OccurrenceException,
  PocketId,
  ProjectionOptions,
  ProjectionResult,
  ScenarioDebtOutcome,
  TimelineEvent,
  TimelineEventSource,
} from './types'

/** ISO dates compare lexicographically; Math.min would coerce them to NaN. */
function earliestISO(a: string, b: string): string {
  if (a < b) return a
  return b
}

function latestISO(a: string, b: string): string {
  if (a < b) return b
  return a
}

interface QueuedEvent {
  source: TimelineEventSource
  orderPriority: number
  id: string
  key: string
  dateISO: string
  scheduledDateISO: string
  originalDateISO: string
  kind: 'income' | 'expense' | 'transfer'
  title: string
  category: string
  signedAmount: number
  displayAmount: number
  pocketId: PocketId
  toPocketId?: PocketId
  ruleId?: string
  debtId?: string
  cardPlanId?: string
  installmentsTotal?: number
  receivableId?: string
  transferId?: string
  paid: boolean
  skipped: boolean
  isException: boolean
  historicalAmountUnknown?: boolean
  historicalDetailsUnknown?: boolean
  interestAmount?: number
  principalAmount?: number
  scenarioExtraAmount?: number
  expectedAmount?: number
  paidAmount?: number
  remainingAmount?: number
}

function dayOfMonthFromISO(dateISO: string): number {
  const day = Number.parseInt(dateISO.slice(8, 10), 10)
  return Number.isFinite(day) ? clampPaymentDay(day) : 1
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0
}

function safeFinancialValue(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER
}

function unsafeProjection(): ProjectionResult {
  return {
    error: 'La proyección supera el límite numérico seguro para calcular saldos.',
    points: [],
    timelineEvents: [],
    floorBreaches: [],
    lowestPoint: null,
    projectedEndTotal: 0,
    projectedTotalInterestEarned: 0,
    debtOutcomes: [],
  }
}

function parseYearMonthDay(dateISO: string): {
  year: number
  month: number
  day: number
} {
  const parts = dateISO.split('-')
  return {
    year: Number.parseInt(parts[0]!, 10),
    month: Number.parseInt(parts[1]!, 10),
    day: Number.parseInt(parts[2]!, 10),
  }
}

function addQueuedEvent(
  eventsByDate: Map<string, QueuedEvent[]>,
  dateISO: string,
  event: QueuedEvent,
): void {
  const bucket = eventsByDate.get(dateISO)
  if (bucket) {
    bucket.push(event)
  } else {
    eventsByDate.set(dateISO, [event])
  }
}

const TWO_DIGIT = Array.from({ length: 32 }, (_, index) =>
  index < 10 ? `0${index}` : String(index),
)

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

function daysInMonthNumber(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

/** Same output as addDaysISO, without allocating a Date per projected day. */
function formatISODate(year: number, month: number, day: number): string {
  const paddedYear = year < 1000 ? String(year).padStart(4, '0') : String(year)
  return `${paddedYear}-${TWO_DIGIT[month]}-${TWO_DIGIT[day]}`
}

export function projectCashFlow(
  state: FinancialState,
  options: ProjectionOptions,
): ProjectionResult {
  daysBetweenISO(options.startDateISO, options.startDateISO)

  const horizon = Number.isFinite(options.horizonDays)
    ? Math.max(0, Math.trunc(options.horizonDays))
    : 0

  const pocketById = new Map(state.pockets.map((pocket) => [pocket.id, pocket]))
  const reserveByRule = new Map(
    (state.goals ?? []).flatMap((goal) =>
      goal.vehicleRuleId && goal.status === 'active' && !pocketById.get(goal.pocketId)?.archived
        ? [[goal.vehicleRuleId, goal.pocketId] as const]
        : [],
    ),
  )
  // Archived pockets stay in history; the simulation only tracks active ones.
  // Events that reference a missing or archived pocket are treated as balance 0.
  const pocketBalances = new Map<PocketId, number>()
  const activePocketIds: PocketId[] = []
  for (const pocket of state.pockets) {
    if (pocket.archived === true) continue
    // Keep the raw value so the safety check still flags non-finite balances,
    // exactly like the previous fixed pockets did.
    pocketBalances.set(pocket.id, pocket.balance)
    activePocketIds.push(pocket.id)
  }

  const balancesAreSafe = (): boolean => {
    let total = 0
    for (const pocketId of activePocketIds) {
      const balance = pocketBalances.get(pocketId) ?? 0
      if (!safeFinancialValue(balance)) return false
      total += balance
      if (!safeFinancialValue(total)) return false
    }
    return true
  }
  const roundedTotalBalance = (): number => {
    let total = 0
    for (const pocketId of activePocketIds) {
      total += Math.round(pocketBalances.get(pocketId) ?? 0)
    }
    return total
  }
  const addToPocket = (pocketId: PocketId, delta: number): void => {
    const balance = pocketBalances.get(pocketId)
    if (balance === undefined) return
    pocketBalances.set(pocketId, balance + delta)
  }

  if (!balancesAreSafe()) return unsafeProjection()

  if (horizon === 0) {
    return {
      points: [],
      timelineEvents: [],
      floorBreaches: [],
      lowestPoint: null,
      projectedEndTotal: roundedTotalBalance(),
      projectedTotalInterestEarned: 0,
      debtOutcomes: [],
    }
  }

  const startDateISO = options.startDateISO
  const endDateISO = addDaysISO(startDateISO, horizon - 1)
  const includePoints = options.includePoints !== false
  const includeTimelineEvents = options.includeTimelineEvents !== false
  const sim = options.simulation
  const simEnabled = Boolean(sim?.enabled)

  // A What-if rate override keeps targeting the legacy 'remunerated' pocket when
  // it is active, otherwise the first active yield pocket, else it is ignored.
  let rateOverrideTargetId: PocketId | undefined
  let rateOverrideEA = 0
  if (simEnabled && sim?.remuneratedRateOverrideEA !== undefined) {
    const requestedRateEA = sim.remuneratedRateOverrideEA
    if (Number.isFinite(requestedRateEA)) {
      const legacy = pocketById.get(DEFAULT_REMUNERATED_POCKET_ID)
      const target =
        legacy !== undefined && legacy.archived !== true
          ? legacy
          : activePocketIds
              .map((pocketId) => pocketById.get(pocketId))
              .find((pocket) => pocket !== undefined && pocket.rateEA > 0)
      if (target !== undefined) {
        rateOverrideTargetId = target.id
        rateOverrideEA = requestedRateEA
      }
    }
  }

  const dailyRates = new Map<PocketId, number>()
  for (const pocketId of activePocketIds) {
    const pocket = pocketById.get(pocketId)
    if (pocket === undefined) continue
    const effectiveRateEA = pocketId === rateOverrideTargetId ? rateOverrideEA : pocket.rateEA
    const pocketDailyRate = eaToDailyRate(effectiveRateEA)
    if (pocketDailyRate > 0) dailyRates.set(pocketId, pocketDailyRate)
  }

  const eventsByDate = new Map<string, QueuedEvent[]>()
  const usedKeys = new Set<string>()
  const claimUniqueKey = (preferred: string): string => {
    if (!usedKeys.has(preferred)) {
      usedKeys.add(preferred)
      return preferred
    }
    let idx = 2
    while (usedKeys.has(`${preferred}#${idx}`)) {
      idx += 1
    }
    const next = `${preferred}#${idx}`
    usedKeys.add(next)
    return next
  }

  const startYM = parseYearMonthDay(startDateISO)
  const endYM = parseYearMonthDay(endDateISO)
  const pendingSince = state.pendingSinceISO ?? state.anchorDateISO
  const oldestPendingISO = earliestISO(pendingSince, startDateISO)

  // Payment keys retain their original occurrence identity even if the user
  // later changes the recurrence or deactivates the rule.
  const paidDatesByRule = new Map<string, string[]>()
  // Partially paid occurrences keep their candidate date too: the remaining
  // balance is still a projected event until the occurrence completes.
  const paymentKeys = [
    ...Object.entries(state.paidOccurrenceKeys)
      .filter(([, paid]) => paid)
      .map(([key]) => key),
    ...Object.entries(state.paidOccurrencePartials ?? {})
      .filter(([, partials]) => partials.length > 0)
      .map(([key]) => key),
  ]
  for (const key of paymentKeys) {
    const paid = true
    if (!paid || key.length < 12 || key[key.length - 11] !== ':') continue
    const ruleId = key.slice(0, -11)
    const dateISO = key.slice(-10)
    try {
      daysBetweenISO(dateISO, dateISO)
    } catch {
      continue
    }
    const dates = paidDatesByRule.get(ruleId) ?? []
    dates.push(dateISO)
    paidDatesByRule.set(ruleId, dates)
  }

  // Index only the exceptions that can contribute a candidate date. Grouping
  // by rule preserves the document order used by the previous per-rule scan.
  let exceptionsByRule: Map<string, OccurrenceException[]> | undefined
  for (const exception of Object.values(state.exceptions)) {
    if (exception.overrideDateISO === undefined) continue
    if (exceptionsByRule === undefined) exceptionsByRule = new Map()
    const list = exceptionsByRule.get(exception.ruleId)
    if (list) list.push(exception)
    else exceptionsByRule.set(exception.ruleId, [exception])
  }

  const incomeDelay = simEnabled ? sim?.incomeDelay : undefined

  // 1. Expand active movement rules + single-occurrence exceptions
  for (const rule of state.rules) {
    const adjustment = simEnabled ? sim?.ruleAdjustments?.[rule.id] : undefined
    const adjustedActive = adjustment?.active ?? rule.active
    const adjustedAmount = adjustment?.amount ?? resolveRuleCopAmount(rule)
    const adjustedEndDateISO = adjustment?.endDateISO ?? rule.endDateISO
    const projectionRule =
      adjustment === undefined
        ? rule
        : {
            ...rule,
            active: adjustedActive,
            amount: adjustedAmount,
            endDateISO: adjustedEndDateISO,
          }
    const canProjectRule =
      adjustedActive &&
      Number.isFinite(adjustedAmount) &&
      adjustedAmount > 0 &&
      (!adjustedEndDateISO || adjustedEndDateISO >= rule.startDateISO)
    const paidDates = paidDatesByRule.get(rule.id) ?? []
    if (!canProjectRule && paidDates.length === 0) continue

    // A one-month cushion keeps an overdue occurrence visible when the
    // projection starts mid-period. The shared schedule owns the cadence.
    const candidateDates = canProjectRule
      ? ruleOccurrenceDatesBetween(projectionRule, addDaysISO(oldestPendingISO, -32), endDateISO)
      : []

    // An occurrence can be moved into the horizon from any date, not only
    // from the immediately adjacent months.
    const candidates = new Set(candidateDates)
    for (const paidDate of paidDates) candidates.add(paidDate)
    if (canProjectRule) {
      const ruleExceptions = exceptionsByRule?.get(rule.id)
      if (ruleExceptions !== undefined) {
        for (const exception of ruleExceptions) {
          const overrideDateISO = exception.overrideDateISO!
          if (
            overrideDateISO >= startDateISO &&
            overrideDateISO <= endDateISO &&
            isRuleOccurrence(projectionRule, exception.originalDateISO)
          ) {
            candidates.add(exception.originalDateISO)
          }
        }
      }
    }

    for (const originalDateISO of candidates) {
      const origKey = `${rule.id}:${originalDateISO}`
      const exc = state.exceptions[origKey]
      const paid = state.paidOccurrenceKeys[origKey] === true
      const partials = state.paidOccurrencePartials?.[origKey] ?? []
      const hasPartials = partials.length > 0
      const snapshot = paid || hasPartials ? state.paidOccurrenceSnapshots?.[origKey] : undefined
      const terms = occurrenceTerms(
        originalDateISO,
        adjustedAmount,
        exc,
        snapshot,
        hasPartials && !paid,
      )
      let scheduledDateISO = terms.scheduledDateISO
      let delayed = false
      if (
        incomeDelay !== undefined &&
        incomeDelay.ruleId === rule.id &&
        incomeDelay.originalDateISO === originalDateISO &&
        !paid &&
        !hasPartials
      ) {
        const delayDays = Math.trunc(incomeDelay.delayDays)
        if (Number.isFinite(delayDays) && delayDays !== 0) {
          scheduledDateISO = addDaysISO(scheduledDateISO, delayDays)
          delayed = true
        }
      }
      if (scheduledDateISO < oldestPendingISO && !paid && !hasPartials) continue
      const effectiveDateISO = latestISO(scheduledDateISO, startDateISO)

      if (effectiveDateISO < startDateISO || effectiveDateISO > endDateISO) {
        continue
      }

      const skipped = Boolean(exc?.skipped)
      const effectiveTitle = exc?.overrideTitle ?? rule.title
      // A snapshot freezes the programmed total at the first installment, so
      // later rule edits never change what this occurrence still owes.
      const frozenExpectedAmount = snapshot?.expectedAmount
      const effectiveAmount = terms.effectiveAmount
      if (scheduledDateISO < startDateISO && skipped && !paid) continue

      const rawSigned =
        frozenExpectedAmount ?? (rule.kind === 'income' ? effectiveAmount : -effectiveAmount)
      const recordedAdjustment = state.paidOccurrenceAdjustments?.[origKey]
      const historicalAmountUnknown =
        paid && !snapshot && (!recordedAdjustment || recordedAdjustment.amount === 0)
      const recordedAmount = paid
        ? (snapshot?.amount ?? recordedAdjustment?.amount ?? 0)
        : rawSigned
      const partialPaidSigned = hasPartials
        ? (snapshot?.kind ?? rule.kind) === 'income'
          ? partials.reduce((sum, item) => sum + item.amount, 0)
          : -partials.reduce((sum, item) => sum + item.amount, 0)
        : 0
      const remainingSigned = rawSigned - partialPaidSigned
      const futureSignedAmount = hasPartials ? remainingSigned : rawSigned
      const displaySignedAmount = paid
        ? recordedAmount
        : hasPartials
          ? remainingSigned
          : recordedAmount
      const uniqueKey = claimUniqueKey(origKey)
      const baseTitle = snapshot?.title ?? effectiveTitle
      const eventTitle = delayed ? `${baseTitle} (retrasado)` : baseTitle

      addQueuedEvent(eventsByDate, effectiveDateISO, {
        source: 'rule',
        orderPriority: 0,
        id: uniqueKey,
        key: uniqueKey,
        dateISO: effectiveDateISO,
        scheduledDateISO,
        originalDateISO,
        kind:
          snapshot?.kind ??
          (paid && recordedAmount !== 0 ? (recordedAmount > 0 ? 'income' : 'expense') : rule.kind),
        title: eventTitle,
        category: snapshot?.category ?? rule.category,
        signedAmount: skipped || paid ? 0 : futureSignedAmount,
        displayAmount: skipped && !paid ? 0 : displaySignedAmount,
        pocketId:
          snapshot?.pocketId ??
          (paid
            ? (recordedAdjustment?.pocketId ?? rule.pocketId)
            : (reserveByRule.get(rule.id) ?? rule.pocketId)),
        ruleId: rule.id,
        paid,
        skipped,
        isException: Boolean(exc),
        ...(historicalAmountUnknown ? { historicalAmountUnknown: true } : {}),
        ...(paid && !snapshot ? { historicalDetailsUnknown: true } : {}),
        ...(hasPartials
          ? {
              expectedAmount: rawSigned,
              paidAmount: partialPaidSigned,
              remainingAmount: remainingSigned,
            }
          : {}),
      })
    }
  }

  // 1b. Paid occurrences whose rule was deleted: keep them visible as history
  // without touching the balance (the cash delta is already in the pockets).
  const activeRuleIds = new Set(state.rules.map((rule) => rule.id))
  for (const [key, snapshot] of Object.entries(state.paidOccurrenceSnapshots ?? {})) {
    if (key.length < 12 || key[key.length - 11] !== ':') continue
    const ruleId = key.slice(0, -11)
    if (activeRuleIds.has(ruleId)) continue
    const orphanPartials = state.paidOccurrencePartials?.[key] ?? []
    const orphanPartial = orphanPartials.length > 0 && state.paidOccurrenceKeys[key] !== true
    const orphanScheduledDateISO =
      orphanPartial && snapshot.remainingExpectedDateISO !== undefined
        ? snapshot.remainingExpectedDateISO
        : snapshot.scheduledDateISO
    if (orphanScheduledDateISO > endDateISO) continue

    const effectiveDateISO = latestISO(orphanScheduledDateISO, startDateISO)
    const uniqueKey = claimUniqueKey(key)
    addQueuedEvent(eventsByDate, effectiveDateISO, {
      source: 'rule',
      orderPriority: 0,
      id: uniqueKey,
      key: uniqueKey,
      dateISO: effectiveDateISO,
      scheduledDateISO: orphanScheduledDateISO,
      originalDateISO: snapshot.scheduledDateISO,
      kind: snapshot.kind,
      title: snapshot.title,
      category: snapshot.category,
      // An incomplete partial from a deleted rule still owes its missing
      // balance: project the remainder (already-received cash is in pockets).
      signedAmount: orphanPartial
        ? (snapshot.expectedAmount ?? snapshot.programmedAmount ?? snapshot.amount) -
          snapshot.amount
        : 0,
      displayAmount: orphanPartial
        ? (snapshot.expectedAmount ?? snapshot.programmedAmount ?? snapshot.amount) -
          snapshot.amount
        : snapshot.amount,
      pocketId: snapshot.pocketId,
      ruleId,
      paid: !orphanPartial,
      skipped: false,
      isException: false,
      ...(orphanPartials.length > 0
        ? {
            expectedAmount: snapshot.expectedAmount ?? snapshot.amount,
            paidAmount: snapshot.amount,
            remainingAmount: (snapshot.expectedAmount ?? snapshot.amount) - snapshot.amount,
          }
        : {}),
    })
  }

  // 2. Expand included, uncollected receivables inside [startDateISO, endDateISO]
  for (const rec of state.receivables) {
    if (
      !rec.includedInProjection ||
      rec.collected ||
      !Number.isFinite(rec.amount) ||
      rec.amount <= 0
    ) {
      continue
    }
    const remaining = receivableRemainingAmount(rec)
    if (remaining <= 0) {
      continue
    }
    if (rec.expectedDateISO > endDateISO) {
      continue
    }

    const partial = isReceivablePartiallyCollected(rec)
    const uniqueKey = claimUniqueKey(`receivable:${rec.id}:${rec.expectedDateISO}`)
    const eventDateISO = latestISO(rec.expectedDateISO, startDateISO)
    addQueuedEvent(eventsByDate, eventDateISO, {
      source: 'receivable',
      orderPriority: 1,
      id: uniqueKey,
      key: uniqueKey,
      dateISO: eventDateISO,
      scheduledDateISO: rec.expectedDateISO,
      originalDateISO: rec.expectedDateISO,
      kind: 'income',
      title: rec.title,
      category: 'Me deben',
      signedAmount: remaining,
      displayAmount: remaining,
      pocketId: 'operating',
      receivableId: rec.id,
      paid: false,
      skipped: false,
      isException: false,
      ...(partial
        ? {
            expectedAmount: Math.round(rec.amount),
            paidAmount: receivableCollectedAmount(rec),
            remainingAmount: remaining,
          }
        : {}),
    })
  }

  // 3. Expand active debts (with optional What-if extra payments)
  const horizonMonths = Math.ceil(horizon / 28) + 2
  const activeDebts = state.debts.filter(
    (d) => d.active && Number.isFinite(d.balance) && d.balance > 0,
  )

  const debtOutcomes = new Map<string, ScenarioDebtOutcome>()
  const ensureDebtOutcome = (debt: Debt): ScenarioDebtOutcome => {
    let outcome = debtOutcomes.get(debt.id)
    if (outcome === undefined) {
      outcome = {
        debtId: debt.id,
        name: debt.name,
        payoffDateISO: null,
        totalInterest: 0,
        totalPrincipal: 0,
      }
      debtOutcomes.set(debt.id, outcome)
    }
    return outcome
  }
  for (const debt of activeDebts) ensureDebtOutcome(debt)

  const extraDebtMonthly =
    simEnabled &&
    sim?.extraDebtMonthlyPayment !== undefined &&
    Number.isFinite(sim.extraDebtMonthlyPayment) &&
    sim.extraDebtMonthlyPayment > 0
      ? Math.round(sim.extraDebtMonthlyPayment)
      : 0
  const extraDebtTargetId = simEnabled ? sim?.extraDebtTargetId : undefined
  const extraDebtOneTime =
    simEnabled &&
    sim?.extraDebtOneTimePayment !== undefined &&
    Number.isFinite(sim.extraDebtOneTimePayment) &&
    sim.extraDebtOneTimePayment > 0
      ? Math.round(sim.extraDebtOneTimePayment)
      : 0

  const oneTimeDebtTarget =
    extraDebtOneTime > 0 && activeDebts.length > 0
      ? extraDebtTargetId === undefined
        ? [...activeDebts].sort((a, b) => b.annualRateEA - a.annualRateEA)[0]
        : activeDebts.find((debt) => debt.id === extraDebtTargetId)
      : undefined
  const oneTimeDebtApplied =
    oneTimeDebtTarget === undefined
      ? 0
      : Math.min(extraDebtOneTime, debtScheduleTotal(oneTimeDebtTarget))

  let projectionDebts = activeDebts
  if (oneTimeDebtTarget !== undefined && oneTimeDebtApplied > 0) {
    const targetId = oneTimeDebtTarget.id
    const appliedTarget = applyPrincipalToDebt(oneTimeDebtTarget, oneTimeDebtApplied)
    projectionDebts = activeDebts.map((debt) => (debt.id === targetId ? appliedTarget : debt))
    const outcome = ensureDebtOutcome(oneTimeDebtTarget)
    outcome.totalPrincipal += oneTimeDebtApplied
    if (appliedTarget.balance <= 0) {
      outcome.payoffDateISO = startDateISO
    }
    const uniqueKey = claimUniqueKey(`scenario:debt-one-time:${targetId}`)
    addQueuedEvent(eventsByDate, startDateISO, {
      source: 'scenario',
      orderPriority: 1,
      id: uniqueKey,
      key: uniqueKey,
      dateISO: startDateISO,
      scheduledDateISO: startDateISO,
      originalDateISO: startDateISO,
      kind: 'expense',
      title: `Abono extra a ${oneTimeDebtTarget.name}`,
      category: 'Deudas',
      signedAmount: -oneTimeDebtApplied,
      displayAmount: -oneTimeDebtApplied,
      pocketId: 'operating',
      debtId: targetId,
      paid: false,
      skipped: false,
      isException: false,
    })
  }

  if (simEnabled && sim?.newDebt !== undefined) {
    const newDebt = sim.newDebt
    const principal =
      Number.isFinite(newDebt.principal) && newDebt.principal > 0
        ? Math.round(newDebt.principal)
        : 0
    const termMonths =
      Number.isFinite(newDebt.termMonths) && newDebt.termMonths > 0
        ? Math.max(1, Math.round(newDebt.termMonths))
        : 1
    if (principal > 0) {
      const syntheticDebt: Debt = {
        id: 'scenario-new-debt',
        name: newDebt.name.trim() || 'Compra financiada',
        kind: 'loan',
        balance: principal,
        monthlyPayment: estimateMonthlyPayment(principal, newDebt.annualRateEA, termMonths),
        annualRateEA: Number.isFinite(newDebt.annualRateEA) ? newDebt.annualRateEA : 0,
        cutoffDay: 1,
        paymentDay: dayOfMonthFromISO(newDebt.startDateISO),
        extraPayments: [],
        active: true,
        scheduleStartDateISO: newDebt.startDateISO,
      }
      projectionDebts = [...projectionDebts, syntheticDebt]
      ensureDebtOutcome(syntheticDebt)
    }
  }

  if (projectionDebts.length > 0 && extraDebtMonthly <= 0) {
    for (const debt of projectionDebts) {
      if (debt.balance <= 0) continue
      const outcome = ensureDebtOutcome(debt)
      const scheduleStart = debt.scheduleStartDateISO ?? state.anchorDateISO
      const elapsedMonths = Math.max(
        0,
        (startYM.year - parseYearMonthDay(scheduleStart).year) * 12 +
          startYM.month -
          parseYearMonthDay(scheduleStart).month,
      )
      const schedule = generateDebtSchedule(debt, scheduleStart, horizonMonths + elapsedMonths)
      for (const row of schedule.rows) {
        if (row.dateISO > endDateISO) continue
        if (row.dateISO >= startDateISO) {
          outcome.totalInterest += row.interest
          outcome.totalPrincipal += row.principal
          if (row.endingBalance <= 0 && outcome.payoffDateISO === null) {
            outcome.payoffDateISO = row.dateISO
          }
        }
        const eventDateISO = latestISO(row.dateISO, startDateISO)
        const uniqueKey = claimUniqueKey(`debt:${debt.id}:${row.dateISO}`)
        addQueuedEvent(eventsByDate, eventDateISO, {
          source: 'debt',
          orderPriority: 2,
          id: uniqueKey,
          key: uniqueKey,
          dateISO: eventDateISO,
          scheduledDateISO: row.dateISO,
          originalDateISO: row.dateISO,
          kind: 'expense',
          title: `Cuota ${debt.name}`,
          category: 'Deudas',
          signedAmount: -row.payment,
          displayAmount: -row.payment,
          pocketId: 'operating',
          debtId: debt.id,
          paid: false,
          skipped: false,
          isException: false,
          interestAmount: row.interest,
          principalAmount: row.principal,
        })
      }
    }
  } else if (projectionDebts.length > 0) {
    const runners = projectionDebts
      .map((debt, index) => {
        const safeDay = clampPaymentDay(debt.paymentDay)
        const scheduleStart = debt.scheduleStartDateISO ?? state.anchorDateISO
        const startSlot = nextPaymentMonthStart(scheduleStart, safeDay)
        let scheduledByDate:
          | Map<
              string,
              { payment: number; interest: number; principal: number; startingBalance: number }
            >
          | undefined
        let lastScheduledDateISO: string | undefined
        if (!usesVariableCardSchedule(debt) && openInstallment(debt)) {
          const first = generateDebtSchedule(debt, scheduleStart, 1).rows[0]
          if (first) scheduledByDate = new Map([[first.dateISO, first]])
        } else if (usesVariableCardSchedule(debt)) {
          const elapsedMonths = Math.max(
            0,
            (startYM.year - parseYearMonthDay(scheduleStart).year) * 12 +
              startYM.month -
              parseYearMonthDay(scheduleStart).month,
          )
          const baseSchedule = generateDebtSchedule(
            debt,
            scheduleStart,
            horizonMonths + elapsedMonths,
          )
          scheduledByDate = new Map(
            baseSchedule.rows.map((r) => [
              r.dateISO,
              {
                payment: r.payment,
                interest: r.interest,
                principal: r.principal,
                startingBalance: r.startingBalance,
              },
            ]),
          )
          // An empty map means the first obligation lies beyond the base
          // schedule's iteration cap (e.g. a plan due in years): treat the
          // whole horizon as "nothing scheduled yet" instead of falling
          // back to card-rate interest the base projection never charges.
          lastScheduledDateISO =
            scheduledByDate.size > 0 ? [...scheduledByDate.keys()].sort().at(-1) : endDateISO
        }
        return {
          debt,
          index,
          // Track the schedule obligation, not the raw balance field: with
          // inconsistent legacy data (plans above balance) starting from
          // balance would scale every quota down and lose principal.
          balance: debtScheduleTotal(debt),
          monthlyRate: eaToMonthlyRate(debt.annualRateEA),
          rawPayment: Number.isFinite(debt.monthlyPayment)
            ? Math.max(0, Math.round(debt.monthlyPayment))
            : 0,
          scheduledByDate,
          lastScheduledDateISO,
          safeDay,
          curYear: startSlot.year,
          curMonth: startSlot.month,
        }
      })
      .sort((a, b) => {
        if (b.debt.annualRateEA !== a.debt.annualRateEA) {
          return b.debt.annualRateEA - a.debt.annualRateEA
        }
        return a.index - b.index
      })

    const earliestMonth = Math.min(
      ...runners.map((runner) => runner.curYear * 12 + runner.curMonth - 1),
    )
    const finalMonth = endYM.year * 12 + endYM.month - 1
    for (let month = earliestMonth; month <= finalMonth; month++) {
      let extraPool = extraDebtMonthly
      let anyRemaining = false

      for (const runner of runners) {
        if (runner.balance <= 0) continue
        anyRemaining = true
        if (runner.curYear * 12 + runner.curMonth - 1 !== month) continue

        const dateISO = clampDayOfMonth(runner.curYear, runner.curMonth, runner.safeDay)
        const scheduled = runner.scheduledByDate?.get(dateISO)
        if (
          scheduled === undefined &&
          runner.lastScheduledDateISO !== undefined &&
          dateISO <= runner.lastScheduledDateISO
        ) {
          // Variable card with no obligation this cycle in the base schedule
          // (no due plans and no legacy balance): charge no quota this
          // month, but a targeted extra payment still prepays principal —
          // it must not silently vanish from the pool.
          const targetEligible =
            extraDebtTargetId === undefined || runner.debt.id === extraDebtTargetId
          const prepaid =
            dateISO < startDateISO || !targetEligible ? 0 : Math.min(extraPool, runner.balance)
          if (prepaid > 0) {
            extraPool -= prepaid
            runner.balance -= prepaid
            if (dateISO <= endDateISO) {
              const outcome = ensureDebtOutcome(runner.debt)
              outcome.totalPrincipal += prepaid
              if (runner.balance <= 0 && outcome.payoffDateISO === null) {
                outcome.payoffDateISO = dateISO
              }
              const eventDateISO = latestISO(dateISO, startDateISO)
              const uniqueKey = claimUniqueKey(`debt:${runner.debt.id}:${dateISO}`)
              addQueuedEvent(eventsByDate, eventDateISO, {
                source: 'debt',
                orderPriority: 2,
                id: uniqueKey,
                key: uniqueKey,
                dateISO: eventDateISO,
                scheduledDateISO: dateISO,
                originalDateISO: dateISO,
                kind: 'expense',
                title: `Cuota ${runner.debt.name}`,
                category: 'Deudas',
                signedAmount: -prepaid,
                displayAmount: -prepaid,
                pocketId: 'operating',
                debtId: runner.debt.id,
                paid: false,
                skipped: false,
                isException: false,
                interestAmount: 0,
                principalAmount: prepaid,
                scenarioExtraAmount: prepaid,
              })
            }
          }
          const nextYM = advanceYearMonth(runner.curYear, runner.curMonth, 1)
          runner.curYear = nextYM.year
          runner.curMonth = nextYM.month
          continue
        }
        // For variable cards the interest follows the base schedule (plan
        // rates, interest-free purchases, statement overrides), scaled by
        // how much balance the extra payments have already removed. Charging
        // the card rate on the whole balance would bill interest on
        // interest-free plans and delay the simulated payoff.
        let interest: number
        let plannedPayment: number
        if (scheduled !== undefined) {
          const scale =
            scheduled.startingBalance > 0 ? runner.balance / scheduled.startingBalance : 0
          interest = Math.round(scheduled.interest * scale)
          plannedPayment = Math.max(0, interest + Math.round(scheduled.principal * scale))
        } else {
          interest = Math.round(runner.balance * runner.monthlyRate)
          plannedPayment = runner.rawPayment
        }
        const basePay = Math.min(plannedPayment, runner.balance + interest)
        const remainingNeeded = Math.max(0, runner.balance + interest - basePay)
        const targetEligible =
          extraDebtTargetId === undefined || runner.debt.id === extraDebtTargetId
        const extraApplied =
          dateISO < startDateISO || !targetEligible ? 0 : Math.min(extraPool, remainingNeeded)
        const payment = basePay + extraApplied
        extraPool -= extraApplied

        const principal = payment - interest
        runner.balance = runner.balance - principal

        const nextYM = advanceYearMonth(runner.curYear, runner.curMonth, 1)
        runner.curYear = nextYM.year
        runner.curMonth = nextYM.month

        if (dateISO <= endDateISO) {
          const outcome = ensureDebtOutcome(runner.debt)
          if (dateISO >= startDateISO) {
            outcome.totalInterest += interest
            outcome.totalPrincipal += principal
            if (runner.balance <= 0 && outcome.payoffDateISO === null) {
              outcome.payoffDateISO = dateISO
            }
          }
          const eventDateISO = latestISO(dateISO, startDateISO)
          const uniqueKey = claimUniqueKey(`debt:${runner.debt.id}:${dateISO}`)
          const monthlyFees = debtMonthlyFees(runner.debt)
          const cashOutflow = payment + monthlyFees
          addQueuedEvent(eventsByDate, eventDateISO, {
            source: 'debt',
            orderPriority: 2,
            id: uniqueKey,
            key: uniqueKey,
            dateISO: eventDateISO,
            scheduledDateISO: dateISO,
            originalDateISO: dateISO,
            kind: 'expense',
            title: `Cuota ${runner.debt.name}`,
            category: 'Deudas',
            signedAmount: -cashOutflow,
            displayAmount: -cashOutflow,
            pocketId: 'operating',
            debtId: runner.debt.id,
            paid: false,
            skipped: false,
            isException: false,
            interestAmount: interest,
            principalAmount: principal,
            ...(extraApplied > 0 ? { scenarioExtraAmount: extraApplied } : {}),
          })
        }
      }

      if (!anyRemaining) break
    }
  }
  // 3b. Emit non-reversed card purchases as history events without touching cash
  // (their cash outflow happens on each billing cycle's paymentDay).
  for (const debt of state.debts) {
    if (debt.kind !== 'credit_card' || !debt.installmentPlans?.length) continue
    for (const plan of debt.installmentPlans) {
      if (plan.reversed || !Number.isFinite(plan.principalAmount) || plan.principalAmount <= 0) {
        continue
      }
      if (plan.purchaseDateISO > endDateISO) continue
      const effectiveDateISO = latestISO(plan.purchaseDateISO, startDateISO)
      const uniqueKey = claimUniqueKey(`card_purchase:${debt.id}:${plan.id}`)
      addQueuedEvent(eventsByDate, effectiveDateISO, {
        source: 'card_purchase',
        orderPriority: 0,
        id: uniqueKey,
        key: uniqueKey,
        dateISO: effectiveDateISO,
        scheduledDateISO: plan.purchaseDateISO,
        originalDateISO: plan.purchaseDateISO,
        kind: 'expense',
        title: plan.title,
        category: plan.category || 'Tarjeta',
        signedAmount: 0,
        displayAmount: -Math.round(plan.principalAmount),
        pocketId: 'operating',
        debtId: debt.id,
        cardPlanId: plan.id,
        installmentsTotal: plan.installmentsTotal,
        paid: true,
        skipped: false,
        isException: false,
      })
    }
  }

  // 4. Expand pocket transfers inside [startDateISO, endDateISO]
  for (const bpEvent of businessPayrollProjectedEvents(state, startDateISO, endDateISO)) {
    const uniqueKey = claimUniqueKey(bpEvent.key)
    addQueuedEvent(eventsByDate, bpEvent.dateISO, {
      source: 'rule',
      orderPriority: 2,
      id: uniqueKey,
      key: uniqueKey,
      dateISO: bpEvent.dateISO,
      scheduledDateISO: bpEvent.dateISO,
      originalDateISO: bpEvent.dateISO,
      kind: 'expense',
      title: bpEvent.title,
      category: bpEvent.category,
      signedAmount: -bpEvent.amount,
      displayAmount: -bpEvent.amount,
      pocketId: bpEvent.pocketId,
      paid: false,
      skipped: false,
      isException: false,
    })
  }

  for (const tr of state.transfers) {
    if (
      !Number.isFinite(tr.amount) ||
      tr.completedAtISO !== undefined ||
      tr.amount <= 0 ||
      tr.from === tr.to ||
      tr.dateISO > endDateISO
    ) {
      continue
    }
    const uniqueKey = claimUniqueKey(`transfer:${tr.id}:${tr.dateISO}`)
    const eventDateISO = latestISO(tr.dateISO, startDateISO)
    addQueuedEvent(eventsByDate, eventDateISO, {
      source: 'transfer',
      orderPriority: 3,
      id: uniqueKey,
      key: uniqueKey,
      dateISO: eventDateISO,
      scheduledDateISO: tr.dateISO,
      originalDateISO: tr.dateISO,
      kind: 'transfer',
      title:
        tr.note && tr.note.trim().length > 0
          ? tr.note
          : tr.to === 'remunerated'
            ? 'Transferencia a bolsillo remunerado'
            : 'Retiro a cuenta operativa',
      category: 'Transferencia',
      signedAmount: tr.amount,
      displayAmount: tr.amount,
      pocketId: tr.from,
      toPocketId: tr.to,
      transferId: tr.id,
      paid: false,
      skipped: false,
      isException: false,
    })
  }

  // 5. Precompute What-if overlay dates
  const simExtraIncome =
    simEnabled && sim?.extraMonthlyIncome !== undefined ? finiteOrZero(sim.extraMonthlyIncome) : 0
  const simExtraExpense =
    simEnabled && sim?.extraMonthlyExpense !== undefined ? finiteOrZero(sim.extraMonthlyExpense) : 0
  const simOneTimeToday =
    simEnabled && sim?.oneTimeDeltaToday !== undefined ? finiteOrZero(sim.oneTimeDeltaToday) : 0
  const simOneTimeDateISO =
    simEnabled && sim?.oneTimeDeltaDateISO !== undefined ? sim.oneTimeDeltaDateISO : startDateISO

  const simMonthlyDates = new Set<string>()
  if (simEnabled && (simExtraIncome !== 0 || simExtraExpense !== 0)) {
    const requestedStartISO =
      sim?.extraMonthlyStartISO !== undefined
        ? latestISO(sim.extraMonthlyStartISO, startDateISO)
        : undefined
    const monthlyEndISO =
      sim?.extraMonthlyEndISO !== undefined ? sim.extraMonthlyEndISO : endDateISO
    const simDay =
      requestedStartISO !== undefined
        ? parseYearMonthDay(requestedStartISO).day
        : (startYM.day % 28) + 1
    let curY =
      requestedStartISO !== undefined ? parseYearMonthDay(requestedStartISO).year : startYM.year
    let curM =
      requestedStartISO !== undefined ? parseYearMonthDay(requestedStartISO).month : startYM.month
    while (curY < endYM.year || (curY === endYM.year && curM <= endYM.month)) {
      const candidateISO = clampDayOfMonth(curY, curM, simDay)
      if (
        candidateISO >= startDateISO &&
        candidateISO <= endDateISO &&
        candidateISO <= monthlyEndISO &&
        (requestedStartISO === undefined || candidateISO >= requestedStartISO)
      ) {
        simMonthlyDates.add(candidateISO)
      }
      const nextYM = advanceYearMonth(curY, curM, 1)
      curY = nextYM.year
      curM = nextYM.month
    }
  }

  // 6. Execute daily simulation loop
  const floor =
    Number.isFinite(state.liquidityFloor) && state.liquidityFloor >= 0 ? state.liquidityFloor : 0
  const points: DailyProjectionPoint[] = []
  const timelineEvents: TimelineEvent[] = []
  const floorBreaches: FloorBreachAlert[] = []
  let lowestPoint: DailyProjectionPoint | null = null
  let totalInterestEarned = 0
  let lastTotal = 0

  let cursorYear = startYM.year
  let cursorMonth = startYM.month
  let cursorDay = startYM.day
  for (let dayIndex = 0; dayIndex < horizon; dayIndex++) {
    const dateISO = formatISODate(cursorYear, cursorMonth, cursorDay)

    const scenarioDeltas: Array<{
      amount: number
      title: string
      kind: 'income' | 'expense'
    }> = []
    if (dateISO === simOneTimeDateISO && simOneTimeToday !== 0) {
      scenarioDeltas.push({
        amount: simOneTimeToday,
        title: simOneTimeToday > 0 ? 'Ingreso simulado' : 'Gasto simulado',
        kind: simOneTimeToday > 0 ? 'income' : 'expense',
      })
    }
    if (simMonthlyDates.has(dateISO)) {
      if (simExtraIncome > 0) {
        scenarioDeltas.push({
          amount: simExtraIncome,
          title: 'Ingreso mensual simulado',
          kind: 'income',
        })
      } else if (simExtraIncome < 0) {
        scenarioDeltas.push({
          amount: simExtraIncome,
          title: 'Menor ingreso mensual simulado',
          kind: 'expense',
        })
      }
      if (simExtraExpense > 0) {
        scenarioDeltas.push({
          amount: -simExtraExpense,
          title: 'Gasto mensual simulado',
          kind: 'expense',
        })
      } else if (simExtraExpense < 0) {
        scenarioDeltas.push({
          amount: -simExtraExpense,
          title: 'Recorte mensual simulado',
          kind: 'income',
        })
      }
    }
    for (const delta of scenarioDeltas) {
      addToPocket(OPERATING_POCKET_ID, delta.amount)
      if (!balancesAreSafe()) return unsafeProjection()
      if (includeTimelineEvents) {
        const key = claimUniqueKey(`scenario:${dateISO}:${delta.title}`)
        timelineEvents.push({
          id: key,
          key,
          dateISO,
          scheduledDateISO: dateISO,
          originalDateISO: dateISO,
          source: 'scenario',
          kind: delta.kind,
          title: delta.title,
          category: 'Escenario',
          amount: delta.amount,
          pocketId: OPERATING_POCKET_ID,
          paid: false,
          skipped: false,
          isException: false,
          balanceAfter: roundedTotalBalance(),
        })
      }
    }
    if (!balancesAreSafe()) return unsafeProjection()

    const dayEvents = eventsByDate.get(dateISO)
    if (dayEvents) {
      if (dayEvents.length > 1) {
        dayEvents.sort((a, b) => {
          // ISO dates order correctly as plain ASCII strings.
          if (a.scheduledDateISO !== b.scheduledDateISO) {
            return a.scheduledDateISO < b.scheduledDateISO ? -1 : 1
          }
          if (a.orderPriority !== b.orderPriority) return a.orderPriority - b.orderPriority
          if (a.originalDateISO !== b.originalDateISO) {
            return a.originalDateISO < b.originalDateISO ? -1 : 1
          }
          return 0
        })
      }

      for (const ev of dayEvents) {
        if (
          !safeFinancialValue(ev.signedAmount) ||
          !safeFinancialValue(ev.displayAmount) ||
          (ev.interestAmount !== undefined && !safeFinancialValue(ev.interestAmount)) ||
          (ev.principalAmount !== undefined && !safeFinancialValue(ev.principalAmount))
        )
          return unsafeProjection()
        if (ev.source === 'transfer' && ev.toPocketId) {
          addToPocket(ev.pocketId, -ev.signedAmount)
          addToPocket(ev.toPocketId, ev.signedAmount)
        } else if (
          ev.signedAmount < 0 &&
          ev.ruleId &&
          ev.pocketId === reserveByRule.get(ev.ruleId)
        ) {
          // Only the unfunded remainder will need to come from operating cash.
          const reserved = Math.max(0, Math.floor(pocketBalances.get(ev.pocketId) ?? 0))
          const fromGoal = Math.min(reserved, -ev.signedAmount)
          addToPocket(ev.pocketId, -fromGoal)
          addToPocket(OPERATING_POCKET_ID, ev.signedAmount + fromGoal)
        } else if (ev.signedAmount !== 0) {
          addToPocket(ev.pocketId, ev.signedAmount)
        }

        if (!balancesAreSafe()) return unsafeProjection()

        if (includeTimelineEvents) {
          const balanceAfter = roundedTotalBalance()
          if (!safeFinancialValue(balanceAfter)) return unsafeProjection()
          const timelineEvent: TimelineEvent = {
            id: ev.id,
            key: ev.key,
            dateISO: ev.dateISO,
            scheduledDateISO: ev.scheduledDateISO,
            originalDateISO: ev.originalDateISO,
            source: ev.source,
            kind: ev.kind,
            title: ev.title,
            category: ev.category,
            amount: ev.displayAmount,
            pocketId: ev.pocketId,
            paid: ev.paid,
            skipped: ev.skipped,
            isException: ev.isException,
            balanceAfter,
          }
          if (ev.toPocketId !== undefined) timelineEvent.toPocketId = ev.toPocketId
          if (ev.ruleId !== undefined) timelineEvent.ruleId = ev.ruleId
          if (ev.debtId !== undefined) timelineEvent.debtId = ev.debtId
          if (ev.cardPlanId !== undefined) timelineEvent.cardPlanId = ev.cardPlanId
          if (ev.installmentsTotal !== undefined) {
            timelineEvent.installmentsTotal = ev.installmentsTotal
          }
          if (ev.receivableId !== undefined) timelineEvent.receivableId = ev.receivableId
          if (ev.transferId !== undefined) timelineEvent.transferId = ev.transferId
          if (ev.interestAmount !== undefined) timelineEvent.interestAmount = ev.interestAmount
          if (ev.principalAmount !== undefined) timelineEvent.principalAmount = ev.principalAmount
          if (ev.scenarioExtraAmount !== undefined) {
            timelineEvent.scenarioExtraAmount = ev.scenarioExtraAmount
          }
          if (ev.expectedAmount !== undefined) timelineEvent.expectedAmount = ev.expectedAmount
          if (ev.paidAmount !== undefined) timelineEvent.paidAmount = ev.paidAmount
          if (ev.remainingAmount !== undefined) timelineEvent.remainingAmount = ev.remainingAmount
          if (ev.historicalAmountUnknown) timelineEvent.historicalAmountUnknown = true
          if (ev.historicalDetailsUnknown) timelineEvent.historicalDetailsUnknown = true
          timelineEvents.push(timelineEvent)
        }
      }
    }

    for (const pocketId of activePocketIds) {
      const pocketDailyRate = dailyRates.get(pocketId)
      if (pocketDailyRate === undefined) continue
      const pocketBalance = pocketBalances.get(pocketId) ?? 0
      if (pocketBalance <= 0) continue

      const previousRoundedBalance = Math.round(pocketBalance)
      const dailyInterest = pocketBalance * pocketDailyRate
      pocketBalances.set(pocketId, pocketBalance + dailyInterest)
      totalInterestEarned += dailyInterest
      if (!balancesAreSafe() || !safeFinancialValue(totalInterestEarned)) {
        return unsafeProjection()
      }
      // Each pocket compounds fractional pesos. Only surface a timeline event
      // when that accumulation changes its displayed whole-peso balance.
      const visibleInterest = Math.round(pocketBalances.get(pocketId) ?? 0) - previousRoundedBalance
      if (includeTimelineEvents && visibleInterest > 0) {
        const key = claimUniqueKey(`yield:${dateISO}`)
        timelineEvents.push({
          id: key,
          key,
          dateISO,
          scheduledDateISO: dateISO,
          originalDateISO: dateISO,
          source: 'yield',
          kind: 'income',
          title: 'Rendimiento diario',
          category: 'Rendimientos',
          amount: visibleInterest,
          pocketId,
          paid: false,
          skipped: false,
          isException: false,
          balanceAfter: roundedTotalBalance(),
        })
      }
    }

    // The per-pocket snapshot record is only materialized when points are
    // collected (or for the single lowest point); with includePoints off the
    // loop below keeps plain scalars instead of allocating a record per day.
    const pocketBalanceSnapshot: Record<PocketId, number> | undefined = includePoints
      ? {}
      : undefined
    let total = 0
    let operatingOut = 0
    for (const pocketId of activePocketIds) {
      const rounded = Math.round(pocketBalances.get(pocketId) ?? 0)
      const normalized = Object.is(rounded, -0) ? 0 : rounded
      if (pocketBalanceSnapshot !== undefined) pocketBalanceSnapshot[pocketId] = normalized
      if (pocketId === OPERATING_POCKET_ID) operatingOut = normalized
      total += normalized
    }
    const remuneratedOut = Object.is(total - operatingOut, -0) ? 0 : total - operatingOut
    if (!safeFinancialValue(total)) return unsafeProjection()
    const belowFloor = total < floor

    const point: DailyProjectionPoint | null =
      pocketBalanceSnapshot !== undefined
        ? {
            dateISO,
            operatingBalance: operatingOut,
            remuneratedBalance: remuneratedOut,
            pocketBalances: pocketBalanceSnapshot,
            total,
            belowFloor,
          }
        : null
    if (point !== null) points.push(point)
    lastTotal = total

    if (belowFloor) {
      floorBreaches.push({
        dateISO,
        projectedTotal: total,
        liquidityFloor: floor,
        deficit: floor - total,
      })
    }

    if (lowestPoint === null || total < lowestPoint.total) {
      if (point !== null) {
        lowestPoint = point
      } else {
        const snapshot: Record<PocketId, number> = {}
        for (const pocketId of activePocketIds) {
          const rounded = Math.round(pocketBalances.get(pocketId) ?? 0)
          snapshot[pocketId] = Object.is(rounded, -0) ? 0 : rounded
        }
        lowestPoint = {
          dateISO,
          operatingBalance: operatingOut,
          remuneratedBalance: remuneratedOut,
          pocketBalances: snapshot,
          total,
          belowFloor,
        }
      }
    }

    cursorDay += 1
    if (cursorDay > daysInMonthNumber(cursorYear, cursorMonth)) {
      cursorDay = 1
      cursorMonth += 1
      if (cursorMonth > 12) {
        cursorMonth = 1
        cursorYear += 1
      }
    }
  }

  return {
    points,
    timelineEvents,
    floorBreaches,
    lowestPoint,
    projectedEndTotal: lastTotal,
    projectedTotalInterestEarned: Math.round(totalInterestEarned),
    debtOutcomes: [...debtOutcomes.values()],
  }
}
