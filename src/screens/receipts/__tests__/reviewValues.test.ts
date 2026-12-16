import { describe, expect, test } from 'bun:test'
import {
  analyzeMessage,
  bankAmountOptions,
  reviewedBankResult,
} from '../../../domain/inbox/pipeline'
import { bankReviewState, cashEffectCopy, duplicateCopy, registerLabel } from '../../inbox/bankCopy'
import { confirmedDraft, mergeReview, type ReviewEdits, reviewErrors } from '../reviewValues'

const anchor = '2026-12-05'
const reading = {
  title: 'Tienda',
  kind: 'expense',
  amount: 20000,
  date: '2026-12-04',
  category: 'Hogar',
  pocketId: 'operating',
} as const

describe('Revisión de mensajes y comprobantes', () => {
  const defaults = (title: string) => {
    if (title === 'Tienda') return { category: 'Mercado', pocketId: 'ahorros' }
    if (title === 'Taxi') return { category: 'Transporte' }
    return undefined
  }
  test('al cambiar el comercio recalcula las sugerencias sobre la lectura original', () => {
    const initial = mergeReview(reading, {}, anchor, defaults)
    expect(initial).toMatchObject({ category: 'Mercado', pocketId: 'ahorros' })
    expect(confirmedDraft(initial, {}).provenance).toMatchObject({
      category: 'default',
      pocket: 'default',
    })
    expect(mergeReview(reading, { title: 'Taxi' }, anchor, defaults)).toMatchObject({
      category: 'Transporte',
      pocketId: reading.pocketId,
    })
    expect(mergeReview(reading, { title: 'Otro' }, anchor, defaults)).toMatchObject({
      ...reading,
      title: 'Otro',
    })
  })
  test('respeta cada corrección, incluso quitar la categoría o elegir otro bolsillo', () => {
    expect(mergeReview(reading, { pocketId: 'manual' }, anchor, defaults)).toMatchObject({
      category: 'Mercado',
      pocketId: 'manual',
    })
    const edits = { title: 'Taxi', category: '', pocketId: 'manual' }
    const draft = confirmedDraft(mergeReview(reading, edits, anchor, defaults), edits)
    expect(draft).toMatchObject({
      ...edits,
      provenance: { category: 'explicit', pocket: 'explicit' },
    })
  })
  test('no aplica sugerencias de gastos a un ingreso detectado o corregido', () => {
    const income = { ...reading, kind: 'income' } as const
    expect(mergeReview(reading, { kind: 'income' }, anchor, defaults)).toMatchObject(income)
    expect(mergeReview(income, { kind: 'expense' }, anchor, defaults)).toMatchObject(reading)
  })
  const analyze = (body: string) =>
    analyzeMessage({ id: 'x', source: 'paste', body, receivedAtISO: anchor }, { todayISO: anchor })
  test('bandeja y asistente envían los montos ambiguos al editor antes de confirmar', () => {
    const result = analyze('Bancolombia: Compraste COP45.000 en EXITO')
    if (result.status !== 'accepted') throw Error('Se esperaba una compra')
    expect(bankReviewState(result, false)).toBe('ready')
    expect(
      bankReviewState(
        {
          ...result,
          status: 'review',
          reason: 'external_transfer',
          observation: { ...result.observation, warnings: ['amount_ambiguous'] },
        },
        false,
      ),
    ).toBe('chooseAmount')
    expect(
      bankReviewState({ ...result, status: 'review', reason: 'ambiguous_amount' }, false),
    ).toBe('chooseAmount')
    expect(bankReviewState(analyze('Bancolombia: Compraste USD45 en EXITO'), true)).toBe('blocked')
    const payment = analyze('Bancolombia: Pagaste tu tarjeta de credito *1234 por COP45.000')
    expect(bankReviewState(payment, false)).toBe('blocked')
    expect(bankReviewState(payment, true)).toBe('ready')
  })
  test('el efecto de saldo y la acción coinciden con los datos editados', () => {
    expect(cashEffectCopy('income', true, 45000, 'Ahorro')).toContain('$45.000 a «Ahorro»')
    expect(cashEffectCopy('expense', true, 12000)).toContain('$12.000 del bolsillo operativo')
    expect(cashEffectCopy('expense', true, 0)).not.toContain('$0')
    expect(cashEffectCopy('income', false, 45000)).toContain('Tu saldo no cambiará')
    expect(registerLabel('income', true, false, false)).toBe('Registrar ingreso')
    expect(registerLabel('expense', true, false, false)).toBe('Registrar y pagar')
    expect(registerLabel('expense', false, true, false)).toBe('Cargar a tarjeta')
    expect(registerLabel('expense', false, false, true)).toBe('Registrar pago')
    expect(registerLabel('expense', false, false, false)).toBe('Solo historial')
    expect(
      duplicateCopy({
        sourceKind: 'assistant',
        sourceId: '1',
        amount: -15000,
        occurredAtISO: anchor,
        recordedAtISO: anchor,
        partyKey: 'tienda',
      }),
    ).toContain('desde el asistente')
  })
  test('las correcciones de bandeja actualizan el borrador y la identidad sin modificar la lectura', () => {
    const result = analyze('Bancolombia: Compraste COP45.000 en EXITO')
    const edits: ReviewEdits = {
      amount: 12000,
      title: 'Reembolso',
      kind: 'income',
      date: '2026-12-03',
    }
    const draft = confirmedDraft(mergeReview(reading, edits, anchor), edits)
    expect(reviewedBankResult(result, draft)).toMatchObject({
      draft,
      observation: {
        direction: 'income',
        amount: 12000,
        merchant: 'Reembolso',
        occurredAtISO: '2026-12-03',
      },
      identity: { strongKey: 'bancolombia:income:12000:::2026-12-03:reembolso' },
    })
    expect(result).toMatchObject({ observation: { amount: 45000 } })
    expect(reviewedBankResult(result, { ...draft, amount: 0 })).toBeUndefined()
    expect(reviewedBankResult(result, { ...draft, frequency: 'monthly' })).toBeUndefined()
    expect(reviewedBankResult(result, { ...draft, startDateISO: '2026-02-30' })).toBeUndefined()
    expect(
      reviewedBankResult(analyze('Bancolombia: Compraste USD45 en EXITO'), draft),
    ).toBeUndefined()
    expect(reviewedBankResult(analyze('Tu código de verificación es 12345'), draft)).toBeUndefined()
  })
  test('un pago de tarjeta mantiene su destino sin convertirse en gasto o ingreso', () => {
    const result = analyze('Bancolombia: Pagaste tu tarjeta de credito *1234 por COP45.000')
    const edits: ReviewEdits = { amount: 24000, kind: 'income' }
    const corrected = reviewedBankResult(
      result,
      confirmedDraft(mergeReview(reading, edits, anchor), edits),
    )
    expect(corrected).toMatchObject({
      status: 'review',
      observation: {
        type: 'card_payment',
        accountLast4: '1234',
        direction: 'expense',
        amount: 24000,
      },
    })
    expect(corrected).not.toHaveProperty('draft')
  })
  test('al releer solo se actualizan los campos sin corregir, incluso si se borró un dato', () => {
    const edits: ReviewEdits = {
      title: 'Mi tienda',
      amount: 0,
      category: '',
      kind: 'income',
      pocketId: 'remunerated',
      useMatchedCard: false,
    }
    const fresh = { ...reading, title: 'Nombre automático', amount: 15000, date: '2026-12-09' }
    expect(mergeReview(fresh, edits, anchor)).toEqual({
      ...edits,
      date: fresh.date,
      affectsCash: true,
    })
  })
  test('la fecha efectiva determina el saldo solo mientras no se haya elegido manualmente', () => {
    expect(mergeReview(reading, {}, anchor).affectsCash).toBe(false)
    expect(mergeReview(reading, { date: anchor }, anchor).affectsCash).toBe(true)
    expect(mergeReview(reading, { date: anchor, affectsCash: false }, anchor).affectsCash).toBe(
      false,
    )
    expect(mergeReview(reading, { affectsCash: true }, anchor).affectsCash).toBe(true)
  })
  test('nombre, monto y fecha se validan independientemente', () => {
    const values = mergeReview(reading, { title: ' ', amount: 0, date: '2026-02-30' }, anchor)
    expect(Object.keys(reviewErrors(values))).toEqual(['title', 'amount', 'date'])
    expect(reviewErrors({ ...values, ...reading })).toEqual({})
    expect(reviewErrors({ ...values, ...reading, amount: NaN }).amount).toBeDefined()
  })
  test('se registran las correcciones y su procedencia, incluso si se eligió el mismo valor', () => {
    const edits: ReviewEdits = { title: '  Mercado  ', amount: 20000, date: anchor }
    const draft = confirmedDraft(mergeReview(reading, edits, anchor), edits)
    expect(draft).toMatchObject({
      title: 'Mercado',
      amount: 20000,
      startDateISO: anchor,
      frequency: 'once',
      provenance: {
        title: 'explicit',
        amount: 'explicit',
        startDate: 'explicit',
        kind: 'default',
        category: 'default',
        pocket: 'default',
      },
    })
  })
  test('las opciones de monto excluyen saldo, fecha y terminación de cuenta', () => {
    expect(
      bankAmountOptions(
        'Bancolombia: Compraste COP45.000 y COP32.000 con tu tarjeta *1234 el 06/12/2026. Saldo disponible $890.000',
        anchor,
      ),
    ).toEqual([45000, 32000])
  })
})
