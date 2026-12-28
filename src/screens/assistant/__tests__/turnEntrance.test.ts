import '../components/answer/__tests__/mockNitro'
import { describe, expect, test } from 'bun:test'

const { shouldAnimateTurnEntrance } = await import('../components/TurnEntrance')

describe('shouldAnimateTurnEntrance', () => {
  test('animates a new enabled turn not yet seen', () => {
    const seen = new Set<string>(['turn-old'])
    expect(shouldAnimateTurnEntrance('turn-new', true, seen)).toBe(true)
  })

  test('does not animate a turn that was already seen (recycle or re-render)', () => {
    const seen = new Set<string>(['turn-1'])
    expect(shouldAnimateTurnEntrance('turn-1', true, seen)).toBe(false)
  })

  test('does not animate disabled (archived read-only) turns', () => {
    const seen = new Set<string>()
    expect(shouldAnimateTurnEntrance('turn-new', false, seen)).toBe(false)
  })
})
