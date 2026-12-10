import { addDaysISO } from '../format'
import type { PayrollParametersOverride } from '../types'
import { fspRateForIbc, resolvePayrollParameters, transportAllowanceFor } from './parameters'
import {
  payoutPeriodFor,
  semesterForDate,
  semesterPeriod,
  workedDays,
  yearFromISO,
  yearPeriod,
} from './periods'
import type {
  FinalSettlementInput,
  FinalSettlementResult,
  NetSalaryBreakdown,
  NetSalaryInput,
  PayrollCalculation,
  PayrollInputs,
  PayrollLegalParameters,
  PayrollPayout,
  PayrollPayoutConcept,
  PayrollWarning,
  PayrollWarningCode,
  VacationAccrual,
} from './types'

const UPCOMING_HORIZON_DAYS = 400
const EPSILON = 0.5

function safeAmount(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? Math.max(0, value) : 0
}

function resolvedTransport(inputs: PayrollInputs, parameters: PayrollLegalParameters): number {
  switch (inputs.transportAllowanceMode) {
    case 'none':
      return 0
    case 'manual':
      return safeAmount(inputs.manualTransportAllowance)
    case 'auto':
      return transportAllowanceFor(
        safeAmount(inputs.monthlySalary) + safeAmount(inputs.variableMonthlyPay),
        parameters,
      )
  }
}

function payoutFor(
  concept: PayrollPayoutConcept,
  year: number,
  inputs: PayrollInputs,
): PayrollPayout {
  const periodInfo = payoutPeriodFor(concept, year)
  const { parameters } = resolvePayrollParameters(year, inputs.parametersOverrides)
  const base =
    safeAmount(inputs.monthlySalary) +
    safeAmount(inputs.variableMonthlyPay) +
    resolvedTransport(inputs, parameters)
  const projectedDays = workedDays({
    period: periodInfo.accrual,
    employmentStartISO: inputs.employmentStartISO,
    asOfISO: periodInfo.accrual.endISO,
  })
  const accruedDays = workedDays({
    period: periodInfo.accrual,
    employmentStartISO: inputs.employmentStartISO,
    asOfISO: inputs.asOfISO,
  })
  const rate = parameters.cesantiasInterestRate

  let amount = 0
  let accruedToDate = 0
  if (concept === 'intereses') {
    amount = Math.round(((base * projectedDays) / 360) * ((projectedDays * rate) / 360))
    accruedToDate = Math.round(((base * accruedDays) / 360) * ((accruedDays * rate) / 360))
  } else {
    amount = Math.round((base * projectedDays) / 360)
    accruedToDate = Math.round((base * accruedDays) / 360)
  }

  return {
    concept,
    periodKey: periodInfo.periodKey,
    periodLabel: periodInfo.label,
    accrualStartISO: periodInfo.accrual.startISO,
    accrualEndISO: periodInfo.accrual.endISO,
    payDateISO: periodInfo.payDateISO,
    daysWorked: projectedDays,
    totalDays: periodInfo.accrual.totalDays,
    base,
    amount,
    accruedToDate,
    affectsCash: concept !== 'cesantias',
  }
}

export function payoutsBetween(
  inputs: PayrollInputs,
  fromISO: string,
  toISO: string,
): PayrollPayout[] {
  if (fromISO > toISO) return []
  const firstYear = yearFromISO(fromISO) - 1
  const lastYear = yearFromISO(toISO) + 1
  const concepts: ReadonlyArray<PayrollPayoutConcept> = [
    'prima_junio',
    'prima_diciembre',
    'cesantias',
    'intereses',
  ]
  const payouts: PayrollPayout[] = []
  for (let year = firstYear; year <= lastYear; year += 1) {
    for (const concept of concepts) {
      const payout = payoutFor(concept, year, inputs)
      if (payout.amount <= 0) continue
      if (payout.payDateISO < fromISO || payout.payDateISO > toISO) continue
      payouts.push(payout)
    }
  }
  return payouts.sort((a, b) => a.payDateISO.localeCompare(b.payDateISO))
}

