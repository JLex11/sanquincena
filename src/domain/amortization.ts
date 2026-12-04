import { clampDayOfMonth, daysBetweenISO } from './format';
import { eaToMonthlyRate } from './rates';
import type {
  Debt,
  DebtScheduleResult,
  DebtScheduleRow,
  ExtraPaymentSimulation,
} from './types';

const DEFAULT_MAX_HORIZON_MONTHS = 600;

function parseISOYearMonth(dateISO: string): { year: number; month: number } {
  daysBetweenISO(dateISO, dateISO);
  const parts = dateISO.split('-');
  return {
    year: Number.parseInt(parts[0]!, 10),
    month: Number.parseInt(parts[1]!, 10),
  };
}

export function advanceYearMonth(
  year: number,
  month: number,
  deltaMonths = 1,
): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(zeroBased / 12);
  const nextMonth = ((zeroBased % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

export function clampPaymentDay(day: number): number {
  if (!Number.isFinite(day)) return 1;
  return Math.min(Math.max(Math.trunc(day), 1), 31);
}

export function nextPaymentMonthStart(
  startDateISO: string,
  paymentDay: number,
): { year: number; month: number } {
  const { year, month } = parseISOYearMonth(startDateISO);
  const safeDay = clampPaymentDay(paymentDay);
  const candidate = clampDayOfMonth(year, month, safeDay);
  if (candidate < startDateISO) {
    return advanceYearMonth(year, month, 1);
  }
  return { year, month };
}

export function generateDebtSchedule(
  debt: Debt,
  startDateISO: string,
  horizonMonths?: number,
): DebtScheduleResult {
  daysBetweenISO(startDateISO, startDateISO);

  let balance = Number.isFinite(debt.balance)
    ? Math.max(0, Math.round(debt.balance))
    : 0;
  if (balance <= 0) {
    return {
      rows: [],
      payoffMonths: 0,
      totalInterest: 0,
      negativeAmortization: false,
    };
  }

  const monthlyRate = eaToMonthlyRate(debt.annualRateEA);
  const rawPayment = Number.isFinite(debt.monthlyPayment)
    ? Math.max(0, Math.round(debt.monthlyPayment))
    : 0;
  const safeDay = clampPaymentDay(debt.paymentDay);
  const maxMonths =
    horizonMonths !== undefined && Number.isFinite(horizonMonths)
      ? Math.max(0, Math.trunc(horizonMonths))
      : DEFAULT_MAX_HORIZON_MONTHS;

  const rows: DebtScheduleRow[] = [];
  let totalInterest = 0;
  let negativeAmortization = false;
  let { year: curYear, month: curMonth } = nextPaymentMonthStart(
    startDateISO,
    safeDay,
  );

  for (let monthIndex = 1; monthIndex <= maxMonths && balance > 0; monthIndex++) {
    const dateISO = clampDayOfMonth(curYear, curMonth, safeDay);
    const interest = Math.round(balance * monthlyRate);
    const payment = Math.min(rawPayment, balance + interest);
    const principal = payment - interest;

    if (principal <= 0) {
      negativeAmortization = true;
    }

    const endingBalance = balance - principal;
    rows.push({
      monthIndex,
      dateISO,
      startingBalance: balance,
      payment,
      interest,
      principal,
      endingBalance,
    });

    totalInterest += interest;
    balance = endingBalance;

    const nextYM = advanceYearMonth(curYear, curMonth, 1);
    curYear = nextYM.year;
    curMonth = nextYM.month;
  }

  return {
    rows,
    payoffMonths: balance === 0 ? rows.length : null,
    totalInterest,
    negativeAmortization,
  };
}

/** A payment made today must not be applied to installments that fell due earlier. */
export function hasOverdueDebtInstallment(
  debt: Debt,
  scheduleStartDateISO: string,
  todayISO: string,
): boolean {
  daysBetweenISO(todayISO, todayISO);
  if (debt.balance <= 0) return false;
  const first = generateDebtSchedule(debt, scheduleStartDateISO, 1).rows[0];
  return first !== undefined && first.dateISO < todayISO;
}

export function simulateExtraDebtPayment(
  debt: Debt,
  extraPrincipal: number,
  startDateISO: string,
): ExtraPaymentSimulation {
  const baseline = generateDebtSchedule(debt, startDateISO);
  const baselineMonths = baseline.payoffMonths;
  const baselineInterest = baselineMonths !== null && Number.isSafeInteger(baseline.totalInterest)
    ? baseline.totalInterest : null;

  const safeBalance = Number.isFinite(debt.balance)
    ? Math.max(0, Math.round(debt.balance))
    : 0;

  const cappedExtraAmount =
    !Number.isFinite(extraPrincipal) || extraPrincipal <= 0 || safeBalance <= 0
      ? 0
      : Math.min(Math.round(extraPrincipal), safeBalance);

  if (cappedExtraAmount === 0) {
    return {
      baselineMonths,
      simulatedMonths: baselineMonths,
      monthsSaved: baselineMonths === null ? null : 0,
      baselineInterest,
      simulatedInterest: baselineInterest,
      interestSaved: baselineInterest === null ? null : 0,
      horizonMonths: DEFAULT_MAX_HORIZON_MONTHS,
      cappedExtraAmount: 0,
    };
  }

  const simSchedule = generateDebtSchedule(
    {
      ...debt,
      balance: safeBalance - cappedExtraAmount,
    },
    startDateISO,
  );

  const simulatedMonths = simSchedule.payoffMonths;
  const simulatedInterest = simulatedMonths !== null && Number.isSafeInteger(simSchedule.totalInterest)
    ? simSchedule.totalInterest : null;

  return {
    baselineMonths,
    simulatedMonths,
    monthsSaved: baselineMonths !== null && simulatedMonths !== null ? baselineMonths - simulatedMonths : null,
    baselineInterest,
    simulatedInterest,
    interestSaved: baselineInterest !== null && simulatedInterest !== null ? baselineInterest - simulatedInterest : null,
    horizonMonths: DEFAULT_MAX_HORIZON_MONTHS,
    cappedExtraAmount,
  };
}
