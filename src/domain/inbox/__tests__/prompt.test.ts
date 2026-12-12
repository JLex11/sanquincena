import { describe, expect, test } from 'bun:test'
import type { MovementDraft } from '../../chat/types'
import type { Pocket } from '../../types'
import { resolveInboxAction } from '../actionable'
import type { InboxItem } from '../inboxItem'
import { buildInboxPrompt, buildInboxPromptBatch, inboxPromptEffect } from '../prompt'
import type { EngineResult, TransactionObservation } from '../types'

const ANCHOR = '2026-12-01'
const TODAY = '2026-12-05'

const NEQUI: Pocket = {
  id: 'nequi',
  name: 'Nequi',
  balance: 1_250_000,
  rateEA: 0,
  accountRef: '3001234567',
  createdAtISO: '2026-01-15',
}

const VISA = {
  id: 'visa',
  name: 'Visa',
  kind: 'credit_card' as const,
  balance: 500_000,
  monthlyPayment: 200_000,
  annualRateEA: 0.28,
  cutoffDay: 15,
  paymentDay: 5,
  cardLast4: '4321',
  extraPayments: [],
  active: true,
}

const NU = { ...VISA, id: 'nu', name: 'Nu', cardLast4: '1111' }

function observation(overrides: Partial<TransactionObservation> = {}): TransactionObservation {
  return {
    issuerId: 'daviplata',
    type: 'purchase',
    direction: 'expense',
    amount: 45_900,
    currency: 'COP',
    occurredAtISO: TODAY,
    dateSource: 'message',
    merchant: 'D1',
    accountLast4: '4567',
    accountLast4Provenance: 'account',
    isInstallment: false,
    confidence: 0.9,
    evidence: { amount: { start: 0, end: 10 } },
    warnings: [],
    ...overrides,
  }
}

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return {
    kind: 'expense',
    title: 'D1',
    amount: 45_900,
    frequency: 'once',
    startDateISO: TODAY,
    category: 'Mercado',
    pocketId: 'operating',
    provenance: {
      kind: 'explicit',
      title: 'explicit',
      amount: 'explicit',
      frequency: 'default',
      startDate: 'explicit',
      category: 'explicit',
      pocket: 'default',
    },
    ambiguousAmount: false,
    ...overrides,
  }
}

function source(
  overrides: Partial<TransactionObservation> = {},
  meta: {
    id?: string
    createdAtISO?: string
    status?: InboxItem['status']
    extraCard?: boolean
  } = {},
) {
  const value = observation(overrides)
  const result: EngineResult = {
    status: 'accepted',
    observation: value,
    draft: draft({
      amount: value.amount,
      title: value.merchant ?? value.payer ?? 'Movimiento',
    }),
    confidence: value.confidence,
    identity: { strongKey: 'strong-1', softKey: 'soft-1' },
  }
  const item: InboxItem = {
    id: meta.id ?? 'item-1',
    createdAtISO: meta.createdAtISO ?? `${TODAY}T12:00:00.000Z`,
    source: 'notification',
    rawPreview: 'D1 por $45.900',
    result,
    status: meta.status ?? 'pending',
  }
  return {
    item,
    view: resolveInboxAction(item, {
      debts: meta.extraCard === true ? [VISA, NU] : [VISA],
      pockets: [NEQUI],
      anchorDateISO: ANCHOR,
    }),
  }
}

describe('buildInboxPrompt', () => {
  test('describes the amount, merchant and pocket without leaving the private copy', () => {
    const prompt = buildInboxPrompt(source())
    expect(prompt).not.toBeNull()
    expect(prompt?.title).toBe('Gasto · $45.900')
    expect(prompt?.text).toBe('D1 · Se descontará de «Nequi»')
    expect(prompt?.detail).toBe('5 Dic 2026 · Daviplata')
    expect(prompt?.publicTitle).toBe('SanQuincena')
    expect(prompt?.publicText).toBe('Tienes un movimiento por confirmar')
    expect(prompt?.publicText).not.toContain('45.900')
  })

  test('falls back to the operating pocket when no account ending matches', () => {
    const prompt = buildInboxPrompt(
      source({ accountLast4: undefined, accountLast4Provenance: undefined }),
    )
    expect(prompt?.text).toBe('D1 · Se descontará del bolsillo operativo')
  })

  test('announces an income as a sum', () => {
    const prompt = buildInboxPrompt(
      source({ type: 'income', direction: 'income', merchant: undefined, payer: 'Nomina' }),
    )
    expect(prompt?.title).toBe('Ingreso · $45.900')
    expect(prompt?.text).toBe('Nomina · Se sumará a «Nequi»')
  })

  test('keeps history-only movements explicit about the balance', () => {
    const prompt = buildInboxPrompt(source({ occurredAtISO: '2026-11-20' }))
    expect(prompt?.text).toBe('D1 · Solo historial · tu saldo no cambia')
  })

  test('names the card and the installments of a matched credit purchase', () => {
    const prompt = buildInboxPrompt(
      source({
        accountLast4: '4321',
        accountLast4Provenance: 'credit',
        cardKind: 'credit',
        installmentsCount: 3,
      }),
    )
    expect(prompt?.text).toBe('D1 · Se cargará a Visa · 3 cuotas')
  })

  test('returns null for review items and unmatched card purchases', () => {
    expect(
      buildInboxPrompt(
        source(
          { accountLast4: '9999', accountLast4Provenance: 'credit', cardKind: 'credit' },
          { id: 'unmatched', extraCard: true },
        ),
      ),
    ).toBeNull()
    expect(buildInboxPrompt(source({}, { status: 'review' }))).toBeNull()
  })
})

