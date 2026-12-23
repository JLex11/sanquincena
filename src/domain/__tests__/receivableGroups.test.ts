import { describe, expect, test } from 'bun:test'
import { groupReceivablesByDebtor, normalizeDebtorKey } from '../receivable'
import type { Receivable } from '../types'

const TODAY = '2026-04-15'

let seq = 0

function rec(partial: Partial<Receivable> = {}): Receivable {
  return {
    id: partial.id ?? 'rec-' + ++seq,
    debtor: 'Carlos Pérez',
    title: 'Préstamo',
    amount: 10_000,
    expectedDateISO: '2026-04-15',
    includedInProjection: true,
    collected: false,
    ...partial,
  }
}

function ids(receivables: readonly Receivable[]): string[] {
  return receivables.map((receivable) => receivable.id)
}

describe('normalizeDebtorKey', () => {
  test('trims outer whitespace, collapses inner whitespace and lowercases', () => {
    expect(normalizeDebtorKey('  CARLOS   Pérez  ')).toBe('carlos pérez')
  })

  test('collapses tabs and newlines like spaces', () => {
    expect(normalizeDebtorKey('Ana\t\n  María')).toBe('ana maría')
    expect(normalizeDebtorKey('\t Juan\n\tCarlos ')).toBe('juan carlos')
  })

  test('ignores capitalization', () => {
    expect(normalizeDebtorKey('JOSÉ')).toBe(normalizeDebtorKey('josé'))
    expect(normalizeDebtorKey('MaRíA')).toBe('maría')
  })

  test('is accent-sensitive: José differs from Jose', () => {
    expect(normalizeDebtorKey('José')).not.toBe(normalizeDebtorKey('Jose'))
    expect(normalizeDebtorKey('Pérez')).not.toBe(normalizeDebtorKey('Perez'))
  })

  test('folds Unicode decomposition forms via NFC (same name, different encoding)', () => {
    const composed = 'José Pérez'
    const decomposed = composed.normalize('NFD')
    expect(decomposed).not.toBe(composed)
    expect(normalizeDebtorKey(decomposed)).toBe(normalizeDebtorKey(composed))
    expect(
      groupReceivablesByDebtor([rec({ debtor: composed }), rec({ debtor: decomposed })], TODAY),
    ).toHaveLength(1)
  })
})

describe('groupReceivablesByDebtor grouping', () => {
  test('returns [] for empty input', () => {
    expect(groupReceivablesByDebtor([], TODAY)).toEqual([])
  })

  test('groups capitalization/whitespace variants; display name is first occurrence normalized', () => {
    const groups = groupReceivablesByDebtor(
      [
        rec({ id: 'a', debtor: '  carlos   PÉREZ ' }),
        rec({ id: 'b', debtor: 'Carlos Pérez' }),
        rec({ id: 'c', debtor: 'CARLOS PÉREZ' }),
        rec({ id: 'd', debtor: 'carlos\tpérez' }),
      ],
      TODAY,
    )

    expect(groups).toHaveLength(1)
    expect(groups[0].key).toBe('carlos pérez')
    expect(groups[0].debtor).toBe('carlos PÉREZ')
    expect(ids(groups[0].receivables).sort()).toEqual(['a', 'b', 'c', 'd'])
    expect(groups[0].receivables).toHaveLength(4)
  })

  test('distinct debtors produce distinct groups', () => {
    const groups = groupReceivablesByDebtor(
      [rec({ id: 'a', debtor: 'Carlos Pérez' }), rec({ id: 'b', debtor: 'María López' })],
      TODAY,
    )

    expect(groups.map((group) => group.key).sort()).toEqual(['carlos pérez', 'maría lópez'])
  })

  test('accent-differing debtors stay in distinct groups', () => {
    const groups = groupReceivablesByDebtor(
      [rec({ id: 'a', debtor: 'José' }), rec({ id: 'b', debtor: 'Jose' })],
      TODAY,
    )

    expect(groups).toHaveLength(2)
    expect(groups.map((group) => group.key).sort()).toEqual(['jose', 'josé'])
  })
})

