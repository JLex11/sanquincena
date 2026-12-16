import { describe, expect, test } from 'bun:test'
import { parseChatMessage } from '../../parse'
import type { ParsedEntities } from '../../types'
import { parseQuerySpec } from '../parseQuery'
import type { QueryScope, QuerySpec } from '../types'

const TODAY = '2026-12-04'

const EMPTY_ENTITIES: ParsedEntities = {
  amounts: [],
  dates: [],
  frequencies: [],
  pockets: [],
  categories: [],
  contentTokens: [],
}

function entitiesFor(text: string): ParsedEntities {
  return parseChatMessage(text, { todayISO: TODAY }).entities
}

function query(text: string, defaultScope?: QueryScope): QuerySpec | null {
  return parseQuerySpec(text, entitiesFor(text), TODAY, defaultScope)
}

function spec(text: string, defaultScope?: QueryScope): QuerySpec {
  const parsed = query(text, defaultScope)
  expect(parsed).not.toBeNull()
  return parsed as QuerySpec
}

function registrationModes(text: string): Array<string | undefined> {
  return parseChatMessage(text, { todayISO: TODAY }).candidates.map(
    (candidate) => candidate.registrationMode,
  )
}

function intentOf(text: string): string {
  return parseChatMessage(text, { todayISO: TODAY }).intent
}

describe('parseQuerySpec: kind selection', () => {
  test('reads a spending question as movements', () => {
    expect(spec('cuánto gasté este mes').kind).toBe('movements')
  })

  test('reads an income question as movements', () => {
    expect(spec('cuánto ingresé la semana pasada').kind).toBe('movements')
  })

  test('reads a balance question as balance', () => {
    expect(spec('cuánto tengo').kind).toBe('balance')
  })

  test('reads a debt question as debts', () => {
    expect(spec('cuánto debo').kind).toBe('debts')
  })

  test('reads a receivable question as receivables', () => {
    expect(spec('quién me debe').kind).toBe('receivables')
  })

  test('reads an upcoming-payments question as upcoming', () => {
    expect(spec('qué pagos vienen').kind).toBe('upcoming')
  })

  test('reads a cash-flow question as projection', () => {
    expect(spec('cómo voy a fin de mes').kind).toBe('projection')
  })

  test('reads "cómo termino el mes" as projection', () => {
    expect(spec('cómo termino el mes').kind).toBe('projection')
  })

  test('reads "en qué gasté" as breakdown with category grouping', () => {
    const result = spec('en qué gasté este mes')
    expect(result.kind).toBe('breakdown')
    expect(result.grouping).toBe('category')
  })

  test('reads "desglose" as breakdown', () => {
    expect(spec('desglose de gastos del mes').kind).toBe('breakdown')
  })

  test('reads "por categoría" as breakdown', () => {
    expect(spec('gastos por categoría este mes').kind).toBe('breakdown')
  })

  test('reads "cuánto tengo que pagar" as upcoming payments, not balance', () => {
    const result = spec('cuánto tengo que pagar este mes')
    expect(result.kind).toBe('upcoming')
    expect(result.scope).toBe('registered')
  })

  test('reads "cuánto tengo por pagar" as upcoming payments, not balance', () => {
    const result = spec('cuánto tengo por pagar este mes')
    expect(result.kind).toBe('upcoming')
    expect(result.scope).toBe('all')
  })
})

describe('parseQuerySpec: movement kind', () => {
  test('infers expense from gasté', () => {
    expect(spec('cuánto gasté este mes').movementKind).toBe('expense')
  })

  test('infers income from ingresé', () => {
    expect(spec('cuánto ingresé la semana pasada').movementKind).toBe('income')
  })

  test('infers income from recibí', () => {
    expect(spec('cuánto recibí').movementKind).toBe('income')
  })

  test('infers income from me pagaron', () => {
    expect(spec('cuánto me pagaron').movementKind).toBe('income')
  })

  test('infers income from cobré', () => {
    expect(spec('cuánto cobré').movementKind).toBe('income')
  })

  test('infers expense from salió', () => {
    expect(spec('cuánto salió').movementKind).toBe('expense')
  })

  test('treats recibo as income in a salary context', () => {
    expect(spec('cuánto recibo de salario').movementKind).toBe('income')
  })

  test('treats recibo de luz as an expense', () => {
    expect(spec('cuánto recibo de luz').movementKind).toBe('expense')
  })
})

describe('parseQuerySpec: category and pocket', () => {
  test('recognizes the food catalog label and uncategorized expenses', () => {
    expect(spec('cuánto gasté en alimentación este mes').category).toBe('Alimentación')
    expect(spec('gastos sin categoría este mes').category).toBe('Sin categoría')
  })
  test('takes the category from the parsed entities', () => {
    expect(spec('cuánto gasté en comida este mes').category).toBe('Comida')
  })

  test('takes the pocket from the parsed entities', () => {
    expect(spec('cuánto gasté en la remunerada este mes').pocketId).toBe('remunerated')
  })
})

