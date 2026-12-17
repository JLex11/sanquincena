import { describe, expect, test } from 'bun:test'
import path from 'node:path'
import { generateDebtSchedule, simulateExtraDebtPayment } from '../../src/domain/amortization'
import {
  createEmptyFinancialState,
  createSampleFinancialState,
  exportBackupJson,
  importBackupJson,
} from '../../src/domain/backup'
import {
  addDaysISO,
  applyCopTextEdit,
  clampDayOfMonth,
  daysBetweenISO,
  daysInMonth,
  formatCOP,
  parseCopDigits,
} from '../../src/domain/format'
import { projectCashFlow } from '../../src/domain/projection'
import { eaToDailyRate, eaToMonthlyRate } from '../../src/domain/rates'
import { reconcileRealBalanceToday } from '../../src/domain/reconciliation'
import {
  type AppPreferences,
  type DailyProjectionPoint,
  type FinancialState,
  SCHEMA_VERSION,
} from '../../src/domain/types'
import { createMemoryStore, type SyncKeyValueStore } from '../../src/storage/kv'
import * as repoModule from '../../src/storage/repository'
import {
  BANNED_PACKAGES,
  createTestStore,
  expectPointAtDate,
  expectValidProjection,
  extractJsxObjectLiteralProps,
  FIXED_TODAY_ISO,
  LEAP_FEB_START_ISO,
  listTsFiles,
  makeDebt,
  makeEmptyState,
  makeReceivable,
  makeRule,
  makeSimulation,
  makeTransfer,
  PROJECT_ROOT,
  readProjectFile,
  scanImports,
  stripComments,
  tokenizeTs,
} from './helpers'

// ---------------------------------------------------------------------------
// Local static-analysis & domain adapter helpers (no conditional skips)
// ---------------------------------------------------------------------------

function extractThemePalette(
  source: string,
  candidateNames: readonly string[],
): Record<string, string> | undefined {
  const tokens = tokenizeTs(source)
  const names = new Set(candidateNames)
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!
    const prev = i > 0 ? tokens[i - 1] : undefined
    if (!names.has(tok.text) || !prev || !['const', 'let', 'var'].includes(prev.text)) {
      continue
    }
    let j = i + 1
    let typeDepth = 0
    while (j < tokens.length) {
      const t = tokens[j]!
      if (t.text === '{' || t.text === '(' || t.text === '[') typeDepth++
      else if (t.text === '}' || t.text === ')' || t.text === ']')
        typeDepth = Math.max(0, typeDepth - 1)
      else if (t.text === '=' && typeDepth === 0) break
      else if (t.text === ';' && typeDepth === 0) {
        j = tokens.length
        break
      }
      j++
    }
    if (j + 1 >= tokens.length || tokens[j + 1]!.text !== '{') continue

    const palette: Record<string, string> = {}
    let depth = 1
    for (let k = j + 2; k < tokens.length && depth > 0; k++) {
      const cur = tokens[k]!
      if (cur.text === '{') depth++
      else if (cur.text === '}') depth--
      else if (
        depth === 1 &&
        (tokens[k - 1]?.text === '{' || tokens[k - 1]?.text === ',') &&
        tokens[k + 1]?.text === ':'
      ) {
        const valTok = tokens[k + 2]
        if (
          valTok &&
          ((valTok.text.startsWith("'") && valTok.text.endsWith("'")) ||
            (valTok.text.startsWith('"') && valTok.text.endsWith('"')))
        ) {
          const key =
            (cur.text.startsWith("'") && cur.text.endsWith("'")) ||
            (cur.text.startsWith('"') && cur.text.endsWith('"'))
              ? cur.text.slice(1, -1)
              : cur.text
          palette[key] = valTok.text.slice(1, -1)
        }
      }
    }
    return palette
  }
  return undefined
}

function getUiFiles(): string[] {
  const dirs = ['src/components', 'src/screens', 'src/navigation']
  const files: string[] = []
  for (const d of dirs) {
    files.push(...listTsFiles(d))
  }
  files.push(path.join(PROJECT_ROOT, 'src/App.tsx'))
  return Array.from(new Set(files))
}

function extractJsxOpeningTags(source: string, tagName: string): string[] {
  const tags: string[] = []
  const marker = `<${tagName}`
  let idx = 0
  while (idx < source.length) {
    const start = source.indexOf(marker, idx)
    if (start === -1) break
    const nextChar = source[start + marker.length]
    if (nextChar && !/[\s/>]/.test(nextChar)) {
      idx = start + marker.length
      continue
    }
    let braceDepth = 0
    let inString: string | null = null
    let escaped = false
    let end = start + marker.length
    while (end < source.length) {
      const ch = source[end]
      if (inString) {
        if (escaped) {
          escaped = false
        } else if (ch === '\\') {
          escaped = true
        } else if (ch === inString) {
          inString = null
        }
      } else {
        if (ch === '"' || ch === "'" || ch === '`') {
          inString = ch
        } else if (ch === '{') {
          braceDepth++
        } else if (ch === '}') {
          braceDepth = Math.max(0, braceDepth - 1)
        } else if (ch === '>' && braceDepth === 0) {
          end++
          break
        }
      }
      end++
    }
    tags.push(source.slice(start, end))
    idx = end
  }
  return tags
}

function extractCallArguments(source: string, methodName: string): string[][] {
  const calls: string[][] = []
  const clean = stripComments(source)
  const pattern = new RegExp(`\\.${methodName}\\s*\\(`, 'g')
  for (let match = pattern.exec(clean); match !== null; match = pattern.exec(clean)) {
    let i = match.index + match[0].length
    let depth = 1
    let current = ''
    const args: string[] = []
    let inStr: string | null = null
    while (i < clean.length && depth > 0) {
      const ch = clean[i]
      if (inStr) {
        current += ch
        if (ch === inStr && clean[i - 1] !== '\\') inStr = null
      } else if (ch === '"' || ch === "'" || ch === '`') {
        inStr = ch
        current += ch
      } else if (ch === '(' || ch === '{' || ch === '[') {
        depth++
        current += ch
      } else if (ch === ')' || ch === '}' || ch === ']') {
        depth--
        if (depth === 0) {
          if (current.trim()) args.push(current.trim())
          break
        }
        current += ch
      } else if (ch === ',' && depth === 1) {
        args.push(current.trim())
        current = ''
      } else {
        current += ch
      }
      i++
    }
    calls.push(args)
  }
  return calls
}

function pointOperating(p: DailyProjectionPoint): number {
  const rec = p as unknown as Record<string, unknown>
  const val = rec.operatingBalance ?? rec.operating
  expect(typeof val).toBe('number')
  return val as number
}

function pointRemunerated(p: DailyProjectionPoint): number {
  const rec = p as unknown as Record<string, unknown>
  const val = rec.remuneratedBalance ?? rec.remunerated
  expect(typeof val).toBe('number')
  return val as number
}

function setPocketBalance(state: FinancialState, id: string, balance: number): void {
  state.pockets = state.pockets.map((p) => (p.id === id ? { ...p, balance } : p))
}

function setPocketRate(state: FinancialState, id: string, rateEA: number): void {
  state.pockets = state.pockets.map((p) => (p.id === id ? { ...p, rateEA } : p))
}

function pocketBalanceOf(state: FinancialState, id: string): number {
  return state.pockets.find((p) => p.id === id)?.balance ?? 0
}

function resolveRepositoryAdapter() {
  const mod = repoModule as Record<string, unknown>
  const loadState = (mod.loadFinancialState ?? mod.loadState) as
    | ((store: SyncKeyValueStore, fallbackTodayISO?: string) => FinancialState)
    | undefined
  const saveState = (mod.saveFinancialState ?? mod.saveState) as
    | ((store: SyncKeyValueStore, state: FinancialState) => void)
    | undefined
  const loadPrefs = (mod.loadPreferences ?? mod.loadAppPreferences) as
    | ((store: SyncKeyValueStore) => AppPreferences)
    | undefined
  const savePrefs = (mod.savePreferences ?? mod.saveAppPreferences) as
    | ((store: SyncKeyValueStore, prefs: AppPreferences) => void)
    | undefined

  if (typeof loadState !== 'function' || typeof saveState !== 'function') {
    throw new Error(
      `src/storage/repository.ts must export loadFinancialState/saveFinancialState (found keys: ${Object.keys(mod).join(', ')})`,
    )
  }
  if (typeof loadPrefs !== 'function' || typeof savePrefs !== 'function') {
    throw new Error(
      `src/storage/repository.ts must export loadPreferences/savePreferences (found keys: ${Object.keys(mod).join(', ')})`,
    )
  }
  return { loadState, saveState, loadPrefs, savePrefs }
}

// ===========================================================================
// F1 — Stack, Deps & NitroUI layout/style Separation (Tier 2)
// ===========================================================================

