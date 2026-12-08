import { expect } from 'bun:test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { LanguageVariant, SyntaxKind } from 'typescript/unstable/ast'
import { computeLineStarts, createScanner } from 'typescript/unstable/ast/scanner'
import type {
  DailyProjectionPoint,
  Debt,
  FinancialState,
  MovementRule,
  Pocket,
  PocketId,
  PocketTransfer,
  ProjectionResult,
  Receivable,
  SimulationPatch,
} from '../../src/domain/types'
import type { SyncKeyValueStore } from '../../src/storage/kv'

export const PROJECT_ROOT = path.resolve(import.meta.dir, '../..')
export const FIXED_TODAY_ISO = '2026-03-15'
export const LEAP_FEB_START_ISO = '2028-02-01'

// Exact 39 keys from node_modules/nitro-ui-renderer/src/types/LayoutStyleProps.ts
export const LAYOUT_ALLOWED_KEYS: ReadonlySet<string> = new Set([
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'flex',
  'flexDirection',
  'flexWrap',
  'gap',
  'rowGap',
  'columnGap',
  'flexShrink',
  'flexGrow',
  'justifyContent',
  'alignItems',
  'alignSelf',
  'width',
  'height',
  'aspectRatio',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'margin',
  'marginHorizontal',
  'marginVertical',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'padding',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingHorizontal',
  'paddingVertical',
  'overflow',
  'borderWidth',
])

// Exact 17 keys from View.ts / StylePropSetters.ts + ImageStyleProps
export const STYLE_ALLOWED_KEYS: ReadonlySet<string> = new Set([
  'opacity',
  'borderColor',
  'cornerRadius',
  'maskedCorners',
  'cornerCurve',
  'translateX',
  'translateY',
  'translateZ',
  'scale',
  'scaleX',
  'scaleY',
  'scaleZ',
  'rotate',
  'background',
  'boxShadow',
  'filter',
  'tintColor',
])

export const BANNED_PACKAGES: ReadonlyArray<string | RegExp> = [
  'react-native',
  /^react-native\//,
  'react-native-reanimated',
  'react-native-gesture-handler',
  'react-native-safe-area-context',
  'react-native-screens',
  'react-native-svg',
  'react-dom',
  /^react-dom\//,
  'expo',
  /^expo-/,
]

export function makeEmptyState(todayISO: string = FIXED_TODAY_ISO): FinancialState {
  const { createEmptyFinancialState } =
    require('../../src/domain/backup') as typeof import('../../src/domain/backup')
  return createEmptyFinancialState(todayISO)
}

/** Replaces the balance of the given pockets, leaving the rest untouched. */
export function setPocketBalances(
  state: FinancialState,
  values: Partial<Record<PocketId, number>>,
): void {
  state.pockets = state.pockets.map((pocket) =>
    values[pocket.id] !== undefined ? { ...pocket, balance: values[pocket.id]! } : pocket,
  )
}

/** Sets the E.A. rate of one pocket. */
export function setPocketRate(state: FinancialState, id: PocketId, rateEA: number): void {
  state.pockets = state.pockets.map((pocket) => (pocket.id === id ? { ...pocket, rateEA } : pocket))
}

/** Returns the pocket with the given id; fails the test when it is missing. */
export function pocketOf(state: FinancialState, id: PocketId): Pocket {
  const pocket = state.pockets.find((item) => item.id === id)
  expect(pocket).toBeDefined()
  return pocket as Pocket
}

export function makeRule(
  overrides: Partial<MovementRule> &
    Pick<MovementRule, 'id' | 'title' | 'kind' | 'amount' | 'frequency'>,
): MovementRule {
  return {
    startDateISO: FIXED_TODAY_ISO,
    dayOfMonth: 15,
    pocketId: 'operating',
    category: 'General',
    active: true,
    ...overrides,
  }
}

