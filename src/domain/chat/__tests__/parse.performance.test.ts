import { describe, expect, test } from 'bun:test'
import { parseChatMessage } from '../parse'

const TODAY = '2026-12-05'

const PHRASE =
  'me pagaron el salario de la quincena y gaste 45 mil en el almuerzo con mis amigos ayer en el restaurante de la esquina luego pague el arriendo de 1.200.000 que vence cada mes y compre mercado por 350 mil pesos '

function padTo(text: string, size: number): string {
  let out = ''
  while (out.length < size) out += text
  out = out.slice(0, size)
  const lastSpace = out.lastIndexOf(' ')
  return lastSpace > size - 40 ? out.slice(0, lastSpace) : out
}

describe('parseChatMessage — caracterización de tamaños y bordes', () => {
  test('empty, whitespace, one character and emoji stay unknown', () => {
    for (const input of ['', '   ', 'a', '🍔', '¿?']) {
      const result = parseChatMessage(input, { todayISO: TODAY })
      expect(result.intent).toBe('unknown')
      expect(result.candidates).toEqual([])
    }
    expect(parseChatMessage('a', { todayISO: TODAY }).normalized).toBe('a')
    expect(parseChatMessage('🍔', { todayISO: TODAY }).normalized).toBe('')
  })

  test('a 1.86 KB message keeps its entities and three candidates', () => {
    const result = parseChatMessage(padTo(PHRASE, 1860), { todayISO: TODAY })
    expect(result.intent).toBe('create_movement')
    expect(result.candidates).toHaveLength(3)
    expect(result.normalized.length).toBe(1856)
    expect(result.entities.categories.length).toBe(53)
    expect(result.entities.amounts.length).toBe(26)
    expect(result.entities.dates.length).toBe(9)
    expect(result.entities.frequencies.length).toBe(9)
    expect(result.entities.kind).toEqual({ start: 0, end: 10, kind: 'income' })
    expect(result.candidates[0]?.draft.amount).toBe(1_200_000)
    expect(result.candidates[0]?.draft.frequency).toBe('monthly')
  })

  test('a 10 KB message scales with the same shape and picks the largest amount', () => {
    const result = parseChatMessage(padTo(PHRASE, 10_240), { todayISO: TODAY })
    expect(result.intent).toBe('create_movement')
    expect(result.candidates).toHaveLength(3)
    expect(result.normalized.length).toBe(10_239)
    expect(result.entities.categories.length).toBe(293)
    expect(result.entities.amounts.length).toBe(146)
    expect(result.entities.dates.length).toBe(49)
    expect(result.candidates[0]?.draft.amount).toBe(1_200_000)
  })

  test('accents and emoji do not change the parsed intent', () => {
    const plain = parseChatMessage('gaste 45 mil en almuerzo ayer', { todayISO: TODAY })
    const accented = parseChatMessage('GASTÉ 45 MIL EN ALMUERZO 🍔 AYER', { todayISO: TODAY })
    expect(accented.intent).toBe(plain.intent)
    expect(accented.candidates[0]?.draft.kind).toBe(plain.candidates[0]?.draft.kind)
    expect(accented.candidates[0]?.draft.amount).toBe(plain.candidates[0]?.draft.amount)
  })

  test('repeated calls are deterministic', () => {
    const text = padTo(PHRASE, 1860)
    const first = parseChatMessage(text, { todayISO: TODAY })
    const second = parseChatMessage(text, { todayISO: TODAY })
    expect(JSON.stringify(second)).toBe(JSON.stringify(first))
  })
})