export function calculateNetSalary(input: NetSalaryInput): NetSalaryBreakdown {
  const gross = safeAmount(input.monthlySalary)
  const variable = safeAmount(input.variableMonthlyPay)
  const transportAllowance = safeAmount(input.transportAllowance)
  const parameters = input.parameters
  const rawIbc = gross + variable
  const maxIbc = parameters.smmlv * parameters.maxIbcSmmlv
  const ibc = Math.min(rawIbc, maxIbc)
  const health = Math.round(ibc * parameters.healthRate)
  const pension = Math.round(ibc * parameters.pensionRate)
  const fspRate = fspRateForIbc(ibc, parameters.smmlv)
  const fsp = Math.round(ibc * fspRate)
  const withholding = safeAmount(input.monthlyWithholding)
  const net = gross + variable + transportAllowance - health - pension - fsp - withholding
  return {
    gross,
    variable,
    transportAllowance,
    ibc,
    cappedIbc: rawIbc > maxIbc,
    health,
    pension,
    fspRate,
    fsp,
    withholding,
    net,
  }
}

interface GrossUpInput {
  variableMonthlyPay: number
  monthlyWithholding?: number
  parameters: PayrollLegalParameters
  transportAllowanceMode?: 'auto' | 'manual' | 'none'
  manualTransportAllowance?: number
}

function netForGross(gross: number, input: GrossUpInput): number {
  const mode = input.transportAllowanceMode ?? 'auto'
  const transport =
    mode === 'none'
      ? 0
      : mode === 'manual'
        ? safeAmount(input.manualTransportAllowance)
        : transportAllowanceFor(gross + safeAmount(input.variableMonthlyPay), input.parameters)
  return calculateNetSalary({
    monthlySalary: gross,
    variableMonthlyPay: input.variableMonthlyPay,
    transportAllowance: transport,
    monthlyWithholding: input.monthlyWithholding,
    parameters: input.parameters,
  }).net
}

function searchGross(targetNet: number, low: number, high: number, input: GrossUpInput): number {
  let lo = low
  let hi = high
  // Bisection halves the interval each step; stop as soon as it is narrower
  // than a tenth of a peso instead of always running the fixed iteration cap.
  for (let i = 0; i < 200 && hi - lo > 0.1; i += 1) {
    const mid = (lo + hi) / 2
    if (netForGross(mid, input) < targetNet) lo = mid
    else hi = mid
  }
  return Math.round((lo + hi) / 2)
}

/**
 * Estimates the gross salary that produces a given take-home amount. The
 * transport allowance creates a small discontinuity at 2 SMMLV, so the solver
 * searches the eligible and non-eligible ranges separately.
 */
export function estimateGrossFromNet(input: {
  netAmount: number
  variableMonthlyPay: number
  monthlyWithholding?: number
  parameters: PayrollLegalParameters
  transportAllowanceMode?: 'auto' | 'manual' | 'none'
  manualTransportAllowance?: number
}): number {
  const target = safeAmount(input.netAmount)
  if (target <= 0) return 0
  const baseInput: GrossUpInput = {
    variableMonthlyPay: safeAmount(input.variableMonthlyPay),
    monthlyWithholding: input.monthlyWithholding,
    parameters: input.parameters,
    transportAllowanceMode: input.transportAllowanceMode,
    manualTransportAllowance: input.manualTransportAllowance,
  }
  const threshold = input.parameters.smmlv * 2
  const netAtZero = netForGross(0, baseInput)
  if (target <= netAtZero) return 0

  let high = Math.max(threshold * 2, target * 2)
  for (let i = 0; i < 20 && netForGross(high, baseInput) < target; i += 1) {
    high *= 2
  }

  if ((input.transportAllowanceMode ?? 'auto') !== 'auto') {
    return searchGross(target, 0, high, baseInput)
  }

  const netAtThreshold = netForGross(threshold, baseInput)
  if (target <= netAtThreshold) {
    return searchGross(target, 0, threshold, baseInput)
  }
  return searchGross(target, threshold + EPSILON, high, baseInput)
}