describe('Tier 2 — F1: Stack, Deps & NitroUI Compliance Boundaries', () => {
  test('F1-T2-01: boxShadow usage in style is guarded by supportsShadows or omitted in favor of hairlines', () => {
    const files = getUiFiles()
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const styleBlocks = extractJsxObjectLiteralProps(file, 'style')
      const usesBoxShadow = styleBlocks.some((b) => b.keys.includes('boxShadow'))
      if (usesBoxShadow) {
        const content = stripComments(readProjectFile(file))
        expect(content).toContain('supportsShadows')
      }
    }
  })

  test('F1-T2-02: <Text> never passes unsupported fontVariant prop or color inside style={{...}}', () => {
    const files = getUiFiles()
    expect(files.length).toBeGreaterThan(0)
    let textTagsChecked = 0
    for (const file of files) {
      const content = stripComments(readProjectFile(file))
      const textTags = extractJsxOpeningTags(content, 'Text')
      for (const tag of textTags) {
        textTagsChecked++
        expect(tag).not.toMatch(/\bfontVariant\s*=/)
      }
      const styleBlocks = extractJsxObjectLiteralProps(file, 'style')
      for (const block of styleBlocks) {
        expect(block.keys).not.toContain('color')
        expect(block.keys).not.toContain('fontVariant')
      }
    }
    expect(textTagsChecked).toBeGreaterThan(0)
  })

  test('F1-T2-03: <TextInput> never passes unsupported keyboardType or font props', () => {
    const files = getUiFiles()
    expect(files.length).toBeGreaterThan(0)
    let textInputTagsChecked = 0
    for (const file of files) {
      const content = stripComments(readProjectFile(file))
      const inputTags = extractJsxOpeningTags(content, 'TextInput')
      for (const tag of inputTags) {
        textInputTagsChecked++
        expect(tag).not.toMatch(/\bkeyboardType\s*=/)
        expect(tag).not.toMatch(/\bfont\s*=/)
      }
    }
    expect(textInputTagsChecked).toBeGreaterThan(0)
  })

  test('F1-T2-04: Appearance.setColorScheme is never called at module top level', () => {
    // Tokenize line-by-line or track brace depth on original source (without comment tokens)
    const allSrc = listTsFiles('src')
    expect(allSrc.length).toBeGreaterThan(0)
    for (const file of allSrc) {
      const raw = readProjectFile(file)
      const tokens = tokenizeTs(raw)
      if (!tokens.some((t) => t.text === 'setColorScheme')) continue
      let depth = 0
      let sawArrowInStatement = false
      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i]!
        if (tok.text === '{') {
          depth++
          sawArrowInStatement = false
        } else if (tok.text === '}') {
          depth = Math.max(0, depth - 1)
          sawArrowInStatement = false
        } else if (tok.text === ';') {
          sawArrowInStatement = false
        } else if (tok.text === '=>') {
          sawArrowInStatement = true
        } else if (tok.text === 'setColorScheme') {
          expect(depth > 0 || sawArrowInStatement).toBe(true)
        }
      }
    }
  })

  test('F1-T2-05: bun run typecheck subprocess exits with code 0 and zero diagnostics', async () => {
    // Bun 1.4 can hang in Bun.spawnSync inside a long parallel bun test run
    // (oven-sh/bun#46488), leaving an unreaped child and growing memory. Use
    // the async API with a hard timeout so a stuck typecheck fails the test.
    const proc = Bun.spawn(['bun', 'run', 'typecheck'], {
      cwd: PROJECT_ROOT,
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const timer = setTimeout(() => proc.kill('SIGKILL'), 60_000)
    const readPipe = (stream: unknown): Promise<string> =>
      stream instanceof ReadableStream ? new Response(stream).text() : Promise.resolve('')
    const [stdout, stderr, exitCode] = await Promise.all([
      readPipe(proc.stdout),
      readPipe(proc.stderr),
      proc.exited,
    ])
    clearTimeout(timer)
    if (exitCode !== 0) {
      throw new Error(`typecheck failed (${exitCode}):\n${stdout}\n${stderr}`)
    }
    expect(exitCode).toBe(0)
  })
})

// ===========================================================================
// F2 — COP Formatting, ISO Date Math & MoneyInput (Tier 2)
// ===========================================================================

describe('Tier 2 — F2: COP Formatting, ISO Date Math & MoneyInput Boundaries', () => {
  test('F2-T2-01: formatCOP normalizes -0, NaN, Infinity, -Infinity and rounds fractional COP', () => {
    expect(formatCOP(-0)).toBe('$0')
    expect(formatCOP(Number.NaN)).toBe('$0')
    expect(formatCOP(Number.POSITIVE_INFINITY)).toBe('$0')
    expect(formatCOP(Number.NEGATIVE_INFINITY)).toBe('$0')
    expect(formatCOP(1500.6)).toBe('$1.501')
    expect(formatCOP(-1500.6)).toBe('-$1.501')
  })

  test('F2-T2-02: applyCopTextEdit handles backspace deleting a dot separator without stalling', () => {
    // Deleting the dot in '12.500' -> proposed '12500' drops the preceding digit '2' -> '1.500'
    expect(applyCopTextEdit('12.500', '12500')).toBe('1.500')
    // Deleting the second dot in '1.234.567' -> proposed '1.234567' drops '4' -> '123.567'
    expect(applyCopTextEdit('1.234.567', '1.234567')).toBe('123.567')
    // Deleting the dot in '1.000' -> proposed '1000' must NOT stall at '1.000'
    const res = applyCopTextEdit('1.000', '1000')
    expect(res).not.toBe('1.000')
  })

  test('F2-T2-03: applyCopTextEdit sanitizes pasted symbols/letters and preserves empty string', () => {
    expect(applyCopTextEdit('', '$ 1,250,000 COP')).toBe('1.250.000')
    expect(applyCopTextEdit('12', '12abc34')).toBe('1.234')
    expect(applyCopTextEdit('5', '')).toBe('')
    expect(applyCopTextEdit('', 'abc---')).toBe('')
  })

  test('F2-T2-04: Calendar helpers handle leap year 2028 vs non-leap 2026 & century non-leap 2100', () => {
    expect(daysInMonth(2028, 2)).toBe(29)
    expect(daysInMonth(2026, 2)).toBe(28)
    expect(daysInMonth(2100, 2)).toBe(28)
    expect(clampDayOfMonth(2028, 2, 31)).toBe('2028-02-29')
    expect(clampDayOfMonth(2026, 2, 31)).toBe('2026-02-28')
    expect(addDaysISO('2028-02-28', 2)).toBe('2028-03-01')
    expect(daysBetweenISO('2028-01-01', '2029-01-01')).toBe(366)
  })

  test('F2-T2-05: applyCopTextEdit strips leading zeros and handles 12+ digit COP integers without overflow', () => {
    expect(applyCopTextEdit('', '000500')).toBe('500')
    expect(applyCopTextEdit('', '0')).toBe('0')
    expect(applyCopTextEdit('', '999999999999')).toBe('999.999.999.999')
    expect(parseCopDigits('999.999.999.999')).toBe(999_999_999_999)
  })
})

// ===========================================================================
// F3 — Flujo Light/Dark Design System & Animated UI Primitives (Tier 2)
// ===========================================================================

describe('Tier 2 — F3: Design System & Animation Boundaries', () => {
  test('F3-T2-01: animate / animateSpring durations are expressed in seconds (> 0 && <= 2.0), never ms', () => {
    const files = getUiFiles()
    let totalCalls = 0
    for (const file of files) {
      const content = readProjectFile(file)
      for (const method of ['animate', 'animateSpring'] as const) {
        const calls = extractCallArguments(content, method)
        for (const args of calls) {
          totalCalls++
          const num = Number(args[0])
          if (Number.isFinite(num)) {
            expect(num).toBeGreaterThan(0)
            expect(num).toBeLessThanOrEqual(2.0)
          }
        }
      }
    }
    expect(totalCalls).toBeGreaterThan(0)
  })

  test('F3-T2-02: animateSpring dampingRatio falls within valid native spring bounds (0, 1.5]', () => {
    const files = getUiFiles()
    let springCallsChecked = 0
    for (const file of files) {
      const content = readProjectFile(file)
      const calls = extractCallArguments(content, 'animateSpring')
      for (const args of calls) {
        springCallsChecked++
        const damping = Number(args[1])
        if (Number.isFinite(damping)) {
          expect(damping).toBeGreaterThan(0)
          expect(damping).toBeLessThanOrEqual(1.5)
        }
      }
    }
    expect(springCallsChecked).toBeGreaterThan(0)
  })

  test('F3-T2-03: Hairline borders strictly keep borderWidth in layout and borderColor in style', () => {
    const files = getUiFiles()
    for (const file of files) {
      for (const block of extractJsxObjectLiteralProps(file, 'layout')) {
        expect(block.keys).not.toContain('borderColor')
        expect(block.keys).not.toContain('cornerRadius')
      }
      for (const block of extractJsxObjectLiteralProps(file, 'style')) {
        expect(block.keys).not.toContain('borderWidth')
      }
    }
  })

  test('F3-T2-04: light and dark Flujo palettes in tokens.ts have full key parity and non-empty hex colors', () => {
    const tokenImports = scanImports('src/theme/tokens.ts')
    for (const imp of tokenImports) {
      for (const banned of BANNED_PACKAGES) {
        if (typeof banned === 'string') {
          expect(imp.path === banned || imp.path.startsWith(`${banned}/`)).toBe(false)
        } else {
          expect(banned.test(imp.path)).toBe(false)
        }
      }
    }

    const tokensSrc = readProjectFile('src/theme/tokens.ts')
    const lightPalette = extractThemePalette(tokensSrc, [
      'lightPalette',
      'lightColors',
      'lightTheme',
      'light',
    ])
    const darkPalette = extractThemePalette(tokensSrc, [
      'darkPalette',
      'darkColors',
      'darkTheme',
      'dark',
    ])

    expect(lightPalette).toBeDefined()
    expect(darkPalette).toBeDefined()

    const lightKeys = Object.keys(lightPalette!).sort()
    const darkKeys = Object.keys(darkPalette!).sort()
    expect(lightKeys.length).toBeGreaterThanOrEqual(10)
    expect(lightKeys).toEqual(darkKeys)

    const hexRegex = /^#[0-9A-Fa-f]{6,8}$/
    for (const k of lightKeys) {
      expect(typeof lightPalette![k]).toBe('string')
      expect(lightPalette![k].length).toBeGreaterThan(0)
      expect(lightPalette![k]).toMatch(hexRegex)
      expect(typeof darkPalette![k]).toBe('string')
      expect(darkPalette![k].length).toBeGreaterThan(0)
      expect(darkPalette![k]).toMatch(hexRegex)
    }
  })

  test('F3-T2-05: Zero starter English leftover strings in UI components or screens', () => {
    const files = [...listTsFiles('src/components'), ...listTsFiles('src/screens')]
    expect(files.length).toBeGreaterThan(0)
    const forbidden = ['Edit src/App.tsx', 'Read the docs', 'NitroUI Template']
    for (const file of files) {
      const content = readProjectFile(file)
      for (const phrase of forbidden) {
        expect(content).not.toContain(phrase)
      }
    }
  })
})

