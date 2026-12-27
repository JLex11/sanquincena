import { describe, expect, test } from 'bun:test'
import { createGeminiClient, type FetchLike, type FetchResponseLike } from '../geminiClient'

const CONTEXT = {
  text: 'cuánto gasté en Rappi antier',
  todayISO: '2026-12-27',
  pockets: [{ name: 'Principal', isOperating: true }],
  debtNames: [],
  goalNames: [],
}

function jsonResponse(body: unknown, status = 200): FetchResponseLike {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
  }
}

describe('createGeminiClient', () => {
  test('sends API key in x-goog-api-key header and parses valid JSON output', async () => {
    let capturedUrl = ''
    let capturedHeaders: Record<string, string> | undefined
    const mockFetch: FetchLike = async (url, init) => {
      capturedUrl = url
      capturedHeaders = init?.headers as Record<string, string>
      return jsonResponse({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    kind: 'query',
                    query: { queryKind: 'movements', search: 'Rappi', movementKind: 'expense' },
                  }),
                },
              ],
            },
          },
        ],
      })
    }

    const client = createGeminiClient(mockFetch)
    const result = await client.inferChat({
      apiKey: 'AIza-secret-key',
      model: 'gemini-3.5-flash-lite',
      context: CONTEXT,
    })

    expect(capturedUrl).not.toContain('AIza-secret-key')
    expect(capturedUrl).toContain('gemini-3.5-flash-lite:generateContent')
    expect(capturedHeaders?.['x-goog-api-key']).toBe('AIza-secret-key')
    expect(result.ok).toBe(true)
    if (result.ok && result.data.kind === 'query') {
      expect(result.data.query.search).toBe('Rappi')
    }
  })

  test('maps 401/403 and 400 API_KEY_INVALID to invalid_key', async () => {
    const client403 = createGeminiClient(async () => jsonResponse({}, 403))
    const r1 = await client403.inferChat({
      apiKey: 'bad',
      model: 'gemini-3.5-flash-lite',
      context: CONTEXT,
    })
    expect(r1.ok).toBe(false)
    if (!r1.ok) expect(r1.code).toBe('invalid_key')

    const client400 = createGeminiClient(async () =>
      jsonResponse({ error: { message: 'API key not valid' } }, 400),
    )
    const r2 = await client400.testConnection({
      apiKey: 'bad',
      model: 'gemini-3.5-flash-lite',
    })
    expect(r2.ok).toBe(false)
    if (!r2.ok) expect(r2.code).toBe('invalid_key')
  })

  test('maps 429 to rate_limited and SAFETY finishReason to blocked', async () => {
    const client429 = createGeminiClient(async () => jsonResponse({}, 429))
    const r1 = await client429.inferChat({
      apiKey: 'ok',
      model: 'gemini-3.5-flash-lite',
      context: CONTEXT,
    })
    expect(r1.ok).toBe(false)
    if (!r1.ok) expect(r1.code).toBe('rate_limited')

    const clientBlocked = createGeminiClient(async () =>
      jsonResponse({ candidates: [{ finishReason: 'SAFETY' }] }),
    )
    const r2 = await clientBlocked.inferChat({
      apiKey: 'ok',
      model: 'gemini-3.5-flash-lite',
      context: CONTEXT,
    })
    expect(r2.ok).toBe(false)
    if (!r2.ok) expect(r2.code).toBe('blocked')
  })

  test('maps abort and timeout accurately', async () => {
    const controller = new AbortController()
    const clientAbort = createGeminiClient(async (_url, init) => {
      return await new Promise<FetchResponseLike>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')))
      })
    })
    const abortPromise = clientAbort.inferChat({
      apiKey: 'ok',
      model: 'gemini-3.5-flash-lite',
      context: CONTEXT,
      signal: controller.signal,
    })
    controller.abort()
    const rAbort = await abortPromise
    expect(rAbort.ok).toBe(false)
    if (!rAbort.ok) expect(rAbort.code).toBe('aborted')

    const rTimeout = await clientAbort.inferChat({
      apiKey: 'ok',
      model: 'gemini-3.5-flash-lite',
      context: CONTEXT,
      timeoutMs: 15,
    })
    expect(rTimeout.ok).toBe(false)
    if (!rTimeout.ok) expect(rTimeout.code).toBe('timeout')
  })

  test('testConnection omits responseSchema and thinkingConfig, and succeeds on valid Gemini response', async () => {
    let capturedBody: { generationConfig?: Record<string, unknown> } | undefined
    const client = createGeminiClient(async (_url, init) => {
      capturedBody = init?.body
        ? (JSON.parse(init.body) as { generationConfig?: Record<string, unknown> })
        : undefined
      return jsonResponse({
        candidates: [
          { finishReason: 'STOP', content: { parts: [{ text: '{"kind":"unknown"}' }] } },
        ],
      })
    })
    const res = await client.testConnection({
      apiKey: 'AIza-valid',
      model: 'gemini-3.5-flash',
    })
    expect(res.ok).toBe(true)
    expect(capturedBody?.generationConfig?.responseSchema).toBeUndefined()
    expect(capturedBody?.generationConfig?.thinkingConfig).toBeUndefined()
    expect(capturedBody?.generationConfig?.maxOutputTokens).toBe(128)
  })

  test('includes HTTP status and Gemini error message on 400/404 without leaking apiKey', async () => {
    const client = createGeminiClient(async () =>
      jsonResponse({ error: { message: 'The schema has too many states for serving.' } }, 400),
    )
    const res = await client.testConnection({
      apiKey: 'AIza-super-secret',
      model: 'gemini-3.5-flash-lite',
    })
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.code).toBe('invalid_response')
      expect(res.message).toContain('HTTP 400')
      expect(res.message).toContain('too many states for serving')
      expect(res.message).not.toContain('AIza-super-secret')
    }
  })

  test('includes schema validation detail when Gemini returns malformed contract JSON', async () => {
    const client = createGeminiClient(async () =>
      jsonResponse({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"kind":"bogus"}' }] } }],
      }),
    )
    const res = await client.inferChat({
      apiKey: 'AIza-valid',
      model: 'gemini-3.5-flash-lite',
      context: CONTEXT,
    })
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.code).toBe('invalid_response')
      expect(res.message).toContain('invalid kind')
    }
  })
})