describe('parseQuerySpec: scope', () => {
  test('past tense reads paid facts', () => {
    expect(spec('cuánto gasté').scope).toBe('paid')
  })

  test('future tense reads registered plans', () => {
    expect(spec('cuánto voy a gastar este mes').scope).toBe('registered')
  })

  test('a payment commitment reads registered plans', () => {
    expect(spec('cuánto tengo que pagar este mes').scope).toBe('registered')
  })

  test('upcoming payments default to registered', () => {
    expect(spec('qué pagos vienen').scope).toBe('registered')
  })

  test('pending words widen the scope to all', () => {
    expect(spec('cuánto gasté e incluye pendientes').scope).toBe('all')
  })

  test('registrado widens the scope to all', () => {
    expect(spec('cuánto gasté registrado').scope).toBe('all')
  })

  test('pagado narrows the scope to paid', () => {
    expect(spec('cuánto gasté solo lo pagado').scope).toBe('paid')
  })

  test('falls back to the provided default scope', () => {
    expect(spec('gastos', 'registered').scope).toBe('registered')
  })
})

describe('parseQuerySpec: periods and horizons', () => {
  test('movements default to the current month', () => {
    const result = spec('cuánto gasté')
    expect(result.period?.id).toBe('this_month')
    expect(result.period?.direction).toBe('current')
    expect(result.period?.startISO.startsWith('2026-12')).toBe(true)
  })

  test('upcoming defaults to the next 30 days', () => {
    const result = spec('qué pagos vienen')
    expect(result.period?.id).toBe('next_30_days')
    expect(result.period?.direction).toBe('future')
    expect(result.horizonDays).toBe(30)
  })

  test('next N days sets the horizon', () => {
    const result = spec('qué pagos vienen en los próximos 7 días')
    expect(result.horizonDays).toBe(7)
    expect(result.period?.id).toBe('next_7_days')
    expect(result.period?.direction).toBe('future')
  })

  test('projection still exposes a period', () => {
    expect(spec('cómo voy a fin de mes').period).toBeDefined()
  })

  test('projection looks forward to the end of the month', () => {
    const period = spec('cómo termino el mes').period
    expect(period).toBeDefined()
    expect(period!.id).toBe('this_month')
    expect(period!.endISO > TODAY).toBe(true)
  })

  test('projection extends an "este mes" period to the month end', () => {
    const period = spec('cómo termino este mes').period
    expect(period).toBeDefined()
    expect(period!.id).toBe('this_month')
    expect(period!.endISO > TODAY).toBe(true)
  })

  test('a monthly briefing counts spending only through today', () => {
    expect(spec('cómo voy este mes')).toMatchObject({
      kind: 'briefing',
      period: { id: 'this_month', endISO: TODAY },
    })
  })

  test('debts have no period', () => {
    expect(spec('cuánto debo este mes').period).toBeUndefined()
  })

  test('receivables have no period', () => {
    expect(spec('quién me debe este mes').period).toBeUndefined()
  })

  test('balance has no period', () => {
    expect(spec('cuánto tengo este mes').period).toBeUndefined()
  })
})

describe('parseQuerySpec: guards', () => {
  test('debo pagar el arriendo is not a query', () => {
    expect(query('debo pagar el arriendo')).toBeNull()
  })

  test('tengo que pagar el arriendo is not a query', () => {
    expect(query('tengo que pagar el arriendo')).toBeNull()
  })

  test('debo pagar with an amount is a registration', () => {
    expect(query('debo pagar 50 mil')).toBeNull()
  })

  test('a recorded amount is not a query', () => {
    expect(query('gasté 50 mil')).toBeNull()
    expect(query('gasté 50 mil en almuerzo')).toBeNull()
  })

  test('random text has no query signal', () => {
    expect(query('hola')).toBeNull()
    expect(parseQuerySpec('', EMPTY_ENTITIES, TODAY)).toBeNull()
  })

  test('me deben pagar is still receivables', () => {
    expect(spec('me deben pagar').kind).toBe('receivables')
  })

  test('cuánto gasté is still a query', () => {
    expect(spec('cuánto gasté').kind).toBe('movements')
  })
})

