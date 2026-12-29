import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

// Codex assigns each agent a thread. Never infer identity from the most recent
// conversation in a workspace: another agent can be driving another device.
export function readCodexSession(id, directory, root = join(homedir(), '.codex', 'sessions')) {
  if (!id || !/^[a-zA-Z0-9_-]+$/.test(id) || !existsSync(root)) return null
  const glob = new Bun.Glob(`**/*${id}*.jsonl`)
  const matches = [...glob.scanSync({ cwd: root, absolute: true })]
    .map((path) => ({ path, mtime: statSync(path).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)
  for (const { path } of matches) {
    const lines = readFileSync(path, 'utf8').split('\n')
    let meta
    try {
      const first = JSON.parse(lines[0])
      if (first.type !== 'session_meta') continue
      meta = first.payload
    } catch {
      continue
    }
    if (meta.id !== id || resolve(meta.cwd ?? '') !== resolve(directory)) continue
    const rows = []
    for (const [index, line] of lines.entries()) {
      if (!line) continue
      let entry
      try {
        entry = JSON.parse(line)
      } catch {
        // The writer may still be appending the final line.
        if (index === lines.length - 1) break
        throw new Error(`JSON inválido en ${path}, línea ${index + 1}`)
      }
      const payload = entry.payload
      if (entry.type !== 'response_item' || !payload) continue
      let code
      if (payload.type === 'custom_tool_call' && payload.name === 'exec') {
        code = String(payload.input ?? '')
      } else if (payload.type === 'function_call' && payload.name === 'exec_command') {
        try {
          code = JSON.parse(payload.arguments).cmd
        } catch {
          throw new Error(`Argumentos inválidos en ${path}, línea ${index + 1}`)
        }
      }
      if (code)
        rows.push({
          seq: index + 1,
          data: JSON.stringify({ name: 'execute', state: { input: { code } } }),
        })
    }
    return { session: { id, title: 'Codex', directory: meta.cwd }, rows, path }
  }
  return null
}

// functions.exec stores JavaScript orchestration; analyze only actual shell
// command arguments, not searches, documentation or their printed results.
export function codexShellCommands(code) {
  if (!/\btools\.exec_command\s*\(/.test(code)) return [code]
  const commands = []
  const mask = code.split('')
  // Mask strings and comments so text inside a command cannot masquerade as
  // another call. Preserve offsets into the original source.
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      const start = i
      i++
      while (i < code.length && code[i] !== ch) {
        if (code[i] === '\\') i++
        i++
      }
      if (i >= code.length) throw new Error('argent-guard: cadena incompleta en llamada Codex.')
      const literal = code.slice(start, i + 1)
      if (ch === '`' && literal.includes('${') && /\btools\.exec_command\s*\(/.test(literal)) {
        throw new Error('argent-guard: exec_command dentro de interpolación no se puede auditar.')
      }
      for (let j = start; j <= i; j++) mask[j] = ' '
    } else if (ch === '/' && (code[i + 1] === '/' || code[i + 1] === '*')) {
      const start = i
      const block = code[i + 1] === '*'
      i += 2
      while (
        i < code.length &&
        (block ? !(code[i] === '*' && code[i + 1] === '/') : code[i] !== '\n')
      )
        i++
      if (block) i++
      for (let j = start; j <= i && j < code.length; j++) mask[j] = ' '
    }
  }
  const calls = mask.join('')
  for (const match of calls.matchAll(/\btools\.exec_command\s*\(/g)) {
    const start = (match.index ?? 0) + match[0].length
    const literal = code.slice(start).match(/^\s*\{\s*cmd\s*:\s*("(?:\\.|[^"\\])*")\s*(?:,|\})/)
    if (!literal)
      throw new Error(
        'argent-guard: exec_command requiere cmd como cadena literal, sin interpolaciones.',
      )
    commands.push(JSON.parse(literal[1]))
  }
  if (!commands.length) {
    throw new Error(
      'argent-guard: no se pudo auditar exec_command dinámico; usa cmd como cadena literal.',
    )
  }
  return commands
}