export function makeDebt(
  overrides: Partial<Debt> &
    Pick<Debt, 'id' | 'name' | 'balance' | 'monthlyPayment' | 'annualRateEA'>,
): Debt {
  return {
    kind: 'loan',
    cutoffDay: 5,
    paymentDay: 15,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

export function makeReceivable(
  overrides: Partial<Receivable> &
    Pick<Receivable, 'id' | 'debtor' | 'title' | 'amount' | 'expectedDateISO'>,
): Receivable {
  return {
    includedInProjection: true,
    collected: false,
    ...overrides,
  }
}

export function makeTransfer(
  overrides: Partial<PocketTransfer> &
    Pick<PocketTransfer, 'id' | 'from' | 'to' | 'amount' | 'dateISO'>,
): PocketTransfer {
  return {
    ...overrides,
  }
}

export function makeSimulation(overrides: Partial<SimulationPatch> = {}): SimulationPatch {
  return {
    enabled: true,
    extraMonthlyIncome: 0,
    extraMonthlyExpense: 0,
    oneTimeDeltaToday: 0,
    extraDebtMonthlyPayment: 0,
    ...overrides,
  }
}

export function createTestStore(initial?: Record<string, string>): SyncKeyValueStore {
  const { createMemoryStore } =
    require('../../src/storage/kv') as typeof import('../../src/storage/kv')
  const store = createMemoryStore()
  if (initial) {
    for (const [key, value] of Object.entries(initial)) {
      store.set(key, value)
    }
  }
  return store
}

export function expectClose(actual: number, expected: number, tolerance: number = 1): void {
  expect(Number.isFinite(actual)).toBe(true)
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance)
}

export function expectPointAtDate(result: ProjectionResult, dateISO: string): DailyProjectionPoint {
  const found = result.points.find((p) => p.dateISO === dateISO)
  expect(found).toBeDefined()
  return found as DailyProjectionPoint
}

function nextISODateUTC(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + 1))
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export function expectValidProjection(result: ProjectionResult, expectedMinDays: number): void {
  expect(Array.isArray(result.points)).toBe(true)
  expect(result.points.length).toBeGreaterThanOrEqual(expectedMinDays)
  expect(Number.isFinite(result.projectedEndTotal)).toBe(true)
  expect(Number.isFinite(result.projectedTotalInterestEarned)).toBe(true)

  for (let i = 0; i < result.points.length; i++) {
    const pt = result.points[i] as DailyProjectionPoint & Record<string, unknown>
    expect(pt.dateISO).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(Number.isFinite(pt.total)).toBe(true)
    expect(typeof pt.belowFloor).toBe('boolean')

    const op =
      typeof pt.operatingBalance === 'number'
        ? pt.operatingBalance
        : typeof pt.operating === 'number'
          ? pt.operating
          : undefined
    const rem =
      typeof pt.remuneratedBalance === 'number'
        ? pt.remuneratedBalance
        : typeof pt.remunerated === 'number'
          ? pt.remunerated
          : undefined

    if (op !== undefined && rem !== undefined) {
      expect(Number.isFinite(op)).toBe(true)
      expect(Number.isFinite(rem)).toBe(true)
      expect(Math.abs(op + rem - pt.total)).toBeLessThanOrEqual(1)
    }

    if (i > 0) {
      const prev = result.points[i - 1]!
      expect(pt.dateISO).toBe(nextISODateUTC(prev.dateISO))
    }
  }

  if (result.points.length > 0) {
    expect(result.lowestPoint).not.toBeNull()
    expect(result.projectedEndTotal).toBe(result.points[result.points.length - 1]!.total)
  }
}

export function listTsFiles(relDir: string, options: { includeTests?: boolean } = {}): string[] {
  const absDir = path.resolve(PROJECT_ROOT, relDir)
  if (!existsSync(absDir)) {
    return []
  }
  const results: string[] = []
  const walk = (dir: string) => {
    const entries = readdirSync(dir)
    entries.sort()
    for (const entry of entries) {
      if (entry === 'node_modules' || entry === '.git' || entry === '.nitro') {
        continue
      }
      if (!options.includeTests && entry === '__tests__') {
        continue
      }
      const full = path.join(dir, entry)
      const st = statSync(full)
      if (st.isDirectory()) {
        walk(full)
      } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
        if (
          !options.includeTests &&
          (entry.endsWith('.test.ts') || entry.endsWith('.test.tsx') || entry.endsWith('.spec.ts'))
        ) {
          continue
        }
        results.push(full)
      }
    }
  }
  walk(absDir)
  return results
}

export function readProjectFile(relPath: string): string {
  const absPath = path.isAbsolute(relPath) ? relPath : path.resolve(PROJECT_ROOT, relPath)
  if (!existsSync(absPath)) {
    throw new Error(`Required project file missing: ${relPath} (${absPath})`)
  }
  return readFileSync(absPath, 'utf8')
}

export function scanImports(filePath: string): { kind: string; path: string }[] {
  const absPath = path.isAbsolute(filePath) ? filePath : path.resolve(PROJECT_ROOT, filePath)
  const code = readProjectFile(absPath)
  const loader = absPath.endsWith('.tsx') ? 'tsx' : 'ts'
  const transpiler = new Bun.Transpiler({ loader })
  return transpiler.scanImports(code).map((imp) => ({ kind: imp.kind, path: imp.path }))
}

function posToLine(lineStarts: number[], pos: number): number {
  let lo = 0
  let hi = lineStarts.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lineStarts[mid]! <= pos) {
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return lo
}

