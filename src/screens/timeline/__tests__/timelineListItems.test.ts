import { describe, expect, test } from 'bun:test'
import { formatCOP } from '../../../domain/format'
import type { TimelineEvent } from '../../../domain/types'
import type { ResolvedColorScheme } from '../../../theme/tokens'
import type { TimelineFilterCriteria } from '../timelineFilter'
import {
  buildTimelineItems,
  createTimelineBuildCache,
  type EventRowItemData,
  timelineRowText,
} from '../timelineListItems'

function makeEvent(overrides: Partial<TimelineEvent> = {}): TimelineEvent {
  return {
    id: 'event-1',
    key: 'rule:1:2026-11-05',
    dateISO: '2026-11-05',
    scheduledDateISO: '2026-11-05',
    originalDateISO: '2026-11-05',
    source: 'rule',
    kind: 'expense',
    title: 'Mercado',
    category: 'Comida',
    amount: -50_000,
    pocketId: 'operating',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 1_000_000,
    ...overrides,
  }
}

const allCriteria: TimelineFilterCriteria = { filter: 'all' }
const scheme: ResolvedColorScheme = 'light'

function build(
  events: readonly TimelineEvent[],
  criteria: TimelineFilterCriteria = allCriteria,
  cache = createTimelineBuildCache(),
  activeFilterSummary = '',
) {
  return buildTimelineItems(events, {
    criteria,
    selectedFilterLabel: 'Todos',
    activeFilterSummary,
    scheme,
    cache,
  })
}

function rows(items: ReturnType<typeof build>): EventRowItemData[] {
  return items.flatMap((item) => (item.type === 'eventRow' ? [item.data] : []))
}

describe('buildTimelineItems · structure', () => {
  test('returns an empty list without events', () => {
    expect(build([])).toEqual([])
  })

  test('groups one event under its month header', () => {
    const items = build([makeEvent()])
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      key: 'month:2026-11',
      type: 'monthHeader',
      data: {
        monthKey: '2026-11',
        monthLabel: 'Noviembre 2026',
        eventCountLabel: '1 movimiento',
        formattedNet: '-$50.000',
        netTone: 'negative',
        scheme: 'light',
      },
    })
    expect(items[1]?.key).toBe('event:rule:1:2026-11-05')
  })

  test('keeps chronological order and one header per month across several months', () => {
    const events = [
      makeEvent({
        key: 'a',
        title: 'Arriendo',
        amount: -900_000,
        dateISO: '2026-11-01',
        scheduledDateISO: '2026-11-01',
        originalDateISO: '2026-11-01',
      }),
      makeEvent({
        key: 'b',
        title: 'Salario',
        kind: 'income',
        amount: 3_000_000,
        dateISO: '2026-11-15',
        scheduledDateISO: '2026-11-15',
        originalDateISO: '2026-11-15',
      }),
      makeEvent({
        key: 'c',
        title: 'Mercado',
        dateISO: '2026-12-03',
        scheduledDateISO: '2026-12-03',
        originalDateISO: '2026-12-03',
      }),
    ]
    const items = build(events)
    expect(items.map((item) => item.key)).toEqual([
      'month:2026-11',
      'event:a',
      'event:b',
      'month:2026-12',
      'event:c',
    ])
    const firstHeader = items[0]
    expect(firstHeader?.type).toBe('monthHeader')
    if (firstHeader?.type === 'monthHeader') {
      expect(firstHeader.data.eventCountLabel).toBe('2 movimientos')
      expect(firstHeader.data.formattedNet).toBe('+$2.100.000')
      expect(firstHeader.data.netTone).toBe('positive')
    }
  })

  test('transfers do not count toward the month net', () => {
    const items = build([
      makeEvent({ key: 't', kind: 'transfer', amount: 500_000 }),
      makeEvent({ key: 'e', amount: -100_000 }),
    ])
    const header = items[0]
    if (header?.type === 'monthHeader') {
      expect(header.data.formattedNet).toBe('-$100.000')
    }
  })

  test('empty filter state keeps the selected label and active summary', () => {
    const items = build([makeEvent({ paid: true })], { filter: 'pending' }, undefined, 'Pagado')
    expect(items).toEqual([
      {
        key: 'empty-filter',
        type: 'emptyFilter',
        data: { filterLabel: 'Todos · Pagado', scheme: 'light' },
      },
    ])
  })
})

