import { describe, expect, test } from 'bun:test'
import { buildCloudSystemPrompt, buildCloudUserPrompt } from '../prompt'

describe('cloudAssistant prompt builders', () => {
  test('system prompt documents Colombian dates, search, clarify, and no-invent rule', () => {
    const system = buildCloudSystemPrompt()
    expect(system).toContain('antier')
    expect(system).toContain('search')
    expect(system).toContain('clarify')
    expect(system).toContain('NUNCA inventes amount')
  })

  test('user prompt includes only metadata names and last 3 turns, never balances', () => {
    const prompt = buildCloudUserPrompt({
      text: '¿y antier?',
      todayISO: '2026-12-27',
      pockets: [
        { name: 'Bancolombia', isOperating: true },
        { name: 'Nu Ahorros', isOperating: false },
      ],
      debtNames: ['Tarjeta Nu', 'Crédito Moto'],
      goalNames: ['Viaje'],
      receivableDebtors: ['Juan Pablo', 'Pedro'],
      recentTurns: [
        { userText: 'turno 1' },
        { userText: 'turno 2' },
        { userText: 'cuánto gasté en Rappi ayer', summary: 'queryKind=movements, search=Rappi' },
        { userText: 'turno 4' },
      ],
    })

    expect(prompt).toContain('2026-12-27 (domingo)')
    expect(prompt).toContain('Bancolombia [operativa/débito]')
    expect(prompt).toContain('Nu Ahorros')
    expect(prompt).toContain('Tarjeta Nu, Crédito Moto')
    expect(prompt).toContain('Viaje')
    expect(prompt).toContain('Por cobrar (personas): Juan Pablo, Pedro')
    expect(prompt).not.toContain('turno 1')
    expect(prompt).toContain('turno 2')
    expect(prompt).toContain('cuánto gasté en Rappi ayer')
    expect(prompt).toContain('turno 4')
    expect(prompt).toContain('Mensaje actual: ¿y antier?')
  })
})
