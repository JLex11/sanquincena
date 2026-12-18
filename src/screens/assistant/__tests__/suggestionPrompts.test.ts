import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { interpretChatMessage } from '../../../domain/chat/interpret'
import type { TriageSnapshot } from '../../../domain/chat/query/types'
import { daysInTwelveMonthHorizon } from '../../../domain/format'
import { projectCashFlow } from '../../../domain/projection'
import { buildContextChips, INTRO_PROMPTS } from '../components/chatLayout'

const TODAY = '2026-12-09'

function fixture() {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  const operating = state.pockets.find((pocket) => pocket.id === 'operating')
  if (operating) operating.balance = 1_000_000
  const projection = projectCashFlow(state, {
    startDateISO: TODAY,
    horizonDays: daysInTwelveMonthHorizon(TODAY),
  })
  const triage: TriageSnapshot = {
    inboxLoaded: true,
    receiptsLoaded: true,
    inbox: [
      { id: 'i1', title: 'Bancolombia', amount: 45_000, dateISO: '2026-12-08', status: 'review' },
    ],
    receipts: [
      { id: 'r1', title: 'Éxito', amount: 120_000, dateISO: '2026-12-09', status: 'review' },
    ],
  }
  return { state, projection, triage }
}

/** Every prompt the assistant itself suggests must resolve to something visible. */
describe('suggested prompts resolve', () => {
  test('context chips answer or draft', () => {
    const { state, projection, triage } = fixture()
    const prompts = new Set<string>()
    for (const chip of buildContextChips({ paymentLabel: 'Hoy pagas Servicios' }))
      prompts.add(chip.prompt)
    for (const chip of buildContextChips({ pendingReceipts: 1 })) prompts.add(chip.prompt)
    for (const chip of buildContextChips({ pendingInbox: 2 })) prompts.add(chip.prompt)
    expect(prompts.size).toBeGreaterThanOrEqual(4)
    for (const prompt of prompts) {
      const result = interpretChatMessage(prompt, { state, todayISO: TODAY, projection, triage })
      const visible = result.answer !== undefined || result.candidates.length > 0
      expect({ prompt, visible }).toEqual({ prompt, visible: true })
    }
  })

  test('intro examples always produce a movement candidate', () => {
    const { state, projection, triage } = fixture()
    for (const prompt of INTRO_PROMPTS) {
      const result = interpretChatMessage(prompt, { state, todayISO: TODAY, projection, triage })
      expect(result.candidates.length).toBeGreaterThan(0)
    }
  })
})
