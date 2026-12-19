import './mockNitro'
import { expect, mock, test } from 'bun:test'
import { isValidElement } from 'react'
import type { CompoundAnswerProps } from '../CompoundAnswer'
import type { AnswerHandlers } from '../types'

mock.module('../../../../receipts/useReceiptImage', () => ({ useReceiptImage: () => undefined }))
const { AnswerCard } = await import('../AnswerCard')
const { CompoundAnswer, CompoundDetails } = await import('../CompoundAnswer')
const { AnswerFrame } = await import('../answerParts')
const { PresentationBlocks } = await import('../PresentationBlocks')

const answer: CompoundAnswerProps['answer'] = {
  kind: 'compound',
  title: 'Tu resumen',
  answers: [
    { kind: 'events', title: 'Pagos', events: [], hasMore: false, filter: {} },
    {
      kind: 'metric',
      title: 'Saldo',
      amount: 3000,
      caption: '',
      overline: 'Hoy',
      filter: {},
      detail: {
        kind: 'balance',
        rows: [
          { label: 'A', amount: 1000 },
          { label: 'B', amount: 2000 },
        ],
      },
    },
  ],
}

function propsFor(readOnly: boolean) {
  const card = AnswerCard({
    answer,
    readOnly,
    onSuggestion: () => {},
    onMarkPaid: () => {},
    onUndoEventPaid: () => {},
    onOpenFilter: () => {},
  })
  if (!isValidElement<CompoundAnswerProps>(card)) throw new Error('Falta la tarjeta compuesta')
  expect(card.type).toBe(CompoundAnswer)
  return card.props
}

test('one frame presents a combined model with no eager child cards', () => {
  const props = propsFor(false)
  const frame = CompoundAnswer({
    ...props,
    renderSection: () => {
      throw new Error('Detalle montado sin solicitarlo')
    },
  })
  expect(frame.type).toBe(AnswerFrame)
  expect(frame.props.title).toBe(props.model.title)
  expect(props.blocks.some((b) => b.source === 'compound.details')).toBe(true)
  const rendered = PresentationBlocks(frame.props.children.props)
  expect(rendered.map((node) => node.key)).toEqual(props.blocks.map((block) => block.source))
  for (const node of rendered) expect(isValidElement(node.props.children)).toBe(true)
})

test('comparisons share one scale and fall back to amounts for negative values or all zeros', () => {
  function ratios(amounts: number[]) {
    const props = propsFor(false)
    const model = {
      ...props.model,
      comparison: amounts.map((amount) => ({ label: 'Monto', amount })),
    }
    const frame = CompoundAnswer({ ...props, model })
    const rows = frame.props.children.props.slots['compound.comparison']()
    const rendered = rows.type(rows.props)
    return rendered.props.children.map(
      (row: { props: { children: Array<{ props: { ratio: number } } | null> } }) =>
        row.props.children[1]?.props.ratio,
    )
  }
  expect(ratios([3000, 0, 750])).toEqual([1, 0, 0.25])
  expect(ratios([-1000, 3000])).toEqual([undefined, undefined])
  expect(ratios([0, 0])).toEqual([undefined, undefined])
})

test('long captions get their own line and a full-width cell without duplicate text', () => {
  const props = propsFor(false)
  const caption = 'Podrías comprarlo a partir del 30 de noviembre de 2027'
  const model = {
    ...props.model,
    metrics: [
      { label: 'Compra', amount: 1000, caption },
      { label: 'Saldo', amount: 500 },
    ],
  }
  const frame = CompoundAnswer({ ...props, model })
  const grid = frame.props.children.props.slots['compound.metrics']()
  const rendered = grid.type(grid.props)
  expect(rendered.props.children.filter(Boolean)).toHaveLength(2)
  const cell = rendered.props.children[0].props.children[0]
  expect(cell.props.children[0].props.children.props.caption).toBeUndefined()
  expect(cell.props.children[1].props.text).toBe(caption)
})

test('the picker opens only the requested native card, switches details and closes', () => {
  const props = propsFor(false)
  const model = {
    ...props.model,
    details: [
      { index: 0, label: 'Pagos' },
      { index: 1, label: 'Saldo' },
    ],
  }
  const seen: unknown[] = []
  let selected: number | undefined
  function draw() {
    const picker = CompoundDetails({
      ...props,
      model,
      selected,
      onSelect: (index) => {
        selected = index
      },
      renderSection: (section) => {
        seen.push(section)
        return props.renderSection(section)
      },
    })
    return picker.props.children[1].props.children
  }
  const initial = draw()
  expect(seen).toEqual([])
  initial[0].props.onPress()
  const payments = draw()
  expect(seen).toEqual([answer.answers[0]])
  payments[1].props.onPress()
  const balance = draw()
  expect(balance[0].props.variant).toBe('subtle')
  expect(balance[1].props.variant).toBe('tonal')
  expect(balance[1].props.title).toBe('Ocultar Saldo')
  balance[1].props.onPress()
  draw()
  expect(seen).toEqual(answer.answers)
})

test('child cards have no turn-level writes or suggestions', () => {
  const first = propsFor(false).renderSection(answer.answers[0]!)
  if (!isValidElement<AnswerHandlers & { answer: unknown }>(first))
    throw new Error('Faltan los pagos')
  expect(first.props.answer).toBe(answer.answers[0])
  expect(first.props.onOpenFilter).toBeDefined()
  expect(first.props.onSuggestion).toBeUndefined()
  expect(first.props.onMarkPaid).toBeUndefined()
  expect(first.props.onUndoEventPaid).toBeUndefined()
})

test('balance selection is local to the active turn and disabled for history', () => {
  for (const readOnly of [false, true]) {
    const child = propsFor(readOnly).renderSection(answer.answers[1]!)
    if (!isValidElement<{ children: (enabled: boolean) => unknown }>(child))
      throw new Error('Falta el saldo')
    const balance = readOnly ? child : child.props.children(true)
    if (!isValidElement<{ blocks: CompoundAnswerProps['blocks'] }>(balance))
      throw new Error('Faltan bloques')
    expect(balance.props.blocks[0]?.source).toBe(readOnly ? 'metric.summary' : 'balance.selection')
  }
})
