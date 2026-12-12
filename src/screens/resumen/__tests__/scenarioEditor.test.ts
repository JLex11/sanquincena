import { describe, expect, test } from 'bun:test'
import { monthlyDuration, scenarioSaveStatus } from '../scenarioEditor'
import { emptyScenario } from '../scenarios'

describe('editor de escenarios', () => {
  test('recupera la duración guardada aunque la fecha de inicio caiga al final del mes', () => {
    const draft = {
      ...emptyScenario(),
      extraMonthlyStartISO: '2026-11-30',
      extraMonthlyEndISO: '2027-02-27',
    }
    expect(monthlyDuration(draft, '2026-10-01')).toBe('3')
    expect(monthlyDuration({ ...draft, extraMonthlyEndISO: '2027-05-29' }, '2026-10-01')).toBe('6')
    expect(monthlyDuration({ ...draft, extraMonthlyEndISO: '2027-11-29' }, '2026-10-01')).toBe('12')
    expect(monthlyDuration(emptyScenario(), '2026-10-01')).toBe('indefinido')
  })
  test('permite reemplazar por nombre cuando no hay espacio para otro escenario', () => {
    const saved = [{ name: 'Escenario' }, { name: 'Universidad' }, { name: 'Viaje' }]
    expect(scenarioSaveStatus(saved, ' Viaje ')).toBe('replace')
    expect(scenarioSaveStatus(saved, '  ')).toBe('replace')
    expect(scenarioSaveStatus(saved, 'Moto')).toBe('full')
    expect(scenarioSaveStatus(saved.slice(0, 2), 'Moto')).toBe('new')
  })
})