export function calculateVacations(input: {
  monthlySalary: number
  employmentStartISO: string
  asOfISO: string
  year: number
  takenDays: number
  carryoverDays: number
  parametersOverrides?: Record<string, PayrollParametersOverride>
}): VacationAccrual {
  const period = yearPeriod(input.year)
  const daysWorked = workedDays({
    period,
    employmentStartISO: input.employmentStartISO,
    asOfISO: input.asOfISO,
  })
  const parameters = resolvePayrollParameters(input.year, input.parametersOverrides).parameters
  const accruedDays = (parameters.vacationDaysPerYear * daysWorked) / parameters.daysPerYear
  const takenDays = safeAmount(input.takenDays)
  const carryoverDays = safeAmount(input.carryoverDays)
  const balanceDays = Math.max(0, carryoverDays + accruedDays - takenDays)
  return {
    year: input.year,
    daysWorked,
    accruedDays: Math.round(accruedDays * 100) / 100,
    takenDays,
    carryoverDays,
    balanceDays: Math.round(balanceDays * 100) / 100,
    amount: Math.round((safeAmount(input.monthlySalary) * balanceDays) / 30),
  }
}

function warning(code: PayrollWarningCode, message: string): PayrollWarning {
  return { code, message }
}

export function calculatePayroll(inputs: PayrollInputs): PayrollCalculation {
  const currentYear = yearFromISO(inputs.asOfISO)
  const resolved = resolvePayrollParameters(currentYear, inputs.parametersOverrides)
  const parameters = resolved.parameters
  const monthlySalary = safeAmount(inputs.monthlySalary)
  const variableMonthlyPay = safeAmount(inputs.variableMonthlyPay)
  const transportAllowance = resolvedTransport(inputs, parameters)
  const prestacionesBase = monthlySalary + variableMonthlyPay + transportAllowance
  const ibc = Math.min(
    monthlySalary + variableMonthlyPay,
    parameters.smmlv * parameters.maxIbcSmmlv,
  )

  const current = {
    primaJunio: payoutFor('prima_junio', currentYear, inputs),
    primaDiciembre: payoutFor('prima_diciembre', currentYear, inputs),
    cesantias: payoutFor('cesantias', currentYear, inputs),
    intereses: payoutFor('intereses', currentYear, inputs),
  }

  const endISO = addDaysISO(inputs.asOfISO, UPCOMING_HORIZON_DAYS)
  const upcoming = payoutsBetween(inputs, inputs.asOfISO, endISO)

  const vacations = calculateVacations({
    monthlySalary,
    employmentStartISO: inputs.employmentStartISO,
    asOfISO: inputs.asOfISO,
    year: currentYear,
    takenDays: inputs.vacationTakenDays,
    carryoverDays: inputs.vacationCarryoverDays,
    parametersOverrides: inputs.parametersOverrides,
  })

  const netSalary = calculateNetSalary({
    monthlySalary,
    variableMonthlyPay,
    transportAllowance,
    monthlyWithholding: inputs.monthlyWithholding,
    parameters,
  })

  const warnings: PayrollWarning[] = []
  const fallbackYears = new Set<number>()
  if (resolved.fallback) fallbackYears.add(currentYear)
  for (const payout of upcoming) {
    const payoutYear = Number(payout.accrualStartISO.slice(0, 4))
    if (resolvePayrollParameters(payoutYear, inputs.parametersOverrides).fallback) {
      fallbackYears.add(payoutYear)
    }
  }
  if (fallbackYears.size > 0) {
    const years = [...fallbackYears].sort((a, b) => a - b)
    const sourceYear = resolvePayrollParameters(
      Math.max(...years),
      inputs.parametersOverrides,
    ).sourceYear
    warnings.push(
      warning(
        'fallback_parameters',
        `No hay valores legales para ${years.join(', ')}. Se usan los de ${sourceYear}; actualízalos en la configuración.`,
      ),
    )
  }
  if (monthlySalary > 0 && monthlySalary < parameters.smmlv) {
    warnings.push(
      warning(
        'salary_below_minimum',
        `El salario está por debajo del mínimo de ${currentYear} (${parameters.smmlv}). Revisa el valor si es un empleo de tiempo completo.`,
      ),
    )
  }
  if (inputs.transportAllowanceMode === 'manual') {
    warnings.push(
      warning('transport_manual', 'El auxilio de transporte se está usando de forma manual.'),
    )
  }

  return {
    asOfISO: inputs.asOfISO,
    currentYear,
    parameters,
    parametersFallback: resolved.fallback,
    base: {
      monthlySalary,
      variableMonthlyPay,
      transportAllowance,
      prestacionesBase,
      ibc,
    },
    current,
    upcoming,
    vacations,
    netSalary,
    warnings,
  }
}

