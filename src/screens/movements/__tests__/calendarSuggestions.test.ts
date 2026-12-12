import { describe, expect, test } from 'bun:test'
import { calendarSuggestions } from '../calendarSuggestions'

describe('sugerencias del calendario', () => {
  test('mezcla los días de pago con los eventos del mes en orden', () => {
    expect(calendarSuggestions('2026-12').map((item) => item.label)).toEqual([
      'Día 1',
      '7 · Día de las Velitas',
      '8 · Inmaculada Concepción',
      'Día 15',
      '24 · Nochebuena',
      '25 · Navidad',
      '31 · Fin de año',
    ])
  })

  test('fusiona la etiqueta cuando el evento cae el día 1 o el 15', () => {
    expect(calendarSuggestions('2026-01').map((item) => item.label)).toEqual([
      'Día 1 · Año Nuevo',
      '12 · Día de los Reyes Magos',
      'Día 15',
    ])
    expect(calendarSuggestions('2026-06')).toContainEqual({
      key: '2026-06-15',
      dateISO: '2026-06-15',
      label: 'Día 15 · Sagrado Corazón',
    })
  })

  test('deja solo los días de pago si el mes no tiene eventos', () => {
    expect(calendarSuggestions('2026-02')).toEqual([
      { key: '2026-02-01', dateISO: '2026-02-01', label: 'Día 1' },
      { key: '2026-02-15', dateISO: '2026-02-15', label: 'Día 15' },
    ])
  })
})
