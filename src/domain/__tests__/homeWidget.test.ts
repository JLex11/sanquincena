import { describe, expect, test } from 'bun:test'
import {
  buildHomeWidgetSnapshot,
  HOME_WIDGET_SCHEMA_VERSION,
  type HomeWidgetSnapshotInput,
} from '../homeWidget'
import type { SafeToSpendStatus } from '../safeToSpend'

const NOW = new Date(2026, 11, 8, 9, 5)

function input(overrides: Partial<HomeWidgetSnapshotInput> = {}): HomeWidgetSnapshotInput {
  return {
    perDay: 12345.4,
    totalBalance: 4800000,
    daysUntilNextPayday: 5,
    nextPaydayISO: '2026-12-30',
    status: 'ok',
    now: NOW,
    ...overrides,
  }
}

describe('buildHomeWidgetSnapshot', () => {
  test('builds the frozen V1 payload used by Kotlin', () => {
    expect(buildHomeWidgetSnapshot(input())).toEqual({
      schemaVersion: 1,
      perDayText: '$12.345',
      perDayCaption: 'por día',
      totalText: '$4,8M',
      paydayText: 'Próximo pago: 30 Dic',
      daysText: '5 días',
      statusLabel: 'Sano',
      statusTone: 'ok',
      updatedAtText: 'Actualizado 09:05',
      hideAmounts: false,
    })
  })

  test('exposes exactly the contract fields, no extras', () => {
    expect(Object.keys(buildHomeWidgetSnapshot(input())).sort()).toEqual(
      [
        'schemaVersion',
        'perDayText',
        'perDayCaption',
        'totalText',
        'paydayText',
        'daysText',
        'statusLabel',
        'statusTone',
        'updatedAtText',
        'hideAmounts',
      ].sort(),
    )
  })

  test('formats perDay in full COP and total in compact COP', () => {
    expect(buildHomeWidgetSnapshot(input({ perDay: 950 })).perDayText).toBe('$950')
    expect(buildHomeWidgetSnapshot(input({ perDay: 1000 })).perDayText).toBe('$1.000')
    expect(buildHomeWidgetSnapshot(input({ perDay: 1234567 })).perDayText).toBe('$1.234.567')

    expect(buildHomeWidgetSnapshot(input({ totalBalance: 0 })).totalText).toBe('$0')
    expect(buildHomeWidgetSnapshot(input({ totalBalance: 950 })).totalText).toBe('$950')
    expect(buildHomeWidgetSnapshot(input({ totalBalance: 12000 })).totalText).toBe('$12K')
    expect(buildHomeWidgetSnapshot(input({ totalBalance: 1500000 })).totalText).toBe('$1,5M')
    expect(buildHomeWidgetSnapshot(input({ totalBalance: 2500000 })).totalText).toBe('$2,5M')
  })

  test('rounds decimals before formatting', () => {
    const snapshot = buildHomeWidgetSnapshot(input({ perDay: 1234.5, totalBalance: 999.5 }))
    expect(snapshot.perDayText).toBe('$1.235')
    expect(snapshot.totalText).toBe('$1K')
  })

  test('clamps negative amounts to zero', () => {
    const snapshot = buildHomeWidgetSnapshot(input({ perDay: -85000, totalBalance: -1200000 }))
    expect(snapshot.perDayText).toBe('$0')
    expect(snapshot.totalText).toBe('$0')
  })

  test('normalizes invalid amounts to zero', () => {
    const snapshot = buildHomeWidgetSnapshot(
      input({ perDay: Number.NaN, totalBalance: Number.POSITIVE_INFINITY }),
    )
    expect(snapshot.perDayText).toBe('$0')
    expect(snapshot.totalText).toBe('$0')
  })

  test('hideAmounts masks both amounts and changes the caption', () => {
    const snapshot = buildHomeWidgetSnapshot(input({ hideAmounts: true }))
    expect(snapshot.hideAmounts).toBe(true)
    expect(snapshot.perDayText).toBe('•••••')
    expect(snapshot.totalText).toBe('•••••')
    expect(snapshot.perDayCaption).toBe('Montos ocultos')
    // Hiding amounts never hides the payday or the status.
    expect(snapshot.paydayText).toBe('Próximo pago: 30 Dic')
    expect(snapshot.daysText).toBe('5 días')
    expect(snapshot.statusLabel).toBe('Sano')
  })

  test('defaults hideAmounts to false', () => {
    const snapshot = buildHomeWidgetSnapshot(input())
    expect(snapshot.hideAmounts).toBe(false)
    expect(snapshot.perDayCaption).toBe('por día')
  })

  test('maps each status to its label and tone', () => {
    const cases: Array<[SafeToSpendStatus, string]> = [
      ['ok', 'Sano'],
      ['tight', 'Ajustado'],
      ['short', 'Corto'],
    ]
    for (const [status, label] of cases) {
      const snapshot = buildHomeWidgetSnapshot(input({ status }))
      expect(snapshot.statusTone).toBe(status)
      expect(snapshot.statusLabel).toBe(label)
    }
  })

  test('daysText covers zero, one and many days', () => {
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 0 })).daysText).toBe('hoy')
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 1 })).daysText).toBe('1 día')
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 2 })).daysText).toBe('2 días')
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 17 })).daysText).toBe('17 días')
  })

  test('rounds fractional and negative days', () => {
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 0.4 })).daysText).toBe('hoy')
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: 1.6 })).daysText).toBe('2 días')
    expect(buildHomeWidgetSnapshot(input({ daysUntilNextPayday: -3 })).daysText).toBe('hoy')
  })

  test('formats the next payday with a known date', () => {
    expect(buildHomeWidgetSnapshot(input({ nextPaydayISO: '2026-01-15' })).paydayText).toBe(
      'Próximo pago: 15 Ene',
    )
    expect(buildHomeWidgetSnapshot(input({ nextPaydayISO: '2027-12-02' })).paydayText).toBe(
      'Próximo pago: 02 Dic',
    )
  })

  test('uses the injected clock for updatedAtText', () => {
    expect(
      buildHomeWidgetSnapshot(input({ now: new Date(2026, 0, 15, 18, 7) })).updatedAtText,
    ).toBe('Actualizado 18:07')
    expect(buildHomeWidgetSnapshot(input({ now: new Date(2026, 5, 1, 0, 5) })).updatedAtText).toBe(
      'Actualizado 00:05',
    )
  })

  test('stamps the V1 schema version', () => {
    expect(HOME_WIDGET_SCHEMA_VERSION).toBe(1)
    expect(buildHomeWidgetSnapshot(input()).schemaVersion).toBe(HOME_WIDGET_SCHEMA_VERSION)
    expect(JSON.parse(JSON.stringify(buildHomeWidgetSnapshot(input()))).schemaVersion).toBe(1)
  })
})