describe('buildTimelineItems · row copy', () => {
  test('paid rows use registration balances and invalidate cached amounts independently of projection', () => {
    const event = makeEvent({ paid: true })
    const cache = createTimelineBuildCache()
    const render = (balance: number) =>
      timelineRowText(
        rows(
          buildTimelineItems([event], {
            criteria: allCriteria,
            selectedFilterLabel: 'Todos',
            activeFilterSummary: '',
            scheme,
            cache,
            recordedBalances: new Map([[event.key, balance]]),
          }),
        )[0]!,
      )
    expect(render(332000).formattedBalanceAfter).toBe('Saldo $332.000')
    expect(render(330000).detailA11yLabel).toContain('Saldo $330.000')
    expect(
      timelineRowText(rows(build([makeEvent({ skipped: true })]))[0]!).formattedBalanceAfter,
    ).toBe('')
  })
  test('builds exact subtitle, amount and accessibility labels', () => {
    const [row] = rows(build([makeEvent()]))
    expect(row).toMatchObject({
      title: 'Mercado',
      amount: -50_000,
      balanceAfter: 1_000_000,
      canTogglePaid: true,
    })
    const text = timelineRowText(row!)
    expect(text).toMatchObject({
      subtitle: 'Comida',
      dateAndSubtitle: '05 Nov · Comida',
      formattedAmount: '-$50.000',
      formattedBalanceAfter: 'Proyección $1.000.000',
      toggleA11yLabel: 'Marcar como pagado: Mercado, 05 Nov',
      detailA11yLabel: 'Ver detalle: Mercado, 05 Nov, -$50.000, Proyección $1.000.000',
    })
    expect(text.badgeText).toBeUndefined()
  })

  test('shows the deferred prefix when dates differ', () => {
    const [row] = rows(
      build([
        makeEvent({
          scheduledDateISO: '2026-11-20',
          paid: true,
          historicalDetailsUnknown: true,
        }),
      ]),
    )
    const text = timelineRowText(row!)
    expect(text.subtitle).toBe('Previsto · Comida')
    expect(text.dateAndSubtitle).toBe('20 Nov · Previsto · Comida')
    expect(text.formattedBalanceAfter).toBe('')
    expect(text.detailA11yLabel).not.toContain('$1.000.000')
    expect(text.badgeText).toBe('Pagado · Datos parciales')
    expect(text.badgeTone).toBe('warning')
  })

  test('uses the unknown-amount copy for historical rows', () => {
    const [row] = rows(build([makeEvent({ historicalAmountUnknown: true })]))
    expect(timelineRowText(row!).formattedAmount).toBe('Monto anterior\nno disponible')
    expect(row?.historicalAmountUnknown).toBe(true)
  })

  test('marks paid, skipped and exception rows with their badge and tone', () => {
    const items = build([
      makeEvent({ key: 'paid', paid: true }),
      makeEvent({ key: 'skipped', skipped: true }),
      makeEvent({ key: 'skipped-paid', skipped: true, paid: true }),
      makeEvent({ key: 'exception', isException: true }),
    ])
    const byKey = new Map(rows(items).map((row) => [row.eventKey, timelineRowText(row)]))
    expect(byKey.get('paid')?.badgeText).toBe('Pagado')
    expect(byKey.get('paid')?.badgeTone).toBe('primary')
    expect(byKey.get('skipped')?.badgeText).toBe('Omitido')
    expect(byKey.get('skipped')?.badgeTone).toBe('neutral')
    expect(byKey.get('skipped-paid')?.badgeText).toBe('Omitido · Pagado')
    expect(byKey.get('exception')?.badgeText).toBe('Excepción')
    expect(byKey.get('exception')?.badgeTone).toBe('warning')
    const skippedPaid = rows(items).find((row) => row.eventKey === 'skipped-paid')
    expect(skippedPaid?.canTogglePaid).toBe(true)
  })

  test('only the first occurrence of a debt can toggle its installment', () => {
    const items = build([
      makeEvent({
        key: 'debt-1',
        source: 'debt',
        debtId: 'd1',
        kind: 'expense',
        title: 'Cuota',
        originalDateISO: '2026-11-05',
        dateISO: '2026-11-05',
        scheduledDateISO: '2026-11-05',
      }),
      makeEvent({
        key: 'debt-2',
        source: 'debt',
        debtId: 'd1',
        kind: 'expense',
        title: 'Cuota',
        originalDateISO: '2026-12-05',
        dateISO: '2026-12-05',
        scheduledDateISO: '2026-12-05',
      }),
    ])
    const byKey = new Map(rows(items).map((row) => [row.eventKey, row]))
    expect(byKey.get('debt-1')?.canTogglePaid).toBe(true)
    expect(byKey.get('debt-2')?.canTogglePaid).toBe(false)
    expect(timelineRowText(byKey.get('debt-2')!).toggleA11yLabel).toBeUndefined()
  })

  test('yield and transfer source labels stay stable', () => {
    const items = build([
      makeEvent({ key: 'y', source: 'yield', kind: 'income', category: 'Rendimiento' }),
      makeEvent({
        key: 't',
        source: 'transfer',
        kind: 'transfer',
        category: 'Transferencia',
        toPocketId: 'remunerated',
      }),
      makeEvent({
        key: 't2',
        source: 'transfer',
        kind: 'transfer',
        category: 'Transferencia',
        toPocketId: 'operating',
      }),
    ])
    const byKey = new Map(rows(items).map((row) => [row.eventKey, timelineRowText(row)]))
    expect(byKey.get('y')?.subtitle).toBe('Rendimiento estimado')
    expect(byKey.get('t')?.subtitle).toBe('A bolsillo remunerado')
    expect(byKey.get('t2')?.subtitle).toBe('A cuenta operativa')
  })
})

