import { describe, expect, test } from 'bun:test'
import type { AssistantNavigation, AssistantNavigationAdapter } from '../navigationAdapter'
import { createAssistantNavigationAdapter } from '../navigationAdapter'
import { TOOL_TOPICS } from '../toolTopics'

function setup() {
  const calls: Array<{ name: string; params: unknown }> = []
  const argCounts: number[] = []
  let blurs = 0
  const navigation = {
    navigate: (...args: unknown[]) => {
      calls.push({ name: args[0] as string, params: args[1] })
      argCounts.push(args.length)
    },
  } as unknown as AssistantNavigation
  const adapter: AssistantNavigationAdapter = createAssistantNavigationAdapter(navigation, {
    blurInput: () => {
      blurs += 1
    },
  })
  return { adapter, calls, argCounts, blurs: () => blurs }
}

describe('assistant navigation adapter', () => {
  test('maps root sheets and tab routes to the existing routes', () => {
    const { adapter, calls, blurs } = setup()
    adapter.go('inbox.sheet', undefined)
    adapter.go('receipts.comprobantes', undefined)
    adapter.go('receipt.review', 'receipt-1')
    expect(calls.splice(0)).toEqual([
      { name: 'BandejaSheet', params: undefined },
      { name: 'Comprobantes', params: undefined },
      { name: 'ComprobanteReviewSheet', params: { itemId: 'receipt-1' } },
    ])
    expect(blurs()).toBe(0)

    adapter.go('plan.debts', undefined)
    adapter.go('plan.debt_plan', undefined)
    adapter.go('plan.what_if', undefined)
    adapter.go('plan.home', undefined)
    adapter.go('plata.movements', undefined)
    adapter.go('hoy.home', undefined)
    expect(calls.splice(0).map((call) => call.params)).toEqual([
      { screen: 'PlanTab', params: { screen: 'DeudasHome', initial: false, pop: true } },
      { screen: 'PlanTab', params: { screen: 'DeudaPlanSheet', initial: false, pop: true } },
      { screen: 'PlanTab', params: { screen: 'WhatIfSheet', initial: false, pop: true } },
      { screen: 'PlanTab', params: { screen: 'PlanHome', initial: false, pop: true } },
      { screen: 'PlataTab', params: { screen: 'MovimientosHome', initial: false, pop: true } },
      { screen: 'HoyTab', params: { screen: 'HoyHome', initial: false, pop: true } },
    ])
    expect(blurs()).toBe(6)
  })

  test('maps timeline filter without losing ids', () => {
    const { adapter, calls, blurs } = setup()
    adapter.go('timeline.filter', { kind: 'expense', category: 'Comida' })
    const filterCall = calls[0]?.params as {
      screen: string
      params: { screen: string; params: Record<string, unknown> }
    }
    expect(filterCall.screen).toBe('PlanTab')
    expect(filterCall.params.screen).toBe('LineaTemporalHome')
    expect(filterCall.params.params).toMatchObject({
      initialFilter: 'expense',
      initialCategory: 'Comida',
    })
    expect(typeof filterCall.params.params.linkId).toBe('string')
    expect(blurs()).toBe(1)
  })

  test('maps credit, floor, vehicle, goals and control destinations', () => {
    const { adapter, calls, blurs } = setup()
    adapter.go('plan.credit_simulator', undefined)
    adapter.go('plan.floor', undefined)
    adapter.go('plan.moto', undefined)
    adapter.go('plan.goals', undefined)
    adapter.go('plata.control', undefined)
    expect(calls).toEqual([
      {
        name: 'MainTabs',
        params: {
          screen: 'PlanTab',
          params: { screen: 'CreditSimulatorSheet', initial: false, pop: true },
        },
      },
      {
        name: 'MainTabs',
        params: {
          screen: 'PlanTab',
          params: { screen: 'EditarPisoSheet', initial: false, pop: true },
        },
      },
      {
        name: 'MainTabs',
        params: {
          screen: 'PlanTab',
          params: { screen: 'MiMotoHome', initial: false, pop: true },
        },
      },
      {
        name: 'MainTabs',
        params: {
          screen: 'PlanTab',
          params: { screen: 'MetasHome', initial: false, pop: true },
        },
      },
      {
        name: 'MainTabs',
        params: {
          screen: 'PlataTab',
          params: { screen: 'ControlSheet', initial: false, pop: true },
        },
      },
    ])
    expect(blurs()).toBe(5)
  })

  test('openTool prioritizes review payloads and maps all topics', () => {
    const { adapter, calls, blurs } = setup()
    const goalReview = {
      kind: 'goal' as const,
      goalId: 'goal-1',
      prefill: { title: 'Viaje' },
    }
    adapter.openTool('net_salary', goalReview)
    const allocationReview = {
      kind: 'allocation' as const,
      amount: 500_000,
      debtId: 'd1',
    }
    adapter.openTool('net_salary', allocationReview)
    adapter.openTool('allocation')
    expect(calls.splice(0)).toEqual([
      { name: 'MetaFormSheet', params: { goalId: 'goal-1', prefill: goalReview.prefill } },
      { name: 'PlanPrimaSheet', params: allocationReview },
      { name: 'PlanPrimaSheet', params: undefined },
    ])
    expect(blurs()).toBe(3)

    const mapping = [
      ['net_salary', 'SalarioNetoSheet'],
      ['overtime', 'HorasExtraSheet'],
      ['settlement', 'LiquidacionSheet'],
      ['vacation', 'VacacionesSheet'],
      ['severance', 'Prestaciones'],
      ['severance_interest', 'Prestaciones'],
    ] as const
    for (const [topic, name] of mapping) {
      adapter.openTool(topic)
      expect(calls.at(-1)?.name).toBe(name)
    }
    calls.splice(0)

    adapter.openTool('goal_create')
    adapter.openTool('goal_edit')
    adapter.openTool('subscriptions')
    adapter.openTool('closing')
    expect(calls.splice(0)).toEqual([
      {
        name: 'MainTabs',
        params: { screen: 'PlanTab', params: { screen: 'MetasHome', initial: false, pop: true } },
      },
      {
        name: 'MainTabs',
        params: { screen: 'PlanTab', params: { screen: 'MetasHome', initial: false, pop: true } },
      },
      {
        name: 'MainTabs',
        params: {
          screen: 'PlataTab',
          params: {
            screen: 'ControlSheet',
            initial: false,
            pop: true,
            params: { section: 'subscriptions' },
          },
        },
      },
      {
        name: 'MainTabs',
        params: { screen: 'HoyTab', params: { screen: 'HoyHome', initial: false, pop: true } },
      },
    ])
    expect(blurs()).toBe(13)
  })

  test('allocation sheet without a review omits navigation params', () => {
    const { adapter, calls, argCounts } = setup()
    adapter.openTool('allocation')
    expect(calls).toEqual([{ name: 'PlanPrimaSheet', params: undefined }])
    expect(argCounts).toEqual([1])
  })

  test('every tool topic dispatches through its catalogued destination', () => {
    for (const [topic, spec] of Object.entries(TOOL_TOPICS)) {
      const direct = setup()
      const viaTopic = setup()
      const go = direct.adapter.go as (destination: string, params: unknown) => void
      go(spec.destination, undefined)
      viaTopic.adapter.openTool(topic as keyof typeof TOOL_TOPICS)
      expect(viaTopic.calls).toEqual(direct.calls)
      expect(viaTopic.argCounts).toEqual(direct.argCounts)
      expect(viaTopic.blurs()).toBe(direct.blurs())
    }
  })

  test('unknown runtime tool topics are ignored without navigating or blurring', () => {
    const { adapter, calls, blurs } = setup()
    adapter.openTool('future_topic' as never)
    expect(calls).toEqual([])
    expect(blurs()).toBe(0)
  })

  test('maps handoff sheet destinations with their prefills', () => {
    const { adapter, calls, blurs } = setup()
    const debtPrefill = { name: 'Tarjeta', balance: 500_000 }
    const receivablePrefill = { debtor: 'Ana', amount: 100_000 }
    const transferPrefill = { amount: 50_000, to: 'savings' as const }
    adapter.go('sheet.debt_form', { prefill: debtPrefill })
    adapter.go('sheet.receivable_form', { prefill: receivablePrefill })
    adapter.go('sheet.transfer_pockets', { prefill: transferPrefill })
    adapter.go('tool.benefits', undefined)
    expect(calls).toEqual([
      { name: 'DeudaFormSheet', params: { prefill: debtPrefill } },
      { name: 'PorCobrarFormSheet', params: { prefill: receivablePrefill } },
      { name: 'TransferirBolsillosSheet', params: { prefill: transferPrefill } },
      { name: 'Prestaciones', params: undefined },
    ])
    expect(blurs()).toBe(1)
  })
})
