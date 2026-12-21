import { describe, expect, test } from 'bun:test'
import { generateDebtSchedule, hasOverdueDebtInstallment } from '../../../domain/amortization'
import { applyPrincipalToDebt } from '../../../domain/cardBilling'
import type { Debt, DebtScheduleResult } from '../../../domain/types'
import {
  abonoCrossesMilestone,
  abonoMilestones,
  abonoSimulation,
  abonoSliderMaximum,
} from '../abonoSimulation'

const startISO = '2026-01-01'

function fixture(overrides: Partial<Debt> = {}): Debt {
  return {
    id: 'loan',
    name: 'Préstamo',
    kind: 'loan',
    balance: 480_000,
    monthlyPayment: 100_000,
    annualRateEA: 0,
    cutoffDay: 20,
    paymentDay: 5,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

function scheduleOf(debt: Debt): DebtScheduleResult {
  return generateDebtSchedule(debt, startISO)
}

describe('abonoSimulation', () => {
  test('regenerar el cronograma desde la primera cuota reproduce el plan original', () => {
    const baseline = scheduleOf(fixture())
    expect(generateDebtSchedule(fixture(), baseline.rows[0]!.dateISO).rows).toEqual(baseline.rows)
  })

  test('sin abono mantiene el plan: cero cuotas desaparecidas y mismo cierre', () => {
    const baseline = scheduleOf(fixture())
    const idle = abonoSimulation(fixture(), baseline, 0)
    expect(idle).toMatchObject({
      baselineMonths: 5,
      simulatedMonths: 5,
      monthsSaved: 0,
      removedCount: 0,
      interestSaved: 0,
      unsticks: false,
    })
    expect(idle.baselineInterest).toBe(0)
    expect(idle.newEndDateISO).toBe(baseline.rows.at(-1)!.dateISO)
    expect(idle.byDate.size).toBe(0)
  })

  test('un abono de una cuota elimina la última cuota y adelanta la fecha final', () => {
    const debt = fixture()
    const baseline = scheduleOf(debt)
    const sim = abonoSimulation(debt, baseline, 100_000)
    expect(sim).toMatchObject({
      simulatedMonths: 4,
      monthsSaved: 1,
      removedCount: 1,
      newEndDateISO: baseline.rows[3]!.dateISO,
    })
    expect([...sim.byDate.keys()]).toEqual(baseline.rows.slice(0, 4).map((row) => row.dateISO))
    expect(sim.byDate.has(baseline.rows[4]!.dateISO)).toBe(false)
  })

  test('con intereses el ahorro es la diferencia exacta de intereses pagados', () => {
    const debt = fixture({ balance: 10_000, monthlyPayment: 5_000, annualRateEA: 0.24 })
    const baseline = scheduleOf(debt)
    expect(baseline.payoffMonths).toBe(3)
    expect(baseline.totalInterest).toBe(280)
    const sim = abonoSimulation(debt, baseline, 5_000)
    expect(sim).toMatchObject({
      baselineMonths: 3,
      simulatedMonths: 2,
      monthsSaved: 1,
      baselineInterest: 280,
      interestSaved: 188,
      removedCount: 1,
    })
    expect(sim.newEndDateISO).toBe(baseline.rows[1]!.dateISO)
  })

  test('liquidar todo deja la deuda saldada hoy', () => {
    const debt = fixture()
    const baseline = scheduleOf(debt)
    const sim = abonoSimulation(debt, baseline, debt.balance)
    expect(sim).toMatchObject({
      simulatedMonths: 0,
      monthsSaved: 5,
      removedCount: 5,
      newEndDateISO: null,
      interestSaved: 0,
    })
  })

  test('un abono mayor que el saldo se ajusta al total pendiente', () => {
    const debt = fixture()
    const baseline = scheduleOf(debt)
    const sim = abonoSimulation(debt, baseline, debt.balance * 3)
    expect(sim.simulatedMonths).toBe(0)
    expect(sim.removedCount).toBe(5)
  })

  test('una deuda estancada puede salir del estancamiento sin prometer meses ahorrados', () => {
    const debt = fixture({ balance: 1_000_000, monthlyPayment: 10_000, annualRateEA: 0.28 })
    const baseline = scheduleOf(debt)
    expect(baseline.payoffMonths).toBeNull()
    expect(baseline.negativeAmortization).toBe(true)
    const sim = abonoSimulation(debt, baseline, 900_000)
    expect(sim.unsticks).toBe(true)
    expect(sim.monthsSaved).toBeNull()
    expect(sim.interestSaved).toBeNull()
    expect(sim.simulatedMonths).not.toBeNull()
    expect(sim.simulatedMonths!).toBeLessThan(baseline.rows.length)
    expect(sim.newEndDateISO).not.toBeNull()
    expect(sim.removedCount).toBeGreaterThan(0)
  })

  test('el abono no toca cuotas vencidas: la misma guarda del sheet aplica', () => {
    const debt = fixture()
    expect(hasOverdueDebtInstallment(debt, startISO, '2026-01-04')).toBe(false)
    expect(hasOverdueDebtInstallment(debt, startISO, '2026-01-06')).toBe(true)
  })
})

describe('abonoMilestones', () => {
  test('marca los montos donde desaparece una cuota más, separados en la pista', () => {
    const debt = fixture()
    const baseline = scheduleOf(debt)
    expect(abonoMilestones(debt, baseline, debt.balance)).toEqual([
      96_000, 192_000, 288_000, 384_000, 480_000,
    ])
  })

  test('cada hito deja ver una cuota menos que el hito anterior', () => {
    const debt = fixture()
    const baseline = scheduleOf(debt)
    const milestones = abonoMilestones(debt, baseline, debt.balance)
    let previous = 0
    for (const amount of milestones) {
      expect(abonoSimulation(debt, baseline, amount).removedCount).toBeGreaterThan(
        abonoSimulation(debt, baseline, previous).removedCount,
      )
      previous = amount
    }
    expect(abonoSimulation(debt, baseline, previous).removedCount).toBe(5)
  })

  test('sin saldo, sin cuotas o sin pista no hay hitos', () => {
    const debt = fixture({ balance: 0 })
    expect(abonoMilestones(debt, scheduleOf(debt), 0)).toEqual([])
    const live = fixture()
    expect(abonoMilestones(live, scheduleOf(fixture({ balance: 0 })), 480_000)).toEqual([])
  })

  test('una deuda estancada no acumula hitos imposibles', () => {
    const debt = fixture({ balance: 1_000_000, monthlyPayment: 10_000, annualRateEA: 0.28 })
    const baseline = scheduleOf(debt)
    const milestones = abonoMilestones(debt, baseline, debt.balance)
    expect(milestones.length).toBeLessThanOrEqual(8)
    for (let i = 1; i < milestones.length; i++) {
      expect(milestones[i]! - milestones[i - 1]!).toBeGreaterThanOrEqual(debt.balance * 0.05)
    }
  })
})

describe('abonoCrossesMilestone', () => {
  const milestones = [96_000, 192_000]

  test('cruza al pasar un hito en cualquier dirección', () => {
    expect(abonoCrossesMilestone(milestones, 0, 96_000)).toBe(true)
    expect(abonoCrossesMilestone(milestones, 50_000, 96_000)).toBe(true)
    expect(abonoCrossesMilestone(milestones, 200_000, 96_000)).toBe(true)
    expect(abonoCrossesMilestone(milestones, 0, 480_000)).toBe(true)
  })

  test('no cruza sin alcanzar un hito ni repetir el mismo valor', () => {
    expect(abonoCrossesMilestone(milestones, 0, 50_000)).toBe(false)
    expect(abonoCrossesMilestone(milestones, 96_000, 150_000)).toBe(false)
    expect(abonoCrossesMilestone(milestones, 96_000, 96_000)).toBe(false)
    expect(abonoCrossesMilestone([], 0, 480_000)).toBe(false)
  })
})

describe('abonoSliderMaximum', () => {
  test('usa el saldo programado completo como tope del deslizador', () => {
    expect(abonoSliderMaximum(fixture())).toBe(480_000)
    const reduced = applyPrincipalToDebt(fixture(), 80_000)
    expect(abonoSliderMaximum(reduced)).toBe(400_000)
  })
})

describe('abonoSimulation en tarjetas (cronograma variable)', () => {
  function cardFixture(overrides: Partial<Debt> = {}): Debt {
    return fixture({
      id: 'card',
      name: 'Tarjeta',
      kind: 'credit_card',
      balance: 3_300_000,
      monthlyPayment: 200_000,
      cutoffDay: 5,
      paymentDay: 15,
      scheduleStartDateISO: startISO,
      installmentPlans: [
        {
          id: 'plan-1',
          title: 'Compra a cuotas',
          category: 'Compras',
          purchaseDateISO: '2025-12-20',
          firstDueDateISO: '2026-01-15',
          principalAmount: 2_800_000,
          remainingPrincipal: 2_800_000,
          installmentsTotal: 12,
          installmentsPaid: 0,
        },
      ],
      ...overrides,
    })
  }

  test('las fechas simuladas quedan dentro del plan original y la escala cubre compras y saldo', () => {
    const debt = cardFixture()
    const baseline = scheduleOf(debt)
    expect(baseline.rows.length).toBeGreaterThan(1)
    const sim = abonoSimulation(debt, baseline, 2_200_000)
    const dates = new Set(baseline.rows.map((row) => row.dateISO))
    for (const date of sim.byDate.keys()) {
      expect(dates.has(date)).toBe(true)
    }
    expect(sim.removedCount).toBe(baseline.rows.length - sim.byDate.size)
    expect(sim.simulatedMonths).not.toBeNull()
    if (baseline.payoffMonths !== null) {
      expect(sim.simulatedMonths!).toBeLessThanOrEqual(baseline.payoffMonths)
    }
    expect(abonoSliderMaximum(debt)).toBe(3_300_000)
  })

  test('los hitos de tarjeta siguen la escalera con separación y tope', () => {
    const debt = cardFixture()
    const baseline = scheduleOf(debt)
    const milestones = abonoMilestones(debt, baseline, debt.balance)
    expect(milestones.length).toBeLessThanOrEqual(8)
    for (let i = 1; i < milestones.length; i++) {
      expect(milestones[i]! - milestones[i - 1]!).toBeGreaterThanOrEqual(debt.balance * 0.05)
    }
    let previous = 0
    for (const amount of milestones) {
      expect(abonoSimulation(debt, baseline, amount).removedCount).toBeGreaterThan(
        abonoSimulation(debt, baseline, previous).removedCount,
      )
      previous = amount
    }
  })
})
