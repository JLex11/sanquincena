#!/usr/bin/env bun
// CLI del lock por dispositivo: un agente QA por serial.
// Uso:
//   bun run device:lock acquire --serial emulator-5554 [--ttl 300] [--wait 60]
//   bun run device:lock release [--serial emulator-5554] [--force]
//   bun run device:lock status [--json]
// La sesión se toma de CODEX_THREAD_ID, OPENCODE_SESSION_ID o --session.
// Salidas: 0 ok, 2 uso/sin sesión, 3 bloqueado por otra sesión.
import {
  acquireLock,
  listLocks,
  locksForSession,
  releaseLock,
  releaseLocksForSession,
  sessionTitle,
} from './device-lock-lib.mjs'

const argv = process.argv.slice(2)
const command = argv[0]
const getArg = (name) => {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}
const asJson = argv.includes('--json')
const force = argv.includes('--force')
const sessionId =
  getArg('--session') ??
  process.env.CODEX_THREAD_ID ??
  process.env.CODEX_SESSION_ID ??
  process.env.OPENCODE_SESSION_ID

function usage(detail) {
  if (detail) console.error('device-lock: ' + detail)
  console.error('Uso: bun run device:lock acquire --serial <serial> [--ttl 300] [--wait 60]')
  console.error('     bun run device:lock release [--serial <serial>] [--force]')
  console.error('     bun run device:lock status [--json]')
  process.exit(2)
}

function fmtLock(lock) {
  const title = lock.sessionTitle ?? sessionTitle(lock.sessionId) ?? '(título desconocido)'
  const expires = lock.expiresAt ? new Date(lock.expiresAt).toISOString() : '?'
  return (
    lock.serial +
    ' | sesión ' +
    lock.sessionId +
    ' (' +
    title +
    ') | heartbeat ' +
    (lock.heartbeatAt ? new Date(lock.heartbeatAt).toISOString() : '?') +
    ' | expira ' +
    expires +
    (lock.stale ? ' | CADUCADO' : '')
  )
}

if (!command || argv.includes('--help') || argv.includes('-h')) usage()

if (command === 'status') {
  const locks = listLocks()
  if (asJson) {
    console.log(
      JSON.stringify({ locks, mine: sessionId ? locksForSession(sessionId) : [] }, null, 2),
    )
  } else if (!locks.length) {
    console.log('device-lock: sin locks de dispositivo.')
  } else {
    console.log('device-lock: locks activos (' + locks.length + '):')
    for (const lock of locks)
      console.log(
        '  - ' +
          (lock.orphan ? lock.serial + ' | directorio huérfano sin owner.json' : fmtLock(lock)),
      )
  }
  process.exit(0)
}

if (!sessionId) {
  usage('sin CODEX_THREAD_ID ni OPENCODE_SESSION_ID en el entorno; pasa --session <id>')
}

if (command === 'acquire') {
  const serial = getArg('--serial') ?? process.env.DEVICE_SERIAL
  if (!serial)
    usage('acquire requiere --serial <serial> (descúbrelo con list-devices / adb devices)')
  const ttl = Number.parseInt(getArg('--ttl') ?? '300', 10) || 300
  const waitSeconds = Number.parseInt(getArg('--wait') ?? '0', 10) || 0
  const result = acquireLock({ serial, sessionId, ttlSeconds: ttl, waitMs: waitSeconds * 1000 })
  if (result.ok) {
    if (asJson)
      console.log(JSON.stringify({ ok: true, renewed: result.renewed, lock: result.lock }, null, 2))
    else
      console.log(
        'device-lock: ' +
          (result.renewed ? 'renovado' : 'adquirido') +
          ' -> ' +
          fmtLock(result.lock),
      )
    process.exit(0)
  }
  const heldBy = result.heldBy
  const msg =
    'BLOQUEADO: ' +
    serial +
    ' lo usa otra sesión: ' +
    (heldBy ? fmtLock(heldBy) : '(lock corrupto)') +
    '. No toques ese dispositivo: reporta blocked a tu padre o espera con --wait.'
  if (asJson) console.log(JSON.stringify({ ok: false, heldBy }, null, 2))
  else console.error('device-lock: ' + msg)
  process.exit(3)
}

if (command === 'release') {
  const serial = getArg('--serial')
  const results = serial
    ? [{ serial, ...releaseLock({ serial, sessionId, force }) }]
    : releaseLocksForSession(sessionId, force)
  const failed = results.filter((r) => !r.ok)
  if (asJson) console.log(JSON.stringify({ results }, null, 2))
  else if (!results.length) console.log('device-lock: esta sesión no tenía locks.')
  else
    for (const r of results)
      console.log(
        'device-lock: ' +
          r.serial +
          (r.released
            ? ' liberado'
            : r.ok
              ? ' (no estaba bloqueado)'
              : ' NO liberado: es de ' +
                (r.heldBy?.sessionId ?? '?') +
                '; usa --force solo como recuperación manual'),
      )
  process.exit(failed.length ? 1 : 0)
}

usage('comando desconocido: ' + command)
