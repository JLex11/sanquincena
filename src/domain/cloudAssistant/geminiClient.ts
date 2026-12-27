/**
 * Provider-agnostic cloud assistant interface and Gemini REST client.
 *
 * Uses standard `fetch` + `AbortController` (exposed by `nitro-ui-runtime`
 * and Bun) with the API key in the `x-goog-api-key` header (never in URLs).
 */

import {
  type CloudAssistantModel,
  type CloudChatOutput,
  parseAndValidateCloudOutput,
} from './contract'
import { buildCloudSystemPrompt, buildCloudUserPrompt, type CloudPromptContext } from './prompt'

export type CloudAssistantErrorCode =
  | 'invalid_key'
  | 'rate_limited'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'blocked'
  | 'invalid_response'
  | 'server_error'

export type CloudInferResult =
  | { ok: true; data: CloudChatOutput; rawText: string }
  | { ok: false; code: CloudAssistantErrorCode; message: string }

export type CloudTestResult =
  | { ok: true }
  | { ok: false; code: CloudAssistantErrorCode; message: string }

export interface CloudInferParams {
  apiKey: string
  model: CloudAssistantModel
  context: CloudPromptContext
  signal?: AbortSignal
  timeoutMs?: number
}

export interface CloudTestParams {
  apiKey: string
  model: CloudAssistantModel
  signal?: AbortSignal
  timeoutMs?: number
}

export interface CloudAssistantClient {
  inferChat(params: CloudInferParams): Promise<CloudInferResult>
  testConnection(params: CloudTestParams): Promise<CloudTestResult>
}

export interface FetchResponseLike {
  ok: boolean
  status: number
  text(): Promise<string>
}

export interface FetchInitLike {
  method?: string
  headers?: Record<string, string>
  body?: string
  signal?: AbortSignal
}

export type FetchLike = (input: string, init?: FetchInitLike) => Promise<FetchResponseLike>

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
const DEFAULT_INFER_TIMEOUT_MS = 12_000
const DEFAULT_TEST_TIMEOUT_MS = 8_000

const ERROR_MESSAGES: Record<CloudAssistantErrorCode, string> = {
  invalid_key: 'Tu clave de Gemini fue rechazada. Revísala en Ajustes → Captura.',
  rate_limited: 'Alcanzaste el límite de uso de tu clave de Gemini. Intenta en un momento.',
  network: 'No se pudo conectar con Gemini. Revisa tu conexión a internet.',
  timeout: 'Gemini tardó demasiado en responder. Intenta de nuevo.',
  aborted: 'Consulta cancelada.',
  blocked: 'Gemini no devolvió una respuesta utilizable para este mensaje.',
  invalid_response: 'Gemini devolvió una respuesta con un formato inesperado.',
  server_error: 'Gemini tuvo un problema temporal. Intenta en unos segundos.',
}

function errorResult(
  code: CloudAssistantErrorCode,
  detail?: string,
): {
  ok: false
  code: CloudAssistantErrorCode
  message: string
} {
  return {
    ok: false,
    code,
    message: detail ? `${ERROR_MESSAGES[code]} (${detail})` : ERROR_MESSAGES[code],
  }
}

function buildEndpoint(model: CloudAssistantModel): string {
  return `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`
}

interface CombinedSignal {
  signal: AbortSignal
  didTimeout: () => boolean
  cleanup: () => void
}

function combineSignals(external: AbortSignal | undefined, timeoutMs: number): CombinedSignal {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  const onExternalAbort = () => {
    controller.abort()
  }

  if (external) {
    if (external.aborted) {
      clearTimeout(timer)
      controller.abort()
    } else {
      external.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer)
      external?.removeEventListener('abort', onExternalAbort)
    },
  }
}

function mapHttpError(status: number, bodyText: string): CloudAssistantErrorCode {
  if (status === 401 || status === 403) return 'invalid_key'
  if (status === 400 && /API_KEY_INVALID|API key not valid|invalid api key/i.test(bodyText)) {
    return 'invalid_key'
  }
  if (status === 429) return 'rate_limited'
  if (status >= 500) return 'server_error'
  return 'invalid_response'
}

interface GeminiResponseCandidate {
  finishReason?: string
  content?: {
    parts?: Array<{ text?: string }>
  }
}

interface GeminiApiResponse {
  candidates?: GeminiResponseCandidate[]
  promptFeedback?: {
    blockReason?: string
  }
}

