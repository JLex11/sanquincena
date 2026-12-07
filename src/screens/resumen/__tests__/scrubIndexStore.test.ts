import { describe, expect, test } from 'bun:test'
import { createScrubIndexStore } from '../scrubIndexStore'

describe('scrub index store', () => {
  test('starts with no selected day', () => {
    const store = createScrubIndexStore()

    expect(store.getSnapshot()).toBeNull()
  })

  test('notifies on changes and stays quiet when the index repeats', () => {
    const store = createScrubIndexStore()
    let notifications = 0
    const unsubscribe = store.subscribe(() => {
      notifications += 1
    })

    store.set(3)
    expect(store.getSnapshot()).toBe(3)
    expect(notifications).toBe(1)

    store.set(3)
    expect(store.getSnapshot()).toBe(3)
    expect(notifications).toBe(1)

    store.set(null)
    expect(store.getSnapshot()).toBeNull()
    expect(notifications).toBe(2)

    store.set(null)
    expect(store.getSnapshot()).toBeNull()
    expect(notifications).toBe(2)

    unsubscribe()
    store.set(4)
    expect(store.getSnapshot()).toBe(4)
    expect(notifications).toBe(2)
  })

  test('truncates fractional indexes before comparing them', () => {
    const store = createScrubIndexStore()
    let notifications = 0
    store.subscribe(() => {
      notifications += 1
    })

    store.set(2.9)
    expect(store.getSnapshot()).toBe(2)
    expect(notifications).toBe(1)

    store.set(2.1)
    expect(store.getSnapshot()).toBe(2)
    expect(notifications).toBe(1)

    store.set(-3.7)
    expect(store.getSnapshot()).toBe(-3)
    expect(notifications).toBe(2)

    store.set(null)
    expect(store.getSnapshot()).toBeNull()
    expect(notifications).toBe(3)
  })

  test('removing one listener keeps the others subscribed', () => {
    const store = createScrubIndexStore()
    let first = 0
    let second = 0
    const unsubscribeFirst = store.subscribe(() => {
      first += 1
    })
    store.subscribe(() => {
      second += 1
    })

    store.set(1)
    expect(first).toBe(1)
    expect(second).toBe(1)

    unsubscribeFirst()
    store.set(2)
    expect(first).toBe(1)
    expect(second).toBe(2)
  })
})
