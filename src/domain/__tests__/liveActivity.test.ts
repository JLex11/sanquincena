import { describe, expect, test } from 'bun:test'
import type { Commitment } from '../commitments'
import { buildClosingLiveState, buildDueTodayLiveState } from '../liveActivity'

function commitment(overrides: Partial<Commitment> = {}): Commitment {
  return {
    id: 'c1',
    key: 'c1',
    dateISO: '2026-03-15',
    scheduledDateISO: '2026-03-15',
    title: 'Arriendo',
    category: 'Vivienda',
    amount: 800_000,
    direction: 'out',
    source: 'rule',
    status: 'pending',
    pocketId: 'operating',
    ...overrides,
  }
}

const TODAY = '2026-03-15'

describe('buildDueTodayLiveState', () => {
  test('pins a payment due today with its mark-paid action', () => {
    const state = buildDueTodayLiveState({
      commitments: [commitment({ key: 'rule-a:2026-03-15', ruleId: 'rule-a', title: 'Internet' })],
      todayISO: TODAY,
      hideAmounts: false,
    })
    expect(state?.kind).toBe('due_today')
    expect(state?.title).toContain('Internet')
    expect(state?.shortText).toBe('Vence hoy')
    expect(state?.endsAtISO).toBe(TODAY)
    expect(state?.action?.occurrenceKey).toBe('rule-a:2026-03-15')
  })

  test('pins overdue payments by scheduled date, not the shifted dateISO', () => {
    const state = buildDueTodayLiveState({
      commitments: [
        commitment({
          dateISO: TODAY,
          scheduledDateISO: '2026-03-10',
          status: 'overdue',
          title: 'Tarjeta',
        }),
      ],
      todayISO: TODAY,
      hideAmounts: false,
    })
    expect(state?.title).toBe('Tienes pagos atrasados')
    expect(state?.shortText).toBe('Atrasado')
  })

  test('ignores payments due tomorrow and non-out commitments', () => {
    const state = buildDueTodayLiveState({
      commitments: [
        commitment({ dateISO: '2026-03-16', scheduledDateISO: '2026-03-16' }),
        commitment({
          id: 'in',
          direction: 'in',
          scheduledDateISO: '2026-03-14',
          dateISO: '2026-03-14',
        }),
        commitment({
          id: 'paid',
          status: 'paid',
          scheduledDateISO: '2026-03-14',
          dateISO: '2026-03-14',
        }),
      ],
      todayISO: TODAY,
      hideAmounts: false,
    })
    expect(state).toBeNull()
  })

  test('groups several payments without a single action and hides amounts on demand', () => {
    const state = buildDueTodayLiveState({
      commitments: [
        commitment({ id: 'a', title: 'Arriendo' }),
        commitment({ id: 'b', title: 'Internet', amount: 100_000 }),
      ],
      todayISO: TODAY,
      hideAmounts: true,
    })
    expect(state?.title).toContain('y 1 más')
    expect(state?.body).not.toContain('$')
    expect(state?.action).toBeUndefined()
  })
})

describe('buildClosingLiveState', () => {
  test('reports draining progress from the mount total', () => {
    const state = buildClosingLiveState({
      todayISO: TODAY,
      inboxPending: 1,
      receiptsOpen: 1,
      closingPending: 1,
      totalAtMount: 5,
    })
    expect(state?.kind).toBe('closing')
    expect(state?.progress).toEqual({ done: 2, total: 5 })
    expect(state?.shortText).toBe('3 pendientes')
  })

  test('clamps progress and reports completion', () => {
    const state = buildClosingLiveState({
      todayISO: TODAY,
      inboxPending: 0,
      receiptsOpen: 0,
      closingPending: 0,
      totalAtMount: 2,
    })
    expect(state?.progress).toEqual({ done: 2, total: 2 })
    expect(state?.body).toContain('Sin pendientes')
  })

  test('returns null when nothing was pending at mount', () => {
    expect(
      buildClosingLiveState({
        todayISO: TODAY,
        inboxPending: 0,
        receiptsOpen: 0,
        closingPending: 0,
        totalAtMount: 0,
      }),
    ).toBeNull()
  })
})