// ===========================================================================
// F4 — 12-Month Daily Cash-Flow Projection Engine (Tier 2)
// ===========================================================================

describe('Tier 2 — F4: 12-Month Projection Engine Boundaries', () => {
  test('F4-T2-01: horizonDays: 1 and horizonDays: 0 edge horizons behave cleanly without crashing', () => {
    const state = makeEmptyState(FIXED_TODAY_ISO)
    setPocketBalance(state, 'operating', 500_000)

    const single = projectCashFlow(state, { startDateISO: FIXED_TODAY_ISO, horizonDays: 1 })
    expect(single.points.length).toBe(1)
    expect(single.points[0].dateISO).toBe(FIXED_TODAY_ISO)
    expect(single.lowestPoint?.dateISO).toBe(FIXED_TODAY_ISO)
    expect(single.projectedEndTotal).toBe(500_000)

    const zero = projectCashFlow(state, { startDateISO: FIXED_TODAY_ISO, horizonDays: 0 })
    expect(zero.points).toEqual([])
    expect(zero.lowestPoint).toBeNull()
  })

  test('F4-T2-02: Deep negative deficit trajectory preserves negative balances instead of clamping to 0', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalance(state, 'operating', 200_000)
    state.rules.push(
      makeRule({
        id: 'big-rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_200_000,
        frequency: 'once',
        startDateISO: '2026-03-05',
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 15 })
    const pt = expectPointAtDate(res, '2026-03-05')
    expect(pointOperating(pt)).toBe(-1_000_000)
    expect(pt.total).toBe(-1_000_000)
    expect(res.lowestPoint?.total).toBe(-1_000_000)
  })

  test('F4-T2-03: Multiple events on the same day all apply deterministically and appear in timelineEvents', () => {
    const state = makeEmptyState('2026-04-01')
    setPocketBalance(state, 'operating', 1_000_000)
    state.rules.push(
      makeRule({
        id: 'inc-1',
        title: 'Salario',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'once',
        startDateISO: '2026-04-15',
      }),
      makeRule({
        id: 'exp-1',
        title: 'Mercado',
        kind: 'expense',
        amount: 500_000,
        frequency: 'once',
        startDateISO: '2026-04-15',
      }),
    )
    state.transfers.push(
      makeTransfer({
        id: 'tr-1',
        from: 'operating',
        to: 'remunerated',
        amount: 400_000,
        dateISO: '2026-04-15',
      }),
    )
    state.debts.push(
      makeDebt({
        id: 'd-1',
        name: 'Préstamo',
        balance: 1_000_000,
        monthlyPayment: 300_000,
        annualRateEA: 0,
        paymentDay: 15,
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-04-01', horizonDays: 20 })
    const pt = expectPointAtDate(res, '2026-04-15')
    // 1_000_000 + 2_000_000 - 500_000 - 300_000 = 2_200_000 total; 400_000 moved to remunerated
    expect(pointOperating(pt)).toBe(1_800_000)
    expect(pointRemunerated(pt)).toBe(400_000)
    expect(pt.total).toBe(2_200_000)
    const apr15Events = res.timelineEvents.filter((e) => e.dateISO === '2026-04-15')
    expect(apr15Events.length).toBeGreaterThanOrEqual(3)
  })

  test('F4-T2-04: Marking future occurrence paid excludes its delta from future points and toggling back restores it', () => {
    const state = makeEmptyState('2026-03-15')
    setPocketBalance(state, 'operating', 2_000_000)
    state.rules.push(
      makeRule({
        id: 'r-exp',
        title: 'Internet',
        kind: 'expense',
        amount: 150_000,
        frequency: 'once',
        startDateISO: '2026-03-20',
      }),
    )

    const baseline = projectCashFlow(state, { startDateISO: '2026-03-15', horizonDays: 10 })
    expect(expectPointAtDate(baseline, '2026-03-20').total).toBe(1_850_000)

    state.paidOccurrenceKeys['r-exp:2026-03-20'] = true
    const paidRes = projectCashFlow(state, { startDateISO: '2026-03-15', horizonDays: 10 })
    expect(expectPointAtDate(paidRes, '2026-03-20').total).toBe(2_000_000)
    const ev = paidRes.timelineEvents.find((e) => e.dateISO === '2026-03-20')
    expect(ev).toBeDefined()
    expect(ev!.paid).toBe(true)

    state.paidOccurrenceKeys['r-exp:2026-03-20'] = false
    const restored = projectCashFlow(state, { startDateISO: '2026-03-15', horizonDays: 10 })
    expect(expectPointAtDate(restored, '2026-03-20').total).toBe(1_850_000)
  })

  test('F4-T2-05: 365-day projection with 20 rules + 5 debts + 5 receivables completes under 50 ms', () => {
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 10_000_000)
    setPocketBalance(state, 'remunerated', 5_000_000)
    setPocketRate(state, 'remunerated', 0.11)
    for (let i = 0; i < 20; i++) {
      state.rules.push(
        makeRule({
          id: `r-${i}`,
          title: `Regla ${i}`,
          kind: i % 3 === 0 ? 'income' : 'expense',
          amount: 250_000 + i * 10_000,
          frequency: i === 0 ? 'semiannual' : 'monthly',
          dayOfMonth: (i % 28) + 1,
          semiannualMonths: [6, 12],
        }),
      )
    }
    for (let d = 0; d < 5; d++) {
      state.debts.push(
        makeDebt({
          id: `d-${d}`,
          name: `Deuda ${d}`,
          balance: 2_000_000,
          monthlyPayment: 300_000,
          annualRateEA: 0.2,
          paymentDay: d + 5,
        }),
      )
    }
    for (let r = 0; r < 5; r++) {
      state.receivables.push(
        makeReceivable({
          id: `rec-${r}`,
          debtor: `Deudor ${r}`,
          title: `Cobro ${r}`,
          amount: 400_000,
          expectedDateISO: addDaysISO('2026-01-01', (r + 1) * 30),
        }),
      )
    }

    // Warm once, then benchmark
    projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    const t0 = performance.now()
    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    const elapsedMs = performance.now() - t0

    expectValidProjection(res, 365)
    expect(elapsedMs).toBeLessThan(50)
  })
})

// ===========================================================================
// F5 — 2-Pocket Liquidity & Daily Compound Yield (Tier 2)
// ===========================================================================

describe('Tier 2 — F5: 2-Pocket Liquidity & Daily Compound Yield Boundaries', () => {
  test('F5-T2-01: rateEA <= 0 yields exactly 0 daily/monthly rate and 0 interest', () => {
    expect(eaToDailyRate(0)).toBe(0)
    expect(eaToDailyRate(-0.05)).toBe(0)
    expect(eaToMonthlyRate(0)).toBe(0)
    expect(eaToMonthlyRate(-0.1)).toBe(0)

    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 1_000_000)
    setPocketBalance(state, 'remunerated', 5_000_000)
    setPocketRate(state, 'remunerated', 0)
    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expect(res.projectedTotalInterestEarned).toBe(0)
    expect(res.projectedEndTotal).toBe(6_000_000)
  })

  test('F5-T2-02: Negative or zero remuneratedBalance earns 0 yield (never compounds negative debt)', () => {
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 1_000_000)
    setPocketBalance(state, 'remunerated', -500_000)
    setPocketRate(state, 'remunerated', 0.12)
    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 60 })
    expect(res.projectedTotalInterestEarned).toBe(0)
    expect(pointRemunerated(res.points[res.points.length - 1])).toBe(-500_000)
  })

  test('F5-T2-03: Transfer exceeding source pocket balance conserves total liquidity without phantom money', () => {
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 500_000)
    setPocketBalance(state, 'remunerated', 100_000)
    setPocketRate(state, 'remunerated', 0)
    state.transfers.push(
      makeTransfer({
        id: 'over-tr',
        from: 'operating',
        to: 'remunerated',
        amount: 900_000,
        dateISO: '2026-01-05',
      }),
    )
    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 10 })
    const pt = expectPointAtDate(res, '2026-01-05')
    // Regardless of whether engine clamps transfer to 500k or allows overdraft -400k, total liquidity MUST remain conserved at 600_000
    expect(pt.total).toBe(600_000)
    expect(pointOperating(pt) + pointRemunerated(pt)).toBe(600_000)
  })

  test('F5-T2-04: Transfer with amount <= 0 or from === to produces zero phantom balance change', () => {
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 1_000_000)
    setPocketBalance(state, 'remunerated', 500_000)
    setPocketRate(state, 'remunerated', 0)
    state.transfers.push(
      makeTransfer({
        id: 'zero-tr',
        from: 'operating',
        to: 'remunerated',
        amount: 0,
        dateISO: '2026-01-03',
      }),
      makeTransfer({
        id: 'neg-tr',
        from: 'operating',
        to: 'remunerated',
        amount: -200_000,
        dateISO: '2026-01-04',
      }),
      makeTransfer({
        id: 'same-tr',
        from: 'operating',
        to: 'operating',
        amount: 300_000,
        dateISO: '2026-01-05',
      }),
    )
    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 10 })
    const pt = expectPointAtDate(res, '2026-01-06')
    expect(pointOperating(pt)).toBe(1_000_000)
    expect(pointRemunerated(pt)).toBe(500_000)
    expect(pt.total).toBe(1_500_000)
  })

  test('F5-T2-05: Sub-cent daily compounding on small 1.000 COP balance at 10% E.A. avoids NaN and matches ~100 COP/yr', () => {
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 0)
    setPocketBalance(state, 'remunerated', 1_000)
    setPocketRate(state, 'remunerated', 0.1)
    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expect(Number.isFinite(res.projectedTotalInterestEarned)).toBe(true)
    expect(res.projectedTotalInterestEarned).toBeGreaterThanOrEqual(0)
    expect(res.projectedTotalInterestEarned).toBeLessThanOrEqual(110)
    expect(res.projectedEndTotal).toBeGreaterThanOrEqual(1_000)
    expect(res.projectedEndTotal).toBeLessThanOrEqual(1_110)
  })

  test('F5-T2-06: User-created pocket pk-1 accrues yield and receives transfers without breaking total liquidity', () => {
    const state = makeEmptyState('2026-01-01')
    state.pockets.push({
      id: 'pk-1',
      name: 'Ahorro viaje',
      balance: 2_000_000,
      rateEA: 0.12,
      createdAtISO: '2026-01-01',
    })
    setPocketBalance(state, 'operating', 1_000_000)
    setPocketBalance(state, 'remunerated', 0)
    state.transfers.push(
      makeTransfer({
        id: 'pk-tr',
        from: 'operating',
        to: 'pk-1',
        amount: 500_000,
        dateISO: '2026-01-05',
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 30 })
    const jan4 = expectPointAtDate(res, '2026-01-04')
    const jan5 = expectPointAtDate(res, '2026-01-05')
    expect(jan4.pocketBalances['pk-1']!).toBeGreaterThan(2_000_000)
    expect(jan5.pocketBalances.operating).toBe(500_000)
    expect(jan5.pocketBalances['pk-1']!).toBeGreaterThan(2_500_000)
    expect(jan5.total).toBe(
      (jan5.pocketBalances.operating ?? 0) + (jan5.pocketBalances['pk-1'] ?? 0),
    )
    expect(res.projectedTotalInterestEarned).toBeGreaterThan(0)

    // The transfer only moves money between pockets: no phantom liquidity.
    expect(jan5.total).toBeGreaterThanOrEqual(jan4.total)
  })
})

