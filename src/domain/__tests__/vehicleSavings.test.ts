import { expect, test } from 'bun:test'
import {
  createEmptyFinancialState,
  exportBackupJson,
  importBackupJson,
  parseStoredFinancialState,
} from '../backup'
import { formatCOP } from '../format'
import { buildGoalProgress } from '../goals'
import { buildMotoWidgetSnapshot } from '../motoWidget'
import { resolvePayCycle } from '../payCycle'
import { createPocketTransfer } from '../pocketTransfer'
import { projectCashFlow } from '../projection'
import type { MovementRule, Vehicle } from '../types'
import { configureVehicleGoals, contributeToVehicleGoals } from '../vehicleGoalActions'
import { savingsSchedule, vehicleSavingsItems } from '../vehicleSavings'
import { buildVehicleSummary } from '../vehicles'

const today = '2026-12-13'
const vehicle: Vehicle = { id: 'v', alias: 'Moto', kind: 'moto', createdAtISO: today }
const tax: MovementRule = {
  id: 'tax',
  vehicleId: 'v',
  vehicleExpenseKind: 'impuesto',
  title: 'Impuesto',
  active: true,
  amount: 198750,
  frequency: 'annual',
  startDateISO: '2027-03-30',
  kind: 'expense',
  pocketId: 'operating',
  category: 'Moto',
}
const state = { ...createEmptyFinancialState(today), vehicles: [vehicle], rules: [tax] }
const cycle = resolvePayCycle(state, [15, 30], today)

test('Mi moto, el progreso de Hoy, Plan y Metas y el widget coinciden al cubrir una urgencia', () => {
  const service: MovementRule = {
    ...tax,
    id: 'service',
    title: 'Aceite',
    amount: 30000,
    frequency: 'once',
    startDateISO: '2026-12-14',
    vehicleExpenseKind: 'mantenimiento',
  }
  let id = 0
  const generate = () => String(++id)
  const setup = configureVehicleGoals(
    {
      ...state,
      pockets: state.pockets.map((p) => ({ ...p, balance: 500000 })),
      rules: [tax, service],
    },
    vehicle.id,
    [{ ruleId: 'tax' }, { ruleId: 'service' }],
    today,
    generate,
  )
  if (!setup.ok) throw Error(setup.error)
  const goalId = setup.state.goals![1]!.id
  const funded = contributeToVehicleGoals(setup.state, [{ goalId, amount: 30000 }], today, generate)
  if (!funded.ok) throw Error(funded.error)
  for (const current of [setup.state, funded.state]) {
    const summary = buildVehicleSummary({ ...current, vehicle, cycle, todayISO: today })
    const widget = buildMotoWidgetSnapshot({ summary, todayISO: today })
    const progress = buildGoalProgress(
      current.goals!,
      current.pockets,
      cycle,
      today,
      current.ledger,
    )
    for (const item of summary.savingsPlan.items) {
      const goal = progress.find((p) => p.goal.id === item.goalId)!
      expect(goal.remaining).toBe(item.remaining)
      expect(goal.requiredPerPayday).toBe(item.nextContribution)
      expect(goal.paydaysRemaining).toBe(item.paydaysRemaining)
    }
    const urgent = current === setup.state
    expect(progress[1]?.vehicleAdvice).toBe(urgent ? 'Faltan $30.000 hoy' : 'Dinero listo')
    expect(widget.provisionLabel).toBe(urgent ? 'FALTA HOY' : 'PRÓX. APORTE')
    expect(widget.provisionText).toBe(formatCOP(urgent ? 30000 : 28393))
    expect(summary.spentThisMonth).toBe(0)
  }
})

test('separa el presupuesto de las siete y ocho cuotas del ejemplo', () => {
  const rules: MovementRule[] = [
    tax,
    { ...tax, id: 'soat', vehicleExpenseKind: 'soat', amount: 1072000, startDateISO: '2027-04-10' },
    {
      ...tax,
      id: 'fuel',
      vehicleExpenseKind: 'gasolina',
      frequency: 'monthly_buffer',
      amount: 50000,
    },
  ]
  const { savingsPlan, monthlyProvision } = buildVehicleSummary({
    vehicle,
    todayISO: today,
    rules,
    cycle,
  })
  expect(savingsPlan.items.map((item) => [item.paydaysRemaining, item.nextContribution])).toEqual([
    [7, 28393],
    [8, 134000],
  ])
  expect(savingsPlan.nextContribution).toBe(162393)
  expect(savingsPlan.monthRemaining).toBe(324786)
  expect(savingsPlan.monthlyBudget).toBe(50000)
  expect(monthlyProvision).toBe(155896)
})

test('mantenimiento único, fecha de nómina excluida y anticipación configurable', () => {
  const item = {
    ...tax,
    vehicleExpenseKind: 'mantenimiento' as const,
    frequency: 'once' as const,
    startDateISO: '2026-12-16',
  }
  const plan = (savingsLeadDays: number) =>
    buildVehicleSummary({ vehicle, rules: [{ ...item, savingsLeadDays }], cycle, todayISO: today })
  expect(plan(1).savingsPlan.nextContribution).toBe(tax.amount)
  expect(plan(2).savingsPlan.immediate).toBe(tax.amount)
  expect(plan(2).yearStrip[0]?.total).toBe(tax.amount)
  expect(plan(1).monthlyProvision).toBe(0)
  expect(
    vehicleSavingsItems(
      { ...state, rules: [{ ...item, startDateISO: '2026-12-15' }] },
      today,
      cycle,
    )[0]?.immediate,
  ).toBe(tax.amount)
})