export function calculateFinalSettlement(inputs: FinalSettlementInput): FinalSettlementResult {
  const endDateISO = inputs.endDateISO
  const endYear = yearFromISO(endDateISO)
  const resolved = resolvePayrollParameters(endYear, inputs.parametersOverrides)
  const parameters = resolved.parameters
  const base =
    safeAmount(inputs.monthlySalary) +
    safeAmount(inputs.variableMonthlyPay) +
    resolvedTransport(inputs, parameters)

  const primaPeriod = semesterPeriod(endYear, semesterForDate(endDateISO))
  const primaDays = workedDays({
    period: primaPeriod,
    employmentStartISO: inputs.employmentStartISO,
    asOfISO: endDateISO,
  })
  const prima: PayrollPayout = {
    concept: 'prima_junio',
    periodKey: `liquidacion-prima-${endDateISO}`,
    periodLabel: `Prima proporcional ${endYear}`,
    accrualStartISO: primaPeriod.startISO,
    accrualEndISO: endDateISO,
    payDateISO: endDateISO,
    daysWorked: primaDays,
    totalDays: primaPeriod.totalDays,
    base,
    amount: Math.round((base * primaDays) / 360),
    accruedToDate: Math.round((base * primaDays) / 360),
    affectsCash: true,
  }

  const cesantiasPeriod = yearPeriod(endYear)
  const cesantiasDays = workedDays({
    period: cesantiasPeriod,
    employmentStartISO: inputs.employmentStartISO,
    asOfISO: endDateISO,
  })
  const cesantiasAmount = Math.round((base * cesantiasDays) / 360)
  const interesesAmount = Math.round(
    ((base * cesantiasDays) / 360) * ((cesantiasDays * parameters.cesantiasInterestRate) / 360),
  )
  const cesantias: PayrollPayout = {
    concept: 'cesantias',
    periodKey: `liquidacion-cesantias-${endDateISO}`,
    periodLabel: `Cesantías proporcionales ${endYear}`,
    accrualStartISO: cesantiasPeriod.startISO,
    accrualEndISO: endDateISO,
    payDateISO: endDateISO,
    daysWorked: cesantiasDays,
    totalDays: cesantiasPeriod.totalDays,
    base,
    amount: cesantiasAmount,
    accruedToDate: cesantiasAmount,
    affectsCash: true,
  }
  const intereses: PayrollPayout = {
    concept: 'intereses',
    periodKey: `liquidacion-intereses-${endDateISO}`,
    periodLabel: `Intereses proporcionales ${endYear}`,
    accrualStartISO: cesantiasPeriod.startISO,
    accrualEndISO: endDateISO,
    payDateISO: endDateISO,
    daysWorked: cesantiasDays,
    totalDays: cesantiasPeriod.totalDays,
    base,
    amount: interesesAmount,
    accruedToDate: interesesAmount,
    affectsCash: true,
  }

  const vacations = calculateVacations({
    monthlySalary: inputs.monthlySalary,
    employmentStartISO: inputs.employmentStartISO,
    asOfISO: endDateISO,
    year: endYear,
    takenDays: inputs.vacationTakenByYear?.[String(endYear)] ?? inputs.vacationTakenDays,
    carryoverDays: inputs.vacationCarryoverDays,
    parametersOverrides: inputs.parametersOverrides,
  })
  const pendingDays = inputs.includePendingSalary ? safeAmount(inputs.pendingSalaryDays) : 0
  const pendingSalary = Math.round((safeAmount(inputs.monthlySalary) * pendingDays) / 30)

  return {
    endDateISO,
    // Keep the same concept label used by the normal calendar; the amount is the
    // proportional current-semester payment.
    prima: {
      ...prima,
      concept: semesterForDate(endDateISO) === 1 ? 'prima_junio' : 'prima_diciembre',
      periodLabel:
        semesterForDate(endDateISO) === 1
          ? `Prima proporcional de junio ${endYear}`
          : `Prima proporcional de diciembre ${endYear}`,
      periodKey: `liquidacion-prima-${endDateISO}`,
      payDateISO: endDateISO,
      accrualStartISO: primaPeriod.startISO,
    },
    cesantias,
    intereses,
    vacations,
    pendingSalary,
    total: prima.amount + cesantiasAmount + interesesAmount + vacations.amount + pendingSalary,
  }
}