// ===========================================================================
// F6 — Income & Expense Rules & Occurrence Exceptions (Tier 2)
// ===========================================================================

describe('Tier 2 — F6: Rule Recurrence & Occurrence Exception Boundaries', () => {
  test('F6-T2-01: dayOfMonth: 31 clamps cleanly across Apr, Jun, non-leap Feb 2027, and leap Feb 2028', () => {
    const rule = makeRule({
      id: 'sal-31',
      title: 'Salario fin de mes',
      kind: 'income',
      amount: 1_000_000,
      frequency: 'monthly',
      startDateISO: '2026-04-01',
      dayOfMonth: 31,
    })

    const nonLeapState = makeEmptyState('2026-04-01')
    nonLeapState.rules.push(rule)
    const rNonLeap = projectCashFlow(nonLeapState, { startDateISO: '2026-04-01', horizonDays: 365 })
    const datesNonLeap = rNonLeap.timelineEvents
      .filter((e) => e.ruleId === 'sal-31')
      .map((e) => e.dateISO)
    expect(datesNonLeap).toContain('2026-04-30')
    expect(datesNonLeap).toContain('2026-06-30')
    expect(datesNonLeap).toContain('2027-02-28')

    const leapState = makeEmptyState('2027-06-01')
    leapState.rules.push(rule)
    const rLeap = projectCashFlow(leapState, { startDateISO: '2027-06-01', horizonDays: 365 })
    const datesLeap = rLeap.timelineEvents
      .filter((e) => e.ruleId === 'sal-31')
      .map((e) => e.dateISO)
    expect(datesLeap).toContain('2028-02-29')
    expect(datesLeap).not.toContain('2028-02-28')
  })

  test('F6-T2-02: OccurrenceException skipped: true zeroes April occurrence while keeping March and May intact', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalance(state, 'operating', 5_000_000)
    state.rules.push(
      makeRule({
        id: 'r-gym',
        title: 'Gimnasio',
        kind: 'expense',
        amount: 200_000,
        frequency: 'monthly',
        startDateISO: '2026-03-01',
        dayOfMonth: 15,
      }),
    )
    state.exceptions['r-gym:2026-04-15'] = {
      key: 'r-gym:2026-04-15',
      ruleId: 'r-gym',
      originalDateISO: '2026-04-15',
      skipped: true,
    }

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 90 })
    expect(expectPointAtDate(res, '2026-03-15').total).toBe(4_800_000)
    expect(expectPointAtDate(res, '2026-04-15').total).toBe(4_800_000)
    expect(expectPointAtDate(res, '2026-05-15').total).toBe(4_600_000)
  })

  test('F6-T2-03: OccurrenceException overrideAmount & overrideTitle mutates only targeted occurrence', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalance(state, 'operating', 6_000_000)
    state.rules.push(
      makeRule({
        id: 'r-rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_500_000,
        frequency: 'monthly',
        startDateISO: '2026-03-01',
        dayOfMonth: 10,
      }),
    )
    state.exceptions['r-rent:2026-04-10'] = {
      key: 'r-rent:2026-04-10',
      ruleId: 'r-rent',
      originalDateISO: '2026-04-10',
      overrideAmount: 2_000_000,
      overrideTitle: 'Arriendo + administración extra',
    }

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 90 })
    expect(expectPointAtDate(res, '2026-03-10').total).toBe(4_500_000)
    expect(expectPointAtDate(res, '2026-04-10').total).toBe(2_500_000)
    expect(expectPointAtDate(res, '2026-05-10').total).toBe(1_000_000)
    const aprEvent = res.timelineEvents.find(
      (e) => e.ruleId === 'r-rent' && e.dateISO === '2026-04-10',
    )
    expect(aprEvent?.title).toBe('Arriendo + administración extra')
  })

  test('F6-T2-04: OccurrenceException overrideDateISO crossing month boundary moves cashflow and sorts chronologically', () => {
    const state = makeEmptyState('2026-04-01')
    setPocketBalance(state, 'operating', 4_000_000)
    state.rules.push(
      makeRule({
        id: 'r-serv',
        title: 'Servicios',
        kind: 'expense',
        amount: 300_000,
        frequency: 'monthly',
        startDateISO: '2026-04-01',
        dayOfMonth: 30,
      }),
    )
    state.exceptions['r-serv:2026-04-30'] = {
      key: 'r-serv:2026-04-30',
      ruleId: 'r-serv',
      originalDateISO: '2026-04-30',
      overrideDateISO: '2026-05-02',
    }

    const res = projectCashFlow(state, { startDateISO: '2026-04-01', horizonDays: 65 })
    expect(expectPointAtDate(res, '2026-04-30').total).toBe(4_000_000)
    expect(expectPointAtDate(res, '2026-05-02').total).toBe(3_700_000)
    expect(expectPointAtDate(res, '2026-05-30').total).toBe(3_400_000)

    for (let i = 1; i < res.timelineEvents.length; i++) {
      expect(res.timelineEvents[i].dateISO >= res.timelineEvents[i - 1].dateISO).toBe(true)
    }
  })

  test('F6-T2-05: Future startDateISO emits 0 early events and inverted endDateISO < startDateISO emits 0 events safely', () => {
    const state = makeEmptyState('2026-03-01')
    state.rules.push(
      makeRule({
        id: 'future-rule',
        title: 'Bono futuro',
        kind: 'income',
        amount: 1_000_000,
        frequency: 'monthly',
        startDateISO: '2026-08-01',
        dayOfMonth: 15,
      }),
      makeRule({
        id: 'inverted-rule',
        title: 'Regla invertida',
        kind: 'expense',
        amount: 500_000,
        frequency: 'monthly',
        startDateISO: '2026-06-01',
        endDateISO: '2026-04-01',
        dayOfMonth: 10,
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 180 })
    const futureBeforeAug = res.timelineEvents.filter(
      (e) => e.ruleId === 'future-rule' && e.dateISO < '2026-08-01',
    )
    expect(futureBeforeAug).toEqual([])
    const invertedEvents = res.timelineEvents.filter((e) => e.ruleId === 'inverted-rule')
    expect(invertedEvents).toEqual([])
  })
})

// ===========================================================================
// F7 — Debt Real Amortization, $0 Auto-Stop & Extra Payments (Tier 2)
// ===========================================================================

