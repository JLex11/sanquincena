import { describe, expect, test } from 'bun:test'
import { LOCAL_MODEL_SYSTEM_PROMPT } from '../../domain/localModel/contract'
import { systemPromptV3 } from '../../domain/localModel/v3'
import { DEFAULT_LOCAL_MODEL_FILENAME } from '../../storage/localModelRepository'
import { installedModelRuntime } from '../localModelRuntime'

describe('installed model contract', () => {
  const current = installedModelRuntime(DEFAULT_LOCAL_MODEL_FILENAME)

  test('only shortens the v3.1 inference input for matching tasks', () => {
    const message =
      '[INBOX] today=2026-05-22 issuer=nu\nCompra aprobada en HOMECENTER por COP 355,000.00.'
    const prompt = `${message} Si no reconoces este movimiento avisanos.`
    expect(current.preparePrompt('INBOX', prompt)).toBe(message)
    expect(current.preparePrompt('CHAT', prompt)).toBe(prompt)
    expect(installedModelRuntime('v2.gguf').preparePrompt('INBOX', prompt)).toBe(prompt)
  })

  test('keeps the older prompt and object contract until the verified install replaces it', () => {
    const legacy = installedModelRuntime('sanquincena-gemma3-270m-v2-q8_0.gguf')
    expect(legacy.systemPrompt).toBe(LOCAL_MODEL_SYSTEM_PROMPT)
    expect(legacy.decode('CHAT', '{"intent":"unknown"}')).toBe('{"intent":"unknown"}')
    expect(current.systemPrompt).toBe(systemPromptV3('v31'))
  })

  test('expands positional output for the existing fallbacks and miss collector', () => {
    expect(JSON.parse(current.decode('CHAT', '[1,45000,2,"Almuerzo"]')!)).toEqual({
      intent: 'create_movement',
      kind: 'expense',
      amount: 45000,
      category: 'Comida',
      title: 'Almuerzo',
    })
    expect(JSON.parse(current.decode('CHAT', '[11,null,60]')!)).toMatchObject({ horizonDays: 60 })
    expect(JSON.parse(current.decode('INBOX', '[0,2]')!)).toEqual({
      status: 'reject',
      reason: 'marketing',
    })
    expect(JSON.parse(current.decode('RECEIPT', '[0,10]')!)).toEqual({
      status: 'reject',
      reason: 'no_amount',
    })
  })

  test('rejects invalid, incomplete and cross-task predictions', () => {
    expect(current.decode('CHAT', '[1,')).toBeNull()
    expect(current.decode('INBOX', '[0,10]')).toBeNull()
    expect(current.decode('RECEIPT', '[0,2]')).toBeNull()
    expect(current.decode('INBOX', '{"status":"reject","reason":"marketing"}')).toBeNull()
  })
})