describe('groupReceivablesByDebtor totals and hero', () => {
  test('sums pendingTotal and collectedTotal per group, clamping negative amounts to 0 per item', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({ id: 'p1', amount: 10_000 }),
        rec({ id: 'p2', amount: -4_000, expectedDateISO: '2026-04-16' }),
        rec({ id: 'p3', amount: 2_500, expectedDateISO: '2026-04-17' }),
        rec({ id: 'c1', amount: 7_000, collected: true, collectedAtISO: '2026-04-01' }),
        rec({ id: 'c2', amount: -1_000, collected: true, collectedAtISO: '2026-04-02' }),
      ],
      TODAY,
    )

    expect(group.pendingTotal).toBe(12_500)
    expect(group.collectedTotal).toBe(7_000)
  })

  test('hero is pending when there are pending accounts, even if collected total is larger', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({ id: 'p1', amount: 3_000 }),
        rec({ id: 'c1', amount: 99_000, collected: true, collectedAtISO: '2026-04-01' }),
      ],
      TODAY,
    )

    expect(group.heroKind).toBe('pending')
    expect(group.heroTotal).toBe(3_000)
    expect(group.heroTotal).toBe(group.pendingTotal)
  })

  test('hero is collected when there are no pending accounts', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({ id: 'c1', amount: 7_000, collected: true, collectedAtISO: '2026-04-01' }),
        rec({ id: 'c2', amount: 8_000, collected: true, collectedAtISO: '2026-04-02' }),
      ],
      TODAY,
    )

    expect(group.heroKind).toBe('collected')
    expect(group.heroTotal).toBe(15_000)
    expect(group.heroTotal).toBe(group.collectedTotal)
    expect(group.pendingTotal).toBe(0)
  })

  test('hero stays pending (total 0) when the only pending amount is negative', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({ id: 'p1', amount: -5_000 }),
        rec({ id: 'c1', amount: 9_000, collected: true, collectedAtISO: '2026-04-01' }),
      ],
      TODAY,
    )

    expect(group.pendingTotal).toBe(0)
    expect(group.heroKind).toBe('pending')
    expect(group.heroTotal).toBe(0)
  })
})

describe('groupReceivablesByDebtor collection dates', () => {
  test('nextCollectionDateISO is the earliest expected date among pending accounts', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({ id: 'p-late', expectedDateISO: '2026-06-01' }),
        rec({ id: 'p-early', expectedDateISO: '2026-05-01' }),
        rec({ id: 'p-mid', expectedDateISO: '2026-05-15' }),
        rec({
          id: 'c1',
          collected: true,
          expectedDateISO: '2026-01-01',
          collectedAtISO: '2026-01-02',
        }),
      ],
      TODAY,
    )

    expect(group.nextCollectionDateISO).toBe('2026-05-01')
  })

  test('nextCollectionDateISO is null when there are no pending accounts', () => {
    const [group] = groupReceivablesByDebtor(
      [rec({ id: 'c1', collected: true, collectedAtISO: '2026-04-01' })],
      TODAY,
    )

    expect(group.nextCollectionDateISO).toBeNull()
  })

  test('lastCollectionDateISO prefers collectedAtISO over expectedDateISO', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({
          id: 'c1',
          collected: true,
          expectedDateISO: '2026-01-10',
          collectedAtISO: '2026-01-05',
        }),
        rec({
          id: 'c2',
          collected: true,
          expectedDateISO: '2026-01-01',
          collectedAtISO: '2026-01-20',
        }),
      ],
      TODAY,
    )

    expect(group.lastCollectionDateISO).toBe('2026-01-20')
  })

  test('lastCollectionDateISO falls back to expectedDateISO without collectedAtISO', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({ id: 'c1', collected: true, expectedDateISO: '2026-02-01' }),
        rec({
          id: 'c2',
          collected: true,
          expectedDateISO: '2026-03-01',
          collectedAtISO: '2026-01-15',
        }),
      ],
      TODAY,
    )

    expect(group.lastCollectionDateISO).toBe('2026-02-01')
  })

  test('lastCollectionDateISO is null when there are no collected accounts', () => {
    const [group] = groupReceivablesByDebtor([rec({ id: 'p1' })], TODAY)

    expect(group.lastCollectionDateISO).toBeNull()
  })
})

describe('groupReceivablesByDebtor hasOverduePending', () => {
  test('is true when any pending account is expected before today', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({ id: 'p-future', expectedDateISO: '2026-04-20' }),
        rec({ id: 'p-overdue', expectedDateISO: '2026-04-14' }),
      ],
      TODAY,
    )

    expect(group.hasOverduePending).toBe(true)
  })

  test('is false when pending accounts are due exactly today or in the future', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({ id: 'p-today', expectedDateISO: TODAY }),
        rec({ id: 'p-future', expectedDateISO: '2026-04-16' }),
      ],
      TODAY,
    )

    expect(group.hasOverduePending).toBe(false)
  })

  test('is false when there are no pending accounts, even if collected dates are past', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({
          id: 'c1',
          collected: true,
          expectedDateISO: '2026-01-01',
          collectedAtISO: '2026-01-01',
        }),
      ],
      TODAY,
    )

    expect(group.hasOverduePending).toBe(false)
  })
})

