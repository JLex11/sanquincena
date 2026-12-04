import { describe, expect, test } from 'bun:test';
import { generateDebtSchedule, simulateExtraDebtPayment } from '../../src/domain/amortization';
import { addDaysISO } from '../../src/domain/format';
import { projectCashFlow } from '../../src/domain/projection';
import {
  FIXED_TODAY_ISO,
  expectClose,
  expectPointAtDate,
  makeDebt,
  makeEmptyState,
  makeReceivable,
} from './helpers';

describe('Tier 1 — Debt Amortization, Extra Payments & Receivables (F7, F8)', () => {
  // ---------------------------------------------------------------------------
  // F7: Debt Real Amortization, $0 Auto-Stop & Extra Payment Simulator
  // ---------------------------------------------------------------------------
  test('F7-T1-01: generateDebtSchedule splits each installment into real E.A. interest and principal', () => {
    const debt = makeDebt({
      id: 'd-split',
      name: 'Préstamo Vehículo',
      balance: 10_000_000,
      monthlyPayment: 1_000_000,
      annualRateEA: 0.24,
      paymentDay: 15,
    });

    const schedule = generateDebtSchedule(debt, '2026-01-01');
    expect(schedule.negativeAmortization).toBe(false);
    expect(schedule.rows.length).toBeGreaterThan(1);

    const row1 = schedule.rows[0]!;
    const expectedMonthlyRate = Math.pow(1.24, 1 / 12) - 1;
    const expectedInterest = Math.round(10_000_000 * expectedMonthlyRate);

    expect(row1.startingBalance).toBe(10_000_000);
    expect(row1.payment).toBe(1_000_000);
    expectClose(row1.interest, expectedInterest, 2);
    expect(row1.principal + row1.interest).toBe(row1.payment);
    expect(row1.endingBalance).toBe(row1.startingBalance - row1.principal);
  });

  test('F7-T1-02: generateDebtSchedule caps final installment and stops emitting rows at $0', () => {
    const debt = makeDebt({
      id: 'd-small',
      name: 'Tarjeta pequeña',
      kind: 'credit_card',
      balance: 1_000_000,
      monthlyPayment: 400_000,
      annualRateEA: 0.12,
      paymentDay: 10,
    });

    const schedule = generateDebtSchedule(debt, '2026-01-01');
    expect(schedule.negativeAmortization).toBe(false);
    expect(schedule.payoffMonths).toBe(3);
    expect(schedule.rows.length).toBe(3);

    const lastRow = schedule.rows[schedule.rows.length - 1]!;
    expect(lastRow.endingBalance).toBe(0);
    expect(lastRow.payment).toBeLessThan(400_000);
    expect(lastRow.payment).toBe(lastRow.startingBalance + lastRow.interest);
  });

  test('F7-T1-03: projectCashFlow stops deducting debt installments once debt hits $0', () => {
    const state = makeEmptyState('2026-01-01');
    state.initialized = true;
    state.pockets.operatingBalance = 5_000_000;
    state.debts = [
      makeDebt({
        id: 'd-stop',
        name: 'Crédito corto',
        balance: 1_000_000,
        monthlyPayment: 400_000,
        annualRateEA: 0.12,
        paymentDay: 10,
      }),
    ];

    const schedule = generateDebtSchedule(state.debts[0]!, '2026-01-01');
    const totalPaid = schedule.rows.reduce((sum, r) => sum + r.payment, 0);

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 });
    // Months 1-3 pay totalPaid; months 4-12 deduct $0
    expectClose(res.projectedEndTotal, 5_000_000 - totalPaid, 5);
    expect(expectPointAtDate(res, '2026-03-11').total).toBe(res.projectedEndTotal);
  });

  test('F7-T1-04: simulateExtraDebtPayment reports accurate monthsSaved and interestSaved', () => {
    const debt = makeDebt({
      id: 'd-sim',
      name: 'Crédito consumo',
      balance: 12_000_000,
      monthlyPayment: 600_000,
      annualRateEA: 0.22,
      paymentDay: 15,
    });

    const sim = simulateExtraDebtPayment(debt, 3_000_000, '2026-01-01');
    expect(sim.cappedExtraAmount).toBe(3_000_000);
    expect(sim.simulatedMonths).toBeLessThan(sim.baselineMonths);
    expect(sim.monthsSaved).toBe(sim.baselineMonths - sim.simulatedMonths);
    expect(sim.monthsSaved).toBeGreaterThan(0);
    expect(sim.simulatedInterest).toBeLessThan(sim.baselineInterest);
    expect(sim.interestSaved).toBe(sim.baselineInterest - sim.simulatedInterest);
    expect(sim.interestSaved).toBeGreaterThan(0);
  });

  test('F7-T1-05: 0% E.A. debt amortizes with zero interest and exact principal reduction', () => {
    const debt = makeDebt({
      id: 'd-zero',
      name: 'Cuota sin interés',
      balance: 3_000_000,
      monthlyPayment: 1_000_000,
      annualRateEA: 0,
      paymentDay: 15,
    });

    const schedule = generateDebtSchedule(debt, '2026-01-01');
    expect(schedule.negativeAmortization).toBe(false);
    expect(schedule.totalInterest).toBe(0);
    expect(schedule.payoffMonths).toBe(3);
    expect(schedule.rows.every((r) => r.interest === 0 && r.principal === 1_000_000)).toBe(true);
    expect(schedule.rows[2]!.endingBalance).toBe(0);
  });

  // ---------------------------------------------------------------------------
  // F8: "Me deben" Third-Party Receivables & Projection Toggle
  // ---------------------------------------------------------------------------
  test('F8-T1-01: included uncollected receivable adds +amount on expectedDateISO and emits timeline event', () => {
    const state = makeEmptyState('2026-03-01');
    state.initialized = true;
    state.pockets.operatingBalance = 1_000_000;
    state.receivables = [
      makeReceivable({
        id: 'rec-in',
        debtor: 'Camilo',
        title: 'Préstamo viaje',
        amount: 600_000,
        expectedDateISO: '2026-03-20',
        includedInProjection: true,
        collected: false,
      }),
    ];

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 60 });
    expect(expectPointAtDate(res, '2026-03-19').total).toBe(1_000_000);
    expect(expectPointAtDate(res, '2026-03-20').total).toBe(1_600_000);
    expect(res.timelineEvents.some((ev) => ev.dateISO === '2026-03-20')).toBe(true);
  });

  test('F8-T1-02: setting includedInProjection to false excludes receivable from projection without deleting it', () => {
    const state = makeEmptyState('2026-03-01');
    state.initialized = true;
    state.pockets.operatingBalance = 1_000_000;
    state.receivables = [
      makeReceivable({
        id: 'rec-off',
        debtor: 'Diana',
        title: 'Computador',
        amount: 900_000,
        expectedDateISO: '2026-03-25',
        includedInProjection: false,
        collected: false,
      }),
    ];

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 60 });
    expect(res.projectedEndTotal).toBe(1_000_000);
    expect(state.receivables.length).toBe(1);
  });

  test('F8-T1-03: already collected receivable (collected: true) adds zero duplicate future inflow', () => {
    const state = makeEmptyState('2026-03-01');
    state.initialized = true;
    state.pockets.operatingBalance = 1_900_000;
    state.receivables = [
      makeReceivable({
        id: 'rec-paid',
        debtor: 'Sofía',
        title: 'Boletas concierto',
        amount: 450_000,
        expectedDateISO: '2026-03-22',
        includedInProjection: true,
        collected: true,
      }),
    ];

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 60 });
    expect(res.projectedEndTotal).toBe(1_900_000);
  });

  test('F8-T1-04: multiple included receivables on distinct dates accumulate independently', () => {
    const state = makeEmptyState('2026-03-01');
    state.initialized = true;
    state.pockets.operatingBalance = 500_000;
    state.receivables = [
      makeReceivable({
        id: 'rec-a',
        debtor: 'Ana',
        title: 'Cuota 1',
        amount: 300_000,
        expectedDateISO: '2026-03-10',
      }),
      makeReceivable({
        id: 'rec-b',
        debtor: 'Luis',
        title: 'Cuota 2',
        amount: 700_000,
        expectedDateISO: '2026-04-05',
      }),
    ];

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 60 });
    expect(expectPointAtDate(res, '2026-03-10').total).toBe(800_000);
    expect(expectPointAtDate(res, '2026-04-05').total).toBe(1_500_000);
    expect(res.projectedEndTotal).toBe(1_500_000);
  });

  test('F8-T1-05: receivable scheduled beyond 12-month horizon is excluded from 365-day projection', () => {
    const state = makeEmptyState(FIXED_TODAY_ISO);
    state.initialized = true;
    state.pockets.operatingBalance = 1_000_000;
    state.receivables = [
      makeReceivable({
        id: 'rec-far',
        debtor: 'Empresa',
        title: 'Depósito futuro',
        amount: 2_000_000,
        expectedDateISO: addDaysISO(FIXED_TODAY_ISO, 400),
      }),
    ];

    const res = projectCashFlow(state, { startDateISO: FIXED_TODAY_ISO, horizonDays: 365 });
    expect(res.projectedEndTotal).toBe(1_000_000);
  });
});