function extractGeminiText(payload: unknown): { text: string } | { code: CloudAssistantErrorCode } {
  if (typeof payload !== 'object' || payload === null) {
    return { code: 'invalid_response' }
  }
  const data = payload as GeminiApiResponse
  if (data.promptFeedback?.blockReason) {
    return { code: 'blocked' }
  }
  const candidate = data.candidates?.[0]
  if (!candidate) {
    return { code: 'blocked' }
  }
  if (candidate.finishReason === 'SAFETY' || candidate.finishReason === 'RECITATION') {
    return { code: 'blocked' }
  }
  const parts = candidate.content?.parts
  if (!Array.isArray(parts) || parts.length === 0) {
    return { code: 'blocked' }
  }
  const text = parts
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .join('')
    .trim()
  if (text === '') return { code: 'blocked' }
  return { text }
}

function extractGeminiErrorDetail(status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: unknown } } | null
    const message =
      parsed && typeof parsed.error?.message === 'string' ? parsed.error.message.trim() : ''
    if (message !== '') return `HTTP ${status}: ${message.slice(0, 180)}`
  } catch {
    // Non-JSON error body; report status only.
  }
  return `HTTP ${status}`
}

function logGeminiDiagnostic(event: string, meta: Record<string, unknown>): void {
  console.warn('[CloudAssistant:Gemini]', event, meta)
}

async function safeReadText(response: FetchResponseLike): Promise<string> {
  try {
    return await response.text()
  } catch {
    return ''
  }
}

export function createGeminiClient(fetchImpl?: FetchLike): CloudAssistantClient {
  const resolveFetch = (): FetchLike => fetchImpl ?? (globalThis.fetch as unknown as FetchLike)

  async function callGenerateContent(
    apiKey: string,
    model: CloudAssistantModel,
    body: Record<string, unknown>,
    externalSignal: AbortSignal | undefined,
    timeoutMs: number,
  ): Promise<
    { ok: true; rawText: string } | { ok: false; code: CloudAssistantErrorCode; message: string }
  > {
    const key = apiKey.trim()
    if (key === '') return errorResult('invalid_key')

    const combined = combineSignals(externalSignal, timeoutMs)
    try {
      const response = await resolveFetch()(buildEndpoint(model), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify(body),
        signal: combined.signal,
      })

      if (!response.ok) {
        const errBody = await safeReadText(response)
        const code = mapHttpError(response.status, errBody)
        const detail = extractGeminiErrorDetail(response.status, errBody)
        logGeminiDiagnostic('http_error', { model, status: response.status, code, detail })
        return errorResult(
          code,
          code === 'invalid_key' || code === 'rate_limited' ? undefined : detail,
        )
      }

      const rawBody = await safeReadText(response)
      let json: unknown
      try {
        json = JSON.parse(rawBody)
      } catch {
        logGeminiDiagnostic('invalid_http_json', { model, preview: rawBody.slice(0, 180) })
        return errorResult('invalid_response', 'JSON HTTP inválido')
      }

      const extracted = extractGeminiText(json)
      if ('code' in extracted) {
        logGeminiDiagnostic('empty_or_blocked', { model, payload: json })
        return errorResult(extracted.code)
      }
      return { ok: true, rawText: extracted.text }
    } catch (error) {
      if (combined.didTimeout()) {
        logGeminiDiagnostic('fetch_error', { model, timedOut: true, error: 'timeout' })
        return errorResult('timeout')
      }
      if (externalSignal?.aborted || combined.signal.aborted) return errorResult('aborted')
      logGeminiDiagnostic('fetch_error', {
        model,
        timedOut: false,
        error: error instanceof Error ? error.message : String(error),
      })
      return errorResult('network')
    } finally {
      combined.cleanup()
    }
  }

  return {
    async inferChat(params: CloudInferParams): Promise<CloudInferResult> {
      const result = await callGenerateContent(
        params.apiKey,
        params.model,
        {
          systemInstruction: {
            parts: [{ text: buildCloudSystemPrompt() }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: buildCloudUserPrompt(params.context) }],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
            maxOutputTokens: 1024,
          },
        },
        params.signal,
        params.timeoutMs ?? DEFAULT_INFER_TIMEOUT_MS,
      )
      if (!result.ok) return result
      const validated = parseAndValidateCloudOutput(result.rawText)
      if (!validated.ok) {
        logGeminiDiagnostic('schema_validation_failed', {
          model: params.model,
          error: validated.error,
          rawText: result.rawText.slice(0, 240),
        })
        return errorResult('invalid_response', validated.error)
      }
      return { ok: true, data: validated.data, rawText: result.rawText }
    },

    async testConnection(params: CloudTestParams): Promise<CloudTestResult> {
      const result = await callGenerateContent(
        params.apiKey,
        params.model,
        {
          contents: [
            {
              role: 'user',
              parts: [{ text: 'Responde solo {"kind":"unknown"}' }],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0,
            maxOutputTokens: 128,
          },
        },
        params.signal,
        params.timeoutMs ?? DEFAULT_TEST_TIMEOUT_MS,
      )
      if (!result.ok) return result
      return { ok: true }
    },
  }
}
