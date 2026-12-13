import { describe, expect, test } from 'bun:test'
import { parseChatMessage } from '../parse'
import { parseQuerySpec } from '../query/parseQuery'

const todayISO = '2026-12-13'
const parse = (text: string) => parseChatMessage(text, { todayISO })

describe('Mi moto and goals use dedicated query specs', () => {
  test.each([
    ['¿Cuánto debo apartar para mi moto en el próximo cobro?', 'contribution', undefined],
    ['¿Cuánto aparto para el SOAT?', 'contribution', 'soat'],
    ['¿Cuándo vence el SOAT?', 'dues', 'soat'],
    ['cuándo vence la revisión técnico-mecánica', 'dues', 'tecnomecanica'],
    ['¿Qué pagos tengo pendientes de mi moto?', 'dues', undefined],
    ['¿Cuánto me falta ahorrar para el impuesto vehicular?', 'remaining', 'impuesto'],
    ['¿Cuánto llevo ahorrado para el cambio de aceite de mi moto?', 'saved', 'cambio de aceite'],
    ['Presupuesto de gasolina de mi moto', 'budget', 'gasolina'],
    ['¿Cuánto gasto al mes en mi moto?', 'average', undefined],
    ['¿Cuánto llevo gastado en mi moto?', 'spent_month', undefined],
    ['¿Cuánto gasté en mi moto en los últimos 12 meses?', 'spent_year', undefined],
    ['¿Por qué debo apartar tanto para la moto?', 'contribution', undefined],
    ['¿Cuánto cuesta mantener mi moto al mes?', 'average', undefined],
  ] satisfies [string, string, string | undefined][])('%s', (question, view, expense) => {
    const result = parse(question)
    expect(result.query).toMatchObject({ kind: 'vehicle', vehicleView: view })
    expect(result.query?.vehicleExpense).toBe(expense)
    expect(result.candidates).toHaveLength(0)
  })
  test('a past month uses the requested dates, not the current month', () => {
    expect(parse('¿Cuánto gasté en gasolina de mi moto el mes pasado?').query).toMatchObject({
      kind: 'vehicle',
      vehicleView: 'spent_period',
      vehicleExpense: 'gasolina',
      period: { startISO: '2026-11-01', endISO: '2026-11-30' },
    })
  })
  test.each([
    ['¿Cómo van mis metas?', 'overview', undefined],
    ['¿Cómo van mis metas de ahorro?', 'overview', undefined],
    ['¿Cómo puedo alcanzar mi meta de Viaje antes?', 'pace', 'Viaje'],
    ['¿Cómo alcanzar mis metas antes?', 'pace', undefined],
    ['¿Cuánto debo aportar a mis metas?', 'contribution', undefined],
    ['Cuánto tengo ahorrado en mi meta de viaje a México', 'saved', 'Viaje a mexico'],
    ['Cuánto me falta para la meta del SOAT', 'remaining', 'Soat'],
    ['¿Cómo va mi meta de vacaciones?', 'overview', 'Vacaciones'],
  ] satisfies [string, string, string | undefined][])('%s', (question, view, title) => {
    const result = parse(question)
    expect(result.query).toMatchObject({ kind: 'goals', goalView: view })
    expect(result.query?.category).toBe(title)
    expect(result.query?.pocketId).toBeUndefined()
    expect(result.candidates).toHaveLength(0)
  })
  test('registrations, debts and what-if retain their routing', () => {
    for (const text of [
      'Pagué 600 mil por el SOAT',
      'Gasté 40 mil en gasolina de mi moto',
      'Mantenimiento de moto 300 mil',
    ]) {
      const result = parse(text)
      expect(result.intent).toBe('create_movement')
      expect(result.query).toBeUndefined()
      expect(parseQuerySpec(text, result.entities, todayISO)).toBeNull()
    }
    expect(parse('¿Cómo va la deuda de mi moto?').query?.kind).toBe('debts')
    expect(parse('¿Qué pasa si gasto 100 mil en mi moto?').query?.kind).toBe('what_if')
  })
})
