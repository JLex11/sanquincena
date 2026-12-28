import { expect, test } from 'bun:test'
import { buildCommitments } from '../../../domain/commitments'
import type { TimelineEvent } from '../../../domain/types'
import { buildTimelineItems, createTimelineBuildCache } from '../../timeline/timelineListItems'

declare const Bun: { file(path: string): { text(): Promise<string> } }

test('una cuota atrasada llega al filtro que conserva su acción de pago', async () => {
  const today = '2026-12-15'
  const debt: TimelineEvent = {
    id: 'debt:loan:2026-12-01',
    key: 'debt:loan:2026-12-01',
    source: 'debt',
    debtId: 'loan',
    dateISO: today,
    scheduledDateISO: '2026-12-01',
    originalDateISO: '2026-12-01',
    kind: 'expense',
    title: 'Cuota préstamo',
    category: 'Deudas',
    amount: -100000,
    pocketId: 'operating',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 200000,
  }
  const [commitment] = buildCommitments([debt], today)
  expect(commitment).toMatchObject({ source: 'debt', status: 'overdue', debtId: 'loan' })

  const items = buildTimelineItems([debt], {
    criteria: { filter: 'expense', recordStatus: 'pending', overdueBeforeISO: today },
    selectedFilterLabel: 'Gastos',
    activeFilterSummary: 'Pagos atrasados',
    scheme: 'light',
    cache: createTimelineBuildCache(),
  })
  const row = items.find((item) => item.type === 'eventRow')
  expect(row?.type === 'eventRow' && row.data).toMatchObject({
    eventKey: debt.key,
    source: 'debt',
    debtId: 'loan',
    canTogglePaid: true,
  })

  // Contrato de cableado: las cuotas no abren el detalle de movimiento ordinario.
  const source = await Bun.file('src/screens/hoy/HoyScreen.tsx').text()
  expect(source).toContain("overdue.length === 1 && overdue[0]!.source !== 'debt'")
  expect(source).toContain('initialOverdueBeforeISO: todayISO')
  expect(source).toContain("openPlanScreen('LineaTemporalHome', { ...params, linkId:")
  const timeline = await Bun.file('src/screens/timeline/LineaTemporalScreen.tsx').text()
  expect(timeline).toContain('payDebtInstallment(item.debtId, item.originalDateISO)')
})
