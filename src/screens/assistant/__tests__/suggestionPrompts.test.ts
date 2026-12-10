import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { interpretChatMessage } from '../../../domain/chat/interpret'
import type { TriageSnapshot } from '../../../domain/chat/query/types'
import { daysInTwelveMonthHorizon } from '../../../domain/format'
import { projectCashFlow } from '../../../domain/projection'
import { INTRO_PROMPTS, buildContextChips, buildNextStepChips } from '../components/chatLayout'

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
  test('context and next-step chips (except the context-bound compare) answer or draft', () => {
    const { state, projection, triage } = fixture()
    const prompts = new Set<string>()
    for (const chip of buildContextChips({ paymentLabel: 'Hoy pagas Servicios' }))
      prompts.add(chip.prompt)
    for (const chip of buildContextChips({ pendingReceipts: 1 })) prompts.add(chip.prompt)
    for (const chip of buildContextChips({ pendingInbox: 2 })) prompts.add(chip.prompt)
    for (const info of [
      { turnKind: 'receipt', undoKind: 'delete_rule' },
      { turnKind: 'receipt', undoKind: 'unpay_occurrence' },
      { turnKind: 'receipt', undoKind: 'register_and_pay' },
    ] as const) {
      for (const chip of buildNextStepChips(info)) prompts.add(chip.prompt)
    }
    expect(prompts.size).toBeGreaterThanOrEqual(5)
    for (const prompt of prompts) {
      const result = interpretChatMessage(prompt, { state, todayISO: TODAY, projection, triage })
      const visible = result.answer !== undefined || result.candidates.length > 0
      expect({ prompt, visible }).toEqual({ prompt, visible: true })
    }
  })

  test('the compare chip resolves against the previous query it is offered after', () => {
    const { state, projection, triage } = fixture()
    const base = interpretChatMessage('cuanto gaste este mes', {
      state,
      todayISO: TODAY,
      projection,
      triage,
    })
    expect(base.query).toBeDefined()
    const compare = buildNextStepChips({ turnKind: 'answer', queryKind: 'movements' })[0]
    expect(compare).toBeDefined()
    const result = interpretChatMessage(compare!.prompt, {
      state,
      todayISO: TODAY,
      projection,
      triage,
      lastQuery: base.query,
      queryHistory: base.query ? [base.query] : undefined,
    })
    expect(result.answer).toBeDefined()
    expect(result.followUp?.compare).toBe('previous_period')
  })

  test('intro examples always produce a movement candidate', () => {
    const { state, projection, triage } = fixture()
    for (const prompt of INTRO_PROMPTS) {
      const result = interpretChatMessage(prompt, { state, todayISO: TODAY, projection, triage })
      expect(result.candidates.length).toBeGreaterThan(0)
    }
  })
})
