import { describe, expect, test } from 'bun:test'
import { formatSpanishDate } from '../../../domain/format'
import { reviewMovementSchedule } from '../reviewMovementSchedule'

describe('revisión de la repetición del movimiento', () => {
  const today = '2026-02-01'
  const monthly = { frequency: 'monthly', startDateISO: '2025-10-01', dayOfMonth: 31 } as const

  test('cuenta solo las próximas fechas, incluye el final y ajusta el día 31 en febrero', () => {
    expect(reviewMovementSchedule({ ...monthly, endDateISO: '2026-03-31' }, today)).toEqual({
      issues: {},
      preview: `Próxima: ${formatSpanishDate('2026-02-28', 'short')} · 2 veces hasta el fin`,
    })
  })
  test('el periodo puede terminar antes de la siguiente ocurrencia', () => {
    expect(reviewMovementSchedule({ ...monthly, endDateISO: '2026-02-10' }, today)).toEqual({
      issues: {},
      preview: 'Sin próximas fechas en este periodo.',
    })
  })
  test('no intenta calcular el calendario mientras hay un día incompleto o una fecha imposible', () => {
    const result = reviewMovementSchedule(
      { ...monthly, dayOfMonth: 0, startDateISO: '2026-02-30' },
      today,
    )
    expect(result.preview).toBeNull()
    expect(result.issues.start).toBeDefined()
    expect(result.issues.day).toBeDefined()
  })
  test('marca días quincenales repetidos y fecha final anterior al inicio por separado', () => {
    const result = reviewMovementSchedule(
      {
        frequency: 'semimonthly',
        startDateISO: today,
        semimonthlyDays: [15, 15],
        endDateISO: '2026-01-01',
      },
      today,
    )
    expect(result.preview).toBeNull()
    expect(result.issues.semimonthlyDays).toBeDefined()
    expect(result.issues.end).toBeDefined()
  })
  test('en una compra única no se aplican errores de repetición de un borrador anterior', () => {
    expect(
      reviewMovementSchedule(
        { ...monthly, frequency: 'once', dayOfMonth: 0, endDateISO: '2020-01-01' },
        today,
      ),
    ).toEqual({ issues: {}, preview: null })
  })
})
