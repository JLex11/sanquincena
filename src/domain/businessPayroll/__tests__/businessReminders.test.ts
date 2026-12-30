import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { mergeReminderPlans, type Reminder } from '../../reminders'
import { buildBusinessPayrollReminders } from '../reminders'
import type { Employee } from '../types'

const TODAY = '2026-12-14'

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: 'emp-1',
    name: 'Carlos Pérez',
    role: 'Panadero',
    contractKind: 'labor',
    monthlySalary: 1_750_905,
    payFrequency: 'semimonthly',
    payDays: [15, 30],
    startDateISO: '2026-11-01',
    transportAllowanceMode: 'auto',
    arlRiskClass: 1,
    pocketId: 'operating',
    active: true,
    createdAtISO: '2026-11-01',
    updatedAtISO: '2026-11-01',
    ...overrides,
  }
}

function makeBusinessState(employees: Employee[], pilaDueDay = 10) {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state.businessPayroll = {
    settings: {
      exoneratedHealthParafiscales: true,
      includePilaInProjection: false,
      pilaDueDay,
    },
    employees,
    novelties: [],
    payments: [],
  }
  return state
}

describe('buildBusinessPayrollReminders', () => {
  test('returns empty when disabled or uninitialized', () => {
    const state = makeBusinessState([makeEmployee()])
    expect(
      buildBusinessPayrollReminders({
        state,
        todayISO: TODAY,
        enabled: false,
        hideAmounts: false,
      }),
    ).toEqual([])
    expect(
      buildBusinessPayrollReminders({
        state: { ...state, initialized: false },
        todayISO: TODAY,
        enabled: true,
        hideAmounts: false,
      }),
    ).toEqual([])
  })

  test('groups employees by pay date, respects hideAmounts, and omits mark_paid action', () => {
    const state = makeBusinessState([
      makeEmployee({ id: 'emp-1', name: 'Carlos' }),
      makeEmployee({ id: 'emp-2', name: 'Ana', contractKind: 'contractor' }),
    ])
    const items = buildBusinessPayrollReminders({
      state,
      todayISO: TODAY,
      enabled: true,
      hideAmounts: false,
      businessName: 'Panadería Sol',
    })
    const dec15 = items.find((item) => item.id === 'bpayroll_due:2026-12-15')
    expect(dec15).toBeDefined()
    expect(dec15?.dateISO).toBe('2026-12-14')
    expect(dec15?.title).toBe('Panadería Sol · Mañana pagas nómina')
    expect(dec15?.body).toContain('2 personas')
    expect(dec15?.deepLink).toBe('business:payroll')
    expect(dec15?.action).toBeUndefined()
    expect(dec15?.urgency).toBeUndefined()

    const hidden = buildBusinessPayrollReminders({
      state,
      todayISO: '2026-12-15',
      enabled: true,
      hideAmounts: true,
      businessName: 'Panadería Sol',
    })
    const todayDue = hidden.find((item) => item.id === 'bpayroll_due:2026-12-15')
    expect(todayDue?.title).toBe('Panadería Sol · Hoy pagas nómina')
    expect(todayDue?.urgency).toBe('high')
    expect(todayDue?.amount).toBeUndefined()
    expect(todayDue?.body).toBe('Revisa la corrida en Nómina y equipo.')
  })

  test('flags overdue payroll runs as high urgency', () => {
    const state = makeBusinessState([makeEmployee({ startDateISO: '2026-12-01' })])
    const items = buildBusinessPayrollReminders({
      state,
      todayISO: '2026-12-18',
      enabled: true,
      hideAmounts: false,
    })
    const overdue = items.find((item) => item.id === 'bpayroll_due:2026-12-15')
    expect(overdue).toBeDefined()
    expect(overdue?.dateISO).toBe('2026-12-18')
    expect(overdue?.title).toBe('Nómina atrasada')
    expect(overdue?.urgency).toBe('high')
  })

  test('adds PILA reminder within 5 days for active labor employees and skips contractors only', () => {
    const laborState = makeBusinessState([makeEmployee()], 15)
    const items = buildBusinessPayrollReminders({
      state: laborState,
      todayISO: '2026-12-12',
      enabled: true,
      hideAmounts: false,
      businessName: 'Panadería Sol',
    })
    const pila = items.find((item) => item.id === 'bpila_due:2026-12-15')
    expect(pila).toBeDefined()
    expect(pila?.dateISO).toBe('2026-12-13')
    expect(pila?.title).toBe('Panadería Sol · Pronto vence tu PILA')
    expect(pila?.deepLink).toBe('business:payroll')
    expect((pila?.amount ?? 0) > 0).toBe(true)

    const contractorState = makeBusinessState([makeEmployee({ contractKind: 'contractor' })], 15)
    const contractorItems = buildBusinessPayrollReminders({
      state: contractorState,
      todayISO: '2026-12-12',
      enabled: true,
      hideAmounts: false,
    })
    expect(contractorItems.find((item) => item.id.startsWith('bpila_due:'))).toBeUndefined()
  })
})

describe('mergeReminderPlans', () => {
  test('deduplicates by id, sorts by date and kind, and caps at 20 items', () => {
    const personal: Reminder[] = Array.from({ length: 15 }, (_, i) => ({
      id: `p-${i}`,
      kind: 'payment_due' as const,
      dateISO: `2026-12-${String(i + 10).padStart(2, '0')}`,
      title: `Personal ${i}`,
      body: 'Body',
      deepLink: 'plan' as const,
    }))
    const business: Reminder[] = Array.from({ length: 10 }, (_, i) => ({
      id: i === 0 ? 'p-0' : `b-${i}`,
      kind: 'payday' as const,
      dateISO: `2026-12-${String(i + 10).padStart(2, '0')}`,
      title: `Negocio ${i}`,
      body: 'Body',
      deepLink: 'business:payroll' as const,
    }))
    const merged = mergeReminderPlans(personal, business)
    expect(merged).toHaveLength(20)
    expect(merged.filter((item) => item.id === 'p-0')).toHaveLength(1)
    expect(merged[0]?.id).toBe('p-0')
    expect(merged[0]?.title).toBe('Negocio 0')
  })
})
