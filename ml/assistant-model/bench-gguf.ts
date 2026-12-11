/**
 * Local CPU latency & accuracy benchmark for SanQuincena's quantized GGUF models.
 *
 * Starts a temporary `llama-server` instance (with prompt caching enabled,
 * matching real on-device prefix caching), runs:
 *  1) 15 out-of-distribution (OOD) Colombian Spanish cases
 *  2) 60 stratified samples from eval.jsonl (20 CHAT, 20 INBOX, 20 RECEIPT)
 * and reports p50/p95/avg latency, tokens/s, JSON validity, schema validity,
 * and task accuracy.
 *
 * Usage:
 *   bun run ml/assistant-model/bench-gguf.ts --model <path/to/model.gguf> [--server <path/to/llama-server>]
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type ChatMLSample, SYSTEM_PROMPT, type TaskMode, validateModelOutput } from './schema'

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag)
  return idx >= 0 ? process.argv[idx + 1] : undefined
}

const modelPath = getArg('--model')
const serverBin = getArg('--server') ?? join(import.meta.dir, '.llama-bin', 'llama-server')
const port = Number(getArg('--port') ?? '18089')

if (!modelPath || !existsSync(modelPath)) {
  console.error(
    `Missing or invalid --model path.\nUsage: bun run ml/assistant-model/bench-gguf.ts --model ml/assistant-model/models/sanquincena-gemma3-270m-v2-q8_0.gguf`,
  )
  process.exit(1)
}

if (!existsSync(serverBin)) {
  console.error(`llama-server binary not found at ${serverBin}`)
  process.exit(1)
}

const OOD_CASES: Array<{ task: TaskMode; input: string }> = [
  {
    task: 'CHAT',
    input:
      '[CHAT] today=2026-12-11 pockets=Principal,Ahorro,Nequi\nanoche nos fuimos a comer sushi con mi esposa y se fueron 185 mil',
  },
  {
    task: 'CHAT',
    input:
      '[CHAT] today=2026-12-11 pockets=Principal,Ahorro,Nequi\nme toco llevar el carro al mecanico por los frenos, 420 lucas en Nequi',
  },
  {
    task: 'CHAT',
    input:
      '[CHAT] today=2026-12-11 pockets=Principal,Ahorro,Nequi\nhoy me pagaron un bono navideño de dos millones y medio',
  },
  {
    task: 'CHAT',
    input:
      '[CHAT] today=2026-12-11 pockets=Principal,Ahorro,Nequi\noye cuanto me queda de plata antes de quedarme pelado este mes?',
  },
  {
    task: 'CHAT',
    input:
      '[CHAT] today=2026-12-11 pockets=Principal,Ahorro,Nequi\nle preste cien mil a mi primo Andres para el pasaje',
  },
  {
    task: 'CHAT',
    input:
      '[CHAT] today=2026-12-11 pockets=Principal,Ahorro,Nequi\nmande 250k desde Principal a Ahorro para las vacaciones',
  },
  {
    task: 'CHAT',
    input:
      '[CHAT] today=2026-12-11 pockets=Principal,Ahorro,Nequi\nquien es el presidente de colombia?',
  },
  {
    task: 'CHAT',
    input:
      '[CHAT] today=2026-12-11 pockets=Principal,Ahorro,Nequi\ncompre un regalo de cumpleaños pa mi sobrina 75.000 ayer',
  },
  {
    task: 'INBOX',
    input:
      '[INBOX] today=2026-12-11 issuer=nequi\nNequi: Enviaste $64.500 a PEDRO LUIS GOMEZ. Si no reconoces este movimiento avisanos.',
  },
  {
    task: 'INBOX',
    input:
      '[INBOX] today=2026-12-11 issuer=bancolombia\nBancolombia: Pago PSE exitoso a SEGUROS SURA por $215.400,00 el 11/12/2026.',
  },
  {
    task: 'INBOX',
    input:
      '[INBOX] today=2026-12-11 issuer=nu\nTu codigo de seguridad Nu es 847291. Nunca lo compartas por telefono.',
  },
  {
    task: 'INBOX',
    input:
      '[INBOX] today=2026-12-11 issuer=daviplata\n¡Feliz Navidad! Usa tu DaviPlata y participa por bonos de $500.000.',
  },
  {
    task: 'RECEIPT',
    input:
      '[RECEIPT] today=2026-12-11\nRESTAURANTE EL FOGON PAISA\nNIT 901223344-5\n10/12/2026 13:45\nBANDEJA PAISA 38.000\nJUGO MORA 9.000\nSUBT0TAL 47.000\nIMPOCONSUMO 8% 3.760\nPROPINA 4.700\nT0TAL A PAGAR 55.460\nEFECTIVO 100.000\nVUELTAS 44.540',
  },
  {
    task: 'RECEIPT',
    input:
      '[RECEIPT] today=2026-12-11\nPARQUEADERO CENTRO COMERCIAL\nPLACA KLM456\nENTRADA 10:12 SALIDA 13:40\nVALOR PAGADO: $14.500\nGRACIAS POR SU VISITA',
  },
  {
    task: 'RECEIPT',
    input:
      '[RECEIPT] today=2026-12-11\nRECETA MEDICA\nIbuprofeno 400mg cada 8 horas por 5 dias\nDr. Carlos Mejía',
  },
]

async function waitForHealth(baseUrl: string, timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/health`)
      if (res.ok) return
    } catch {
      // still booting
    }
    await Bun.sleep(200)
  }
  throw new Error('llama-server did not become healthy in time')
}

async function queryModel(baseUrl: string, userText: string) {
  const t0 = performance.now()
  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userText },
      ],
      temperature: 0,
      max_tokens: 128,
      cache_prompt: true,
    }),
  })
  const elapsedMs = performance.now() - t0
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${await res.text()}`)
  }
  const data = (await res.json()) as {
    choices: Array<{ message: { content: string } }>
    usage?: { completion_tokens?: number; prompt_tokens?: number }
  }
  const content = (data.choices[0]?.message?.content ?? '').trim()
  const completionTokens = data.usage?.completion_tokens ?? 0
  return { content, elapsedMs, completionTokens }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p))
  return sorted[idx]!
}

async function main() {
  const baseUrl = `http://127.0.0.1:${port}`
  console.log(`Starting llama-server on ${baseUrl} with ${modelPath}...`)

  const proc = Bun.spawn(
    [
      serverBin,
      '-m',
      modelPath!,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '-c',
      '1024',
      '-t',
      '4',
      '--log-disable',
    ],
    { stdout: 'ignore', stderr: 'ignore' },
  )

  try {
    await waitForHealth(baseUrl)
    // Warmup call to load KV cache for system prompt
    await queryModel(baseUrl, OOD_CASES[0]!.input)

    console.log('\n=== 1. PRUEBA EN FRIO (15 CASOS OOD) ===')
    const oodLatencies: number[] = []
    let oodSchemaOk = 0
    for (let i = 0; i < OOD_CASES.length; i += 1) {
      const c = OOD_CASES[i]!
      const { content, elapsedMs, completionTokens } = await queryModel(baseUrl, c.input)
      oodLatencies.push(elapsedMs)
      let schemaErrors: string[] = []
      try {
        schemaErrors = validateModelOutput(c.task, JSON.parse(content))
      } catch {
        schemaErrors = ['invalid JSON']
      }
      if (schemaErrors.length === 0) oodSchemaOk += 1
      const okMark = schemaErrors.length === 0 ? 'OK' : `ERR(${schemaErrors[0]})`
      console.log(
        `[${String(i + 1).padStart(2, '0')}] ${c.task.padEnd(7)} | ${elapsedMs.toFixed(0).padStart(4)}ms (${completionTokens} tok) | ${okMark} -> ${content}`,
      )
    }

    // Load stratified 60 samples from eval.jsonl (20 per task)
    const evalPath = join(import.meta.dir, 'data', 'eval.jsonl')
    const lines = readFileSync(evalPath, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as ChatMLSample)
    const sample: ChatMLSample[] = []
    for (const task of ['CHAT', 'INBOX', 'RECEIPT'] as const) {
      sample.push(...lines.filter((r) => r.meta.task === task).slice(0, 20))
    }

    console.log(`\n=== 2. BENCHMARK EVAL (n=${sample.length}: 20 CHAT, 20 INBOX, 20 RECEIPT) ===`)
    const latencies: number[] = []
    let totalTokens = 0
    const stats: Record<
      TaskMode,
      {
        n: number
        jsonOk: number
        schemaOk: number
        primaryOk: number
        amountN: number
        amountOk: number
        catN: number
        catOk: number
      }
    > = {
      CHAT: {
        n: 0,
        jsonOk: 0,
        schemaOk: 0,
        primaryOk: 0,
        amountN: 0,
        amountOk: 0,
        catN: 0,
        catOk: 0,
      },
      INBOX: {
        n: 0,
        jsonOk: 0,
        schemaOk: 0,
        primaryOk: 0,
        amountN: 0,
        amountOk: 0,
        catN: 0,
        catOk: 0,
      },
      RECEIPT: {
        n: 0,
        jsonOk: 0,
        schemaOk: 0,
        primaryOk: 0,
        amountN: 0,
        amountOk: 0,
        catN: 0,
        catOk: 0,
      },
    }

    for (const row of sample) {
      const task = row.meta.task
      const expected = JSON.parse(row.messages[2]!.content) as Record<string, unknown>
      const { content, elapsedMs, completionTokens } = await queryModel(
        baseUrl,
        row.messages[1]!.content,
      )
      latencies.push(elapsedMs)
      totalTokens += completionTokens

      const st = stats[task]
      st.n += 1
      let pred: Record<string, unknown>
      try {
        pred = JSON.parse(content) as Record<string, unknown>
        st.jsonOk += 1
      } catch {
        continue
      }
      if (validateModelOutput(task, pred).length === 0) st.schemaOk += 1
      const pKey = task === 'CHAT' ? 'intent' : 'status'
      if (pred[pKey] === expected[pKey]) st.primaryOk += 1
      if ('amount' in expected) {
        st.amountN += 1
        if (pred.amount === expected.amount) st.amountOk += 1
      }
      if ('category' in expected) {
        st.catN += 1
        if (pred.category === expected.category) st.catOk += 1
      }
    }

    for (const task of ['CHAT', 'INBOX', 'RECEIPT'] as const) {
      const s = stats[task]
      const pct = (a: number, b: number) => `${((a / Math.max(1, b)) * 100).toFixed(1)}%`
      console.log(
        `[${task.padEnd(7)}] n=${s.n} | JSON=${pct(s.jsonOk, s.n)} | Schema=${pct(s.schemaOk, s.n)} | Intent/Status=${pct(s.primaryOk, s.n)} | Monto=${pct(s.amountOk, s.amountN)} | Cat=${pct(s.catOk, s.catN)}`,
      )
    }

    const sorted = [...latencies].sort((a, b) => a - b)
    const avgMs = latencies.reduce((a, b) => a + b, 0) / latencies.length
    const totalSec = latencies.reduce((a, b) => a + b, 0) / 1000
    console.log('\n=== LATENCIA (CPU 4 hilos, cache_prompt=true) ===')
    console.log(
      `OOD schema-valid: ${oodSchemaOk}/${OOD_CASES.length} | Avg: ${avgMs.toFixed(0)}ms | p50: ${percentile(sorted, 0.5).toFixed(0)}ms | p95: ${percentile(sorted, 0.95).toFixed(0)}ms | Throughput: ${(totalTokens / totalSec).toFixed(1)} tok/s`,
    )
  } finally {
    proc.kill()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