describe('buildTimelineItems · incremental cache', () => {
  test('reuses every data object when content did not change', () => {
    const cache = createTimelineBuildCache()
    const events = [
      makeEvent({ key: 'a' }),
      makeEvent({
        key: 'b',
        dateISO: '2026-12-01',
        scheduledDateISO: '2026-12-01',
        originalDateISO: '2026-12-01',
      }),
    ]
    const first = build(events, allCriteria, cache)
    const second = build(
      events.map((event) => ({ ...event })),
      allCriteria,
      cache,
    )
    expect(second.map((item) => item.data)).toEqual(first.map((item) => item.data))
    for (let i = 0; i < first.length; i++) {
      expect(second[i]?.data).toBe(first[i]?.data)
    }
  })

  test('rebuilds only the row whose paid flag changed', () => {
    const cache = createTimelineBuildCache()
    const events = [makeEvent({ key: 'a' }), makeEvent({ key: 'b' }), makeEvent({ key: 'c' })]
    const first = build(events, allCriteria, cache)
    const nextEvents = events.map((event) =>
      event.key === 'b' ? { ...event, paid: true } : { ...event },
    )
    const second = build(nextEvents, allCriteria, cache)

    const firstByKey = new Map(
      first.filter((item) => item.type === 'eventRow').map((item) => [item.key, item.data]),
    )
    const secondByKey = new Map(
      second.filter((item) => item.type === 'eventRow').map((item) => [item.key, item.data]),
    )
    expect(secondByKey.get('event:a')).toBe(firstByKey.get('event:a'))
    expect(secondByKey.get('event:c')).toBe(firstByKey.get('event:c'))
    expect(secondByKey.get('event:b')).not.toBe(firstByKey.get('event:b'))
    expect((secondByKey.get('event:b') as EventRowItemData).paid).toBe(true)
    // Paid rows still count toward the month net, so the header is reusable.
    expect(second[0]?.data).toBe(first[0]?.data)
  })

  test('rebuilds the month header when the net changes', () => {
    const cache = createTimelineBuildCache()
    const events = [makeEvent({ key: 'a' })]
    const first = build(events, allCriteria, cache)
    const second = build([{ ...events[0]!, skipped: true }], allCriteria, cache)
    expect(second[0]?.data).not.toBe(first[0]?.data)
    const header = second[0]
    if (header?.type === 'monthHeader') {
      expect(header.data.formattedNet).toBe('$0')
      expect(header.data.netTone).toBe('neutral')
    }
  })

  test('the monthly overview follows the visible selection after a filter change', () => {
    const cache = createTimelineBuildCache()
    const events = [
      makeEvent({ key: 'a' }),
      makeEvent({ key: 'b', paid: true, amount: -80_000 }),
      makeEvent({ key: 'c', paid: true, dateISO: '2026-12-01' }),
    ]
    const months = (criteria: TimelineFilterCriteria) =>
      build(events, criteria, cache).filter((item) => item.type === 'monthHeader')
    const all = months(allCriteria)
    expect(all).toHaveLength(2)
    expect(all[0]?.data).toMatchObject({
      eventCountLabel: '2 movimientos',
      formattedNet: '-$130.000',
    })
    const pending = months({ filter: 'pending' })
    expect(pending).toHaveLength(1)
    expect(pending[0]?.data).toMatchObject({
      monthKey: '2026-11',
      eventCountLabel: '1 movimiento',
      formattedNet: '-$50.000',
    })
    expect(months({ filter: 'income' })).toEqual([])
    expect(months(allCriteria)).toEqual(all)
  })

  test('a filter change reuses rows that stay visible', () => {
    const cache = createTimelineBuildCache()
    const events = [makeEvent({ key: 'a' }), makeEvent({ key: 'b', paid: true })]
    const all = build(events, allCriteria, cache)
    const pending = build(events, { filter: 'pending' }, cache)
    expect(pending.some((item) => item.key === 'event:b')).toBe(false)
    const allRow = all.find((item) => item.key === 'event:a')
    const pendingRow = pending.find((item) => item.key === 'event:a')
    expect(pendingRow?.data).toBe(allRow?.data)
  })

  test('a scheme change rebuilds every row and header', () => {
    const cache = createTimelineBuildCache()
    const events = [makeEvent({ key: 'a' })]
    const light = build(events, allCriteria, cache)
    const dark = buildTimelineItems(events, {
      criteria: allCriteria,
      selectedFilterLabel: 'Todos',
      activeFilterSummary: '',
      scheme: 'dark',
      cache,
    })
    expect(dark[0]?.data).not.toBe(light[0]?.data)
    expect(dark[1]?.data).not.toBe(light[1]?.data)
  })
})

