import { expect, test } from 'bun:test'
import type { ReceiptItem } from '../../../storage/receiptRepository'
import { receiptGroups } from '../receiptFeed'

function receipt(
  id: string,
  day: string,
  status: ReceiptItem['status'] = 'registered',
): ReceiptItem {
  return {
    id,
    createdAtISO: '2026-12-12T12:00:00Z',
    status,
    source: 'camera',
    pageFileNames: [],
    thumbnailFileNames: [],
    attempts: 1,
    combined: false,
    contentHash: id,
    analysis: {
      status: 'review',
      reason: 'low_confidence',
      confidence: 0.5,
      draft: {
        title: 'Café',
        category: 'Alimentación',
        amount: 12500,
        kind: 'expense',
        frequency: 'once',
        startDateISO: day,
        pocketId: 'operating',
        provenance: {},
        ambiguousAmount: false,
      },
    },
  }
}

test('prioriza la cola, separa años y ordena los registros por su fecha efectiva', () => {
  const items = [
    receipt('a', '2025-12-05'),
    receipt('b', '2026-12-06'),
    receipt('c', '2026-01-02', 'queued'),
    receipt('d', '2026-12-08'),
    receipt('e', '2026-09-01', 'ignored'),
    {
      ...receipt('f', '2026-12-06'),
      registration: { effectiveDateISO: '2026-11-30', affectsCash: true },
    },
  ]
  expect(
    receiptGroups(items, '').map((group) => [
      group.title,
      group.year,
      ...group.entries.map((item) => item.id),
    ]),
  ).toEqual([
    ['Pendientes', '', 'c'],
    ['Diciembre', '2026', 'd', 'b'],
    ['Noviembre', '2026', 'f'],
    ['Diciembre', '2025', 'a'],
  ])
})

test('busca sin tildes por concepto, categoría, importe, origen y mes en todo el historial', () => {
  const items = Array.from({ length: 12 }, (_, i) => receipt(String(i), '2026-03-22'))
  for (const query of ['  cafe', 'ALIMENTACION', '12500', '12.500', 'camara', 'Marzo']) {
    expect(receiptGroups(items, query)[0]?.entries).toHaveLength(12)
  }
  expect(receiptGroups(items, 'no existe')).toEqual([])
})
