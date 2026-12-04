import { describe, expect, test } from 'bun:test'
import { parseQueryPeriod } from '../period'
import type { QueryDirection, QueryPeriodId } from '../types'

const TODAY = '2026-12-04'

interface ExpectedPeriod {
  id: QueryPeriodId
  startISO: string
  endISO: string
  label: string
  direction: QueryDirection
}

function expectPeriod(
  text: string,
  expected: ExpectedPeriod,
  todayISO = TODAY,
  defaultDirection: QueryDirection = 'current',
): void {
  expect(parseQueryPeriod(text, todayISO, defaultDirection)).toEqual(expected)
}

describe('relative periods', () => {
  test('today', () => {
    expectPeriod('hoy', {
      id: 'today',
      startISO: '2026-12-04',
      endISO: '2026-12-04',
      label: 'Hoy',
      direction: 'current',
    })
  })

  test('yesterday', () => {
    expectPeriod('ayer', {
      id: 'yesterday',
      startISO: '2026-12-03',
      endISO: '2026-12-03',
      label: 'Ayer',
      direction: 'past',
    })
  })

  test('this week runs from Monday through today', () => {
    expectPeriod('esta semana', {
      id: 'this_week',
      startISO: '2026-11-30',
      endISO: '2026-12-04',
      label: 'Esta semana',
      direction: 'current',
    })
  })

  test('last week is the previous Monday through Sunday', () => {
    expectPeriod('semana pasada', {
      id: 'last_week',
      startISO: '2026-11-23',
      endISO: '2026-11-29',
      label: 'Semana pasada',
      direction: 'past',
    })
  })

  test('this week crosses the year boundary', () => {
    expectPeriod(
      'esta semana',
      {
        id: 'this_week',
        startISO: '2025-12-29',
        endISO: '2026-01-01',
        label: 'Esta semana',
        direction: 'current',
      },
      '2026-01-01',
    )
  })

  test('last week crosses the year boundary', () => {
    expectPeriod(
      'semana pasada',
      {
        id: 'last_week',
        startISO: '2025-12-22',
        endISO: '2025-12-28',
        label: 'Semana pasada',
        direction: 'past',
      },
      '2026-01-01',
    )
  })

  test('Sunday still closes the current Monday-based week', () => {
    expectPeriod(
      'esta semana',
      {
        id: 'this_week',
        startISO: '2026-11-30',
        endISO: '2026-12-06',
        label: 'Esta semana',
        direction: 'current',
      },
      '2026-12-06',
    )
  })

  test('this month is first day through today', () => {
    expectPeriod('este mes', {
      id: 'this_month',
      startISO: '2026-12-01',
      endISO: '2026-12-04',
      label: 'Este mes',
      direction: 'current',
    })
  })

  test('last month is the full previous month', () => {
    expectPeriod('mes pasado', {
      id: 'last_month',
      startISO: '2026-11-01',
      endISO: '2026-11-30',
      label: 'Mes pasado',
      direction: 'past',
    })
  })

  test('last month resolves across the year boundary', () => {
    expectPeriod(
      'mes pasado',
      {
        id: 'last_month',
        startISO: '2025-12-01',
        endISO: '2025-12-31',
        label: 'Mes pasado',
        direction: 'past',
      },
      '2026-01-15',
    )
  })

  test('last month handles leap February', () => {
    expectPeriod(
      'mes pasado',
      {
        id: 'last_month',
        startISO: '2024-02-01',
        endISO: '2024-02-29',
        label: 'Mes pasado',
        direction: 'past',
      },
      '2024-03-10',
    )
  })

  test('this month in leap February', () => {
    expectPeriod(
      'este mes',
      {
        id: 'this_month',
        startISO: '2024-02-01',
        endISO: '2024-02-15',
        label: 'Este mes',
        direction: 'current',
      },
      '2024-02-15',
    )
  })

  test('this year is January first through today', () => {
    expectPeriod('este año', {
      id: 'this_year',
      startISO: '2026-01-01',
      endISO: '2026-12-04',
      label: 'Este año',
      direction: 'current',
    })
  })

  test('last year is the full previous year', () => {
    expectPeriod('año pasado', {
      id: 'last_year',
      startISO: '2025-01-01',
      endISO: '2025-12-31',
      label: 'Año pasado',
      direction: 'past',
    })
  })
})

