import { describe, expect, test } from 'bun:test'
import {
  buildChatPrompt,
  buildInboxPrompt,
  buildReceiptPrompt,
  LOCAL_MODEL_SYSTEM_PROMPT,
  type LocalModelTask,
  type LocalParseResult,
  parseAndValidateLocalOutput,
} from '../contract'

type AnyLocalParseResult = LocalParseResult<LocalModelTask>

function expectOk(result: AnyLocalParseResult): Extract<AnyLocalParseResult, { ok: true }> {
  if (!result.ok) throw new Error(`expected ok result, got error: ${result.error}`)
  return result
}

function expectError(result: AnyLocalParseResult, fragment?: string): string {
  if (result.ok) throw new Error(`expected error result, got data: ${JSON.stringify(result.data)}`)
  if (fragment !== undefined) expect(result.error).toContain(fragment)
  return result.error
}

describe('LOCAL_MODEL_SYSTEM_PROMPT', () => {
  test('matches the training system prompt exactly', () => {
    expect(LOCAL_MODEL_SYSTEM_PROMPT).toBe(
      'Eres el parser financiero de SanQuincena (Colombia, COP). Responde SOLO un objeto JSON valido, compacto y sin texto extra ni campos nulos. Categorias validas: Comida, Transporte, Vivienda, Servicios, Salud, Ocio, Educacion, Ropa, Mascotas, Familia, Deudas, Ingresos, Variables, Ahorro. Modos: [CHAT] extrae intent y slots; [INBOX] extrae transaccion bancaria o reject; [RECEIPT] extrae total/comercio de comprobante OCR o reject.',
    )
  })
})

describe('prompt builders', () => {
  test('buildChatPrompt mirrors the trained [CHAT] header', () => {
    expect(
      buildChatPrompt('gaste 45 mil en almuerzo', '2026-12-04', ['Principal', 'Ahorro', 'Nequi']),
    ).toBe('[CHAT] today=2026-12-04 pockets=Principal,Ahorro,Nequi\ngaste 45 mil en almuerzo')
  })

  test('buildChatPrompt omits pockets when the list is empty', () => {
    expect(buildChatPrompt('hola', '2026-12-04', [])).toBe('[CHAT] today=2026-12-04\nhola')
  })

  test('buildInboxPrompt includes issuer only when a hint is provided', () => {
    expect(buildInboxPrompt('Compra aprobada por $10.000', '2026-12-04', 'nequi')).toBe(
      '[INBOX] today=2026-12-04 issuer=nequi\nCompra aprobada por $10.000',
    )
    expect(buildInboxPrompt('Compra aprobada por $10.000', '2026-12-04')).toBe(
      '[INBOX] today=2026-12-04\nCompra aprobada por $10.000',
    )
    expect(buildInboxPrompt('Compra aprobada por $10.000', '2026-12-04', '  ')).toBe(
      '[INBOX] today=2026-12-04\nCompra aprobada por $10.000',
    )
  })

  test('buildReceiptPrompt mirrors the trained [RECEIPT] header', () => {
    expect(buildReceiptPrompt('TOTAL $38.000', '2026-12-04')).toBe(
      '[RECEIPT] today=2026-12-04\nTOTAL $38.000',
    )
  })
})

test('rejects non-string enum values even when their string representation is allowed', () => {
  const cases: [LocalModelTask, object][] = [
    ['CHAT', { intent: ['query_balance'] }],
    ['CHAT', { intent: 'query_movements', queryKind: ['trend'] }],
    ['CHAT', { intent: 'query_movements', queryKind: { toString: 'trend' } }],
    ['CHAT', { intent: 'query_movements', period: ['last_month'] }],
    ['CHAT', { intent: 'create_movement', category: ['Comida'] }],
    ['CHAT', { intent: 'create_movement', frequency: ['once'] }],
    ['INBOX', { status: 'reject', reason: ['otp'] }],
    ['RECEIPT', { status: 'reject', reason: ['no_amount'] }],
  ]
  for (const [task, value] of cases) {
    expectError(parseAndValidateLocalOutput(task, JSON.stringify(value)))
  }
  const transaction = {
    status: 'tx',
    amount: 100,
    direction: 'expense',
    currency: 'COP',
    category: 'Comida',
  }
  for (const task of ['INBOX', 'RECEIPT'] as const) {
    const field = task === 'INBOX' ? 'type' : 'kind'
    const valid: Record<string, unknown> = { ...transaction, [field]: 'purchase' }
    expectOk(parseAndValidateLocalOutput(task, JSON.stringify(valid)))
    for (const key of [field, 'currency', 'category']) {
      expectError(
        parseAndValidateLocalOutput(task, JSON.stringify({ ...valid, [key]: [valid[key]] })),
      )
    }
  }
})

