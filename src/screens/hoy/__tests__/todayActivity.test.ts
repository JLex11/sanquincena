import { expect, test } from 'bun:test'
import { createEmptyFinancialState, createSampleFinancialState } from '../../../domain/backup'
import { recordCardPurchaseInState } from '../../../domain/cardPurchase'
import { buildCommitments } from '../../../domain/commitments'
import {
  registerOccurrencePartialPayment,
  setOccurrencePaid,
} from '../../../domain/occurrencePayment'
import { resolvePayCycle } from '../../../domain/payCycle'
import { projectCashFlow } from '../../../domain/projection'
import { buildRuleOccurrenceEvent } from '../../../domain/ruleOccurrence'
import { computeSafeToSpend } from '../../../domain/safeToSpend'
import { scheduledMatch } from '../../movements/recordedMovement'
import { exampleWeek } from '../example'
import { todayActivity, todayAgenda } from '../todayActivity'

const today = '2026-12-14'

test('el día de pago se confirma una vez y se respeta el saldo ya incluido', () => {
  const payday = '2026-12-15'
  const state = createEmptyFinancialState(payday)
  state.initialized = true
  state.pockets[0]!.balance = 350_000
  const salary = {
    ...bill,
    id: 'salary',
    title: 'Salario',
    amount: 1_500_000,
    kind: 'income',
    frequency: 'semimonthly',
    semimonthlyDays: [15, 30] as [number, number],
  } as const
  state.rules.push(salary, { ...bill, dayOfMonth: 1 })
  const options = { startDateISO: payday, horizonDays: 31 }
  const events = projectCashFlow(state, options).timelineEvents
  const cycle = resolvePayCycle(state, undefined, payday)
  const before = todayAgenda(buildCommitments(events, payday), cycle, payday)
  expect(before.salary?.title).toBe('Salario')
  expect(before.later).toBe(true)
  expect(before.upcoming).toEqual([])
  const event = events.find((item) => item.key === before.salary!.key)!
  for (const affectBalance of [true, false]) {
    const paid = setOccurrencePaid(state, event.key, true, event, affectBalance, payday)
    const nextCycle = resolvePayCycle(paid, undefined, payday)
    const projected = projectCashFlow(paid, options).timelineEvents
    const commitments = buildCommitments(projected, payday)
    const agenda = todayAgenda(commitments, nextCycle, payday)
    expect(agenda.salary).toBeUndefined()
    expect(agenda.upcoming.map((item) => item.scheduledDateISO)).toEqual(['2026-12-30'])
    expect(todayActivity(paid, commitments, payday)).toHaveLength(1)
    const safe = computeSafeToSpend({
      state: paid,
      cycle: nextCycle,
      goals: [],
      todayISO: payday,
      events: projected,
    })
    expect(safe.available).toBe(affectBalance ? 1_850_000 : 350_000)
    expect(safe.perDay).toBe(Math.floor(safe.available / 15))
  }
})

test('sin sueldo se muestran próximos pagos reales aunque superen la fecha estimada', () => {
  const state = createEmptyFinancialState(today)
  state.rules.push({ ...bill, dayOfMonth: 1 })
  const cycle = resolvePayCycle(state, undefined, today)
  const events = projectCashFlow(state, { startDateISO: today, horizonDays: 30 }).timelineEvents
  const agenda = todayAgenda(buildCommitments(events, today), cycle, today)
  expect(agenda.salary).toBeUndefined()
  expect(agenda.upcoming[0]?.scheduledDateISO).toBe('2027-01-01')
})
const bill = {
  id: 'rent',
  title: 'Arriendo',
  amount: 900_000,
  kind: 'expense',
  frequency: 'monthly',
  dayOfMonth: 15,
  startDateISO: today,
  category: 'Hogar',
  pocketId: 'operating',
  active: true,
} as const

test('Recibí sin nombre permite confirmar el salario de hoy una vez y avanza el ciclo', () => {
  const payday = '2026-12-15'
  const state = createEmptyFinancialState(today)
  state.initialized = true
  state.pockets[0]!.balance = 332_000
  const salary = {
    ...bill,
    id: 'salary',
    title: 'Salario',
    amount: 1_500_000,
    kind: 'income',
    frequency: 'semimonthly',
    semimonthlyDays: [15, 30] as [number, number],
  } as const
  state.rules.push(salary)
  const input = { ...salary, title: '' }
  expect(scheduledMatch(state, input, today)).toBeUndefined()
  const match = scheduledMatch(state, input, payday)!
  expect(match).toEqual({
    key: 'salary:2026-12-15',
    dateISO: payday,
    title: 'Salario',
    exactName: false,
  })
  expect(scheduledMatch(state, { ...salary, title: 'Sueldo' }, payday)).toEqual(match)
  expect(scheduledMatch(state, { ...salary, title: ' SALARIO ' }, payday)?.exactName).toBe(true)
  const paid = setOccurrencePaid(
    state,
    match.key,
    true,
    buildRuleOccurrenceEvent(salary, payday)!,
    true,
    payday,
  )
  expect(paid.pockets[0]!.balance).toBe(1_832_000)
  expect(paid.rules).toHaveLength(1)
  expect(scheduledMatch(paid, salary, payday)).toBeUndefined()
  const events = projectCashFlow(paid, { startDateISO: payday, horizonDays: 31 }).timelineEvents
  const cycle = resolvePayCycle(paid, undefined, payday)
  expect(todayAgenda(buildCommitments(events, payday), cycle, payday).salary).toBeUndefined()
  expect(
    computeSafeToSpend({ state: paid, cycle, goals: [], todayISO: payday, events }).perDay,
  ).toBe(122_133)
})

