#!/usr/bin/env bun
import { Database } from 'bun:sqlite'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { codexShellCommands, readCodexSession } from './argent-guard-codex.mjs'
import { locksForSession, refreshLocksForSession } from './device-lock-lib.mjs'

const argv = process.argv.slice(2)
const getArg = (name) => {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}
const asJson = argv.includes('--json')
const allowDescribePair = argv.includes('--allow-describe-pair')
const strict = argv.includes('--strict')
const all = argv.includes('--all')
const reset = argv.includes('--reset')
const expectedSerial = getArg('--serial') ?? process.env.DEVICE_SERIAL
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(
    'argent-guard: audita la sesión de Codex u OpenCode para detectar describe dobles, sleep, gestos crudos y uso de dispositivo sin device-lock.',
  )
  console.log(
    'Uso: bun run argent:guard [--serial <serial>] [--all] [--strict] [--reset] [--allow-describe-pair] [--json] [--session <id>]',
  )
  process.exit(0)
}
const codexId = process.env.CODEX_THREAD_ID ?? process.env.CODEX_SESSION_ID
const sessionArg = getArg('--session') ?? codexId ?? process.env.OPENCODE_SESSION_ID
const dbPath = process.env.OPENCODE_DB ?? resolve(homedir(), '.local/share/opencode/opencode.db')
const wantsCodex = Boolean(
  sessionArg && (sessionArg === codexId || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(sessionArg)),
)
const codex = wantsCodex
  ? readCodexSession(sessionArg, process.cwd(), process.env.CODEX_SESSIONS_DIR)
  : null
const db = !wantsCodex && existsSync(dbPath) ? new Database(dbPath, { readonly: true }) : null

function pickSession() {
  if (!db) return null
  if (sessionArg) {
    return db.query('select id, title, directory from session_v2 where id = ?').get(sessionArg)
  }
  const dir = process.cwd()
  return (
    db
      .query(
        'select id, title, directory from session_v2 where directory = ? order by time_created desc limit 1',
      )
      .get(dir) ??
    db
      .query(
        'select id, title, directory from session_v2 where directory like ? order by time_created desc limit 1',
      )
      .get(`${dir}%`)
  )
}

const session = codex?.session ?? pickSession()
if (!session) {
  console.error(
    'argent-guard: no encontré la sesión de Codex u OpenCode para este directorio. Comprueba el identificador o usa --session <id>.',
  )
  process.exit(2)
}

const rows =
  codex?.rows ??
  db
    .query(
      "select p.data, m.seq, p.ordinal from session_part p join session_message m on m.id = p.message_id where p.session_id = ? and p.type = 'tool' order by m.seq, p.ordinal",
    )
    .all(session.id)

const statePath = resolve(
  process.env.TMPDIR ?? '/tmp',
  'opencode',
  `argent-guard-${session.id}.json`,
)
let lastSeq = 0
let priorTreeState
if (codex && !reset && existsSync(statePath)) {
  let saved
  try {
    saved = JSON.parse(readFileSync(statePath, 'utf8'))
  } catch {
    console.error('argent-guard: watermark ilegible; revisa el historial antes de usar --reset.')
    process.exit(2)
  }
  if (saved.source && saved.source !== codex.path) {
    console.error(
      `argent-guard: cambió el rollout de Codex desde ${saved.source} a ${codex.path}; revisa los dos archivos antes de usar --reset.`,
    )
    process.exit(2)
  }
}
if (!all && !reset && existsSync(statePath)) {
  try {
    const saved = JSON.parse(readFileSync(statePath, 'utf8'))
    lastSeq = saved.source === (codex?.path ?? 'opencode') ? (saved.lastSeq ?? 0) : 0
    if (codex && lastSeq) priorTreeState = saved.treeState
  } catch {
    lastSeq = 0
  }
}
const maxSeq = rows.length ? rows[rows.length - 1].seq : 0
const fromSeq = all ? -1 : lastSeq > 0 ? lastSeq : Math.max(0, maxSeq - 60)
const audited = rows.filter((row) => row.seq > fromSeq)
// Renueva el heartbeat de los locks de esta sesión: correr el guard antes de
// cada bloque de UI es el latido que mantiene la posesión del dispositivo.
let myLocks = []
try {
  myLocks = refreshLocksForSession(session.id)
} catch {
  try {
    myLocks = locksForSession(session.id)
  } catch {
    myLocks = []
  }
}
if (!audited.length && !all) {
  if (expectedSerial && !myLocks.some((lock) => lock.serial === expectedSerial)) {
    console.error(`argent-guard: ${expectedSerial} no tiene device-lock de esta sesión.`)
    process.exit(1)
  }
  console.log(
    'argent-guard: sin actividad nueva desde el último chequeo. Nada que revisar.' +
      (myLocks.length
        ? ' (device-lock renovado: ' + myLocks.map((l) => l.serial).join(', ') + ')'
        : ''),
  )
  process.exit(0)
}

