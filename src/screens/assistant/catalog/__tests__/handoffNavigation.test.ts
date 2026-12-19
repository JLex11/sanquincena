import { describe, expect, test } from 'bun:test'
import type { ChatHandoff } from '../../../../domain/chat/types'
import { openHandoffForm } from '../handoffNavigation'
import type { AssistantNavigationAdapter } from '../navigationAdapter'

function setup() {
  const calls: Array<[string, unknown]> = []
  const navigator = {
    go: (destination: string, params: unknown) => {
      calls.push([destination, params])
    },
    openTool: () => {},
  } as unknown as AssistantNavigationAdapter
  return { navigator, calls }
}

describe('assistant handoff navigation', () => {
  test('opens each handoff intent in its catalogued form', () => {
    const { navigator, calls } = setup()
    const debtPrefill = { name: 'Tarjeta', balance: 2_000_000 }
    const receivablePrefill = { debtor: 'Laura', title: 'Préstamo', amount: 350_000 }
    const transferPrefill = {
      from: 'operating' as const,
      to: 'remunerated' as const,
      amount: 200_000,
    }
    const handoffs: ChatHandoff[] = [
      { intent: 'create_debt', label: 'Deuda $2.000.000 · Tarjeta', prefill: debtPrefill },
      {
        intent: 'create_receivable',
        label: 'Por cobrar $350.000 · Laura',
        prefill: receivablePrefill,
      },
      {
        intent: 'transfer_pockets',
        label: 'Transferencia $200.000 · Operativa → Remunerado',
        prefill: transferPrefill,
      },
    ]
    for (const handoff of handoffs) {
      expect(openHandoffForm(navigator, handoff)).toBe(true)
    }
    expect(calls).toEqual([
      ['sheet.debt_form', { prefill: debtPrefill }],
      ['sheet.receivable_form', { prefill: receivablePrefill }],
      ['sheet.transfer_pockets', { prefill: transferPrefill }],
    ])
  })

  test('ignores unknown runtime handoff intents without navigating', () => {
    const { navigator, calls } = setup()
    const unknown = {
      intent: 'future_intent',
      label: 'Futuro',
      prefill: {},
    } as unknown as ChatHandoff
    expect(openHandoffForm(navigator, unknown)).toBe(false)
    expect(calls).toEqual([])
  })
})
