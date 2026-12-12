import { describe, expect, test } from 'bun:test'
import { calendarSuggestions } from '../calendarSuggestions'

describe('sugerencias del calendario', () => {
  test('fija los días 1 y 15 al inicio y luego ordena los eventos del mes', () => {
    expect(calendarSuggestions('2026-12')).toEqual([
      {
        key: '2026-12-01',
        dateISO: '2026-12-01',
        label: 'Día 1',
        accessibilityLabel: 'Día 1',
      },
      {
        key: '2026-12-15',
        dateISO: '2026-12-15',
        label: 'Día 15',
        accessibilityLabel: 'Día 15',
      },
      {
        key: '2026-12-07',
        dateISO: '2026-12-07',
        label: '7 · Día de las Velitas',
        accessibilityLabel: 'Día de las Velitas',
      },
      {
        key: '2026-12-08',
        dateISO: '2026-12-08',
        label: '8 · Inmaculada Concepción',
        accessibilityLabel: 'Inmaculada Concepción',
      },
      {
        key: '2026-12-24',
        dateISO: '2026-12-24',
        label: '24 · Nochebuena',
        accessibilityLabel: 'Nochebuena',
      },
      {
        key: '2026-12-25',
        dateISO: '2026-12-25',
        label: '25 · Navidad',
        accessibilityLabel: 'Navidad',
      },
      {
        key: '2026-12-31',
        dateISO: '2026-12-31',
        label: '31 · Fin de año',
        accessibilityLabel: 'Fin de año',
      },
    ])
  })

  test('fusiona la etiqueta cuando el evento cae el día 1 o el 15', () => {
    const january = calendarSuggestions('2026-01')
    expect(january.map((item) => item.label)).toEqual([
      'Día 1 · Año Nuevo',
      'Día 15',
      '12 · Día de los Reyes Magos',
    ])
    expect(january[0]?.accessibilityLabel).toBe('Día 1, Año Nuevo')
    expect(calendarSuggestions('2026-06')).toContainEqual({
      key: '2026-06-15',
      dateISO: '2026-06-15',
      label: 'Día 15 · Sagrado Corazón',
      accessibilityLabel: 'Día 15, Sagrado Corazón',
    })
  })

  test('dos eventos el mismo día no se pisan', () => {
    // 2025: Sagrado Corazón y San Pedro y San Pablo caen el 30 de junio.
    const june = calendarSuggestions('2025-06')
    expect(june.map((item) => item.label)).toEqual([
      'Día 1',
      'Día 15 · Día del Padre',
      '2 · Ascensión del Señor',
      '23 · Corpus Christi',
      '30 · Sagrado Corazón y San Pedro y San Pablo',
    ])
    expect(june.at(-1)).toEqual({
      key: '2025-06-30',
      dateISO: '2025-06-30',
      label: '30 · Sagrado Corazón y San Pedro y San Pablo',
      accessibilityLabel: 'Sagrado Corazón y San Pedro y San Pablo',
    })
  })

  test('el chip de pago resume varios eventos para no empujar Día 15', () => {
    const july = calendarSuggestions('2030-07')
    expect(july[0]).toEqual({
      key: '2030-07-01',
      dateISO: '2030-07-01',
      label: 'Día 1 · Sagrado Corazón (+1)',
      accessibilityLabel: 'Día 1, Sagrado Corazón y San Pedro y San Pablo',
    })
  })

  test('deja solo los días de pago si el mes no tiene eventos', () => {
    expect(calendarSuggestions('2026-02')).toEqual([
      {
        key: '2026-02-01',
        dateISO: '2026-02-01',
        label: 'Día 1',
        accessibilityLabel: 'Día 1',
      },
      {
        key: '2026-02-15',
        dateISO: '2026-02-15',
        label: 'Día 15',
        accessibilityLabel: 'Día 15',
      },
    ])
  })
})
