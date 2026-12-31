import { expect, test } from 'bun:test'
import { createChatWarmup, warmChatEngine } from '../interpret'

test('a partial chat warmup can be abandoned without marking the date complete', () => {
  const date = '2031-05-09'
  const abandoned = createChatWarmup(date)
  expect(abandoned()).toBe(true)
  const retry = createChatWarmup(date)
  for (let i = 0; i < 7; i++) expect(retry()).toBe(true)
  expect(retry()).toBe(false)
  expect(createChatWarmup(date)()).toBe(false)
  expect(abandoned()).toBe(false)
})

test('date changes refresh the parser and synchronous warmup completes the same work', () => {
  warmChatEngine('2031-05-10')
  expect(createChatWarmup('2031-05-10')()).toBe(false)
  expect(createChatWarmup('2031-05-11')()).toBe(true)
})