test('el monto por sí solo no decide entre dos conceptos ni incluye pagos parciales', () => {
  const state = createEmptyFinancialState(today)
  const date = '2026-12-15'
  state.rules.push(bill, { ...bill, id: 'other', title: 'Colegio' })
  expect(scheduledMatch(state, { ...bill, title: '' }, date)).toBeUndefined()
  expect(scheduledMatch(state, { ...bill, title: 'Compra' }, date)).toBeUndefined()
  expect(scheduledMatch(state, bill, date)?.key).toBe('rent:2026-12-15')
  state.rules.pop()
  const event = buildRuleOccurrenceEvent(bill, date)!
  const partial = registerOccurrencePartialPayment(state, event.key, event, {
    amount: 100_000,
    dateISO: date,
  })
  if (!partial.ok) throw new Error(partial.error)
  expect(scheduledMatch(partial.state, bill, date)).toBeUndefined()
  expect(
    scheduledMatch(partial.state, { ...bill, title: '', amount: 800_000 }, date),
  ).toBeUndefined()
})

test('la fecha real y el monto de la excepción prevalecen sin perder la clave original', () => {
  const state = createEmptyFinancialState(today)
  state.rules.push(bill)
  const key = 'rent:2026-12-15'
  state.exceptions[key] = {
    key,
    ruleId: bill.id,
    originalDateISO: '2026-12-15',
    overrideDateISO: today,
    overrideAmount: 850_000,
    overrideTitle: 'Renta',
  }
  const input = { ...bill, title: '', amount: 850_000 }
  expect(scheduledMatch(state, input, today)).toEqual({
    key,
    dateISO: today,
    title: 'Renta',
    exactName: false,
  })
  expect(scheduledMatch(state, input, '2026-12-15')).toBeUndefined()
  expect(scheduledMatch(state, bill, today)).toBeUndefined()
  state.exceptions[key]!.skipped = true
  expect(scheduledMatch(state, input, today)).toBeUndefined()
})

test('confirmar un pago programado usa la fecha efectiva, conserva un solo gasto y permite revertirlo', () => {
  const state = createEmptyFinancialState(today)
  state.rules.push(bill)
  state.pockets[0]!.balance = 1_000_000
  const match = scheduledMatch(state, { ...bill, title: ' arriendo ' }, today)!
  expect(match.dateISO).toBe('2026-12-15')
  const event = buildRuleOccurrenceEvent(bill, match.dateISO)!
  const paid = setOccurrencePaid(state, match.key, true, event, true, today)
  const agenda = buildCommitments(
    projectCashFlow(paid, { startDateISO: today, horizonDays: 7 }).timelineEvents,
    today,
  )
  expect(paid.pockets[0]!.balance).toBe(100_000)
  expect(paid.rules).toHaveLength(1)
  expect(scheduledMatch(paid, bill, today)).toBeUndefined()
  expect(todayActivity(paid, agenda, today).map((r) => r.commitment.key)).toEqual([match.key])
  expect(todayActivity(paid, agenda, match.dateISO)).toEqual([])
  const reversed = setOccurrencePaid(paid, match.key, false, event, true, today)
  expect(todayActivity(reversed, agenda, today)).toEqual([])
  expect(reversed.pockets[0]!.balance).toBe(1_000_000)
})

test('Hoy mantiene el orden de registro y excluye pagos revertidos en otro mes', () => {
  let state = createEmptyFinancialState(today)
  state.pockets[0]!.balance = 6_000_000
  const rules = Array.from({ length: 5 }, (_, i) => ({ ...bill, id: `bill-${i}` }))
  state.rules.push(...rules)
  const date = '2026-12-15'
  for (const rule of rules) {
    const event = buildRuleOccurrenceEvent(rule, date)!
    state = setOccurrencePaid(state, event.key, true, event, true, today)
  }
  const agenda = buildCommitments(
    projectCashFlow(state, { startDateISO: today, horizonDays: 7 }).timelineEvents,
    today,
  )
  const event = buildRuleOccurrenceEvent(rules[3]!, date)!
  const reversed = setOccurrencePaid(state, event.key, false, event, true, '2027-01-02')
  expect(reversed.ledger?.at(-1)?.recordedDateISO).toBe('2027-01-02')
  const expected = ['bill-4', 'bill-2', 'bill-1']
  expect(todayActivity(reversed, agenda, today).map((row) => row.commitment.ruleId)).toEqual(
    expected,
  )
  const differentMonth = {
    ...reversed,
    ledger: reversed.ledger?.map((entry) =>
      entry.reversesId ? { ...entry, effectiveDateISO: entry.recordedDateISO } : entry,
    ),
  }
  expect(todayActivity(differentMonth, agenda, today).map((row) => row.commitment.ruleId)).toEqual(
    expected,
  )
})