describe('rolling day windows', () => {
  test('last 7 days starts six days ago', () => {
    expectPeriod('últimos 7 días', {
      id: 'custom',
      startISO: '2026-11-28',
      endISO: '2026-12-04',
      label: 'Últimos 7 días',
      direction: 'past',
    })
  })

  test('last 30 days starts twenty-nine days ago', () => {
    expectPeriod('últimos 30 días', {
      id: 'custom',
      startISO: '2026-11-05',
      endISO: '2026-12-04',
      label: 'Últimos 30 días',
      direction: 'past',
    })
  })

  test('next 7 days includes today and six more days', () => {
    expectPeriod('próximos 7 días', {
      id: 'next_7_days',
      startISO: '2026-12-04',
      endISO: '2026-12-10',
      label: 'Próximos 7 días',
      direction: 'future',
    })
  })

  test('next 30 days includes today and twenty-nine more days', () => {
    expectPeriod('próximos 30 días', {
      id: 'next_30_days',
      startISO: '2026-12-04',
      endISO: '2027-01-02',
      label: 'Próximos 30 días',
      direction: 'future',
    })
  })

  test('uppercase and accents are normalized', () => {
    expectPeriod('ÚLTIMOS 7 DÍAS', {
      id: 'custom',
      startISO: '2026-11-28',
      endISO: '2026-12-04',
      label: 'Últimos 7 días',
      direction: 'past',
    })
  })
})

describe('named months', () => {
  test('a past month this year uses the full month', () => {
    expectPeriod('en noviembre', {
      id: 'custom',
      startISO: '2026-11-01',
      endISO: '2026-11-30',
      label: 'Noviembre',
      direction: 'past',
    })
  })

  test('a bare month name is enough', () => {
    expectPeriod('noviembre', {
      id: 'custom',
      startISO: '2026-11-01',
      endISO: '2026-11-30',
      label: 'Noviembre',
      direction: 'past',
    })
  })

  test('the current month ends today', () => {
    expectPeriod('diciembre', {
      id: 'custom',
      startISO: '2026-12-01',
      endISO: '2026-12-04',
      label: 'Diciembre',
      direction: 'current',
    })
  })

  test('“pasado” on the current month still ends today', () => {
    expectPeriod('diciembre pasado', {
      id: 'custom',
      startISO: '2026-12-01',
      endISO: '2026-12-04',
      label: 'Diciembre',
      direction: 'current',
    })
  })

  test('a future month uses its nearest past occurrence', () => {
    expectPeriod(
      'diciembre',
      {
        id: 'custom',
        startISO: '2025-12-01',
        endISO: '2025-12-31',
        label: 'Diciembre 2025',
        direction: 'past',
      },
      '2026-06-15',
    )
  })

  test('an earlier month stays in the current year', () => {
    expectPeriod('enero', {
      id: 'custom',
      startISO: '2026-01-01',
      endISO: '2026-01-31',
      label: 'Enero',
      direction: 'past',
    })
  })

  test('an explicit past year is respected', () => {
    expectPeriod('en noviembre de 2025', {
      id: 'custom',
      startISO: '2025-11-01',
      endISO: '2025-11-30',
      label: 'Noviembre 2025',
      direction: 'past',
    })
  })

  test('an explicit future year is respected', () => {
    expectPeriod('diciembre de 2027', {
      id: 'custom',
      startISO: '2027-12-01',
      endISO: '2027-12-31',
      label: 'Diciembre 2027',
      direction: 'future',
    })
  })

  test('the current month with an explicit year ends today', () => {
    expectPeriod('diciembre de 2026', {
      id: 'custom',
      startISO: '2026-12-01',
      endISO: '2026-12-04',
      label: 'Diciembre',
      direction: 'current',
    })
  })

  test('uppercase and accents in a month name', () => {
    expectPeriod('EN NOVIEMBRE', {
      id: 'custom',
      startISO: '2026-11-01',
      endISO: '2026-11-30',
      label: 'Noviembre',
      direction: 'past',
    })
  })
})

