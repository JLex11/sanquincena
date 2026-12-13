import { describe, expect, test } from 'bun:test'
import { formatCOP } from '../format'
import { buildMotoWidgetSnapshot } from '../motoWidget'
import { resolvePayCycle } from '../payCycle'
import type { LedgerEntry, MovementRule, Vehicle } from '../types'
import { buildVehicleSummary, type VehicleSummary } from '../vehicles'

const TODAY = '2026-12-10'
const NOW = new Date(2026, 11, 10, 9, 41)

function vehicle(overrides: Partial<Vehicle> = {}): Vehicle {
  return {
    id: 'veh-1',
    kind: 'moto',
    alias: 'La Poderosa',
    plate: 'ABC12D',
    brand: 'Yamaha',
    model: 'FZ 150',
    year: 2023,
    currentKm: 128_400,
    licenseExpiryISO: '2028-02-12',
    createdAtISO: '2026-01-01',
    ...overrides,
  }
}

function rule(overrides: Partial<MovementRule> & Pick<MovementRule, 'id'>): MovementRule {
  return {
    title: 'SOAT',
    kind: 'expense',
    amount: 800_000,
    frequency: 'annual',
    startDateISO: '2026-12-22',
    dayOfMonth: 22,
    pocketId: 'operating',
    category: 'Moto',
    active: true,
    vehicleId: 'veh-1',
    vehicleExpenseKind: 'soat',
    ...overrides,
  }
}

function soatDue20XX(): MovementRule {
  return rule({ id: 'rule-soat', vehicleExpenseKind: 'soat', title: 'SOAT' })
}

function tecnoRule(): MovementRule {
  return rule({
    id: 'rule-tecno',
    title: 'Revisión técnico-mecánica',
    vehicleExpenseKind: 'tecno',
    amount: 220_000,
    startDateISO: '2027-01-20',
    dayOfMonth: 20,
  })
}

function gasolinaRule(): MovementRule {
  return rule({
    id: 'rule-gasolina',
    title: 'Gasolina',
    vehicleExpenseKind: 'gasolina',
    amount: 200_000,
    frequency: 'monthly_buffer',
    startDateISO: '2026-01-05',
    dayOfMonth: 5,
  })
}

function summaryFor(overrides: {
  vehicle?: Vehicle
  rules: MovementRule[]
  ledger?: LedgerEntry[]
  todayISO?: string
}): VehicleSummary {
  return buildVehicleSummary({
    vehicle: overrides.vehicle ?? vehicle(),
    rules: overrides.rules,
    ledger: overrides.ledger ?? [],
    todayISO: overrides.todayISO ?? TODAY,
  })
}

function entry(overrides: Partial<LedgerEntry> & Pick<LedgerEntry, 'id'>): LedgerEntry {
  return {
    kind: 'rule_payment',
    effectiveDateISO: TODAY,
    recordedDateISO: TODAY,
    amount: 0,
    pocketDeltas: {},
    cashAffected: true,
    title: 'Gasto moto',
    category: 'Moto',
    vehicleId: 'veh-1',
    ...overrides,
  }
}