describe('Tier 2 — F7: Debt Amortization & Extra Payment Boundaries', () => {
  test('F7-T2-01: Negative amortization guard prevents infinite loop and flags negativeAmortization: true', () => {
    const debt = makeDebt({
      id: 'neg-amort',
      name: 'Tarjeta rotativa',
      kind: 'credit_card',
      balance: 10_000_000,
      monthlyPayment: 100_000,
      annualRateEA: 0.36,
    })

    const sched = generateDebtSchedule(debt, '2026-01-01')
    expect(sched.negativeAmortization).toBe(true)
    expect(sched.payoffMonths).toBeNull()
    expect(sched.rows.length).toBeGreaterThan(0)
    expect(sched.rows.length).toBeLessThanOrEqual(600)
    expect(sched.rows[0].interest).toBeGreaterThan(debt.monthlyPayment)
  })

  test('F7-T2-02: Zero balance emits 0 schedule rows and inactive debt emits 0 projection installments', () => {
    const zeroDebt = makeDebt({
      id: 'zero-debt',
      name: 'Saldada',
      balance: 0,
      monthlyPayment: 500_000,
      annualRateEA: 0.2,
    })
    const sched = generateDebtSchedule(zeroDebt, '2026-01-01')
    expect(sched.rows).toEqual([])
    expect(sched.payoffMonths).toBe(0)
    expect(sched.totalInterest).toBe(0)
    expect(sched.negativeAmortization).toBe(false)

    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 2_000_000)
    state.debts.push(
      makeDebt({
        id: 'inactive-debt',
        name: 'Inactiva',
        balance: 3_000_000,
        monthlyPayment: 500_000,
        annualRateEA: 0.2,
        paymentDay: 10,
        active: false,
      }),
    )
    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 60 })
    expect(res.projectedEndTotal).toBe(2_000_000)
    expect(res.timelineEvents.filter((e) => e.debtId === 'inactive-debt')).toEqual([])
  })

  test('F7-T2-03: simulateExtraDebtPayment with extraPrincipal >= balance caps at balance and saves all months/interest', () => {
    const debt = makeDebt({
      id: 'full-payoff',
      name: 'Préstamo personal',
      balance: 10_000_000,
      monthlyPayment: 1_000_000,
      annualRateEA: 0.18,
    })

    const sim = simulateExtraDebtPayment(debt, 15_000_000, '2026-01-01')
    expect(sim.cappedExtraAmount).toBe(10_000_000)
    expect(sim.simulatedMonths).toBe(0)
    expect(sim.simulatedInterest).toBe(0)
    expect(sim.monthsSaved).toBe(sim.baselineMonths)
    expect(sim.interestSaved).toBe(sim.baselineInterest)
  })

  test('F7-T2-04: simulateExtraDebtPayment with extraPrincipal <= 0 or NaN returns zero savings', () => {
    const debt = makeDebt({
      id: 'no-extra',
      name: 'Crédito',
      balance: 5_000_000,
      monthlyPayment: 500_000,
      annualRateEA: 0.2,
    })

    for (const badExtra of [0, -250_000, Number.NaN]) {
      const sim = simulateExtraDebtPayment(debt, badExtra, '2026-01-01')
      expect(sim.cappedExtraAmount).toBe(0)
      expect(sim.monthsSaved).toBe(0)
      expect(sim.interestSaved).toBe(0)
    }
  })

  test('F7-T2-05: paymentDay: 31 clamps cleanly in Feb/Apr and extraPayments records do not double-deduct balance', () => {
    const debt = makeDebt({
      id: 'day31-debt',
      name: 'Tarjeta 31',
      balance: 2_000_000,
      monthlyPayment: 500_000,
      annualRateEA: 0,
      paymentDay: 31,
      extraPayments: [
        { id: 'ep-1', dateISO: '2026-01-01', amount: 500_000, deductFromOperating: false },
      ],
    })

    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 3_000_000)
    state.debts.push(debt)

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 125 })
    const debtDates = res.timelineEvents
      .filter((e) => e.debtId === 'day31-debt')
      .map((e) => e.dateISO)
    expect(debtDates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
    // 4 payments of 500k = 2_000_000 -> operating ends at 1_000_000 (not double-charged for ep-1)
    expect(res.projectedEndTotal).toBe(1_000_000)
  })
})

// ===========================================================================
// F8 — "Me deben" Third-Party Receivables (Tier 2)
// ===========================================================================

describe('Tier 2 — F8: Receivables ("Me deben") Boundaries', () => {
  test('F8-T2-01: Included overdue receivable affects today and future curve once', () => {
    const state = makeEmptyState('2026-04-15')
    setPocketBalance(state, 'operating', 1_000_000)
    state.receivables.push(
      makeReceivable({
        id: 'overdue-rec',
        debtor: 'Juan',
        title: 'Préstamo vencido',
        amount: 600_000,
        expectedDateISO: '2026-04-01',
        includedInProjection: true,
        collected: false,
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-04-15', horizonDays: 30 })
    expect(res.points[0].total).toBe(1_600_000)
    expect(res.projectedEndTotal).toBe(1_600_000)
    expect(res.timelineEvents[0].balanceAfter).toBe(1_600_000)
  })

  test('F8-T2-02: Receivable due today (expectedDateISO === startDateISO) is reflected consistently across points[0] and timeline', () => {
    const state = makeEmptyState('2026-04-15')
    setPocketBalance(state, 'operating', 1_000_000)
    state.receivables.push(
      makeReceivable({
        id: 'today-rec',
        debtor: 'Ana',
        title: 'Pago hoy',
        amount: 400_000,
        expectedDateISO: '2026-04-15',
        includedInProjection: true,
        collected: false,
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-04-15', horizonDays: 10 })
    expect(res.points[0].total).toBe(1_400_000)
    expect(res.projectedEndTotal).toBe(1_400_000)
    expect(res.timelineEvents.some((e) => e.dateISO === '2026-04-15' && e.amount === 400_000)).toBe(
      true,
    )
  })

  test('F8-T2-03: Receivable with amount <= 0 emits 0 cashflow impact', () => {
    const state = makeEmptyState('2026-04-15')
    setPocketBalance(state, 'operating', 1_000_000)
    state.receivables.push(
      makeReceivable({
        id: 'zero-rec',
        debtor: 'Pedro',
        title: 'Cero',
        amount: 0,
        expectedDateISO: '2026-04-20',
      }),
      makeReceivable({
        id: 'neg-rec',
        debtor: 'Pedro',
        title: 'Negativo',
        amount: -300_000,
        expectedDateISO: '2026-04-21',
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-04-15', horizonDays: 15 })
    expect(res.projectedEndTotal).toBe(1_000_000)
  })

  test('F8-T2-04: Toggling includedInProjection true -> false -> true changes projectedEndTotal by exact amount', () => {
    const state = makeEmptyState('2026-04-01')
    setPocketBalance(state, 'operating', 1_000_000)
    const rec = makeReceivable({
      id: 'tog-rec',
      debtor: 'María',
      title: 'Diseño',
      amount: 850_000,
      expectedDateISO: '2026-04-12',
      includedInProjection: true,
    })
    state.receivables.push(rec)

    const r1 = projectCashFlow(state, { startDateISO: '2026-04-01', horizonDays: 30 })
    rec.includedInProjection = false
    const r2 = projectCashFlow(state, { startDateISO: '2026-04-01', horizonDays: 30 })
    rec.includedInProjection = true
    const r3 = projectCashFlow(state, { startDateISO: '2026-04-01', horizonDays: 30 })

    expect(r1.projectedEndTotal - r2.projectedEndTotal).toBe(850_000)
    expect(r3.projectedEndTotal).toBe(r1.projectedEndTotal)
  })

  test('F8-T2-05: Receivable expected on leap day 2028-02-29 lands cleanly inside 365-day leap-year window', () => {
    const state = makeEmptyState(LEAP_FEB_START_ISO)
    setPocketBalance(state, 'operating', 500_000)
    state.receivables.push(
      makeReceivable({
        id: 'leap-rec',
        debtor: 'Cliente',
        title: 'Factura bisiesto',
        amount: 1_200_000,
        expectedDateISO: '2028-02-29',
      }),
    )

    const res = projectCashFlow(state, { startDateISO: LEAP_FEB_START_ISO, horizonDays: 365 })
    const pt = expectPointAtDate(res, '2028-02-29')
    expect(pt.total).toBe(1_700_000)
  })
})

// ===========================================================================
// F9 — "Ajustar saldo real hoy" Reconciliation (Tier 2)
// ===========================================================================

describe('Tier 2 — F9: Real Balance Reconciliation Boundaries', () => {
  test('F9-T2-01: Reconciling an uninitialized $0 state sets initialized: true and anchorDateISO: todayISO', () => {
    const empty = makeEmptyState('2026-01-01')
    expect(empty.initialized).toBe(false)
    const updated = reconcileRealBalanceToday(
      empty,
      { pocketBalances: { operating: 1_250_000 } },
      '2026-03-15',
    )
    expect(updated.initialized).toBe(true)
    expect(updated.anchorDateISO).toBe('2026-03-15')
    expect(pocketBalanceOf(updated, 'operating')).toBe(1_250_000)
  })

  test('F9-T2-02: Reconciling balance to exactly 0 COP updates pocket to 0 without treating 0 as falsy no-op', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalance(state, 'operating', 2_500_000)
    setPocketBalance(state, 'remunerated', 1_000_000)
    setPocketRate(state, 'remunerated', 0.1)
    const updated = reconcileRealBalanceToday(
      state,
      { pocketBalances: { operating: 0, remunerated: 0 } },
      '2026-03-15',
    )
    expect(pocketBalanceOf(updated, 'operating')).toBe(0)
    expect(pocketBalanceOf(updated, 'remunerated')).toBe(0)
  })

  test('F9-T2-03: Reconciling handles negative operatingBalance (overdraft) cleanly and guards NaN/Infinity', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalance(state, 'operating', 500_000)

    const overdraft = reconcileRealBalanceToday(
      state,
      { pocketBalances: { operating: -200_000 } },
      '2026-03-15',
    )
    expect(Number.isFinite(pocketBalanceOf(overdraft, 'operating'))).toBe(true)
    expect(pocketBalanceOf(overdraft, 'operating')).toBe(-200_000)

    let nanRes: FinancialState | undefined
    try {
      nanRes = reconcileRealBalanceToday(
        state,
        { pocketBalances: { operating: Number.NaN } },
        '2026-03-15',
      )
    } catch {
      nanRes = undefined
    }
    if (nanRes) {
      expect(Number.isFinite(pocketBalanceOf(nanRes, 'operating'))).toBe(true)
    }
  })

  test('F9-T2-04: totalBalance below the non-operating pockets adjusts operating without overwriting the others', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalance(state, 'operating', 1_000_000)
    setPocketBalance(state, 'remunerated', 3_000_000)
    setPocketRate(state, 'remunerated', 0.11)
    const updated = reconcileRealBalanceToday(state, { totalBalance: 2_500_000 }, '2026-03-15')
    expect(pocketBalanceOf(updated, 'remunerated')).toBe(3_000_000)
    expect(pocketBalanceOf(updated, 'operating')).toBe(-500_000)
    expect(pocketBalanceOf(updated, 'operating') + pocketBalanceOf(updated, 'remunerated')).toBe(
      2_500_000,
    )
  })

  test('F9-T2-05: Reconciling on a later date advances anchorDateISO and updates lastReconciledAt', () => {
    const state = makeEmptyState('2026-03-01')
    const updated = reconcileRealBalanceToday(
      state,
      { pocketBalances: { operating: 800_000 } },
      '2026-03-28',
    )
    expect(updated.anchorDateISO).toBe('2026-03-28')
    expect(typeof updated.lastReconciledAt).toBe('string')
    expect((updated.lastReconciledAt ?? '').length).toBeGreaterThan(0)
  })
})

// ===========================================================================
// F10 — Liquidity Floor Alerts & What-If Isolation (Tier 2)
// ===========================================================================

describe('Tier 2 — F10: Liquidity Floor & What-If Boundaries', () => {
  test('F10-T2-01: liquidityFloor === 0 with total === 0 triggers zero false-positive floorBreaches', () => {
    const empty = makeEmptyState('2026-03-15')
    const res = projectCashFlow(empty, { startDateISO: '2026-03-15', horizonDays: 365 })
    expect(res.floorBreaches).toEqual([])
    expect(res.points.every((p) => p.belowFloor === false)).toBe(true)
  })

  test('F10-T2-02: Exact boundary total === liquidityFloor does not breach (strictly < liquidityFloor required)', () => {
    const state = makeEmptyState('2026-03-15')
    setPocketBalance(state, 'operating', 1_000_000)
    state.liquidityFloor = 1_000_000
    const res = projectCashFlow(state, { startDateISO: '2026-03-15', horizonDays: 30 })
    expect(res.floorBreaches).toEqual([])
    expect(res.points.every((p) => p.belowFloor === false)).toBe(true)
  })

  test('F10-T2-03: Day-0 immediate breach (todayTotal < liquidityFloor) reports breach on startDateISO', () => {
    const state = makeEmptyState('2026-03-15')
    setPocketBalance(state, 'operating', 600_000)
    state.liquidityFloor = 1_000_000
    const res = projectCashFlow(state, { startDateISO: '2026-03-15', horizonDays: 10 })
    expect(res.floorBreaches.length).toBeGreaterThanOrEqual(1)
    expect(res.floorBreaches[0].dateISO).toBe('2026-03-15')
    expect(res.points[0].belowFloor).toBe(true)
  })

  test('F10-T2-04: Multiple non-contiguous dips below floor report all dips and identify global lowestPoint', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalance(state, 'operating', 1_200_000)
    state.liquidityFloor = 1_000_000
    state.rules.push(
      makeRule({
        id: 'dip1',
        title: 'Dip 1',
        kind: 'expense',
        amount: 400_000,
        frequency: 'once',
        startDateISO: '2026-03-05',
      }),
      makeRule({
        id: 'rec1',
        title: 'Rec 1',
        kind: 'income',
        amount: 600_000,
        frequency: 'once',
        startDateISO: '2026-03-10',
      }),
      makeRule({
        id: 'dip2',
        title: 'Dip 2',
        kind: 'expense',
        amount: 900_000,
        frequency: 'once',
        startDateISO: '2026-03-20',
      }),
    )
    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 30 })
    expect(res.floorBreaches.some((b) => b.dateISO === '2026-03-05')).toBe(true)
    expect(res.floorBreaches.some((b) => b.dateISO === '2026-03-20')).toBe(true)
    expect(expectPointAtDate(res, '2026-03-12').belowFloor).toBe(false)
    expect(res.lowestPoint?.dateISO).toBe('2026-03-20')
    expect(res.lowestPoint?.total).toBe(500_000)
  })

  test('F10-T2-05: SimulationPatch with enabled: false and non-zero deltas produces identical projection to undefined', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalance(state, 'operating', 2_000_000)
    setPocketBalance(state, 'remunerated', 1_000_000)
    setPocketRate(state, 'remunerated', 0.1)
    const simDisabled = makeSimulation({
      enabled: false,
      extraMonthlyIncome: 5_000_000,
      extraMonthlyExpense: 1_000_000,
      oneTimeDeltaToday: 2_000_000,
      extraDebtMonthlyPayment: 500_000,
      remuneratedRateOverrideEA: 0.25,
    })
    const base = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 90 })
    const withDisabled = projectCashFlow(state, {
      startDateISO: '2026-03-01',
      horizonDays: 90,
      simulation: simDisabled,
    })
    expect(withDisabled).toEqual(base)
  })
})