describe('parseAndValidateLocalOutput — CHAT', () => {
  test('accepts a compact create_movement output', () => {
    const result = expectOk(
      parseAndValidateLocalOutput(
        'CHAT',
        '{"intent":"create_movement","kind":"expense","title":"Bar","amount":105000,"category":"Ocio","date":"2026-07-02","paid":false}',
      ),
    )
    expect(result.data).toMatchObject({
      intent: 'create_movement',
      kind: 'expense',
      title: 'Bar',
      amount: 105000,
      category: 'Ocio',
    })
  })

  test('tolerates markdown fences and surrounding whitespace', () => {
    const result = expectOk(
      parseAndValidateLocalOutput('CHAT', '  ```json\n{"intent":"unknown"}\n```  '),
    )
    expect(result.data).toEqual({ intent: 'unknown' })
  })

  test('tolerates prose around the JSON object', () => {
    const result = expectOk(
      parseAndValidateLocalOutput('CHAT', 'Claro: {"intent":"query_balance"} listo'),
    )
    expect(result.data).toEqual({ intent: 'query_balance' })
  })

  test('rejects invalid JSON and empty output', () => {
    expectError(parseAndValidateLocalOutput('CHAT', 'not json'), 'JSON')
    expectError(parseAndValidateLocalOutput('CHAT', '   '), 'empty')
    expectError(parseAndValidateLocalOutput('CHAT', '[1,2]'), 'object')
  })

  test('rejects null fields, invalid enums and non-positive amounts', () => {
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"create_movement","title":null}'),
      'must be omitted',
    )
    expectError(parseAndValidateLocalOutput('CHAT', '{"intent":"fly"}'), 'invalid CHAT intent')
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"create_movement","category":"Fiesta"}'),
      'invalid category',
    )
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"create_movement","amount":0}'),
      'invalid amount',
    )
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"create_movement","amount":-5}'),
      'invalid amount',
    )
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"create_debt","monthlyPayment":"100"}'),
      'invalid monthlyPayment',
    )
  })

  test('rejects malformed and impossible calendar dates', () => {
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"create_movement","date":"04/12/2026"}'),
      'invalid date',
    )
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"create_movement","date":"2026-02-30"}'),
      'invalid date',
    )
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"create_movement","date":"2026-13-01"}'),
      'invalid date',
    )
  })

  test('rejects unknown keys and empty string slots', () => {
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"create_movement","confidence":0.9}'),
      'unknown CHAT key',
    )
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"create_movement","title":"  "}'),
      'non-empty string',
    )
  })

  test('validates query-specific enums', () => {
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"query_movements","queryKind":"everything"}'),
      'invalid queryKind',
    )
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"query_movements","period":"forever"}'),
      'invalid period',
    )
    expectError(
      parseAndValidateLocalOutput('CHAT', '{"intent":"query_movements","scope":"some"}'),
      'invalid scope',
    )
    const ok = expectOk(
      parseAndValidateLocalOutput(
        'CHAT',
        '{"intent":"query_movements","queryKind":"breakdown","movementKind":"expense","period":"last_month","scope":"paid","compare":"previous_period"}',
      ),
    )
    expect(ok.data).toMatchObject({ queryKind: 'breakdown', period: 'last_month' })
  })
})

