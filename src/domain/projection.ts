import {
  advanceYearMonth,
  clampPaymentDay,
  generateDebtSchedule,
  nextPaymentMonthStart,
} from './amortization'
import { usesVariableCardSchedule } from './cardBilling'
import { addDaysISO, clampDayOfMonth, daysBetweenISO } from './format'
import { eaToDailyRate, eaToMonthlyRate } from './rates'
import { isRuleOccurrence, ruleOccurrenceDatesBetween } from './ruleSchedule'
import type {
  DailyProjectionPoint,
  FinancialState,
  FloorBreachAlert,
  OccurrenceException,
  PocketId,
  ProjectionOptions,
  ProjectionResult,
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

  let operating = finiteOrZero(state.pockets.operatingBalance)
  let remunerated = finiteOrZero(state.pockets.remuneratedBalance)

  if (
    !safeFinancialValue(state.pockets.operatingBalance) ||
    !safeFinancialValue(state.pockets.remuneratedBalance) ||
    !safeFinancialValue(operating + remunerated)
  )
    return unsafeProjection()

  if (horizon === 0) {
    return {
      points: [],
      timelineEvents: [],
      floorBreaches: [],
      lowestPoint: null,
      projectedEndTotal: Math.round(operating) + Math.round(remunerated),
      projectedTotalInterestEarned: 0,
    }
  }

  const startDateISO = options.startDateISO
  const endDateISO = addDaysISO(startDateISO, horizon - 1)
  const includePoints = options.includePoints !== false
  const includeTimelineEvents = options.includeTimelineEvents !== false
  const sim = options.simulation
  const simEnabled = Boolean(sim?.enabled)

  const rawRateEA =
    simEnabled && sim?.remuneratedRateOverrideEA !== undefined
      ? sim.remuneratedRateOverrideEA
      : state.pockets.remuneratedRateEA
  const dailyRate = eaToDailyRate(rawRateEA)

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
  for (const [key, paid] of Object.entries(state.paidOccurrenceKeys)) {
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

  // 1. Expand active movement rules + single-occurrence exceptions
  for (const rule of state.rules) {
    const canProjectRule =
      rule.active &&
      Number.isFinite(rule.amount) &&
      rule.amount > 0 &&
      (!rule.endDateISO || rule.endDateISO >= rule.startDateISO)
    const paidDates = paidDatesByRule.get(rule.id) ?? []
    if (!canProjectRule && paidDates.length === 0) continue

    // A one-month cushion keeps an overdue occurrence visible when the
    // projection starts mid-period. The shared schedule owns the cadence.
    const candidateDates = canProjectRule
      ? ruleOccurrenceDatesBetween(rule, addDaysISO(oldestPendingISO, -32), endDateISO)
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
            isRuleOccurrence(rule, exception.originalDateISO)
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
      const snapshot = paid ? state.paidOccurrenceSnapshots?.[origKey] : undefined
      const scheduledDateISO = snapshot?.scheduledDateISO ?? exc?.overrideDateISO ?? originalDateISO
      if (scheduledDateISO < oldestPendingISO && !paid) continue
      const effectiveDateISO = latestISO(scheduledDateISO, startDateISO)

      if (effectiveDateISO < startDateISO || effectiveDateISO > endDateISO) {
        continue
      }

      const skipped = Boolean(exc?.skipped)
      const effectiveTitle = exc?.overrideTitle ?? rule.title
      const effectiveAmount =
        exc?.overrideAmount !== undefined && Number.isFinite(exc.overrideAmount)
          ? exc.overrideAmount
          : rule.amount
      if (scheduledDateISO < startDateISO && skipped && !paid) continue

      const rawSigned = rule.kind === 'income' ? effectiveAmount : -effectiveAmount
      const recordedAdjustment = state.paidOccurrenceAdjustments?.[origKey]
      const historicalAmountUnknown =
        paid && !snapshot && (!recordedAdjustment || recordedAdjustment.amount === 0)
      const recordedAmount = paid
        ? (snapshot?.amount ?? recordedAdjustment?.amount ?? 0)
        : rawSigned
      const uniqueKey = claimUniqueKey(origKey)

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
        title: snapshot?.title ?? effectiveTitle,
        category: snapshot?.category ?? rule.category,
        signedAmount: skipped || paid ? 0 : rawSigned,
        displayAmount: skipped && !paid ? 0 : recordedAmount,
        pocketId:
          snapshot?.pocketId ??
          (paid && recordedAdjustment ? recordedAdjustment.pocketId : rule.pocketId),
        ruleId: rule.id,
        paid,
        skipped,
        isException: Boolean(exc),
        ...(historicalAmountUnknown ? { historicalAmountUnknown: true } : {}),
        ...(paid && !snapshot ? { historicalDetailsUnknown: true } : {}),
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
    if (snapshot.scheduledDateISO > endDateISO) continue

    const effectiveDateISO = latestISO(snapshot.scheduledDateISO, startDateISO)
    const uniqueKey = claimUniqueKey(key)
    addQueuedEvent(eventsByDate, effectiveDateISO, {
      source: 'rule',
      orderPriority: 0,
      id: uniqueKey,
      key: uniqueKey,
      dateISO: effectiveDateISO,
      scheduledDateISO: snapshot.scheduledDateISO,
      originalDateISO: snapshot.scheduledDateISO,
      kind: snapshot.kind,
      title: snapshot.title,
      category: snapshot.category,
      signedAmount: 0,
      displayAmount: snapshot.amount,
      pocketId: snapshot.pocketId,
      ruleId,
      paid: true,
      skipped: false,
      isException: false,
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
    if (rec.expectedDateISO > endDateISO) {
      continue
    }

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
      signedAmount: rec.amount,
      displayAmount: rec.amount,
      pocketId: 'operating',
      receivableId: rec.id,
      paid: false,
      skipped: false,
      isException: false,
    })
  }

  // 3. Expand active debts (with optional What-if extraDebtMonthlyPayment avalanche pool)
  const horizonMonths = Math.ceil(horizon / 28) + 2
  const activeDebts = state.debts.filter(
    (d) => d.active && Number.isFinite(d.balance) && d.balance > 0,
  )

  const extraDebtMonthly =
    simEnabled &&
    sim?.extraDebtMonthlyPayment !== undefined &&
    Number.isFinite(sim.extraDebtMonthlyPayment) &&
    sim.extraDebtMonthlyPayment > 0
      ? Math.round(sim.extraDebtMonthlyPayment)
      : 0

  if (extraDebtMonthly <= 0) {
    for (const debt of activeDebts) {
      const scheduleStart = debt.scheduleStartDateISO ?? state.anchorDateISO
      const elapsedMonths = Math.max(
        0,
        (startYM.year - parseYearMonthDay(scheduleStart).year) * 12 +
          startYM.month -
          parseYearMonthDay(scheduleStart).month,
      )
      const schedule = generateDebtSchedule(debt, scheduleStart, horizonMonths + elapsedMonths)
      for (const row of schedule.rows) {
        if (row.dateISO > endDateISO) {
          continue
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
  } else if (activeDebts.length > 0) {
    const runners = activeDebts
      .map((debt, index) => {
        const safeDay = clampPaymentDay(debt.paymentDay)
        const scheduleStart = debt.scheduleStartDateISO ?? state.anchorDateISO
        const startSlot = nextPaymentMonthStart(scheduleStart, safeDay)
        let scheduledByDate: Map<string, number> | undefined
        if (usesVariableCardSchedule(debt)) {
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
          scheduledByDate = new Map(baseSchedule.rows.map((r) => [r.dateISO, r.payment]))
        }
        return {
          debt,
          index,
          balance: Math.max(0, Math.round(debt.balance)),
          monthlyRate: eaToMonthlyRate(debt.annualRateEA),
          rawPayment: Number.isFinite(debt.monthlyPayment)
            ? Math.max(0, Math.round(debt.monthlyPayment))
            : 0,
          scheduledByDate,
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
        const interest = Math.round(runner.balance * runner.monthlyRate)
        const plannedPayment = runner.scheduledByDate?.get(dateISO) ?? runner.rawPayment
        const basePay = Math.min(plannedPayment, runner.balance + interest)
        const remainingNeeded = Math.max(0, runner.balance + interest - basePay)
        const extraApplied = dateISO < startDateISO ? 0 : Math.min(extraPool, remainingNeeded)
        const payment = basePay + extraApplied
        extraPool -= extraApplied

        const principal = payment - interest
        runner.balance = runner.balance - principal

        const nextYM = advanceYearMonth(runner.curYear, runner.curMonth, 1)
        runner.curYear = nextYM.year
        runner.curMonth = nextYM.month

        if (dateISO <= endDateISO) {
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
            signedAmount: -payment,
            displayAmount: -payment,
            pocketId: 'operating',
            debtId: runner.debt.id,
            paid: false,
            skipped: false,
            isException: false,
            interestAmount: interest,
            principalAmount: principal,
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

  // 5. Precompute What-if monthly overlay dates
  const simExtraIncome =
    simEnabled && sim?.extraMonthlyIncome !== undefined ? finiteOrZero(sim.extraMonthlyIncome) : 0
  const simExtraExpense =
    simEnabled && sim?.extraMonthlyExpense !== undefined ? finiteOrZero(sim.extraMonthlyExpense) : 0
  const simOneTimeToday =
    simEnabled && sim?.oneTimeDeltaToday !== undefined ? finiteOrZero(sim.oneTimeDeltaToday) : 0

  const simMonthlyDates = new Set<string>()
  if (simEnabled && (simExtraIncome !== 0 || simExtraExpense !== 0)) {
    const simDay = (startYM.day % 28) + 1
    let curY = startYM.year
    let curM = startYM.month
    while (curY < endYM.year || (curY === endYM.year && curM <= endYM.month)) {
      const candidateISO = clampDayOfMonth(curY, curM, simDay)
      if (candidateISO >= startDateISO && candidateISO <= endDateISO) {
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

    if (dayIndex === 0 && simOneTimeToday !== 0) {
      operating += simOneTimeToday
    }
    if (simMonthlyDates.has(dateISO)) {
      operating += simExtraIncome - simExtraExpense
    }
    if (
      !safeFinancialValue(operating) ||
      !safeFinancialValue(remunerated) ||
      !safeFinancialValue(operating + remunerated)
    )
      return unsafeProjection()

    const dayEvents = eventsByDate.get(dateISO)
    if (dayEvents) {
      if (dayEvents.length > 1) {
        dayEvents.sort(
          (a, b) =>
            a.scheduledDateISO.localeCompare(b.scheduledDateISO) ||
            a.orderPriority - b.orderPriority ||
            a.originalDateISO.localeCompare(b.originalDateISO),
        )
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
          if (ev.pocketId === 'operating' && ev.toPocketId === 'remunerated') {
            operating -= ev.signedAmount
            remunerated += ev.signedAmount
          } else if (ev.pocketId === 'remunerated' && ev.toPocketId === 'operating') {
            remunerated -= ev.signedAmount
            operating += ev.signedAmount
          }
        } else if (ev.signedAmount !== 0) {
          if (ev.pocketId === 'remunerated') {
            remunerated += ev.signedAmount
          } else {
            operating += ev.signedAmount
          }
        }

        if (
          !safeFinancialValue(operating) ||
          !safeFinancialValue(remunerated) ||
          !safeFinancialValue(operating + remunerated)
        )
          return unsafeProjection()

        if (includeTimelineEvents) {
          const balanceAfter = Math.round(operating) + Math.round(remunerated)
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
          if (ev.historicalAmountUnknown) timelineEvent.historicalAmountUnknown = true
          if (ev.historicalDetailsUnknown) timelineEvent.historicalDetailsUnknown = true
          timelineEvents.push(timelineEvent)
        }
      }
    }

    if (remunerated > 0 && dailyRate > 0) {
      const previousRoundedBalance = Math.round(remunerated)
      const dailyInterest = remunerated * dailyRate
      remunerated += dailyInterest
      totalInterestEarned += dailyInterest
      if (
        !safeFinancialValue(remunerated) ||
        !safeFinancialValue(totalInterestEarned) ||
        !safeFinancialValue(operating + remunerated)
      )
        return unsafeProjection()
      // The pocket compounds fractional pesos. Only surface a timeline event
      // when that accumulation changes its displayed whole-peso balance.
      const visibleInterest = Math.round(remunerated) - previousRoundedBalance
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
          pocketId: 'remunerated',
          paid: false,
          skipped: false,
          isException: false,
          balanceAfter: Math.round(operating) + Math.round(remunerated),
        })
      }
    }

    const opRounded = Math.round(operating)
    const remRounded = Math.round(remunerated)
    const opOut = Object.is(opRounded, -0) ? 0 : opRounded
    const remOut = Object.is(remRounded, -0) ? 0 : remRounded
    const total = opOut + remOut
    if (!safeFinancialValue(total)) return unsafeProjection()
    const belowFloor = total < floor

    const point: DailyProjectionPoint = {
      dateISO,
      operatingBalance: opOut,
      remuneratedBalance: remOut,
      total,
      belowFloor,
    }
    if (includePoints) points.push(point)
    lastTotal = total

    if (belowFloor) {
      floorBreaches.push({
        dateISO,
        projectedTotal: total,
        liquidityFloor: floor,
        deficit: floor - total,
      })
    }

    if (lowestPoint === null || point.total < lowestPoint.total) {
      lowestPoint = point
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
  }
}