describe('explicit ranges', () => {
  test('“del … al …” uses the trailing month for both ends', () => {
    expectPeriod('del 1 al 15 de diciembre', {
      id: 'custom',
      startISO: '2026-12-01',
      endISO: '2026-12-15',
      label: '1–15 dic',
      direction: 'current',
    })
  })

  test('“entre … y …” is accepted', () => {
    expectPeriod('entre el 1 y el 15 de diciembre', {
      id: 'custom',
      startISO: '2026-12-01',
      endISO: '2026-12-15',
      label: '1–15 dic',
      direction: 'current',
    })
  })

  test('a range without a leading preposition is accepted', () => {
    expectPeriod('1 al 15 de diciembre', {
      id: 'custom',
      startISO: '2026-12-01',
      endISO: '2026-12-15',
      label: '1–15 dic',
      direction: 'current',
    })
  })

  test('a range crossing the year rolls the end forward', () => {
    expectPeriod('del 20 de diciembre al 5 de enero', {
      id: 'custom',
      startISO: '2026-12-20',
      endISO: '2027-01-05',
      label: '20 dic 2026 – 5 ene 2027',
      direction: 'current',
    })
  })

  test('a range with explicit years is respected', () => {
    expectPeriod('del 1 de diciembre de 2025 al 15 de enero de 2026', {
      id: 'custom',
      startISO: '2025-12-01',
      endISO: '2026-01-15',
      label: '1 dic 2025 – 15 ene 2026',
      direction: 'current',
    })
  })

  test('a single trailing year applies to the whole range', () => {
    expectPeriod(
      'del 1 al 15 de diciembre de 2025',
      {
        id: 'custom',
        startISO: '2025-12-01',
        endISO: '2025-12-15',
        label: '1–15 dic 2025',
        direction: 'past',
      },
      TODAY,
      'past',
    )
  })

  test('abbreviated months are accepted', () => {
    expectPeriod('20 dic al 5 ene', {
      id: 'custom',
      startISO: '2026-12-20',
      endISO: '2027-01-05',
      label: '20 dic 2026 – 5 ene 2027',
      direction: 'current',
    })
  })

  test('February 29 is valid in a leap year', () => {
    expectPeriod('del 1 al 29 de febrero de 2024', {
      id: 'custom',
      startISO: '2024-02-01',
      endISO: '2024-02-29',
      label: '1–29 feb 2024',
      direction: 'current',
    })
  })

  test('February 29 is invalid outside a leap year', () => {
    expect(parseQueryPeriod('del 1 al 29 de febrero de 2025', TODAY)).toBeNull()
  })

  test('an impossible day returns null', () => {
    expect(parseQueryPeriod('del 1 al 32 de diciembre', TODAY)).toBeNull()
  })

  test('an impossible date returns null instead of throwing', () => {
    expect(parseQueryPeriod('del 31 de febrero al 2 de marzo', TODAY)).toBeNull()
  })

  test('uppercase and accents in an explicit range', () => {
    expectPeriod('DEL 1 AL 15 DE DICIEMBRE', {
      id: 'custom',
      startISO: '2026-12-01',
      endISO: '2026-12-15',
      label: '1–15 dic',
      direction: 'current',
    })
  })

  test('explicit ranges honour the caller default direction', () => {
    expectPeriod(
      'del 1 al 15 de diciembre',
      {
        id: 'custom',
        startISO: '2026-12-01',
        endISO: '2026-12-15',
        label: '1–15 dic',
        direction: 'past',
      },
      TODAY,
      'past',
    )
  })
})

describe('all-time periods', () => {
  for (const phrase of ['todo', 'historial', 'desde siempre']) {
    test(`“${phrase}” means the whole history`, () => {
      expectPeriod(phrase, {
        id: 'all_time',
        startISO: '0001-01-01',
        endISO: '2026-12-04',
        label: 'Todo el historial',
        direction: 'past',
      })
    })
  }
})

describe('no period and invalid input', () => {
  test('a query without a period returns null', () => {
    expect(parseQueryPeriod('cuánto gasté', TODAY)).toBeNull()
  })

  test('empty and unrelated text returns null', () => {
    expect(parseQueryPeriod('', TODAY)).toBeNull()
    expect(parseQueryPeriod('   ', TODAY)).toBeNull()
    expect(parseQueryPeriod('no sé qué decir', TODAY)).toBeNull()
  })

  test('a range without a month returns null', () => {
    expect(parseQueryPeriod('1 al 15', TODAY)).toBeNull()
  })

  test('an invalid todayISO returns null instead of throwing', () => {
    expect(parseQueryPeriod('hoy', '2026-02-30')).toBeNull()
    expect(parseQueryPeriod('hoy', 'not-a-date')).toBeNull()
  })

  test('garbage does not throw', () => {
    expect(() => parseQueryPeriod('del xx al yy', TODAY)).not.toThrow()
    expect(parseQueryPeriod('del xx al yy', TODAY)).toBeNull()
  })
})
