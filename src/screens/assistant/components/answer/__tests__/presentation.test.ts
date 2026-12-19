import './mockNitro'
import { expect, mock, test } from 'bun:test'
import { isValidElement } from 'react'
import type { PresentationBlock } from '../../../../../domain/assistantViews'
import { createSampleFinancialState } from '../../../../../domain/backup'
import { interpretChatMessage } from '../../../../../domain/chat/interpret'
import { projectCashFlow } from '../../../../../domain/projection'

mock.module('../../../../receipts/useReceiptImage', () => ({ useReceiptImage: () => undefined }))
const { AnswerCard } = await import('../AnswerCard')
const { PresentationBlocks } = await import('../PresentationBlocks')

test('a deterministic salary query reaches the registered card with only local data references', () => {
  const todayISO = '2026-12-18'
  const state = createSampleFinancialState(todayISO)
  const projection = projectCashFlow(state, {
    startDateISO: todayISO,
    horizonDays: 210,
    includeTimelineEvents: true,
  })
  const { answer } = interpretChatMessage('como se reparte mi salario', {
    todayISO,
    state,
    projection,
  })
  if (!answer) throw new Error('Falta la respuesta de salario')
  const card = AnswerCard({ answer })
  if (!isValidElement<{ children: (enabled: boolean) => unknown }>(card))
    throw new Error('Falta la tarjeta')
  const rendered = card.props.children(true)
  if (!isValidElement<{ blocks: readonly PresentationBlock[]; answer: unknown }>(rendered))
    throw new Error('Falta el contenido')
  expect(rendered.props.answer).toBe(answer)
  expect(rendered.props.blocks.map((b) => b.source)).toEqual([
    'income.monthly',
    'income.distribution',
    'income.rows',
    'income.surplus',
  ])
})

test('rendering follows the validated source order and skips omitted slots', () => {
  const seen: string[] = []
  const nodes = PresentationBlocks({
    blocks: [
      { type: 'financialHero', source: 'netWorth.total' },
      { type: 'metricGrid', source: 'netWorth.metrics' },
    ],
    slots: {
      'netWorth.metrics': () => seen.push('grid'),
      'metric.caption': () => seen.push('caption'),
      'netWorth.total': () => seen.push('total'),
    },
  })
  expect(seen).toEqual(['total', 'grid'])
  expect(nodes.map((node) => node.key)).toEqual(['netWorth.total', 'netWorth.metrics'])
})