describe('buildMotoWidgetSnapshot', () => {
  test('hero shows the countdown of the next due inside the tight window', () => {
    const snapshot = buildMotoWidgetSnapshot({
      summary: summaryFor({ rules: [soatDue20XX(), tecnoRule()] }),
      todayISO: TODAY,
      now: NOW,
    })
    expect(snapshot.schemaVersion).toBe(1)
    expect(snapshot.updatedAtText).toBe('Actualizado 09:41')
    expect(snapshot.statusTone).toBe('tight')
    expect(snapshot.statusLabel).toBe('Vence pronto')
    expect(snapshot.heroText).toBe('En 12 días')
    expect(snapshot.captionText).toBe(`SOAT · 22 Dic · ${formatCOP(800_000)}`)
    expect(snapshot.dueCompactText).toBe('SOAT en 12 días')
    expect(snapshot.dueOccurrenceKey).toBe('rule-soat:2026-12-22')
    expect(snapshot.payActionJson).toBe('')
    expect(snapshot.secondDueText).toContain('Siguiente: Revisión técnico-mecánica')
    expect(snapshot.secondDueOccurrenceKey).toBe('rule-tecno:2027-01-20')
    expect(snapshot.hasPlate).toBe(true)
    expect(snapshot.plateText).toBe('ABC12D')
    expect(snapshot.aliasText).toBe('La Poderosa')
  })

  test('overdue due wins and carries a ready mark_paid action', () => {
    // The tecno occurrence of 2026-01-20 is unpaid, so it is the live due.
    const pastTecno = rule({
      id: 'rule-tecno',
      title: 'Revisión técnico-mecánica',
      vehicleExpenseKind: 'tecno',
      amount: 220_000,
      startDateISO: '2025-01-20',
      dayOfMonth: 20,
    })
    const expected = buildMotoWidgetSnapshot({
      summary: summaryFor({ rules: [pastTecno] }),
      todayISO: TODAY,
      now: NOW,
    })
    expect(expected.statusTone).toBe('short')
    expect(expected.statusLabel).toBe('Vencido')
    expect(expected.heroText).toMatch(/^Venció hace \d+ días$/)
    expect(expected.captionText).toContain('Toca para pagar')
    expect(expected.dueCompactText).toMatch(/^Revisión técnico-mecánica venció hace \d+ días$/)
    const action = JSON.parse(expected.payActionJson) as {
      type: string
      occurrenceKey: string
      ruleId: string
      dateISO: string
      amount: number
    }
    expect(action.type).toBe('mark_paid')
    expect(action.occurrenceKey).toBe('rule-tecno:2026-01-20')
    expect(action.ruleId).toBe('rule-tecno')
    expect(action.dateISO).toBe('2026-01-20')
    expect(action.amount).toBe(220_000)
  })

  test('future days roll the countdown and flip to overdue after the due date', () => {
    const soat = rule({
      id: 'rule-soat',
      vehicleExpenseKind: 'soat',
      title: 'SOAT',
      startDateISO: '2026-12-13',
      dayOfMonth: 13,
    })
    const snapshot = buildMotoWidgetSnapshot({
      summary: summaryFor({ rules: [soat] }),
      todayISO: TODAY,
      now: NOW,
    })
    expect(snapshot.heroText).toBe('En 3 días')
    expect(snapshot.future).toHaveLength(6)
    expect(snapshot.future[0]?.dateISO).toBe('2026-12-11')
    expect(snapshot.future[0]?.heroText).toBe('En 2 días')
    expect(snapshot.future[2]?.heroText).toBe('Vence hoy')
    expect(snapshot.future[3]?.heroText).toBe('Venció ayer')
    expect(snapshot.future[3]?.statusTone).toBe('short')
    expect(snapshot.future[3]?.payActionJson).not.toBe('')
  })

  test('status is ok when the next due is more than 30 days away', () => {
    const soat = rule({
      id: 'rule-soat',
      vehicleExpenseKind: 'soat',
      title: 'SOAT',
      startDateISO: '2027-02-15',
      dayOfMonth: 15,
    })
    const snapshot = buildMotoWidgetSnapshot({
      summary: summaryFor({ rules: [soat] }),
      todayISO: TODAY,
      now: NOW,
    })
    expect(snapshot.statusTone).toBe('ok')
    expect(snapshot.statusLabel).toBe('Al día')
    expect(snapshot.heroText).toBe('En 67 días')
  })

  test('monthly running costs never count as money to contribute', () => {
    const snapshot = buildMotoWidgetSnapshot({
      summary: summaryFor({
        rules: [gasolinaRule()],
        ledger: [entry({ id: 'e1', amount: -50_000 })],
      }),
      todayISO: TODAY,
      now: NOW,
    })
    expect(snapshot.statusLabel).toBe('Sin vencimientos')
    expect(snapshot.heroText).toBe(formatCOP(200_000))
    expect(snapshot.captionText).toBe('Costo mensual promedio')
    expect(snapshot.dueOccurrenceKey).toBe('')
    expect(snapshot.provisionText).toBe('—')
    expect(snapshot.spentMonthText).toBe(formatCOP(50_000))
    expect(snapshot.spentYearDetailText).toBe(`12m: ${formatCOP(50_000)}`)
  })

  test('future snapshots switch from contribution to immediate shortfall after the last payday', () => {
    const rules = [soatDue20XX(), tecnoRule(), gasolinaRule()]
    const cycle = resolvePayCycle({ rules }, [15, 30], TODAY)
    const summary = buildVehicleSummary({ vehicle: vehicle(), rules, todayISO: TODAY, cycle })
    const snapshot = buildMotoWidgetSnapshot({ summary, todayISO: TODAY, now: NOW })
    expect(snapshot.provisionLabel).toBe('PRÓX. APORTE')
    expect(snapshot.provisionText).toBe(formatCOP(800_000 + Math.ceil(220_000 / 3)))
    expect(snapshot.future[4]?.provisionLabel).toBe('PRÓX. APORTE')
    expect(snapshot.future[5]).toMatchObject({
      provisionLabel: 'FALTA HOY',
      provisionText: formatCOP(800_000),
    })
    expect(snapshot.future[5]?.rootA11yText).toContain(`Falta hoy ${formatCOP(800_000)}`)
  })

  test('scheduled maintenance includes only what is missing after today’s contribution', () => {
    const rules = [
      rule({
        id: 'oil',
        title: 'Aceite',
        vehicleExpenseKind: 'mantenimiento',
        frequency: 'once',
        amount: 100_000,
      }),
    ]
    const cycle = resolvePayCycle({ rules }, [10, 20], TODAY)
    const summary = buildVehicleSummary({
      vehicle: vehicle(),
      rules,
      cycle,
      todayISO: TODAY,
      goals: [
        {
          id: 'g',
          vehicleRuleId: 'oil',
          title: 'Aceite',
          pocketId: 'p',
          createdAtISO: TODAY,
          status: 'active',
          targetAmount: 100_000,
        },
      ],
      pockets: [{ id: 'p', name: 'Aceite', balance: 50_000, rateEA: 0, createdAtISO: TODAY }],
      ledger: [
        entry({
          id: 'transfer',
          kind: 'pocket_transfer',
          pocketDeltas: { p: 50_000, operating: -50_000 },
        }),
      ],
    })
    const snapshot = buildMotoWidgetSnapshot({ summary, todayISO: TODAY, now: NOW })
    expect(snapshot.provisionText).toBe(formatCOP(0))
    expect(snapshot.future[0]?.provisionText).toBe(formatCOP(50_000))
  })

  test('documents reflect saved metadata per kind in display order', () => {
    const snapshot = buildMotoWidgetSnapshot({
      summary: summaryFor({
        vehicle: vehicle({
          documents: {
            soat: { fileName: 'soat.png', addedAtISO: '2026-01-05' },
            licencia: { fileName: 'licencia.png' },
          },
        }),
        rules: [soatDue20XX()],
      }),
      todayISO: TODAY,
      now: NOW,
    })
    expect(snapshot.documents.map((doc) => doc.kind)).toEqual([
      'soat',
      'tecno',
      'tarjeta_propiedad',
      'licencia',
    ])
    expect(snapshot.documents[0]).toMatchObject({
      saved: true,
      shortLabelText: 'SOAT',
      detailText: 'Guardado · 5 Ene 2026',
    })
    expect(snapshot.documents[0]?.a11yText).toContain('Toca para ver')
    expect(snapshot.documents[1]).toMatchObject({ saved: false, detailText: 'Sin guardar' })
    expect(snapshot.documents[3]?.shortLabelText).toBe('LIC.')
  })

  test('license and meta lines come from the ficha', () => {
    const snapshot = buildMotoWidgetSnapshot({
      summary: summaryFor({ rules: [soatDue20XX()] }),
      todayISO: TODAY,
      now: NOW,
    })
    expect(snapshot.licenseText).toMatch(/^Licencia · 12 Feb 2028 · En \d+ días$/)
    expect(snapshot.metaText).toContain('Yamaha')
    expect(snapshot.metaText).toContain('FZ 150')
    expect(snapshot.metaText).toContain('2023')
    expect(snapshot.metaText).toContain('km')
  })

  test('without a plate the moto column falls back to the alias', () => {
    const snapshot = buildMotoWidgetSnapshot({
      summary: summaryFor({
        vehicle: vehicle({ plate: undefined }),
        rules: [soatDue20XX()],
      }),
      todayISO: TODAY,
      now: NOW,
    })
    expect(snapshot.hasPlate).toBe(false)
    expect(snapshot.plateText).toBe('La Poderosa')
    expect(snapshot.rootA11yText).toContain('La Poderosa')
  })
})