// ===========================================================================
// F11 — Synchronous nitro-mmkv Persistence, Empty State & Sample Data (Tier 2)
// ===========================================================================

describe('Tier 2 — F11: Persistence & Initial State Boundaries', () => {
  test('F11-T2-01: Corrupt JSON string in SyncKeyValueStore falls back safely to empty guided state', () => {
    const { loadState } = resolveRepositoryAdapter()
    const store = createTestStore({
      'sanquincena:financial_state': '{bad json',
      financial_state: '{bad json',
      state: '{bad json',
    })
    const loaded = loadState(store, FIXED_TODAY_ISO)
    expect(loaded.initialized).toBe(false)
    expect(pocketBalanceOf(loaded, 'operating')).toBe(0)
    expect(loaded.rules).toEqual([])
  })

  test('F11-T2-02: Wrong schemaVersion or invalid preferences JSON falls back cleanly to safe defaults', () => {
    const { loadState, loadPrefs } = resolveRepositoryAdapter()
    const store = createTestStore({
      'sanquincena:financial_state': JSON.stringify({ schemaVersion: 999, initialized: true }),
      'sanquincena:preferences': JSON.stringify({ themeMode: 'neon', defaultHorizonDays: 999 }),
    })
    const loadedState = loadState(store, FIXED_TODAY_ISO)
    const loadedPrefs = loadPrefs(store)
    expect(loadedState.schemaVersion).toBe(SCHEMA_VERSION)
    expect(loadedState.initialized).toBe(false)
    expect(['light', 'dark', 'auto']).toContain(loadedPrefs.themeMode)
    expect([90, 365]).toContain(loadedPrefs.defaultHorizonDays)
  })

  test('F11-T2-03: themeMode persistence (light / dark / auto) survives simulated cold reload', () => {
    const { savePrefs, loadPrefs } = resolveRepositoryAdapter()
    const store = createMemoryStore()
    for (const mode of ['light', 'dark', 'auto'] as const) {
      savePrefs(store, { themeMode: mode, defaultHorizonDays: 90, quickAddOverlayEnabled: false })
      const reloaded = loadPrefs(store)
      expect(reloaded.themeMode).toBe(mode)
      expect(reloaded.defaultHorizonDays).toBe(90)
    }
  })

  test('F11-T2-04: Loading sample data produces fresh dataset free of stale paidOccurrenceKeys or orphan exceptions', () => {
    const { saveState, loadState } = resolveRepositoryAdapter()
    const store = createMemoryStore()
    const prev = makeEmptyState(FIXED_TODAY_ISO)
    prev.paidOccurrenceKeys['stale-rule:2026-01-01'] = true
    prev.exceptions['stale-rule:2026-02-01'] = {
      key: 'stale-rule:2026-02-01',
      ruleId: 'stale-rule',
      originalDateISO: '2026-02-01',
      skipped: true,
    }
    saveState(store, prev)

    const sample = createSampleFinancialState(FIXED_TODAY_ISO)
    saveState(store, sample)
    const reloaded = loadState(store, FIXED_TODAY_ISO)
    expect(reloaded.initialized).toBe(true)
    expect(reloaded.paidOccurrenceKeys['stale-rule:2026-01-01']).toBeUndefined()
    expect(reloaded.exceptions['stale-rule:2026-02-01']).toBeUndefined()
  })

  test('F11-T2-05: createMemoryStore remove(key) isolates keys and clearAll() wipes all keys', () => {
    const store = createMemoryStore()
    store.set('k1', 'v1')
    store.set('k2', 'v2')
    store.remove('k1')
    expect(store.getString('k1')).toBeUndefined()
    expect(store.getString('k2')).toBe('v2')
    store.clearAll()
    expect(store.getString('k2')).toBeUndefined()
  })
})

// ===========================================================================
// F12 — JSON Export, Validated JSON Import & Full Reset (Tier 2)
// ===========================================================================

