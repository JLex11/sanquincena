import { describe, expect, test } from 'bun:test'
import { stripComments, tokenizeTs } from './helpers'

describe('tokenizeTs', () => {
  test('advances past a hash inside a regex literal', () => {
    const source = 'const pattern = /#/; const after = 1'
    const tokens = tokenizeTs(source)

    expect(tokens.map((token) => token.text)).toContain('after')
    expect(tokens.every((token) => token.text.length > 0)).toBe(true)
  })

  test('blanks the hash when stripping comments', () => {
    expect(stripComments('const pattern = /#/')).toBe('const pattern = / /')
  })

  test('keeps private identifiers intact', () => {
    const tokens = tokenizeTs('class A { #field = 1 }')

    expect(tokens.map((token) => token.text)).toContain('#field')
  })
})