describe('groupReceivablesByDebtor ordering within a group', () => {
  test('pending by expectedDateISO ascending (ties keep input order), then collected by collection reference descending', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({
          id: 'c-old',
          collected: true,
          expectedDateISO: '2026-01-01',
          collectedAtISO: '2026-01-10',
        }),
        rec({ id: 'p-late', expectedDateISO: '2026-05-10' }),
        rec({
          id: 'c-new',
          collected: true,
          expectedDateISO: '2026-02-01',
          collectedAtISO: '2026-02-15',
        }),
        rec({ id: 'p-early-a', expectedDateISO: '2026-05-01' }),
        rec({ id: 'c-mid', collected: true, expectedDateISO: '2026-01-25' }),
        rec({ id: 'p-mid', expectedDateISO: '2026-05-05' }),
        rec({ id: 'p-early-b', expectedDateISO: '2026-05-01' }),
      ],
      TODAY,
    )

    expect(ids(group.pendingReceivables)).toEqual(['p-early-a', 'p-early-b', 'p-mid', 'p-late'])
    expect(ids(group.collectedReceivables)).toEqual(['c-new', 'c-mid', 'c-old'])
    expect(ids(group.receivables)).toEqual([
      'p-early-a',
      'p-early-b',
      'p-mid',
      'p-late',
      'c-new',
      'c-mid',
      'c-old',
    ])
    expect(group.receivables).toEqual([...group.pendingReceivables, ...group.collectedReceivables])
  })

  test('collected ties on the collection reference keep input order', () => {
    const [group] = groupReceivablesByDebtor(
      [
        rec({
          id: 'c-first',
          collected: true,
          expectedDateISO: '2026-01-01',
          collectedAtISO: '2026-02-01',
        }),
        rec({ id: 'c-second', collected: true, expectedDateISO: '2026-02-01' }),
        rec({
          id: 'c-newer',
          collected: true,
          expectedDateISO: '2026-03-01',
          collectedAtISO: '2026-03-01',
        }),
      ],
      TODAY,
    )

    expect(ids(group.collectedReceivables)).toEqual(['c-newer', 'c-first', 'c-second'])
  })
})

describe('groupReceivablesByDebtor ordering of groups', () => {
  test('pending groups come first by nextCollectionDateISO ascending; collected-only groups follow', () => {
    const groups = groupReceivablesByDebtor(
      [
        rec({ id: 'late-p', debtor: 'Late', expectedDateISO: '2026-06-01' }),
        rec({ id: 'early-p', debtor: 'Early', expectedDateISO: '2026-05-01' }),
        rec({
          id: 'done-c',
          debtor: 'Done',
          collected: true,
          expectedDateISO: '2026-12-31',
          collectedAtISO: '2026-12-31',
        }),
      ],
      TODAY,
    )

    expect(groups.map((group) => group.key)).toEqual(['early', 'late', 'done'])
  })

  test('collected-only groups are ordered by lastCollectionDateISO descending', () => {
    const groups = groupReceivablesByDebtor(
      [
        rec({
          id: 'old',
          debtor: 'Old',
          collected: true,
          expectedDateISO: '2026-01-01',
          collectedAtISO: '2026-01-01',
        }),
        rec({
          id: 'new',
          debtor: 'New',
          collected: true,
          expectedDateISO: '2026-02-01',
          collectedAtISO: '2026-03-01',
        }),
        rec({
          id: 'mid',
          debtor: 'Mid',
          collected: true,
          expectedDateISO: '2026-02-01',
        }),
      ],
      TODAY,
    )

    expect(groups.map((group) => group.key)).toEqual(['new', 'mid', 'old'])
  })

  test('pending groups tied on nextCollectionDateISO keep first-appearance order', () => {
    const groups = groupReceivablesByDebtor(
      [
        rec({ id: 'b1', debtor: 'Beatriz', expectedDateISO: '2026-05-01' }),
        rec({ id: 'a1', debtor: 'Ana', expectedDateISO: '2026-05-01' }),
      ],
      TODAY,
    )

    expect(groups.map((group) => group.key)).toEqual(['beatriz', 'ana'])
  })

  test('pending tie uses the group first appearance, including an earlier collected entry', () => {
    const groups = groupReceivablesByDebtor(
      [
        rec({
          id: 'x-c1',
          debtor: 'Ximena',
          collected: true,
          expectedDateISO: '2026-01-01',
          collectedAtISO: '2026-01-01',
        }),
        rec({ id: 'y-p1', debtor: 'Yolanda', expectedDateISO: '2026-05-01' }),
        rec({ id: 'x-p1', debtor: 'Ximena', expectedDateISO: '2026-05-01' }),
      ],
      TODAY,
    )

    expect(groups.map((group) => group.key)).toEqual(['ximena', 'yolanda'])
  })

  test('collected-only groups tied on lastCollectionDateISO keep first-appearance order', () => {
    const groups = groupReceivablesByDebtor(
      [
        rec({
          id: 'x1',
          debtor: 'Ximena',
          collected: true,
          expectedDateISO: '2026-02-01',
          collectedAtISO: '2026-02-01',
        }),
        rec({
          id: 'y1',
          debtor: 'Yolanda',
          collected: true,
          expectedDateISO: '2026-01-01',
          collectedAtISO: '2026-02-01',
        }),
      ],
      TODAY,
    )

    expect(groups.map((group) => group.key)).toEqual(['ximena', 'yolanda'])
  })
})
