import { describe, expect, test } from 'bun:test'
import { calendarEventsForMonth, calendarEventsForYear } from '../calendarEvents'

describe('fechas especiales del calendario', () => {
  test('diciembre mezcla festivos y celebraciones en orden', () => {
    expect(calendarEventsForMonth('2026-12')).toEqual([
      { dateISO: '2026-12-07', name: 'Día de las Velitas', kind: 'celebracion' },
      { dateISO: '2026-12-08', name: 'Inmaculada Concepción', kind: 'festivo' },
      { dateISO: '2026-12-24', name: 'Nochebuena', kind: 'celebracion' },
      { dateISO: '2026-12-25', name: 'Navidad', kind: 'festivo' },
      { dateISO: '2026-12-31', name: 'Fin de año', kind: 'celebracion' },
    ])
  })

  test('los festivos Emiliani se trasladan al lunes siguiente', () => {
    expect(calendarEventsForMonth('2026-01')).toEqual([
      { dateISO: '2026-01-01', name: 'Año Nuevo', kind: 'festivo' },
      { dateISO: '2026-01-12', name: 'Día de los Reyes Magos', kind: 'festivo' },
    ])
    expect(calendarEventsForMonth('2026-08')).toEqual([
      { dateISO: '2026-08-07', name: 'Batalla de Boyacá', kind: 'festivo' },
      { dateISO: '2026-08-17', name: 'Asunción de la Virgen', kind: 'festivo' },
    ])
    expect(calendarEventsForMonth('2026-11')).toEqual([
      { dateISO: '2026-11-02', name: 'Todos los Santos', kind: 'festivo' },
      { dateISO: '2026-11-16', name: 'Independencia de Cartagena', kind: 'festivo' },
    ])
  })

  test('los festivos que ya caen lunes no se mueven', () => {
    // 29 de junio y 12 de octubre de 2026 son lunes.
    expect(calendarEventsForMonth('2026-06')).toContainEqual({
      dateISO: '2026-06-29',
      name: 'San Pedro y San Pablo',
      kind: 'festivo',
    })
    expect(calendarEventsForMonth('2026-10')).toContainEqual({
      dateISO: '2026-10-12',
      name: 'Día de la Raza',
      kind: 'festivo',
    })
  })

  test('calcula Semana Santa y los festivos de Pascua', () => {
    // Pascua 2024: 31 de marzo; 2025: 20 de abril; 2026: 5 de abril; 2027: 28 de marzo.
    const holyWeek = (monthISO: string) =>
      calendarEventsForMonth(monthISO).filter((event) => event.name.endsWith('Santo'))

    expect(holyWeek('2024-03').map((event) => event.dateISO)).toEqual(['2024-03-28', '2024-03-29'])
    expect(holyWeek('2025-04').map((event) => event.dateISO)).toEqual(['2025-04-17', '2025-04-18'])
    expect(holyWeek('2026-04').map((event) => event.dateISO)).toEqual(['2026-04-02', '2026-04-03'])
    expect(holyWeek('2027-03').map((event) => event.dateISO)).toEqual(['2027-03-25', '2027-03-26'])
    expect(calendarEventsForMonth('2026-05')).toContainEqual({
      dateISO: '2026-05-18',
      name: 'Ascensión del Señor',
      kind: 'festivo',
    })
    expect(calendarEventsForMonth('2026-06')).toContainEqual({
      dateISO: '2026-06-08',
      name: 'Corpus Christi',
      kind: 'festivo',
    })
    expect(calendarEventsForMonth('2026-06')).toContainEqual({
      dateISO: '2026-06-15',
      name: 'Sagrado Corazón',
      kind: 'festivo',
    })
  })

  test('calcula las celebraciones móviles', () => {
    expect(calendarEventsForMonth('2026-04')).toContainEqual({
      dateISO: '2026-04-25',
      name: 'Día del Niño',
      kind: 'celebracion',
    })
    expect(calendarEventsForMonth('2026-05')).toContainEqual({
      dateISO: '2026-05-10',
      name: 'Día de la Madre',
      kind: 'celebracion',
    })
    expect(calendarEventsForMonth('2026-06')).toContainEqual({
      dateISO: '2026-06-21',
      name: 'Día del Padre',
      kind: 'celebracion',
    })
    expect(calendarEventsForMonth('2026-09')).toContainEqual({
      dateISO: '2026-09-19',
      name: 'Amor y Amistad',
      kind: 'celebracion',
    })
  })

  test('2026 tiene 27 fechas en 27 días', () => {
    const months = Array.from(
      { length: 12 },
      (_, index) => `2026-${String(index + 1).padStart(2, '0')}`,
    )
    const events = months.flatMap((month) => calendarEventsForMonth(month))
    expect(events).toHaveLength(27)
    expect(new Set(events.map((event) => event.dateISO)).size).toBe(27)
  })

  test('dos festivos pueden compartir el mismo día', () => {
    // 2025: Pascua el 20 de abril; Sagrado Corazón (+71) y San Pedro
    // (29 de junio, domingo → lunes 30) caen el mismo 30 de junio.
    const events = calendarEventsForMonth('2025-06').filter(
      (event) => event.dateISO === '2025-06-30',
    )
    expect(events.map((event) => event.name)).toEqual(['Sagrado Corazón', 'San Pedro y San Pablo'])
  })

  test('un festivo Emiliani puede cruzar al mes siguiente', () => {
    // 29 de junio de 2021 fue martes: San Pedro se traslada al 5 de julio.
    expect(
      calendarEventsForMonth('2021-06').some((event) => event.name === 'San Pedro y San Pablo'),
    ).toBe(false)
    expect(calendarEventsForMonth('2021-07')).toContainEqual({
      dateISO: '2021-07-05',
      name: 'San Pedro y San Pablo',
      kind: 'festivo',
    })
  })

  test('un mes sin fechas devuelve una lista vacía', () => {
    expect(calendarEventsForMonth('2026-02')).toEqual([])
  })

  test('los festivos fijos no se trasladan aunque caigan en fin de semana', () => {
    // Navidad 2027 cae sábado y Año Nuevo 2028 también.
    expect(calendarEventsForMonth('2027-12')).toContainEqual({
      dateISO: '2027-12-25',
      name: 'Navidad',
      kind: 'festivo',
    })
    expect(calendarEventsForMonth('2028-01')).toContainEqual({
      dateISO: '2028-01-01',
      name: 'Año Nuevo',
      kind: 'festivo',
    })
  })

  test('funciona en los extremos del rango ISO', () => {
    expect(calendarEventsForMonth('0001-01')).toContainEqual({
      dateISO: '0001-01-01',
      name: 'Año Nuevo',
      kind: 'festivo',
    })
    expect(calendarEventsForMonth('9999-12').map((event) => event.dateISO)).toEqual([
      '9999-12-07',
      '9999-12-08',
      '9999-12-24',
      '9999-12-25',
      '9999-12-31',
    ])
  })

  test('rechaza meses fuera del formato o del rango', () => {
    for (const month of ['2026-13', '2026-00', '2026-1', '2026/01', '0000-01', '10000-01']) {
      expect(() => calendarEventsForMonth(month)).toThrow(RangeError)
    }
  })

  test('rechaza años fuera del rango admitido', () => {
    for (const year of [0, 10000, 1.5, Number.NaN]) {
      expect(() => calendarEventsForYear(year)).toThrow(RangeError)
    }
  })
})
