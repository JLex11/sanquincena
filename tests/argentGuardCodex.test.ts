import { afterEach, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const id = '11111111-2222-3333-4444-555555555555'
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function setup(commands: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'argent-codex-test-'))
  dirs.push(dir)
  const sessions = join(dir, 'sessions', '2026', '01', '01')
  mkdirSync(sessions, { recursive: true })
  const path = join(sessions, `rollout-${id}.jsonl`)
  const lines = [
    { type: 'session_meta', payload: { id, cwd: root } },
    ...commands.map((cmd) => ({
      type: 'response_item',
      payload: {
        type: 'custom_tool_call',
        name: 'exec',
        input: `await tools.exec_command({cmd:${JSON.stringify(cmd)}})`,
      },
    })),
  ]
  writeFileSync(path, lines.map((line) => JSON.stringify(line)).join('\n') + '\n')
  const env = {
    ...process.env,
    CODEX_THREAD_ID: id,
    CODEX_SESSIONS_DIR: join(dir, 'sessions'),
    OPENCODE_DEVICE_LOCK_DIR: join(dir, 'locks'),
    TMPDIR: dir,
  }
  function run(script: string, args: string[]) {
    return spawnSync('bun', [join(root, 'scripts', script), ...args], {
      cwd: root,
      env,
      encoding: 'utf8',
    })
  }
  return { run, path, env }
}

describe('argent guard Codex', () => {
  test('detecta el uso sin lock y acepta el mismo serial con lock propio', () => {
    const ctx = setup(['argent run gesture-tap --udid emulator-5554 --x 0.5 --y 0.5'])
    expect(ctx.run('argent-guard.mjs', ['--all']).status).toBe(1)
    expect(ctx.run('device-lock.mjs', ['acquire', '--serial', 'emulator-5554']).status).toBe(0)
    const result = ctx.run('argent-guard.mjs', ['--all', '--json'])
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout).counts.actions).toBe(1)
    expect(JSON.parse(result.stdout).serialsUsed).toEqual(['emulator-5554'])
  })

  test('detecta describe consecutivos en llamadas CLI', () => {
    const ctx = setup([
      'argent run describe --udid emulator-5554',
      'argent run describe --udid emulator-5554',
    ])
    ctx.run('device-lock.mjs', ['acquire', '--serial', 'emulator-5554'])
    const result = ctx.run('argent-guard.mjs', ['--all'])
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('dos describe seguidos')
  })

  test('conserva la última acción entre ejecuciones y verifica el lock sin llamadas nuevas', () => {
    const ctx = setup(['argent run describe --udid emulator-5554'])
    ctx.run('device-lock.mjs', ['acquire', '--serial', 'emulator-5554'])
    expect(ctx.run('argent-guard.mjs', ['--serial', 'emulator-5554']).status).toBe(0)
    appendFileSync(
      ctx.path,
      `${JSON.stringify({
        type: 'response_item',
        payload: {
          type: 'custom_tool_call',
          name: 'exec',
          input: 'await tools.exec_command({cmd:"argent run describe --udid emulator-5554"})',
        },
      })}\n`,
    )
    expect(ctx.run('argent-guard.mjs', ['--serial', 'emulator-5554']).status).toBe(1)
    ctx.run('device-lock.mjs', ['release', '--serial', 'emulator-5554'])
    expect(ctx.run('argent-guard.mjs', ['--serial', 'emulator-5554']).status).toBe(1)
  })

  test('rechaza metadata de otro hilo en lugar de auditar una sesión ajena', () => {
    const ctx = setup([])
    writeFileSync(
      ctx.path,
      JSON.stringify({ type: 'session_meta', payload: { id: 'otro', cwd: root } }) + '\n',
    )
    expect(ctx.run('argent-guard.mjs', []).status).toBe(2)
  })

  test('rechaza cada comando dinámico aunque otra llamada del mismo bloque sea literal', () => {
    const ctx = setup([])
    appendFileSync(
      ctx.path,
      `${JSON.stringify({
        type: 'response_item',
        payload: {
          type: 'custom_tool_call',
          name: 'exec',
          input:
            'await tools.exec_command({cmd:"echo ok"}); await tools.exec_command({cmd: userCommand})',
        },
      })}\n`,
    )
    const result = ctx.run('argent-guard.mjs', ['--all'])
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('requiere cmd como cadena literal')
  })

  test('detecta una rotación tras el watermark y falla cerrado', () => {
    const ctx = setup([])
    expect(ctx.run('argent-guard.mjs', ['--all']).status).toBe(0)
    const next = ctx.path.replace('.jsonl', '_continuacion.jsonl')
    writeFileSync(next, `${JSON.stringify({ type: 'session_meta', payload: { id, cwd: root } })}\n`)
    utimesSync(next, new Date(Date.now() + 1000), new Date(Date.now() + 1000))
    const result = ctx.run('argent-guard.mjs', [])
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('cambió el rollout')
  })

  test('advierte sobre gestos adb con serial explícito', () => {
    const ctx = setup(['adb -s emulator-5554 shell input tap 10 20'])
    ctx.run('device-lock.mjs', ['acquire', '--serial', 'emulator-5554'])
    const result = ctx.run('argent-guard.mjs', ['--all', '--json'])
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout).counts.rawGestures).toBe(1)
  })
})