describe('buildTimelineItems · fast COP formatting parity', () => {
  const amounts = [
    0,
    -0,
    1,
    -1,
    999,
    1_000,
    -1_000,
    12_345,
    -1_234_567,
    0.4,
    -0.4,
    999.6,
    -999.4,
    1_000_000_000,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    123_456_789_012,
  ]

  test('row amount, balance and month net match the domain formatter', () => {
    for (const amount of amounts) {
      const items = build([
        makeEvent({
          key: `amount-${String(amount)}`,
          amount,
          balanceAfter: -amount,
        }),
      ])
      const row = rows(items)[0]
      const text = timelineRowText(row!)
      const header = items[0]
      expect(text.formattedAmount).toBe(formatCOP(amount, { signed: true }))
      expect(text.formattedBalanceAfter).toBe(`Proyección ${formatCOP(-amount)}`)
      if (header?.type === 'monthHeader') {
        expect(header.data.formattedNet).toBe(formatCOP(amount, { signed: amount !== 0 }))
      }
    }
  })

  test('disables inline toggle for business payroll and PILA events', () => {
    const items = build([
      makeEvent({ key: 'bpayroll:emp-1:2026-12:Q2', source: 'rule', paid: false }),
      makeEvent({ key: 'bpila:2026-11', source: 'rule', paid: false }),
    ])
    const byKey = new Map(rows(items).map((row) => [row.eventKey, row]))
    expect(byKey.get('bpayroll:emp-1:2026-12:Q2')?.canTogglePaid).toBe(false)
    expect(byKey.get('bpila:2026-11')?.canTogglePaid).toBe(false)
  })
})