test('un cambio de bolsillo solo sugiere el gasto exacto de hoy, sin elegir entre dos candidatos', () => {
  const state = createEmptyFinancialState(today)
  state.rules.push(bill)
  const input = { ...bill, pocketId: state.pockets[1]!.id }
  const date = '2026-12-15'
  expect(scheduledMatch(state, input, date)?.paymentPocketId).toBe(input.pocketId)
  expect(scheduledMatch(state, input, today)).toBeUndefined()
  expect(scheduledMatch(state, { ...input, title: 'Otro' }, date)).toBeUndefined()
  state.rules.push({ ...bill, id: 'second' })
  expect(scheduledMatch(state, input, date)).toBeUndefined()
})

test('no fusionar pagos distintos, omitidos o ambiguos', () => {
  const state = createEmptyFinancialState(today)
  state.rules.push(bill)
  expect(scheduledMatch(state, { ...bill, amount: 800_000 }, today)).toBeUndefined()
  expect(scheduledMatch(state, { ...bill, pocketId: 'otro' }, today)).toBeUndefined()
  expect(scheduledMatch(state, { ...bill, kind: 'income' }, today)).toBeUndefined()
  state.exceptions['rent:2026-12-15'] = {
    key: 'rent:2026-12-15',
    ruleId: 'rent',
    originalDateISO: '2026-12-15',
    skipped: true,
  }
  expect(scheduledMatch(state, bill, today)).toBeUndefined()
  state.exceptions = {}
  state.rules.push({ ...bill, id: 'other' })
  expect(scheduledMatch(state, bill, today)).toBeUndefined()
})

test('el ejemplo recalcula sin conservar el gasto entre sesiones', () => {
  expect(exampleWeek(0).perDay).toBe(40_000)
  expect(exampleWeek(18_000)).toMatchObject({
    totalBalance: 332_000,
    committed: 70_000,
    available: 262_000,
  })
  expect(exampleWeek(300_000).available).toBe(-20_000)
  expect(exampleWeek(0).totalBalance).toBe(350_000)
})

test('una compra con tarjeta aparece en la actividad sin descontar efectivo', () => {
  const state = createSampleFinancialState(today)
  const card = state.debts.find((item) => item.kind === 'credit_card')!
  const purchase = recordCardPurchaseInState(
    state,
    {
      debtId: card.id,
      title: 'Almuerzo',
      category: 'Comida',
      purchaseDateISO: today,
      amount: 18_000,
      installmentsTotal: 1,
    },
    'lunch',
    today,
  )
  if (!purchase.ok) throw new Error(purchase.error)
  const events = projectCashFlow(purchase.state, {
    startDateISO: today,
    horizonDays: 31,
  }).timelineEvents
  const rows = todayActivity(purchase.state, buildCommitments(events, today), today)
  expect(rows[0]).toMatchObject({
    account: card.name,
    commitment: { title: 'Almuerzo', amount: 18_000, direction: 'out' },
  })
  expect(purchase.state.pockets).toEqual(state.pockets)
})

test('todayAgenda oculta eventos bpayroll cuando hideBusinessPayroll está activo', () => {
  const state = createEmptyFinancialState(today)
  const cycle = resolvePayCycle(state, undefined, today)
  const commitments = [
    {
      id: 'bp1',
      key: 'bpayroll:emp-1:2026-12:Q2',
      dateISO: today,
      scheduledDateISO: today,
      source: 'rule' as const,
      status: 'pending' as const,
      pocketId: 'operating',
      amount: 929_965,
      direction: 'out' as const,
      category: 'Nómina',
      title: 'Nómina · Carlos Pérez',
    },
    {
      id: 'r1',
      key: 'rent:2026-12-14',
      dateISO: today,
      scheduledDateISO: today,
      source: 'rule' as const,
      status: 'pending' as const,
      pocketId: 'operating',
      amount: 900_000,
      direction: 'out' as const,
      category: 'Arriendo',
      title: 'Arriendo local',
    },
  ]
  expect(todayAgenda(commitments, cycle, today).upcoming).toHaveLength(2)
  expect(
    todayAgenda(commitments, cycle, today, { hideBusinessPayroll: true }).upcoming.map(
      (item) => item.key,
    ),
  ).toEqual(['rent:2026-12-14'])
})
