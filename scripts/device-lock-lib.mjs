#!/usr/bin/env bun
// Lock por dispositivo compartido entre sesiones de OpenCode en la misma máquina.
// Un directorio por serial bajo $TMPDIR/opencode/device-locks/<serial>/owner.json.
// La creación con mkdirSync es atómica: un solo ganador por serial.
// El heartbeat lo renueva `bun run argent:guard` antes de cada bloque de UI;
// si caduca (TTL), otro agente puede tomar el lock y el guard del dueño anterior
// detecta el cambio de owner y bloquea.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const DEFAULT_TTL_SECONDS = 300

export function lockBaseDir() {
  if (process.env.OPENCODE_DEVICE_LOCK_DIR) return resolve(process.env.OPENCODE_DEVICE_LOCK_DIR)
  return join(process.env.TMPDIR ?? '/tmp', 'opencode', 'device-locks')
}

export function sanitizeSerial(serial) {
  return String(serial).replace(/[^A-Za-z0-9_-]/g, '_')
}

export function lockDirFor(serial) {
  return join(lockBaseDir(), sanitizeSerial(serial))
}

export function ownerPathFor(serial) {
  return join(lockDirFor(serial), 'owner.json')
}

export function sessionTitle(sessionId) {
  try {
    const { Database } = require('bun:sqlite')
    const dbPath = process.env.OPENCODE_DB ?? join(homedir(), '.local/share/opencode/opencode.db')
    if (!existsSync(dbPath)) return null
    const db = new Database(dbPath, { readonly: true })
    try {
      const row = db.query('select title from session_v2 where id = ?').get(sessionId)
      return row?.title ?? null
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}

function buildRecord(serial, sessionId, ttlSeconds, now) {
  return {
    serial: String(serial),
    sessionId,
    sessionTitle: sessionTitle(sessionId),
    acquiredAt: now,
    heartbeatAt: now,
    ttlSeconds,
    expiresAt: now + ttlSeconds * 1000,
    pid: process.pid,
  }
}

function writeOwner(lock) {
  writeFileSync(ownerPathFor(lock.serial), JSON.stringify(lock, null, 2) + '\n')
}

export function readLock(serial) {
  const path = ownerPathFor(serial)
  if (!existsSync(path)) return null
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    if (!parsed || typeof parsed !== 'object' || !parsed.sessionId)
      return { serial: String(serial), corrupt: true }
    return parsed
  } catch {
    return { serial: String(serial), corrupt: true }
  }
}

export function isStale(lock, now = Date.now()) {
  if (!lock) return false
  if (lock.corrupt) return true
  const expiresAt =
    typeof lock.expiresAt === 'number'
      ? lock.expiresAt
      : (lock.heartbeatAt ?? 0) + (lock.ttlSeconds ?? DEFAULT_TTL_SECONDS) * 1000
  return now > expiresAt
}

function sleepSync(ms) {
  const buffer = new SharedArrayBuffer(4)
  Atomics.wait(new Int32Array(buffer), 0, 0, ms)
}

// Adquiere (o renueva) el lock de un serial para una sesión.
// Devuelve { ok: true, lock, renewed } o { ok: false, heldBy }.
export function acquireLock({ serial, sessionId, ttlSeconds = DEFAULT_TTL_SECONDS, waitMs = 0 }) {
  if (!serial) throw new Error('acquireLock: serial requerido')
  if (!sessionId) throw new Error('acquireLock: sessionId requerido')
  mkdirSync(lockBaseDir(), { recursive: true })
  const deadline = Date.now() + Math.max(0, waitMs)
  for (;;) {
    const now = Date.now()
    try {
      mkdirSync(lockDirFor(serial))
      const lock = buildRecord(serial, sessionId, ttlSeconds, now)
      writeOwner(lock)
      return { ok: true, lock, renewed: false }
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err
    }
    const existing = readLock(serial)
    if (!existing) {
      // Directorio sin owner.json: acquire a medias o crash. Robar solo si es viejo.
      let staleDir = false
      try {
        staleDir = Date.now() - statSync(lockDirFor(serial)).mtimeMs > 15000
      } catch {
        staleDir = true
      }
      if (staleDir) {
        rmSync(lockDirFor(serial), { recursive: true, force: true })
        continue
      }
    } else if (existing.sessionId === sessionId && !existing.corrupt) {
      const lock = {
        ...existing,
        heartbeatAt: now,
        ttlSeconds,
        expiresAt: now + ttlSeconds * 1000,
      }
      writeOwner(lock)
      return { ok: true, lock, renewed: true }
    } else if (isStale(existing, now)) {
      rmSync(lockDirFor(serial), { recursive: true, force: true })
      continue
    }
    if (Date.now() >= deadline) return { ok: false, heldBy: existing }
    sleepSync(Math.min(500, Math.max(1, deadline - Date.now())))
  }
}

// Libera el lock de un serial. Solo el dueño (salvo force, recuperación manual).
export function releaseLock({ serial, sessionId, force = false }) {
  const lock = readLock(serial)
  if (!lock) return { ok: true, released: false, reason: 'no-lock' }
  if (!force && lock.sessionId !== sessionId) return { ok: false, released: false, heldBy: lock }
  rmSync(lockDirFor(serial), { recursive: true, force: true })
  return { ok: true, released: true, lock }
}

export function releaseLocksForSession(sessionId, force = false) {
  return listLocks()
    .filter((entry) => force || entry.sessionId === sessionId)
    .filter((entry) => entry.serial)
    .map((entry) => ({
      serial: entry.serial,
      ...releaseLock({ serial: entry.serial, sessionId, force }),
    }))
}

export function listLocks(now = Date.now()) {
  const base = lockBaseDir()
  if (!existsSync(base)) return []
  const entries = []
  for (const name of readdirSync(base).sort()) {
    const lock = readLock(name)
    if (!lock) {
      entries.push({ serial: name, orphan: true })
      continue
    }
    entries.push({ ...lock, serial: lock.serial ?? name, stale: isStale(lock, now) })
  }
  return entries
}

export function locksForSession(sessionId) {
  return listLocks().filter((entry) => entry.sessionId === sessionId && !entry.corrupt)
}

// Renueva el heartbeat de los locks que siguen siendo de esta sesión.
export function refreshLocksForSession(sessionId) {
  const now = Date.now()
  const refreshed = []
  for (const entry of locksForSession(sessionId)) {
    const lock = {
      ...entry,
      sessionTitle: entry.sessionTitle ?? sessionTitle(sessionId),
      heartbeatAt: now,
      expiresAt: now + (entry.ttlSeconds ?? DEFAULT_TTL_SECONDS) * 1000,
    }
    delete lock.stale
    writeOwner(lock)
    refreshed.push(lock)
  }
  return refreshed
}
