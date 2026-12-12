import { expect, test } from 'bun:test'
import { LocalInferenceQueue } from '../localInferenceQueue'

test('chat passes pending background jobs and failures release the next request', async () => {
  const queue = new LocalInferenceQueue()
  const order: string[] = []
  const first = queue.enqueue(false, async () => {
    order.push('ocr')
    throw new Error('timeout')
  })
  const inbox = queue.enqueue(false, async () => {
    order.push('inbox')
    return 'inbox'
  })
  const chat = queue.enqueue(true, async () => {
    order.push('chat')
    return 'chat'
  })
  expect(await Promise.all([first, inbox, chat])).toEqual([null, 'inbox', 'chat'])
  expect(order).toEqual(['ocr', 'chat', 'inbox'])
})

test('clearing pending requests resolves them without starting inference', async () => {
  const queue = new LocalInferenceQueue()
  const running = queue.enqueue(false, async () => 'running')
  const pending = queue.enqueue(true, async () => 'unexpected')
  queue.clear()
  expect(await Promise.all([running, pending])).toEqual(['running', null])
})