test('la transferencia del día se descuenta una vez y no afecta otra meta', () => {
  const day = '2026-12-15'
  const pay = resolvePayCycle(state, [15, 30], day)
  let id = 0
  const generate = () => String(++id)
  const setup = configureVehicleGoals(
    {
      ...state,
      pockets: state.pockets.map((p) => ({ ...p, balance: 500000 })),
      rules: [tax, { ...tax, id: 'second' }],
    },
    'v',
    [{ ruleId: 'tax', savingsLeadDays: 2 }, { ruleId: 'second' }],
    day,
    generate,
  )
  if (!setup.ok) throw Error(setup.error)
  const goalId = setup.state.goals![0]!.id
  const move = (amount: number) => {
    const result = contributeToVehicleGoals(setup.state, [{ goalId, amount }], day, generate)
    if (!result.ok) throw Error(result.error)
    return result.state
  }
  const paid = move(28393)
  const withdrawal = createPocketTransfer(
    paid,
    { from: paid.goals![0]!.pocketId, to: 'operating', amount: 3500 },
    generate(),
    day,
  )
  if (!withdrawal.ok) throw Error(withdrawal.error)
  expect(vehicleSavingsItems(withdrawal.state, day, pay)[0]?.nextContribution).toBe(3500)
  expect(vehicleSavingsItems(move(tax.amount), day, pay)[0]?.remaining).toBe(0)
  expect(parseStoredFinancialState(JSON.stringify(paid))?.goals?.[0]?.vehicleRuleId).toBe('tax')
  const projection = projectCashFlow(paid, { startDateISO: day, horizonDays: 110 })
  const end = projection.points.at(-1)!
  expect(end.pocketBalances[paid.goals![0]!.pocketId]).toBe(0)
  expect(end.operatingBalance).toBe(500000 - 2 * tax.amount)
  expect(projection.timelineEvents.filter((e) => e.source === 'rule')).toHaveLength(2)
  expect(vehicleSavingsItems(move(10000), day, pay)[0]?.nextContribution).toBe(18393)
  expect(vehicleSavingsItems(paid, day, pay).map((i) => i.nextContribution)).toEqual([0, 28393])
  expect(
    buildGoalProgress(paid.goals!, paid.pockets, pay, day, paid.ledger)[0]?.requiredPerPayday,
  ).toBe(0)
  expect(vehicleSavingsItems(move(40000), day, pay)[0]?.nextContribution).toBe(0)
  const restored = importBackupJson(exportBackupJson(paid))
  if (!restored.ok) throw Error(restored.error)
  expect(restored.state.rules[0]?.savingsLeadDays).toBe(2)
  expect(restored.state.goals?.[0]?.vehicleRuleId).toBe('tax')
  const invalid = JSON.parse(exportBackupJson(paid))
  invalid.state.goals[0].vehicleRuleId = 'deleted'
  invalid.state.rules[0].savingsLeadDays = -10
  const cleaned = importBackupJson(JSON.stringify(invalid))
  if (!cleaned.ok) throw Error(cleaned.error)
  expect(cleaned.state.goals?.[0]?.vehicleRuleId).toBeUndefined()
  expect(cleaned.state.rules[0]?.savingsLeadDays).toBeUndefined()
})

test('una regla histórica sin valor no crea cuotas ni busca renovaciones indefinidamente', () => {
  expect(vehicleSavingsItems({ ...state, rules: [{ ...tax, amount: 0 }] }, today, cycle)).toEqual(
    [],
  )
})

test('fecha y monto efectivos con excepción y saldo congelado', () => {
  const key = 'tax:2027-03-30'
  const input = {
    ...state,
    exceptions: {
      [key]: {
        key,
        ruleId: 'tax',
        originalDateISO: tax.startDateISO,
        overrideAmount: 100000,
        overrideDateISO: '2027-01-01',
      },
    },
  }
  expect(vehicleSavingsItems(input, today, cycle)[0]?.nextContribution).toBe(50000)
  const [due] = vehicleSavingsItems(
    {
      ...input,
      paidOccurrencePartials: {
        [key]: [
          { id: 'x', amount: 20000, pocketId: 'operating', dateISO: today, cashAffected: true },
        ],
      },
      paidOccurrenceSnapshots: {
        [key]: {
          title: 'Tax',
          category: 'Moto',
          kind: 'expense',
          pocketId: 'operating',
          amount: -20000,
          expectedAmount: -80000,
          scheduledDateISO: '2027-01-01',
          remainingExpectedDateISO: '2026-12-15',
        },
      },
    },
    today,
    cycle,
  )
  expect(due?.immediate).toBe(60000)
  expect(due?.dueDateISO).toBe('2026-12-15')
})

test('cuotas en febrero bisiesto y fin de nómina semanal o bisemanal', () => {
  const day = '2028-02-01'
  const days = resolvePayCycle(state, [30, 31], day)
  expect(savingsSchedule(1, '2028-02-29', day, days.upcomingPaydaysISO, []).paydaysRemaining).toBe(
    1,
  )
  for (const frequency of ['weekly', 'biweekly', 'monthly'] as const) {
    const salary = {
      ...tax,
      id: 'salary',
      title: 'Salario',
      kind: 'income' as const,
      frequency,
      startDateISO: day,
      endDateISO: '2028-02-29',
    }
    const pay = resolvePayCycle({ rules: [salary] }, undefined, day)
    expect(
      savingsSchedule(100, '2028-03-31', day, pay.upcomingPaydaysISO, []).paydaysRemaining,
    ).toBe(frequency === 'weekly' ? 5 : frequency === 'biweekly' ? 3 : 1)
  }
})