describe('parseQuerySpec: intent integration', () => {
  test('does not turn payment commitments into queries', () => {
    expect(intentOf('debo pagar el arriendo').startsWith('query_')).toBe(false)
    expect(intentOf('tengo que pagar el arriendo').startsWith('query_')).toBe(false)
  })

  test('keeps me deben pagar as a receivable query', () => {
    expect(intentOf('me deben pagar')).toBe('query_receivables')
  })

  test('keeps cuánto gasté as a movement query', () => {
    expect(intentOf('cuánto gasté')).toBe('query_movements')
  })

  test('keeps gasté 50 mil as a registration', () => {
    expect(intentOf('gasté 50 mil')).toBe('create_movement')
  })

  test('classifies desglose and por categoría as queries', () => {
    expect(intentOf('desglose de gastos')).toBe('query_movements')
    expect(intentOf('por categoría')).toBe('query_movements')
  })

  test('classifies cuánto tengo que pagar as a query', () => {
    expect(intentOf('cuánto tengo que pagar este mes')).toBe('query_movements')
    expect(intentOf('cuánto tengo por pagar este mes')).toBe('query_movements')
  })

  test('classifies upcoming and projection questions', () => {
    expect(intentOf('qué pagos vienen')).toBe('query_upcoming')
    expect(intentOf('cómo termino el mes')).toBe('query_projection')
    expect(parseChatMessage('voy a llegar a fin de mes?', { todayISO: TODAY }).query?.kind).toBe(
      'projection',
    )
  })

  test('parseChatMessage attaches the query spec', () => {
    const movements = parseChatMessage('cuánto gasté este mes', { todayISO: TODAY })
    expect(movements.query?.kind).toBe('movements')

    const balance = parseChatMessage('cuánto tengo', { todayISO: TODAY })
    expect(balance.query?.kind).toBe('balance')

    const commitment = parseChatMessage('debo pagar el arriendo', { todayISO: TODAY })
    expect(commitment.query).toBeUndefined()
  })

  test('a registration has no query spec', () => {
    const result = parseChatMessage('gasté 50 mil', { todayISO: TODAY })
    expect(result.intent).toBe('create_movement')
    expect(result.query).toBeUndefined()
  })
})

describe('parseQuerySpec: registration mode', () => {
  test('past-tense expenses register and pay', () => {
    expect(registrationModes('gasté 45 mil en almuerzo')).toEqual(['register_and_pay'])
    expect(registrationModes('pagué 45 mil de internet')).toEqual(['register_and_pay'])
    expect(registrationModes('compré 20 mil en ropa')).toEqual(['register_and_pay'])
  })

  test('past-tense income registers and pays', () => {
    expect(registrationModes('recibí 3 millones')).toEqual(['register_and_pay'])
    expect(registrationModes('ingresé 2 millones')).toEqual([
      'register_and_pay',
      'register_and_pay',
    ])
    expect(registrationModes('cobré 500 mil')).toEqual(['register_and_pay'])
  })

  test('future or neutral drafts only register', () => {
    expect(registrationModes('tengo que pagar 50 mil')).toEqual(['register'])
    expect(registrationModes('voy a gastar 50 mil')).toEqual(['register', 'register'])
    expect(registrationModes('pagaré 50 mil mañana')).toEqual(['register'])
    expect(registrationModes('50 mil')).toEqual(['register', 'register'])
  })
})

describe('parseQuerySpec: trend', () => {
  test('reads tendencia as a monthly trend', () => {
    const result = spec('tendencia')
    expect(result.kind).toBe('trend')
    expect(result.grouping).toBe('month')
  })

  test('reads tendencia de gastos as an expense trend', () => {
    const result = spec('tendencia de gastos')
    expect(result.kind).toBe('trend')
    expect(result.grouping).toBe('month')
    expect(result.movementKind).toBe('expense')
  })

  test('reads por mes and mensual as trends', () => {
    expect(spec('gastos por mes').kind).toBe('trend')
    expect(spec('resumen mensual de gastos').kind).toBe('trend')
  })

  test('reads evolución as a trend and keeps income', () => {
    const result = spec('evolución de ingresos')
    expect(result.kind).toBe('trend')
    expect(result.grouping).toBe('month')
    expect(result.movementKind).toBe('income')
  })

  test('reads gráfica de gastos and gráfica de ingresos as trends', () => {
    expect(spec('gráfica de gastos').kind).toBe('trend')
    expect(spec('gráfica de ingresos').kind).toBe('trend')
    expect(spec('gráfica de ingresos').movementKind).toBe('income')
  })

  test('keeps the requested period', () => {
    const result = spec('tendencia de gastos este año')
    expect(result.kind).toBe('trend')
    expect(result.period?.id).toBe('this_year')
  })

  test('does not hijack projection questions or a bare gráfica', () => {
    expect(spec('cómo voy a fin de mes').kind).toBe('projection')
    expect(spec('cómo termino el mes').kind).toBe('projection')
    expect(spec('gráfica').kind).not.toBe('trend')
  })
})

describe('parseQuerySpec: yields', () => {
  test('reads "cuánto rendí este mes" as yields for the current month', () => {
    const result = spec('cuánto rendí este mes')
    expect(result.kind).toBe('yields')
    expect(result.period?.id).toBe('this_month')
    expect(result.period?.direction).toBe('current')
  })

  test('reads "rendimientos del mes pasado" as yields for last month', () => {
    const result = spec('rendimientos del mes pasado')
    expect(result.kind).toBe('yields')
    expect(result.period?.id).toBe('last_month')
  })

  test('reads "cuánto gané de rendimiento" as yields', () => {
    expect(spec('cuánto gané de rendimiento').kind).toBe('yields')
  })

  test('keeps a debt question as debts', () => {
    expect(spec('cuánto debo').kind).toBe('debts')
  })

  test('does not treat ordinary income as yields', () => {
    const result = spec('cuánto gané este mes')
    expect(result.kind).toBe('movements')
    expect(result.movementKind).toBe('income')
  })

  test('lets a trend marker win over the yield noun', () => {
    expect(spec('tendencia de rendimientos').kind).toBe('trend')
  })
})