describe('inboxPromptEffect', () => {
  test('summarises the balance effect for the in-app card', () => {
    expect(inboxPromptEffect(source().view)).toBe('Se descontará de «Nequi»')
  })
})

describe('buildInboxPromptBatch', () => {
  test('groups several movements into one summary, newest first', () => {
    const batch = buildInboxPromptBatch([
      source({}, { id: 'old', createdAtISO: '2026-12-05T08:00:00.000Z' }),
      source(
        { amount: 120_000, merchant: 'Exito' },
        { id: 'new', createdAtISO: '2026-12-05T18:00:00.000Z' },
      ),
      source({}, { id: 'ignored', status: 'ignored' }),
    ])
    expect(batch?.prompts.map((prompt) => prompt.itemId)).toEqual(['new', 'old'])
    expect(batch?.summary.title).toBe('2 movimientos por confirmar')
    expect(batch?.summary.publicText).toBe('2 movimientos por confirmar')
    expect(batch?.summary.lines).toEqual([
      'Gasto · $120.000 · Exito · Se descontará de «Nequi»',
      'Gasto · $45.900 · D1 · Se descontará de «Nequi»',
    ])
  })

  test('uses the singular copy and dedupes repeated ids', () => {
    const batch = buildInboxPromptBatch([source(), source()])
    expect(batch?.prompts).toHaveLength(1)
    expect(batch?.summary.title).toBe('1 movimiento por confirmar')
  })

  test('keeps only the newest copy of a repeated id', () => {
    const batch = buildInboxPromptBatch([
      source(
        { amount: 10_000, merchant: 'Viejo' },
        { id: 'dup', createdAtISO: '2026-12-05T08:00:00.000Z' },
      ),
      source(
        { amount: 20_000, merchant: 'Nuevo' },
        { id: 'dup', createdAtISO: '2026-12-05T18:00:00.000Z' },
      ),
    ])
    expect(batch?.prompts).toHaveLength(1)
    expect(batch?.prompts[0]?.title).toBe('Gasto · $20.000')
    expect(batch?.prompts[0]?.text).toContain('Nuevo')
    expect(batch?.summary.title).toBe('1 movimiento por confirmar')
  })

  test('never leaks the amount, merchant or pocket to the lock-screen copy', () => {
    const batch = buildInboxPromptBatch([
      source({}, { id: 'expense' }),
      source(
        { type: 'income', direction: 'income', merchant: undefined, payer: 'Nomina' },
        { id: 'income' },
      ),
      source({ type: 'withdrawal', merchant: 'Cajero' }, { id: 'withdrawal' }),
      source({ type: 'refund', direction: 'income', merchant: 'Tienda' }, { id: 'refund' }),
    ])
    expect(batch?.prompts).toHaveLength(4)
    for (const prompt of batch?.prompts ?? []) {
      expect(prompt.publicTitle).toBe('SanQuincena')
      expect(prompt.publicText).toBe('Tienes un movimiento por confirmar')
      expect(prompt.publicTitle).not.toContain(prompt.title)
      for (const secret of ['45.900', 'D1', 'Nomina', 'Cajero', 'Tienda', 'Nequi']) {
        expect(prompt.publicTitle).not.toContain(secret)
        expect(prompt.publicText).not.toContain(secret)
      }
    }
    expect(batch?.summary.publicText).toBe('4 movimientos por confirmar')
  })

  test('returns null when nothing is eligible', () => {
    expect(buildInboxPromptBatch([])).toBeNull()
    expect(buildInboxPromptBatch([source({}, { status: 'review' })])).toBeNull()
  })
})