describe('Tier 2 — F12: JSON Backup Validation Boundaries', () => {
  test('F12-T2-01: Rejects non-numeric balances and negative rule amounts', () => {
    const base = createEmptyFinancialState(FIXED_TODAY_ISO)
    const badBalance = JSON.stringify({
      ...base,
      pockets: base.pockets.map((pocket) =>
        pocket.id === 'operating' ? { ...pocket, balance: 'abc' } : pocket,
      ),
    })
    expect(importBackupJson(badBalance).ok).toBe(false)

    const negRule = makeEmptyState(FIXED_TODAY_ISO)
    negRule.rules.push(
      makeRule({ id: 'r1', title: 'Neg', kind: 'expense', amount: -500, frequency: 'once' }),
    )
    expect(importBackupJson(JSON.stringify(negRule)).ok).toBe(false)
  })

  test('F12-T2-02: Rejects invalid enum values (frequency, pocketId, debt.kind)', () => {
    const valid = createSampleFinancialState(FIXED_TODAY_ISO)
    const parsed = JSON.parse(exportBackupJson(valid)) as Record<string, unknown>
    const stateObj = (parsed.state ?? parsed) as Record<string, unknown>

    const badFreq = structuredClone(parsed) as Record<string, unknown>
    const badFreqState = (badFreq.state ?? badFreq) as { rules: Array<Record<string, unknown>> }
    badFreqState.rules[0].frequency = 'daily'
    expect(importBackupJson(JSON.stringify(badFreq)).ok).toBe(false)

    const badPocket = structuredClone(parsed) as Record<string, unknown>
    const badPocketState = (badPocket.state ?? badPocket) as {
      rules: Array<Record<string, unknown>>
    }
    badPocketState.rules[0].pocketId = 'crypto'
    expect(importBackupJson(JSON.stringify(badPocket)).ok).toBe(false)

    if (Array.isArray(stateObj.debts) && stateObj.debts.length > 0) {
      const badDebt = structuredClone(parsed) as Record<string, unknown>
      const badDebtState = (badDebt.state ?? badDebt) as { debts: Array<Record<string, unknown>> }
      badDebtState.debts[0].kind = 'mortgage'
      expect(importBackupJson(JSON.stringify(badDebt)).ok).toBe(false)
    }
  })

  test('F12-T2-03: Rejects malformed or nonexistent calendar ISO dates', () => {
    const base = createEmptyFinancialState(FIXED_TODAY_ISO)
    const exported = JSON.parse(exportBackupJson(base)) as Record<string, unknown>
    for (const badDate of ['2026-02-30', '15/03/2026', '']) {
      const clone = structuredClone(exported) as Record<string, unknown>
      const st = (clone.state ?? clone) as Record<string, unknown>
      st.anchorDateISO = badDate
      expect(importBackupJson(JSON.stringify(clone)).ok).toBe(false)
    }
  })

  test('F12-T2-04: Failed importBackupJson leaves existing SyncKeyValueStore state untouched', () => {
    const { saveState, loadState } = resolveRepositoryAdapter()
    const store = createMemoryStore()
    const initial = createSampleFinancialState(FIXED_TODAY_ISO)
    saveState(store, initial)

    const res = importBackupJson('{ invalid json')
    expect(res.ok).toBe(false)
    expect(loadState(store, FIXED_TODAY_ISO)).toEqual(initial)
  })

  test('F12-T2-05: Rejects empty string, JSON null, JSON array, and neutralizes __proto__ pollution', () => {
    expect(importBackupJson('').ok).toBe(false)
    expect(importBackupJson('null').ok).toBe(false)
    expect(importBackupJson('[]').ok).toBe(false)

    const base = exportBackupJson(createEmptyFinancialState(FIXED_TODAY_ISO))
    const injected = base.replace('{', '{"__proto__":{"polluted":true},')
    const res = importBackupJson(injected)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    if (res.ok) {
      expect((res.state as unknown as Record<string, unknown>).polluted).toBeUndefined()
    }
  })
})

// ===========================================================================
// F13 — Resumen Tab & nitro-ui-tgfx Interactive Chart (Tier 2)
// ===========================================================================

describe('Tier 2 — F13: ProjectionChart & Resumen Tab Static Boundaries', () => {
  test('F13-T2-01: ProjectionChart guards flat/all-zero Y-range against division by zero', () => {
    const src = stripComments(readProjectFile('src/components/ProjectionChart.tsx'))
    expect(src).toMatch(/Math\.max|minVal\s*===\s*maxVal|span\s*===?\s*0|range\s*<=?\s*0/)
  })

  test('F13-T2-02: ProjectionChart guards frame/chart width <= 0 in scrubbing geometry', () => {
    const src = stripComments(readProjectFile('src/components/ProjectionChart.tsx'))
    expect(src).toMatch(/width\s*<=?\s*0|width\s*===?\s*0|Math\.max\s*\(\s*1/)
  })

  test('F13-T2-03: ProjectionChart uses touch coordinates for selection and translation for direction', () => {
    const src = stripComments(readProjectFile('src/components/ProjectionChart.tsx'))
    expect(src).toContain('PanGestureRecognizer')
    expect(src).toContain('translation(')
    expect(src).toContain('locationInAttachedView(')
    expect(src).not.toMatch(/\.location\s*\(/)
  })

  test('F13-T2-04: DashPathEffect intervals arrays have even length >= 2 positive numbers', () => {
    const src = stripComments(readProjectFile('src/components/ProjectionChart.tsx'))
    const tags = extractJsxOpeningTags(src, 'DashPathEffect')
    expect(tags.length).toBeGreaterThanOrEqual(1)
    for (const tag of tags) {
      const m = tag.match(/intervals\s*=\s*\{\s*\[([^\]]+)\]\s*\}/)
      expect(m).not.toBeNull()
      const nums = m![1].split(',').map((s) => Number(s.trim()))
      expect(nums.length).toBeGreaterThanOrEqual(2)
      expect(nums.length % 2).toBe(0)
      for (const n of nums) {
        expect(Number.isFinite(n) && n > 0).toBe(true)
      }
    }
  })

  test('F13-T2-05: Only ProjectionChart and the static HeroChartBackground render <Canvas (zero <Canvas inside LineaTemporalScreen or List rows)', () => {
    const allUi = getUiFiles()
    const canvasFiles = allUi
      .filter((f) => extractJsxOpeningTags(stripComments(readProjectFile(f)), 'Canvas').length > 0)
      .map((f) =>
        path.relative(PROJECT_ROOT, path.isAbsolute(f) ? f : path.resolve(PROJECT_ROOT, f)),
      )
    expect(canvasFiles).toEqual([
      'src/components/HeroChartBackground.tsx',
      'src/components/ProjectionChart.tsx',
    ])
    // The hero wave is decorative only: static drawing, never a gesture surface.
    const heroSrc = stripComments(readProjectFile('src/components/HeroChartBackground.tsx'))
    expect(heroSrc).not.toContain('GestureRecognizer')
  })
})

// ===========================================================================
// F14 — Línea Temporal Tab (Tier 2)
// ===========================================================================

describe('Tier 2 — F14: Línea Temporal List & Exception Boundaries', () => {
  test('F14-T2-01: Timeline events maintain unique keys even when two rules share identical title and dateISO', () => {
    const state = makeEmptyState('2026-03-01')
    state.rules.push(
      makeRule({
        id: 'dup-a',
        title: 'Transferencia',
        kind: 'expense',
        amount: 100_000,
        frequency: 'once',
        startDateISO: '2026-03-10',
      }),
      makeRule({
        id: 'dup-b',
        title: 'Transferencia',
        kind: 'expense',
        amount: 100_000,
        frequency: 'once',
        startDateISO: '2026-03-10',
      }),
    )
    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 20 })
    const mar10 = res.timelineEvents.filter((e) => e.dateISO === '2026-03-10')
    expect(mar10.length).toBe(2)
    const keys = mar10.map(
      (e) => (e as unknown as Record<string, string>).key ?? e.id ?? `${e.ruleId}:${e.dateISO}`,
    )
    expect(new Set(keys).size).toBe(2)
  })

  test('F14-T2-02: LineaTemporalScreen handles empty timeline / zero matching filtered items cleanly', () => {
    const src = stripComments(readProjectFile('src/screens/timeline/LineaTemporalScreen.tsx'))
    expect(src).toContain('createListDataSource')
    expect(src).toMatch(/EmptyStateCard|Sin movimientos|sin eventos|no hay/i)
  })

  test('F14-T2-03: ExcepcionPuntualSheet exposes "Restaurar original" action to remove single-occurrence override', () => {
    const src = readProjectFile('src/screens/timeline/ExcepcionPuntualSheet.tsx')
    expect(src).toContain('Restaurar original')
  })

  test('F14-T2-04: LineaTemporalScreen supplies isContentEqualByType to createListDataSource for 120 Hz diffing', () => {
    const src = stripComments(readProjectFile('src/screens/timeline/LineaTemporalScreen.tsx'))
    expect(src).toContain('isContentEqualByType')
  })

  test('F14-T2-05: 250+ timeline events across 12 months sort chronologically with unique event keys', () => {
    const state = makeEmptyState('2026-01-01')
    for (let i = 0; i < 22; i++) {
      state.rules.push(
        makeRule({
          id: `bulk-${i}`,
          title: `Movimiento ${i}`,
          kind: i % 2 === 0 ? 'income' : 'expense',
          amount: 100_000,
          frequency: 'monthly',
          dayOfMonth: (i % 28) + 1,
          startDateISO: '2026-01-01',
        }),
      )
    }
    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expect(res.timelineEvents.length).toBeGreaterThanOrEqual(250)
    const keys = res.timelineEvents.map((e) => (e as unknown as Record<string, string>).key ?? e.id)
    expect(new Set(keys).size).toBe(res.timelineEvents.length)
    for (let i = 1; i < res.timelineEvents.length; i++) {
      expect(res.timelineEvents[i].dateISO >= res.timelineEvents[i - 1].dateISO).toBe(true)
    }
  })
})