describe('parseAndValidateLocalOutput — INBOX', () => {
  test('accepts a valid transaction and a valid rejection', () => {
    const tx = expectOk(
      parseAndValidateLocalOutput(
        'INBOX',
        '{"status":"tx","type":"purchase","direction":"expense","amount":64500,"currency":"COP","merchant":"Pedro Gomez","date":"2026-12-04","isInstallment":true,"installmentsCount":3}',
      ),
    )
    expect(tx.data).toMatchObject({ status: 'tx', type: 'purchase', amount: 64500 })

    const reject = expectOk(
      parseAndValidateLocalOutput('INBOX', '{"status":"reject","reason":"otp"}'),
    )
    expect(reject.data).toEqual({ status: 'reject', reason: 'otp' })
  })

  test('rejects incomplete or mistyped transactions', () => {
    expectError(
      parseAndValidateLocalOutput(
        'INBOX',
        '{"status":"tx","type":"purchase","direction":"expense","amount":100}',
      ),
      'invalid INBOX currency',
    )
    expectError(
      parseAndValidateLocalOutput(
        'INBOX',
        '{"status":"tx","type":"purchase","direction":"sideways","amount":100,"currency":"COP"}',
      ),
      'invalid INBOX direction',
    )
    expectError(parseAndValidateLocalOutput('INBOX', '{"status":"maybe"}'), 'invalid INBOX status')
    expectError(
      parseAndValidateLocalOutput('INBOX', '{"status":"reject","reason":"spam"}'),
      'invalid INBOX reject reason',
    )
    expectError(
      parseAndValidateLocalOutput(
        'INBOX',
        '{"status":"tx","type":"purchase","direction":"expense","amount":100,"currency":"COP","isInstallment":"yes"}',
      ),
      'isInstallment',
    )
    expectError(
      parseAndValidateLocalOutput(
        'INBOX',
        '{"status":"tx","type":"purchase","direction":"expense","amount":100,"currency":"COP","installmentsCount":1.5}',
      ),
      'installmentsCount',
    )
  })

  test('rejects a transaction shape parsed as CHAT and extra keys on reject', () => {
    expectError(
      parseAndValidateLocalOutput(
        'CHAT',
        '{"status":"tx","type":"purchase","direction":"expense","amount":100,"currency":"COP"}',
      ),
    )
    expectError(
      parseAndValidateLocalOutput('INBOX', '{"status":"reject","reason":"otp","amount":100}'),
      'unknown INBOX key',
    )
  })
})

describe('parseAndValidateLocalOutput — RECEIPT', () => {
  test('accepts a valid transaction and a valid rejection', () => {
    const tx = expectOk(
      parseAndValidateLocalOutput(
        'RECEIPT',
        '{"status":"tx","kind":"purchase","direction":"expense","amount":38000,"currency":"COP","merchant":"Homecenter","category":"Vivienda","date":"2026-12-11"}',
      ),
    )
    expect(tx.data).toMatchObject({ status: 'tx', kind: 'purchase', amount: 38000 })

    const reject = expectOk(
      parseAndValidateLocalOutput('RECEIPT', '{"status":"reject","reason":"no_amount"}'),
    )
    expect(reject.data).toEqual({ status: 'reject', reason: 'no_amount' })
  })

  test('rejects invalid kind, currency and reject reasons', () => {
    expectError(
      parseAndValidateLocalOutput(
        'RECEIPT',
        '{"status":"tx","kind":"gift","direction":"expense","amount":100,"currency":"COP"}',
      ),
      'invalid RECEIPT kind',
    )
    expectError(
      parseAndValidateLocalOutput(
        'RECEIPT',
        '{"status":"tx","kind":"purchase","direction":"expense","amount":100,"currency":"PESO"}',
      ),
      'invalid RECEIPT currency',
    )
    expectError(
      parseAndValidateLocalOutput('RECEIPT', '{"status":"reject","reason":"blurry"}'),
      'invalid RECEIPT reject reason',
    )
    expectError(
      parseAndValidateLocalOutput(
        'RECEIPT',
        '{"status":"tx","kind":"purchase","direction":"expense","amount":100,"currency":"COP","merchant":""}',
      ),
      'non-empty',
    )
  })
})