export function tokenizeTs(
  code: string,
): Array<{ kind: number; text: string; pos: number; line: number }> {
  const lineStarts = computeLineStarts(code)
  const scanner = createScanner(true, LanguageVariant.JSX, code)
  const tokens: Array<{ kind: number; text: string; pos: number; line: number }> = []
  const templateBraceStack: number[] = []
  let lastEnd = -1

  while (true) {
    let kind = scanner.scan()
    if (kind === SyntaxKind.EndOfFile) {
      break
    }
    if (kind === SyntaxKind.TemplateHead) {
      templateBraceStack.push(1)
    } else if (kind === SyntaxKind.OpenBraceToken && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1]!++
    } else if (kind === SyntaxKind.CloseBraceToken && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1]!--
      if (templateBraceStack[templateBraceStack.length - 1] === 0) {
        kind = scanner.reScanTemplateToken(false)
        if (kind === SyntaxKind.TemplateTail) {
          templateBraceStack.pop()
        } else if (kind === SyntaxKind.TemplateMiddle) {
          templateBraceStack[templateBraceStack.length - 1] = 1
        }
      }
    }

    const pos = scanner.getTokenStart()
    const end = scanner.getTokenEnd()
    if (end <= lastEnd) {
      // The TS scanner can return a zero-length PrivateIdentifier for a '#'
      // that is not followed by an identifier (for example inside /#/),
      // without advancing. Skip one character so tokenization always makes
      // progress instead of looping until it exhausts memory.
      scanner.resetTokenState(Math.min(pos + 1, code.length))
      continue
    }
    lastEnd = end
    tokens.push({
      kind,
      text: scanner.getTokenText(),
      pos,
      line: posToLine(lineStarts, pos),
    })
  }
  return tokens
}

export function stripComments(source: string): string {
  const tokens = tokenizeTs(source)
  const chunks: string[] = []
  let cursor = 0
  for (const tok of tokens) {
    if (tok.pos > cursor) {
      chunks.push(source.slice(cursor, tok.pos).replace(/[^\n\r]/g, ' '))
    }
    chunks.push(tok.text)
    cursor = tok.pos + tok.text.length
  }
  if (cursor < source.length) {
    chunks.push(source.slice(cursor).replace(/[^\n\r]/g, ' '))
  }
  return chunks.join('')
}

export function extractJsxObjectLiteralProps(
  filePath: string,
  propName: 'layout' | 'style',
): Array<{ line: number; keys: string[]; raw: string }> {
  const absPath = path.isAbsolute(filePath) ? filePath : path.resolve(PROJECT_ROOT, filePath)
  const code = readProjectFile(absPath)
  const tokens = tokenizeTs(code)
  const results: Array<{ line: number; keys: string[]; raw: string }> = []

  for (let i = 0; i + 3 < tokens.length; i++) {
    const tProp = tokens[i]!
    const tEq = tokens[i + 1]!
    const tOuterBrace = tokens[i + 2]!
    const tInnerBrace = tokens[i + 3]!

    if (
      tProp.text === propName &&
      tEq.kind === SyntaxKind.EqualsToken &&
      tOuterBrace.kind === SyntaxKind.OpenBraceToken &&
      tInnerBrace.kind === SyntaxKind.OpenBraceToken
    ) {
      // Ensure propName isn't preceded by `.` (e.g. foo.layout = ...)
      const prev = i > 0 ? tokens[i - 1] : undefined
      if (prev && prev.kind === SyntaxKind.DotToken) {
        continue
      }

      const keys: string[] = []
      let braceDepth = 1
      let parenDepth = 0
      let bracketDepth = 0
      let expectingKey = true
      let endPos = tInnerBrace.pos
      let j = i + 4

      while (j < tokens.length && braceDepth > 0) {
        const tok = tokens[j]!
        endPos = tok.pos + tok.text.length

        if (tok.kind === SyntaxKind.OpenBraceToken) {
          braceDepth++
          expectingKey = false
        } else if (tok.kind === SyntaxKind.CloseBraceToken) {
          braceDepth--
          if (braceDepth === 0) {
            break
          }
        } else if (tok.kind === SyntaxKind.OpenParenToken) {
          parenDepth++
        } else if (tok.kind === SyntaxKind.CloseParenToken) {
          parenDepth = Math.max(0, parenDepth - 1)
        } else if (tok.kind === SyntaxKind.OpenBracketToken) {
          bracketDepth++
        } else if (tok.kind === SyntaxKind.CloseBracketToken) {
          bracketDepth = Math.max(0, bracketDepth - 1)
        } else if (braceDepth === 1 && parenDepth === 0 && bracketDepth === 0) {
          if (tok.kind === SyntaxKind.CommaToken) {
            expectingKey = true
          } else if (expectingKey) {
            if (tok.kind === SyntaxKind.DotDotDotToken) {
              expectingKey = false
            } else {
              const next = tokens[j + 1]
              if (
                next &&
                (next.kind === SyntaxKind.ColonToken ||
                  next.kind === SyntaxKind.CommaToken ||
                  next.kind === SyntaxKind.CloseBraceToken)
              ) {
                const rawKey = tok.text
                const cleanKey =
                  (rawKey.startsWith("'") && rawKey.endsWith("'")) ||
                  (rawKey.startsWith('"') && rawKey.endsWith('"'))
                    ? rawKey.slice(1, -1)
                    : rawKey
                keys.push(cleanKey)
                expectingKey = false
              }
            }
          }
        }
        j++
      }

      results.push({
        line: tProp.line,
        keys,
        raw: code.slice(tInnerBrace.pos, endPos),
      })
    }
  }

  return results
}
