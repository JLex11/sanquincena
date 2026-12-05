import { describe, expect, test } from 'bun:test'
import { foldMessage } from '../fold'

describe('foldMessage', () => {
  test('preserves offsets and structural punctuation', () => {
    const text = 'Bancolombia: Compraste COP3.200,00 *1234 el 02/09/2026 a las 17:47'
    const folded = foldMessage(text)

    expect(folded.length).toBe(text.length)
    expect(folded).toContain('*1234')
    expect(folded).toContain('02/09/2026')
    expect(folded).toContain('17:47')
    expect(folded).toContain('cop3.200,00')
  })

  test('folds Spanish accents without changing length', () => {
    const text = 'Nómina · EMPRESA'
    const folded = foldMessage(text)

    expect(folded).toBe('nomina · empresa')
    expect(folded.length).toBe(text.length)
  })

  test('folds uppercase accents', () => {
    const text = 'NÓMINA · EMPRESA'
    expect(foldMessage(text)).toBe('nomina · empresa')
  })
})