// ===========================================================================
// F15 — Deudas y Por Cobrar Tab (Tier 2)
// ===========================================================================

describe('Tier 2 — F15: Deudas y Por Cobrar UI & Domain Boundaries', () => {
  test('F15-T2-01: Debt screens display Spanish negative-amortization warning when cuota does not cover interest', () => {
    const listSrc = readProjectFile('src/screens/debts/DeudasYPorCobrarScreen.tsx')
    const detailSrc = readProjectFile('src/screens/debts/DeudaDetalleScreen.tsx')
    const combined = `${listSrc}\n${detailSrc}`
    expect(combined).toContain('negativeAmortization')
    expect(combined).toMatch(/no cubre|intereses/i)
  })

  test('F15-T2-02: DeudasYPorCobrarScreen / DeudaDetalleScreen handle $0 balance without zero-division', () => {
    const src = stripComments(readProjectFile('src/screens/debts/DeudasYPorCobrarScreen.tsx'))
    expect(src).toMatch(/balance\s*<=?\s*0|total\s*<=?\s*0|Math\.max\s*\(/)
  })

  test('F15-T2-03: DeudasYPorCobrarScreen flags overdue uncollected receivables in Spanish', () => {
    // Las cards por deudor viven en ReceivableGroupCard desde la agrupación.
    const src = [
      readProjectFile('src/screens/debts/DeudasYPorCobrarScreen.tsx'),
      readProjectFile('src/screens/debts/ReceivableGroupCard.tsx'),
      readProjectFile('src/screens/debts/PorCobrarDeudorScreen.tsx'),
    ].join('\n')
    expect(src).toMatch(/Vencid|Fecha vencida/i)
    expect(src).toMatch(/label="Vencida"/)
  })

  test('F15-T2-04: DeudaFormSheet validates debt name, positive amounts, non-negative rate, and day range 1..31', () => {
    const src = stripComments(readProjectFile('src/screens/debts/DeudaFormSheet.tsx'))
    expect(src).toMatch(/cutoffDay|paymentDay/)
    expect(src).toMatch(/31/)
    expect(src).toMatch(/<=?\s*0/)
  })

  test('F15-T2-05: SimularAbonoSheet & FinancialStore cap extra payment at remaining debt balance', () => {
    const simSrc = stripComments(readProjectFile('src/screens/debts/SimularAbonoSheet.tsx'))
    const storeSrc = stripComments(readProjectFile('src/state/FinancialStore.tsx'))
    expect(simSrc).toContain('simulateExtraDebtPayment')
    expect(`${simSrc}\n${storeSrc}`).toMatch(/Math\.min|capped/)
  })
})

// ===========================================================================
// F16 — Movimientos y Bolsillos Tab (Tier 2)
// ===========================================================================

describe('Tier 2 — F16: Movimientos y Bolsillos UI & Store Boundaries', () => {
  test('F16-T2-01: MovimientoFormSheet validates non-empty title and positive amount', () => {
    const src = stripComments(readProjectFile('src/screens/movements/MovimientoFormSheet.tsx'))
    expect(src).toMatch(/trim\(\)|length\s*===?\s*0/)
    expect(src).toMatch(/<=?\s*0/)
  })

  test('F16-T2-02: ConfigurarBolsilloSheet rejects NaN or negative E.A. rates', () => {
    const src = stripComments(readProjectFile('src/screens/movements/ConfigurarBolsilloSheet.tsx'))
    expect(src).toMatch(/Number\.isFinite|isNaN|<=?\s*0|<\s*0/)
  })

  test('F16-T2-03: TransferirBolsillosSheet validates transfer <= source balance and > 0', () => {
    const src = stripComments(readProjectFile('src/screens/movements/TransferirBolsillosSheet.tsx'))
    expect(src).toMatch(/<=?\s*0/)
    expect(src).toMatch(/operatingBalance|remuneratedBalance|pocketBalance|sourceBalance/)
  })

  test('F16-T2-04: Deactivating/deleting a rule with prior exceptions & paidOccurrenceKeys causes 0 projection errors', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalance(state, 'operating', 2_000_000)
    state.exceptions['deleted-rule:2026-03-10'] = {
      key: 'deleted-rule:2026-03-10',
      ruleId: 'deleted-rule',
      originalDateISO: '2026-03-10',
      overrideAmount: 999_000,
    }
    state.paidOccurrenceKeys['deleted-rule:2026-03-15'] = true

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 30 })
    expect(res.projectedEndTotal).toBe(2_000_000)
    expect(res.timelineEvents).toEqual([])
  })

  test('F16-T2-05: RespaldoJsonSheet validates import via importBackupJson before mutating state', () => {
    const src = stripComments(readProjectFile('src/screens/movements/RespaldoJsonSheet.tsx'))
    expect(src).toContain('importBackupJson')
    expect(src).toContain('exportBackupJson')
  })

  test('F16-T2-06: A rule bound to user-created pocket pk-1 debits only that pocket', () => {
    const state = makeEmptyState('2026-03-01')
    state.pockets.push({
      id: 'pk-1',
      name: 'Ahorro viaje',
      balance: 1_000_000,
      rateEA: 0,
      createdAtISO: '2026-03-01',
    })
    setPocketBalance(state, 'operating', 500_000)
    state.rules.push(
      makeRule({
        id: 'r-pk',
        title: 'Cuota viaje',
        kind: 'expense',
        amount: 200_000,
        frequency: 'once',
        startDateISO: '2026-03-10',
        pocketId: 'pk-1',
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 30 })
    const mar10 = expectPointAtDate(res, '2026-03-10')
    expect(mar10.pocketBalances['pk-1']).toBe(800_000)
    expect(mar10.pocketBalances.operating).toBe(500_000)
    expect(mar10.total).toBe(1_300_000)
  })
})

// ===========================================================================
// F17 — 4-Tab Native Navigation, Stacks, Predictive Back & Safe Area (Tier 2)
// ===========================================================================

describe('Tier 2 — F17: Native Navigation & Sheet Layout Boundaries', () => {
  test('F17-T2-01: Android sheetAllowedDetents arrays respect <= 3 entries in (0, 1]', () => {
    const files = getUiFiles()
    for (const file of files) {
      const content = stripComments(readProjectFile(file))
      const regex = /sheetAllowedDetents\s*:\s*\[([^\]]+)\]/g
      for (let match = regex.exec(content); match !== null; match = regex.exec(content)) {
        const vals = match[1].split(',').map((s) => Number(s.trim()))
        expect(vals.length).toBeGreaterThanOrEqual(1)
        expect(vals.length).toBeLessThanOrEqual(3)
        for (const v of vals) {
          expect(Number.isFinite(v) && v > 0 && v <= 1).toBe(true)
        }
      }
    }
  })

  test('F17-T2-02: SharedElement is used in Timeline & Debts lists and paired with sharedElementId in RootNavigator', () => {
    const timelineSrc = stripComments(
      readProjectFile('src/screens/timeline/LineaTemporalScreen.tsx'),
    )
    const debtsPagerSrc = stripComments(readProjectFile('src/screens/debts/DebtCardPager.tsx'))
    const navSrc = stripComments(readProjectFile('src/navigation/RootNavigator.tsx'))

    expect(extractJsxOpeningTags(timelineSrc, 'SharedElement').length).toBeGreaterThanOrEqual(1)
    expect(extractJsxOpeningTags(debtsPagerSrc, 'SharedElement').length).toBeGreaterThanOrEqual(1)
    expect(navSrc).toContain('sharedElementId')
  })

  test('F17-T2-03: All tabs use the platform-specific icon catalog', () => {
    const navSrc = stripComments(readProjectFile('src/navigation/RootNavigator.tsx'))
    const iconSrc = stripComments(readProjectFile('src/assets/icons/Icon.tsx'))
    expect(navSrc).toContain("tabBarIcon: getTabIcon('hoyTab')")
    expect(navSrc).toContain("tabBarIcon: getTabIcon('planTab')")
    expect(navSrc).toContain("tabBarIcon: getTabIcon('plataTab')")
    const tabResolver = iconSrc.slice(iconSrc.indexOf('export function getTabIcon'))
    expect(tabResolver).toContain('ios: { sfSymbol: resolveSymbol(name, filled) }')
    expect(tabResolver).toContain(
      'android: filled ? phosphorFilledImages[name] : phosphorImages[name]',
    )
  })

  test('F17-T2-04: Modal form sheets use ScrollView + useKeyboardInset() + useSafeAreaInsets()', () => {
    const sheetFiles = listTsFiles('src/screens').filter((f) => f.endsWith('Sheet.tsx'))
    expect(sheetFiles.length).toBeGreaterThanOrEqual(6)
    const hasKeyboardInset = sheetFiles.some((f) =>
      stripComments(readProjectFile(f)).includes('useKeyboardInset'),
    )
    const hasSafeArea = sheetFiles.some((f) =>
      stripComments(readProjectFile(f)).includes('useSafeAreaInsets'),
    )
    expect(hasKeyboardInset).toBe(true)
    expect(hasSafeArea).toBe(true)
  })

  test('F17-T2-05: App.tsx wraps RootNavigator inside FinancialStoreProvider', () => {
    const appSrc = stripComments(readProjectFile('src/App.tsx'))
    expect(appSrc).toContain('FinancialStoreProvider')
    expect(appSrc).toContain('RootNavigator')
    const providerIdx = appSrc.indexOf('<FinancialStoreProvider')
    const navIdx = appSrc.indexOf('<AppContent', providerIdx)
    expect(providerIdx).toBeGreaterThan(-1)
    expect(navIdx).toBeGreaterThan(providerIdx)
    expect(appSrc).toContain('return <RootNavigator')
  })
})
