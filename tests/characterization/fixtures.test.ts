import { describe, expect, test } from 'bun:test'
import {
  buildExceptionsState,
  buildLedgerState,
  buildStress,
  exceptionsState,
  STRESS_JSON_BYTES,
  sampleState,
  stressState,
  TODAY_ISO,
  textFixtures,
} from '../../benchmarks/fixtures'

const bytes = (value: string) => new TextEncoder().encode(value).length

describe('fixtures congelados', () => {
  test('todayISO y muestra coinciden con PERFORMANCE_PLAN §1.1', () => {
    expect(TODAY_ISO).toBe('2026-12-05')
    expect(sampleState.rules.length).toBe(7)
    expect(sampleState.debts.length).toBe(1)
    expect(sampleState.receivables.length).toBe(1)
    expect((sampleState.ledger ?? []).length).toBe(2)
  })

  test('el estrés mantiene los volúmenes y el tamaño exacto', () => {
    const built = buildStress()
    expect(stressState.rules.length).toBe(67)
    expect(stressState.debts.length).toBe(21)
    expect(stressState.receivables.length).toBe(41)
    expect((stressState.ledger ?? []).length).toBe(802)
    expect(Object.keys(stressState.paidOccurrenceKeys).length).toBe(300)
    expect(Object.keys(stressState.paidOccurrenceSnapshots ?? {}).length).toBe(300)
    expect(built.rawJsonBytes).toBeLessThan(STRESS_JSON_BYTES)
    expect(bytes(JSON.stringify(stressState))).toBe(STRESS_JSON_BYTES)
  })

  test('la variante de excepciones es la del hallazgo A-3', () => {
    const built = buildExceptionsState()
    expect(exceptionsState.rules.length).toBe(80)
    expect(Object.keys(exceptionsState.exceptions).length).toBe(400)
    expect(built.exceptions).toEqual(exceptionsState.exceptions)
  })

  test('los textos y el ledger grande son deterministas', () => {
    expect(textFixtures.receipt60Lines.split('\n').length).toBe(60)
    expect(textFixtures.ocr300Lines.split('\n').length).toBe(300)
    expect(bytes(textFixtures.chatText1860)).toBe(1_905)
    expect(bytes(textFixtures.chatText10k)).toBe(10_240)
    expect((buildLedgerState(802).ledger ?? []).length).toBe(802)
    expect((buildLedgerState(2_000).ledger ?? []).length).toBe(2_000)
  })
})