const CALL_RE =
  /tools\s*(?:\.\s*argent\s*\.\s*|\.\s*argent\s*\[\s*["']|\[\s*["']argent["']\s*\]\s*\[\s*["'])([A-Za-z0-9_-]+)/g
const CLI_CALL_RE = /\bargent\s+run\s+([a-z][a-z0-9-]*)(?![\w-])/g
const SLEEP_RE = /\bsleep\s+([\d.]+)/g
const RAW_TAP_RE = /\badb\s+(?:-s\s+\S+\s+)?shell\s+input\s+(tap|swipe)\b/g

const SCREEN_ACTIONS = new Set([
  'gesture-tap',
  'gesture-swipe',
  'gesture-scroll',
  'gesture-drag',
  'gesture-custom',
  'gesture-pinch',
  'gesture-rotate',
  'button',
  'keyboard',
  'paste',
  'launch-app',
  'restart-app',
  'reinstall-app',
  'open-url',
  'rotate',
  'shake',
  'fold',
  'system-settings',
  'settings-permissions',
  'run-sequence',
  'e2e-add-step',
  'e2e-execute',
])
const TREE_WAITS = new Set(['await-ui-element', 'await-screen-idle', 'await-network-request'])

const counts = {
  calls: 0,
  describes: 0,
  actions: 0,
  waits: 0,
  sleeps: 0,
  pastes: 0,
  rawGestures: 0,
}
let deviceCalls = 0
const auditedCodes = []
const errors = []
const warnings = []
const sleepSamples = []
const rawSamples = []
let consecutiveDescribes = priorTreeState?.consecutiveDescribes ?? 0
let lastReturnedTree = priorTreeState?.lastReturnedTree ?? false
let lastAction = priorTreeState?.lastAction ?? 'inicio'

function describeContext(seq) {
  return `mensaje ${seq}`
}

for (const row of audited) {
  let data
  try {
    data = JSON.parse(row.data)
  } catch {
    continue
  }
  const name = data?.name
  const input = data?.state?.input ?? {}
  const rawCode =
    name === 'execute'
      ? String(input.code ?? '')
      : name === 'shell'
        ? String(input.command ?? '')
        : ''
  if (!rawCode) continue
  const commands = codex ? codexShellCommands(rawCode) : [rawCode]
  const code = commands.join('\n')
  if (!code) continue
  auditedCodes.push(...commands)

  const events = []
  for (const m of code.matchAll(CALL_RE))
    events.push({ idx: m.index ?? 0, kind: 'call', name: m[1] })
  if (codex) {
    for (const command of commands) {
      if (/\s--help\b/.test(command)) continue
      for (const m of command.matchAll(CLI_CALL_RE))
        events.push({
          idx: (code.indexOf(command) || 0) + (m.index ?? 0),
          kind: 'call',
          name: m[1],
        })
    }
  }
  for (const m of code.matchAll(SLEEP_RE))
    events.push({ idx: m.index ?? 0, kind: 'sleep', secs: Number(m[1]) })
  for (const m of code.matchAll(RAW_TAP_RE))
    events.push({ idx: m.index ?? 0, kind: 'raw', name: m[1] })
  events.sort((a, b) => a.idx - b.idx)

  for (const event of events) {
    if (event.kind === 'sleep') {
      counts.sleeps += 1
      if (sleepSamples.length < 5)
        sleepSamples.push(`${event.secs}s en ${describeContext(row.seq)}`)
      continue
    }
    if (event.kind === 'raw') {
      counts.rawGestures += 1
      if (rawSamples.length < 5) rawSamples.push(`${event.name} en ${describeContext(row.seq)}`)
      continue
    }

    counts.calls += 1
    const tool = event.name
    if (tool !== 'list-devices' && tool !== 'release-device') deviceCalls += 1
    if (tool === 'describe') {
      counts.describes += 1
      if (consecutiveDescribes > 0) {
        const msg =
          'dos describe seguidos en ' +
          describeContext(row.seq) +
          ': la última acción ya devolvió árbol. Usa ese árbol o await-ui-element.'
        if (allowDescribePair) warnings.push(`${msg} (excepción --allow-describe-pair)`)
        else errors.push(msg)
      } else if (lastReturnedTree) {
        warnings.push(
          'describe inmediatamente después de ' +
            lastAction +
            ' en ' +
            describeContext(row.seq) +
            ': la acción ya devolvió árbol.',
        )
      }
      consecutiveDescribes += 1
      lastReturnedTree = true
      continue
    }

    if (SCREEN_ACTIONS.has(tool)) {
      counts.actions += 1
      if (tool === 'paste') counts.pastes += 1
      consecutiveDescribes = 0
      lastReturnedTree = true
      lastAction = tool
      continue
    }

    if (TREE_WAITS.has(tool)) {
      counts.waits += 1
      consecutiveDescribes = 0
      lastReturnedTree = true
      lastAction = tool
      continue
    }

    if (
      tool === 'screenshot' ||
      tool.startsWith('screen-recording') ||
      tool === 'list-devices' ||
      tool === 'native-profiler-start'
    ) {
      consecutiveDescribes = 0
      lastReturnedTree = false
      lastAction = tool
    }
  }
}

// --- Device-lock: serials usados en la ventana vs locks de esta sesión ---
const DEVICE_EXEMPT_TOKENS = new Set(['undefined', 'android', 'device', 'emulator'])
function validSerialToken(t) {
  return /^(emulator-\d+|[A-Za-z0-9][A-Za-z0-9_-]{7,})$/.test(t) && !DEVICE_EXEMPT_TOKENS.has(t)
}
const serialsUsed = new Set()
for (const code of auditedCodes) {
  if (
    codex &&
    (/\s--help\b/.test(code) ||
      /\bargent\s+run\s+(?:list-devices|release-device|boot-device)\b/.test(code))
  )
    continue
  if (codex && !/\b(?:argent\s+(?:run|e2e)|adb|bun\s+run\s+android)\b/.test(code)) continue
  if (/\bbun\s+run\s+android\b/.test(code)) deviceCalls += 1
  if (/\bargent\s+e2e\s+run\b/.test(code)) deviceCalls += 1
  if (/\badb\s+(?:-s\s+\S+\s+)?(?:shell|push|pull|install|logcat|exec-out)\b/.test(code))
    deviceCalls += 1
  const patterns = [
    /--device[= ]+([A-Za-z0-9][A-Za-z0-9._-]{2,})/g,
    /--udid[= ]+([A-Za-z0-9][A-Za-z0-9._-]{2,})/g,
    /\badb\s+-s\s+([A-Za-z0-9][A-Za-z0-9._-]{2,})/g,
    /(?:deviceId|udid|serial)\s*[:=]\s*["']([A-Za-z0-9][A-Za-z0-9._-]{2,})["']/g,
  ]
  for (const re of patterns) {
    for (const m of code.matchAll(re)) {
      if (validSerialToken(m[1])) serialsUsed.add(m[1])
    }
  }
}
const mySerials = new Set(myLocks.map((l) => l.serial))
if (expectedSerial && !mySerials.has(expectedSerial)) {
  errors.push(`Dispositivo ${expectedSerial} sin device-lock de esta sesión.`)
}
if (deviceCalls > 0 || serialsUsed.size > 0) {
  if (!myLocks.length) {
    errors.push(
      'Actividad de dispositivo sin device-lock para esta sesión. Adquiere el lock del serial asignado antes de la primera acción de UI: bun run device:lock acquire --serial <serial>. Si está ocupado, reporta blocked y no toques el dispositivo.',
    )
  }
  for (const serial of serialsUsed) {
    if (!mySerials.has(serial)) {
      errors.push(
        'Dispositivo ' +
          serial +
          ' usado sin lock de esta sesión (locks propios: ' +
          ([...mySerials].join(', ') || 'ninguno') +
          '). Cada agente usa un único serial asignado y con lock; no compartas el emulador entre sesiones.',
      )
    }
  }
  if (deviceCalls > 0 && serialsUsed.size === 0) {
    warnings.push(
      'Llamadas Argent/adb sin serial explícito en la ventana auditada: no se puede verificar el device-lock. Pasa el serial (--device / deviceId) en cada llamada.',
    )
  }
}
if (counts.sleeps > 0) {
  const msg =
    counts.sleeps +
    ' sleep(s) detectados; muestra: ' +
    sleepSamples.join(', ') +
    '. Usa await-ui-element o await-screen-idle.'
  if (strict) errors.push(msg)
  else warnings.push(msg)
}
if (counts.rawGestures > 0) {
  warnings.push(
    counts.rawGestures +
      ' gesto(s) crudo(s); muestra: ' +
      rawSamples.join(', ') +
      '. Usa gesture-tap/swipe con frames del árbol.',
  )
}

const watermarkAdvanced = errors.length === 0
if (watermarkAdvanced) {
  mkdirSync(dirname(statePath), { recursive: true })
  writeFileSync(
    statePath,
    JSON.stringify(
      {
        lastSeq: maxSeq,
        source: codex?.path ?? 'opencode',
        updatedAt: new Date().toISOString(),
        ...(codex ? { treeState: { consecutiveDescribes, lastReturnedTree, lastAction } } : {}),
      },
      null,
      2,
    ),
  )
}

const report = {
  session: { id: session.id, title: session.title, directory: session.directory },
  range: { fromSeq, toSeq: maxSeq, audited: audited.length },
  counts,
  deviceCalls,
  serialsUsed: [...serialsUsed],
  deviceLocks: myLocks.map((l) => ({ serial: l.serial, sessionId: l.sessionId })),
  errors,
  warnings,
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(`Sesión: ${session.title} (${session.id})`)
  console.log(`Rango auditado: mensajes ${fromSeq} a ${maxSeq} (${audited.length} partes)`)
  console.log(
    'Llamadas Argent: ' +
      counts.calls +
      ' | acciones: ' +
      counts.actions +
      ' | esperas: ' +
      counts.waits +
      ' | describe: ' +
      counts.describes +
      ' | sleep: ' +
      counts.sleeps +
      ' | paste: ' +
      counts.pastes +
      ' | gestos crudos: ' +
      counts.rawGestures,
  )
  if (myLocks.length)
    console.log(
      'Device-locks de esta sesión: ' +
        myLocks.map((l) => l.serial).join(', ') +
        ' (heartbeat renovado)',
    )
  if (errors.length) {
    console.log(`\nERRORES (${errors.length}):`)
    for (const e of errors.slice(0, 20)) console.log(`  - ${e}`)
    if (errors.length > 20) console.log(`  ... y ${errors.length - 20} más`)
  }
  if (warnings.length) {
    console.log(`\nWARNINGS (${warnings.length}):`)
    for (const w of warnings.slice(0, 20)) console.log(`  - ${w}`)
    if (warnings.length > 20) console.log(`  ... y ${warnings.length - 20} más`)
  }
  if (!watermarkAdvanced)
    console.log('\nWatermark NO avanzado: corrige los errores y vuelve a ejecutar el guard.')
  if (!errors.length && !warnings.length)
    console.log('\nOK: no encontré patrones de retrabajo de Argent.')
}

process.exit(errors.length ? 1 : 0)
