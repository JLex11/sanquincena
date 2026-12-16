import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { setOccurrencePaid } from '../../../domain/occurrencePayment'
import { resolvePayCycle } from '../../../domain/payCycle'
import { projectCashFlow } from '../../../domain/projection'
import { buildRuleOccurrenceEvent } from '../../../domain/ruleOccurrence'
import { computeSafeToSpend } from '../../../domain/safeToSpend'
import { alreadyRecorded, captureDefaults, recordedMovement } from '../recordedMovement'

describe('Registro cotidiano', () => {
  test('el almuerzo baja el saldo y no queda pendiente para mañana', () => {
    const todayISO = '2026-12-14'
    const initial = createEmptyFinancialState(todayISO)
    initial.initialized = true
    initial.pockets.find((pocket) => pocket.id === 'operating')!.balance = 350_000
    const entry = recordedMovement('expense', 'Almuerzo', false, false)
    const rule = {
      id: 'lunch',
      kind: 'expense',
      frequency: 'once',
      title: entry.title,
      startDateISO: todayISO,
      category: '',
      amount: 18_000,
      pocketId: 'operating',
      active: true,
    } as const
    initial.rules.push(rule)
    const hint = { title: 'Almuerzo', pocketId: 'other', category: 'Comida' }
    const draft = { ...rule, categoryEdited: false, pocketEdited: false }
    expect(captureDefaults(initial, draft, todayISO, hint).pocketId).toBe('operating')
    const event = buildRuleOccurrenceEvent(rule, todayISO)!
    const state = setOccurrencePaid(
      initial,
      event.key,
      entry.paymentStatus === 'paid',
      event,
      true,
      todayISO,
    )
    const events = projectCashFlow(state, { startDateISO: todayISO, horizonDays: 2 }).timelineEvents
    const safe = computeSafeToSpend({
      state,
      events,
      goals: [],
      todayISO,
      cycle: resolvePayCycle(state, [15, 30], todayISO),
    })
    expect(safe.totalBalance).toBe(332_000)
    expect(safe.committed).toBe(0)
    expect(safe.available).toBe(332_000)
    expect(alreadyRecorded(state, { ...rule, title: '' }, todayISO)?.title).toBe('Almuerzo')
    expect(captureDefaults(state, draft, todayISO, hint).pocketId).toBe('operating')
    expect(alreadyRecorded(state, { ...rule, title: 'Taxi' }, todayISO)).toBeUndefined()
    expect(alreadyRecorded(state, { ...rule, pocketId: 'other' }, todayISO)).toBeUndefined()
    expect(alreadyRecorded(state, rule, '2026-12-15')).toBeUndefined()
    expect(
      alreadyRecorded(
        setOccurrencePaid(state, event.key, false, event, true, todayISO),
        rule,
        todayISO,
      ),
    ).toBeUndefined()
    expect(events.find((item) => item.key === event.key)?.paid).toBe(true)
  })

  test('el historial solo completa campos sin editar y se retira al cambiar de comercio', () => {
    const dateISO = '2026-12-14'
    const state = createEmptyFinancialState(dateISO)
    const input = {
      title: 'Café Norte',
      kind: 'expense' as const,
      amount: 8_000,
      category: '',
      pocketId: 'operating',
      categoryEdited: false,
      pocketEdited: false,
    }
    const hint = { title: input.title, category: 'Comida', pocketId: 'nequi' }
    expect(captureDefaults(state, input, dateISO, hint)).toEqual({
      category: 'Comida',
      pocketId: 'nequi',
    })
    expect(captureDefaults(state, { ...input, title: 'Otro' }, dateISO)).toEqual({
      category: '',
      pocketId: 'operating',
    })
    expect(captureDefaults(state, { ...input, categoryEdited: true }, dateISO, hint)).toEqual({
      category: '',
      pocketId: 'nequi',
    })
    expect(
      captureDefaults(state, { ...input, category: 'Ocio', pocketEdited: true }, dateISO, hint),
    ).toEqual({ category: 'Ocio', pocketId: 'operating' })
  })

  test('Gasté y Recibí se registran como realizados sin exigir nombre', () => {
    expect(recordedMovement('expense', ' Almuerzo ', false, false)).toMatchObject({
      title: 'Almuerzo',
      action: 'Guardar gasto',
      paymentStatus: 'paid',
    })
    expect(recordedMovement('income', '', false, false)).toMatchObject({
      title: 'Ingreso',
      action: 'Guardar ingreso',
      paymentStatus: 'paid',
    })
    expect(recordedMovement('expense', ' ', false, false).title).toBe('Gasto')
  })

  test('una fecha futura programa el movimiento en lugar de descontarlo', () => {
    for (const kind of ['income', 'expense'] as const) {
      const entry = recordedMovement(kind, '', true, false)
      expect(entry.paymentStatus).toBe('pending')
      expect(entry.action).toMatch(/^Programar /)
    }
  })

  test('tarjeta no ejecuta un segundo pago de bolsillo', () => {
    expect(recordedMovement('expense', '', false, true)).toMatchObject({
      title: 'Compra',
      action: 'Guardar compra',
      paymentStatus: 'pending',
    })
  })
})
