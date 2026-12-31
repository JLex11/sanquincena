import { describe, expect, mock, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import {
  BANNED_PACKAGES,
  extractJsxObjectLiteralProps,
  LAYOUT_ALLOWED_KEYS,
  listTsFiles,
  PROJECT_ROOT,
  readProjectFile,
  STYLE_ALLOWED_KEYS,
  scanImports,
  tokenizeTs,
} from './helpers'

function getUiSourceFiles(): string[] {
  const files = [
    ...listTsFiles('src/components'),
    ...listTsFiles('src/screens'),
    ...listTsFiles('src/navigation'),
  ]
  const appPath = path.resolve(PROJECT_ROOT, 'src/App.tsx')
  if (existsSync(appPath)) {
    files.push(appPath)
  }
  return files
}

describe('Tier 1 — UI, Architecture & Navigation Contracts (Static/AST)', () => {
  test('sidebar opens from its button, not a content pan; closing gestures remain attached', () => {
    const sidebar = readProjectFile('src/components/ui/AppSidebar.tsx')
    const header = readProjectFile('src/components/ui/FloatingHeader.tsx')
    expect(sidebar).toContain('<View ref={hostRef} layout={{ flex: 1 }}>')
    expect(sidebar).toContain('gestureRecognizers={closeRecognizers}')
    expect(sidebar).toContain('closePan.gestureRecognizerShouldBegin')
    expect(sidebar).toContain('registerSidebarBackHandlers')
    expect(header).toContain('onPress={() => sidebar?.openSidebar()}')
  })
  // ---------------------------------------------------------------------------
  // F1: Stack, Deps & NitroUI layout/style Separation
  // ---------------------------------------------------------------------------
  test('F1-T1-01: package.json includes required NitroUI/MMKV/TGFX deps & test script with zero RN/Expo/DOM', () => {
    const pkg = JSON.parse(readProjectFile('package.json')) as {
      scripts?: Record<string, string>
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }

    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies }
    for (const reqDep of [
      'nitro-ui-core',
      'nitro-ui-renderer',
      'nitro-ui-navigation',
      'nitro-ui-tgfx',
      'nitro-mmkv',
      'react',
    ]) {
      expect(allDeps[reqDep]).toBeDefined()
    }
    expect(pkg.scripts?.test).toContain('bun test')

    for (const depName of Object.keys(allDeps)) {
      const isBanned = BANNED_PACKAGES.some((pattern) =>
        typeof pattern === 'string' ? depName === pattern : pattern.test(depName),
      )
      expect(isBanned).toBe(false)
    }
  })

  test('F1-T1-02: zero banned RN/Expo/Web DOM imports or DOM globals across all src/**/*.{ts,tsx}', () => {
    const srcFiles = listTsFiles('src')
    expect(srcFiles.length).toBeGreaterThan(0)

    for (const filePath of srcFiles) {
      const imports = scanImports(filePath)
      for (const imp of imports) {
        const isBanned = BANNED_PACKAGES.some((pattern) =>
          typeof pattern === 'string' ? imp.path === pattern : pattern.test(imp.path),
        )
        expect({ file: filePath, bannedImport: imp.path, isBanned }).toEqual({
          file: filePath,
          bannedImport: imp.path,
          isBanned: false,
        })
      }

      const code = readProjectFile(filePath)
      const tokens = tokenizeTs(code)
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i]!
        expect({ file: filePath, token: t.text }).not.toEqual({
          file: filePath,
          token: 'localStorage',
        })
        expect({ file: filePath, token: t.text }).not.toEqual({
          file: filePath,
          token: 'sessionStorage',
        })
        if (t.text === 'document' && tokens[i + 1]?.text === '.') {
          throw new Error(`Forbidden Web DOM access "document." in ${filePath}:${t.line}`)
        }
        if (
          t.text === 'window' &&
          tokens[i + 1]?.text === '.' &&
          (tokens[i + 2]?.text === 'addEventListener' || tokens[i + 2]?.text === 'location')
        ) {
          throw new Error(
            `Forbidden Web DOM access "window.${tokens[i + 2]?.text}" in ${filePath}:${t.line}`,
          )
        }
      }
    }
  })

  test('F1-T1-03: strict layout={{ ... }} prop keys across all UI, navigation, and screen files', () => {
    const uiFiles = getUiSourceFiles()
    expect(uiFiles.length).toBeGreaterThan(0)

    let totalLayoutBlocks = 0
    const violations: string[] = []

    for (const filePath of uiFiles) {
      const props = extractJsxObjectLiteralProps(filePath, 'layout')
      totalLayoutBlocks += props.length
      for (const prop of props) {
        for (const key of prop.keys) {
          if (!LAYOUT_ALLOWED_KEYS.has(key)) {
            violations.push(
              `${path.relative(PROJECT_ROOT, filePath)}:${prop.line} invalid layout key "${key}"`,
            )
          }
        }
      }
    }

    expect(totalLayoutBlocks).toBeGreaterThan(0)
    expect(violations).toEqual([])
  })

  test('F1-T1-04: strict style={{ ... }} prop keys across all UI, navigation, and screen files', () => {
    const uiFiles = getUiSourceFiles()
    expect(uiFiles.length).toBeGreaterThan(0)

    let totalStyleBlocks = 0
    const violations: string[] = []

    for (const filePath of uiFiles) {
      const props = extractJsxObjectLiteralProps(filePath, 'style')
      totalStyleBlocks += props.length
      for (const prop of props) {
        for (const key of prop.keys) {
          if (!STYLE_ALLOWED_KEYS.has(key)) {
            violations.push(
              `${path.relative(PROJECT_ROOT, filePath)}:${prop.line} invalid style key "${key}"`,
            )
          }
        }
      }
    }

    expect(totalStyleBlocks).toBeGreaterThan(0)
    expect(violations).toEqual([])
  })

  test('F1-T1-05: src/domain/*.ts pure TS layer has zero React, NitroUI, MMKV, storage, or state imports', () => {
    const domainFiles = listTsFiles('src/domain')
    expect(domainFiles.length).toBeGreaterThanOrEqual(6)

    for (const filePath of domainFiles) {
      const imports = scanImports(filePath)
      for (const imp of imports) {
        const forbidden =
          imp.path === 'react' ||
          imp.path.startsWith('react/') ||
          imp.path.startsWith('nitro-') ||
          imp.path.includes('/storage') ||
          imp.path.includes('/state') ||
          imp.path.includes('/components') ||
          imp.path.includes('/screens')
        if (forbidden) {
          throw new Error(`Domain purity violation in ${filePath}: forbidden import "${imp.path}"`)
        }
      }
    }
  })

  // ---------------------------------------------------------------------------
  // F2 (UI Contract): MoneyInput.tsx
  // ---------------------------------------------------------------------------
  test('F2-T1-05: MoneyInput.tsx uses TextInput with onBeforeTextChange delegating to applyCopTextEdit', () => {
    const code = readProjectFile('src/components/MoneyInput.tsx')
    const imports = scanImports('src/components/MoneyInput.tsx').map((i) => i.path)
    expect(imports).toContain('nitro-ui-renderer')
    expect(code).toContain('TextInput')
    expect(code).toContain('onBeforeTextChange')
    expect(code).toContain('applyCopTextEdit')
    expect(code).toContain('parseCopDigits')
    expect(code).not.toMatch(/<TextInput[^>]*\bkeyboardType\b/)
    expect(code).not.toMatch(/<TextInput[^>]*\bfont\s*=/)
  })

  // ---------------------------------------------------------------------------
  // F3: Flujo Light/Dark Design System & Animated UI Primitives
  // ---------------------------------------------------------------------------
  test('F3-T1-01: src/theme/tokens.ts defines complete light and dark Flujo palettes', () => {
    const code = readProjectFile('src/theme/tokens.ts')
    const requiredTokens = [
      'background',
      'surface',
      'surfaceContainerLow',
      'surfaceContainerHigh',
      'onSurface',
      'onSurfaceVariant',
      'primary',
      'primaryContainer',
      'warning',
      'error',
      'outline',
      'outlineVariant',
    ]
    for (const token of requiredTokens) {
      expect(code).toContain(token)
    }
    expect(code).toMatch(/lightPalette|lightColors|light\b/)
    expect(code).toMatch(/darkPalette|darkColors|dark\b/)
  })

  test('F3-T1-02: src/theme/tokens.ts defines Flujo hex colors for light, dark, and warning', () => {
    const code = readProjectFile('src/theme/tokens.ts').toUpperCase()
    expect(code).toContain('#006950')
    expect(code).toContain('#F9F9F9')
    expect(code).toContain('#19C37D')
    expect(code).toContain('#000000')
    expect(code).toContain('#F59E0B')
  })

  test('F3-T1-03: src/components/ui/ provides required reusable primitives with layout/style separation', () => {
    const requiredPrimitives = [
      'Card.tsx',
      'Button.tsx',
      'Badge.tsx',
      'SegmentedControl.tsx',
      'ToggleSwitch.tsx',
      'SheetHeader.tsx',
      'EmptyStateCard.tsx',
    ]
    const uiDir = path.resolve(PROJECT_ROOT, 'src/components/ui')
    expect(existsSync(uiDir)).toBe(true)

    const files = readdirSync(uiDir)
    for (const prim of requiredPrimitives) {
      const found =
        files.some((f) => f === prim) ||
        readProjectFile('src/components/ui/index.ts').includes(prim.replace('.tsx', ''))
      expect(found).toBe(true)
    }
  })

  test('F3-T1-04: UI components/screens use imperative view.animate / view.animateSpring', () => {
    const uiFiles = [...listTsFiles('src/components'), ...listTsFiles('src/screens')]
    expect(uiFiles.length).toBeGreaterThan(0)

    const hasAnimation = uiFiles.some((f) => {
      const code = readProjectFile(f)
      return /\.animate(?:Spring)?\s*\(/.test(code)
    })
    expect(hasAnimation).toBe(true)
  })

  test('F3-T1-05: bundled tabular/mono font assets exist in src/assets/fonts/ and are referenced by theme', () => {
    const fontsDir = path.resolve(PROJECT_ROOT, 'src/assets/fonts')
    expect(existsSync(fontsDir)).toBe(true)
    const fontFiles = readdirSync(fontsDir).filter((f) => f.endsWith('.ttf') || f.endsWith('.otf'))
    expect(fontFiles.length).toBeGreaterThanOrEqual(1)

    const tokensCode = readProjectFile('src/theme/tokens.ts')
    expect(fontFiles.some((f) => tokensCode.includes(f))).toBe(true)
  })

  // ---------------------------------------------------------------------------
  // F11 (Native Wrapper Contract): nitro-mmkv SyncKeyValueStore
  // ---------------------------------------------------------------------------
  test('F11-T1-05: src/storage/kv.ts wraps nitro-mmkv lazily inside createMMKVStore without top-level MMKV instantiation', () => {
    const kvCode = readProjectFile('src/storage/kv.ts')
    expect(kvCode).toContain('createMemoryStore')
    expect(kvCode).toContain('createMMKVStore')
    expect(kvCode).toContain('nitro-mmkv')
    expect(kvCode).not.toMatch(/^(?:export\s+)?(?:const|let|var)\s+\w+\s*=\s*new\s+MMKV\s*\(/m)

    const backing = new Map<string, string>()
    const mockMMKVInstance = {
      set: (k: string, v: string) => backing.set(k, v),
      getString: (k: string) => backing.get(k),
      remove: (k: string) => {
        backing.delete(k)
        return true
      },
      clearAll: () => backing.clear(),
    }
    const MockMMKV = mock(() => mockMMKVInstance)
    mock.module('nitro-mmkv', () => ({ MMKV: MockMMKV }))

    const kvMod = require('../../src/storage/kv') as typeof import('../../src/storage/kv')
    const store = kvMod.createMMKVStore('sanquincena.test')
    store.set('k1', 'v1')
    expect(store.getString('k1')).toBe('v1')
    store.remove('k1')
    expect(store.getString('k1')).toBeUndefined()
    store.set('k2', 'v2')
    store.clearAll()
    expect(store.getString('k2')).toBeUndefined()
  })

  // ---------------------------------------------------------------------------
  // F13: Resumen Tab & nitro-ui-tgfx Interactive Scrubbing Chart
  // ---------------------------------------------------------------------------
  test('F13-T1-01: ProjectionChart combines a TGFX canvas with native scrub indicators', () => {
    const code = readProjectFile('src/components/ProjectionChart.tsx')
    const imports = scanImports('src/components/ProjectionChart.tsx').map((i) => i.path)
    expect(imports).toContain('nitro-ui-tgfx')
    expect(code).toContain('Canvas')
    expect(code).toMatch(/<Canvas[^>]*composite\s*=\s*['"]texture['"]/)
    expect(code).toContain('Path')
    expect(code).toContain('DashPathEffect')
    expect(code).toContain('scrubGuideRef.current?.setTranslation(')
    expect(code).toContain('scrubDotRef.current?.setTranslation(')
    expect(code).toContain('simDotRef.current?.setTranslation(')
  })

  test('F13-T1-02: ProjectionChart.tsx wraps Canvas in View gestureRecognizers with PanGestureRecognizer & TapGestureRecognizer', () => {
    const code = readProjectFile('src/components/ProjectionChart.tsx')
    expect(code).not.toMatch(/<Canvas[^>]*\bgestureRecognizers\b/)
    expect(code).toMatch(/<View[^>]*\bgestureRecognizers\b/)
    expect(code).toContain('PanGestureRecognizer')
    expect(code).toContain('TapGestureRecognizer')
  })

  test('F13-T1-03: PlanScreen & HoyScreen connect chart, horizon switch, balance adjustment & What-if sheets', () => {
    const plan = readProjectFile('src/screens/plan/PlanScreen.tsx')
    const hoy = readProjectFile('src/screens/hoy/HoyScreen.tsx')
    expect(plan).toContain('ProjectionChart')
    expect(plan).toContain('WhatIfSheet')
    expect(plan).toMatch(/90 días|90/)
    expect(plan).toMatch(/12 meses|365/)
    expect(hoy).toContain('AjustarSaldoSheet')
  })

  test('F13-T1-04: empty state opens a separate example without replacing personal data', () => {
    const hoy = readProjectFile('src/screens/hoy/HoyScreen.tsx')
    expect(hoy).toContain('initialized')
    expect(hoy).toContain("navigate('EjemploSheet')")
    expect(hoy).not.toContain('loadSampleData')
  })

  test('F13-T1-05: HoyScreen & PlanScreen surface floor breaches and route to EditarPisoSheet', () => {
    const hoy = readProjectFile('src/screens/hoy/HoyScreen.tsx')
    const plan = readProjectFile('src/screens/plan/PlanScreen.tsx')
    expect(hoy).toContain('floorBreaches')
    expect(plan).toContain('EditarPisoSheet')
    readProjectFile('src/screens/resumen/EditarPisoSheet.tsx')
  })

  test('F13-T1-06: PlanScreen scrub readout stays inline with tabular digits and reset action', () => {
    const plan = readProjectFile('src/screens/plan/PlanScreen.tsx')
    expect(plan).toContain('Volver al cierre del periodo')
    expect(plan).toContain('font={fonts.tabularBold}')
    expect(plan).toContain('chart.current?.select(null)')
  })

  test('F13-T1-07: ProjectionChart preserves the default drag policy and Plan restores the pinned date', () => {
    const code = readProjectFile('src/components/ProjectionChart.tsx')
    const endedIndex = code.indexOf('GestureRecognizerState.Ended')
    const cancelledIndex = code.indexOf('GestureRecognizerState.Cancelled', endedIndex)
    const clearIndex = code.indexOf('applyScrubIndex(null)', endedIndex)
    expect(endedIndex).toBeGreaterThan(-1)
    expect(code).toContain('previewOnDrag = false')
    expect(readProjectFile('src/screens/plan/PlanScreen.tsx')).toContain('previewOnDrag')
    expect(code).toContain('applyScrubIndex(drag.pinned, false)')
    // Non-preview charts retain the original cancellation path.
    expect(cancelledIndex).toBeGreaterThan(endedIndex)
    expect(clearIndex).toBeGreaterThan(cancelledIndex)
  })

  test('F13-T1-08: PlanScreen indexes timeline events and DayMovementsPanel keeps deterministic AnimatedHeight contract', () => {
    const plan = readProjectFile('src/screens/plan/PlanScreen.tsx')
    expect(plan).toContain('<ProjectionChart')
    expect(plan).toContain('indexTimelineEventsByDate')

    const panel = readProjectFile('src/screens/resumen/DayMovementsPanel.tsx')
    expect(panel).toContain('Cambio previsto')
    expect(panel).toContain('font={fonts.tabularBold}')
    expect(panel).toContain('{ signed: true }')
    expect(panel).toContain('EnteringView')
    // The height tween lives in the shared AnimatedHeight primitive (extracted
    // from this panel; also used by the Hoy hero breakdown, motion.md §4.7).
    const animatedHeight = readProjectFile('src/components/ui/AnimatedHeight.tsx')
    expect(animatedHeight).toContain('requestAnimationFrame')
    expect(animatedHeight).toContain("overflow: 'hidden'")
    // The height target is deterministic: measuring a collapsed child is what
    // left the panel invisible on the emulator.
    expect(panel).toContain('targetHeight')
    expect(panel).not.toContain('getFrame')
    expect(panel).toContain('onSettled')
  })

  test('F13-T1-09: WhatIfSheet turns scenarios into a decision with a verdict and goal seek', () => {
    const code = readProjectFile('src/screens/resumen/WhatIfSheet.tsx')
    expect(code).toContain('buildScenarioInsight')
    expect(code).toContain('maxSafeOneTimeSpend')
    expect(code).toContain('minMonthlyExtra')
    expect(code).toContain('minExtraDebtPayment')
    const result = readProjectFile('src/screens/resumen/ScenarioResult.tsx')
    expect(code.indexOf('<ScenarioResult')).toBeGreaterThan(0)
    expect(code.indexOf('<ScenarioResult')).toBeLessThan(code.indexOf('<ScenarioAmount'))
    expect(code).toContain('Mis escenarios')
    expect(code).toContain('beyondHorizon')
    expect(result).toContain('<ProjectionChart')
    expect(result).toContain('scenarioOverlay={overlay}')
    expect(result).toContain('onScrubChange={setScrub}')
    expect(result).toContain('accessibilityLabel="Ver comparación detallada"')
    expect(code).toContain('name="bookmark"')
    expect(code).toContain('variant="inset"')
    expect(code).toContain('<ScenarioFootnote')
    expect(code).toContain('<ScenarioRow')
    expect(code).toContain('Usar máximo')
    expect(code).toContain('Convertir en plan')
    expect(code).toContain('Cambiar mis gastos')
    expect(code).toContain('setActiveScenarioName')
  })

  test('F13-T1-10: projection emits scenario events, dated overlays and debt outcomes', () => {
    const code = readProjectFile('src/domain/projection.ts')
    expect(code).toContain("source: 'scenario'")
    expect(code).toContain('debtOutcomes')
    expect(code).toContain('extraMonthlyStartISO')
    expect(code).toContain('oneTimeDeltaDateISO')
    expect(code).toContain('ruleAdjustments')
    expect(code).toContain('incomeDelay')
    expect(code).toContain('scenarioExtraAmount')
  })

  // ---------------------------------------------------------------------------
  // F14: Línea Temporal Tab (List, Filters, Paid Toggle, Exceptions, SharedElement)
  // ---------------------------------------------------------------------------
  test('F14-T1-01: LineaTemporalScreen.tsx uses recycled List + createListDataSource with isContentEqualByType', () => {
    const code = readProjectFile('src/screens/timeline/LineaTemporalScreen.tsx')
    const imports = scanImports('src/screens/timeline/LineaTemporalScreen.tsx').map((i) => i.path)
    expect(imports).toContain('nitro-ui-renderer')
    expect(code).toContain('List')
    expect(code).toContain('createListDataSource')
    expect(code).toContain('isContentEqualByType')
  })

  test('F14-T1-02: LineaTemporalScreen.tsx groups events by month and shows running balance', () => {
    const code = readProjectFile('src/screens/timeline/LineaTemporalScreen.tsx')
    expect(code).toMatch(/month|mes/i)
    expect(code).toMatch(/balanceAfter|runningBalance|Saldo/i)
    expect(code).toContain('timelineEvents')
  })

  test('F14-T1-03: LineaTemporalScreen.tsx exposes quick filters Todos, Ingresos, Gastos, Pendientes', () => {
    const code = readProjectFile('src/screens/timeline/LineaTemporalScreen.tsx')
    expect(code).toContain('Todos')
    expect(code).toContain('Ingresos')
    expect(code).toContain('Gastos')
    expect(code).toContain('Pendientes')
  })

  test('F14-T1-04: LineaTemporalScreen.tsx implements 1-tap Paid toggle and dimmed styling for paid/skipped rows', () => {
    const code = readProjectFile('src/screens/timeline/LineaTemporalScreen.tsx')
    expect(code).toMatch(/paid/i)
    expect(code).toMatch(/togglePaid|paidOccurrenceKeys/i)
    expect(code).toMatch(/opacity|surfaceContainerLow/)
  })

  test('F14-T1-05: Timeline flow connects SharedElement -> MovimientoDetalleScreen -> ExcepcionPuntualSheet', () => {
    const listCode = readProjectFile('src/screens/timeline/LineaTemporalScreen.tsx')
    const detailCode = readProjectFile('src/screens/timeline/MovimientoDetalleScreen.tsx')
    const exceptionCode = readProjectFile('src/screens/timeline/ExcepcionPuntualSheet.tsx')

    expect(listCode).toContain('SharedElement')
    expect(listCode).toContain('MovimientoDetalle')
    expect(detailCode).toContain('SharedElement')
    expect(detailCode).toContain('ExcepcionPuntualSheet')
    expect(exceptionCode).toMatch(/Omitir|skipped/)
  })

  // ---------------------------------------------------------------------------
  // F15: Deudas y Por Cobrar Tab
  // ---------------------------------------------------------------------------
  test('F15-T1-01: DeudasYPorCobrarScreen.tsx renders segmented switcher for Deudas and Me deben with totals', () => {
    const code = readProjectFile('src/screens/debts/DeudasYPorCobrarScreen.tsx')
    expect(code).toContain('Deudas')
    expect(code).toContain('Me deben')
    expect(code).toContain('SegmentedControl')
  })

  test('F15-T1-02: wallet DebtCard renders cutoff/payment days; pager derives status; detail keeps E.A. and $0 stop', () => {
    const screen = readProjectFile('src/screens/debts/DeudasYPorCobrarScreen.tsx')
    const pager = readProjectFile('src/screens/debts/DebtCardPager.tsx')
    const card = readProjectFile('src/screens/debts/DebtCard.tsx')
    const detail = readProjectFile('src/screens/debts/DeudaDetalleScreen.tsx')
    expect(screen).toContain('DebtCardPager')
    expect(pager).toContain('generateDebtSchedule')
    expect(card).toContain('Saldo actual')
    expect(card).toMatch(/cutoffDay|Corte/)
    expect(card).toMatch(/paymentDay|Pago/)
    expect(detail).toContain('E.A.')
    expect(detail).toContain('$0')
  })

  test('F15-T1-03: Debt detail flow connects SharedElement -> DeudaDetalleScreen with schedule & extraPayments', () => {
    const listCode = readProjectFile('src/screens/debts/DeudasYPorCobrarScreen.tsx')
    const pagerCode = readProjectFile('src/screens/debts/DebtCardPager.tsx')
    const detailCode = readProjectFile('src/screens/debts/DeudaDetalleScreen.tsx')
    expect(pagerCode).toContain('SharedElement')
    expect(listCode).toContain('DeudaDetalle')
    expect(detailCode).toContain('SharedElement')
    expect(detailCode).toContain('generateDebtSchedule')
    expect(detailCode).toContain('extraPayments')
    // The native stack needs the target before a recycled list binds its cells.
    const content = detailCode.match(/<ScrollViewContent\b([\s\S]*?)<\/ScrollViewContent>/)?.[1]
    expect(content).toMatch(/<SharedElement id=\{`debt-\$\{debtId\}`\}>\s*<DetailCard\b/)
    expect(content).toContain('<AmortizationTable')
    expect(detailCode).not.toContain('<List')
  })

  test('F15-T1-04: SimularAbonoSheet.tsx uses MoneyInput and simulateExtraDebtPayment with Registrar abono', () => {
    const code = readProjectFile('src/screens/debts/SimularAbonoSheet.tsx')
    expect(code).toContain('MoneyInput')
    expect(code).toContain('simulateExtraDebtPayment')
    expect(code).toContain('Registrar abono')
    expect(code).toMatch(/Tiempo ahorrado|monthsSaved/)
    expect(code).toMatch(/Intereses ahorrados|interestSaved/)
  })

  test('F15-T1-05: PorCobrarFormSheet.tsx & DeudasYPorCobrarScreen.tsx always include receivables in the projection', () => {
    const listCode = readProjectFile('src/screens/debts/DeudasYPorCobrarScreen.tsx')
    const formCode = readProjectFile('src/screens/debts/PorCobrarFormSheet.tsx')
    const inclusionCode = readProjectFile('src/domain/projectionInclusion.ts')
    expect(listCode).not.toContain('includedInProjection')
    expect(listCode).not.toContain('ToggleSwitch')
    expect(formCode).not.toContain('includedInProjection')
    expect(formCode).toContain('MoneyInput')
    expect(formCode).toContain('expectedDateISO')
    expect(inclusionCode).toContain('includedInProjection: true')
  })

  // ---------------------------------------------------------------------------
  // F16: Movimientos y Bolsillos Tab
  // ---------------------------------------------------------------------------
  test('F16-T1-01: Plata separates pocket creation, transfer recording and scheduling', () => {
    const screen = readProjectFile('src/screens/movements/MovimientosYBolsillosScreen.tsx')
    const carousel = readProjectFile('src/screens/movements/PocketCarousel.tsx')

    // Pocket names and totals come from the document, never from fixed copy.
    expect(screen).toContain('totalPocketBalance')
    expect(screen).toContain('pocketName')
    expect(screen).toContain('pockets={state.pockets}')
    expect(screen).toContain('<PocketCarousel')
    expect(screen).toContain('onSelect={openPocketEditor}')
    expect(screen).toContain('onPress={createPocket}')
    expect(screen).not.toContain('Cuenta operativa')
    expect(screen).not.toContain('Bolsillo remunerado')

    // Create opens the sheet without params, tapping a card opens its detail view.
    expect(screen).toContain("navigation.navigate('ConfigurarBolsilloSheet', undefined)")
    expect(screen).toContain("navigation.navigate('BolsilloDetalle', { pocketId })")
    expect(screen).toContain('accessibilityLabel="Nuevo bolsillo"')
    expect(screen).toContain("label: 'Programar gasto o ingreso'")
    expect(screen).toContain("rootNavigation.navigate('MovimientoFormSheet', {})")
    expect(screen).toContain('accessibilityLabel="Registrar transferencia"')
    expect(screen).toContain("rootNavigation.navigate('TransferirBolsillosSheet')")

    // Saldo inicial: desde Plata el hero de liquidez (con lápiz) abre la
    // reconciliación; la sheet destino aclara que no se registra como ingreso.
    expect(screen).toContain('function LiquidityHero')
    expect(screen).toContain(
      '<LiquidityHero totalLiquidity={totalLiquidity} onPress={openSaldoInicial} />',
    )
    expect(screen).toMatch(/Saldo actual \$\{amount\}\. Ajustar saldo/)
    expect(screen).toContain("rootNavigation.navigate('AjustarSaldoSheet')")
    const ajustarSaldo = readProjectFile('src/screens/resumen/AjustarSaldoSheet.tsx')
    expect(ajustarSaldo).toContain('No cuenta como ingreso ni gasto.')
    expect(ajustarSaldo).toMatch(/<MoneyInput\s+allowNegative/)
    expect(ajustarSaldo).toMatch(/key=\{pocket.id\}\s+allowNegative/)

    // Creation stays visible in the header. Only active pockets belong in the carousel.
    expect(carousel).toContain('pockets: readonly Pocket[]')
    expect(carousel).toContain('pocket.archived !== true')
    expect(carousel).toContain('pocket.name')
    expect(carousel).toContain('pocket.rateEA')
    expect(carousel).not.toContain('Nuevo bolsillo')
    expect(carousel).toContain('onSelect')
    expect(carousel).toContain('visiblePockets.map')
  })

  test('F16-T1-02: MovimientoFormSheet.tsx supports all frequencies including semimonthly', () => {
    const code = readProjectFile('src/screens/movements/MovimientoFormSheet.tsx')
    expect(code).toContain('once')
    expect(code).toContain('monthly')
    expect(code).toContain('semimonthly')
    expect(code).toContain('semiannual')
    expect(code).toContain('monthly_buffer')
    expect(code).toContain('MoneyInput')
    expect(code).toContain('pocketId')
  })

  test('F16-T1-08: MovimientoFormSheet pairs payment method and recurrence as column cards, with paid status in Más detalles', () => {
    const code = readProjectFile('src/screens/movements/MovimientoFormSheet.tsx')
    const pickers = readProjectFile('src/screens/movements/MovementPickers.tsx')
    expect(code).toContain('label="Medio de pago"')
    expect(code).toContain('label="Repetición"')
    expect(code).toContain('<MovementContextCard')
    expect(pickers).toContain('export function MovementContextCard')
    expect(pickers).toContain('variant="low"')
    // Repetición solo se oculta en compras con tarjeta (bloque de cuotas).
    const repetitionIndex = code.indexOf('label="Repetición"')
    expect(repetitionIndex).toBeGreaterThan(-1)
    expect(code.slice(Math.max(0, repetitionIndex - 200), repetitionIndex)).toContain(
      '!isCardPurchase',
    )
    expect(code).toContain('Estado del pago')
    // Gating del «Ya pagado»: nuevo, no-tarjeta, Única, fecha hoy o pasada.
    expect(code).toContain('const canMarkPaid =')
    expect(code).toContain('!existing &&')
    expect(code).toContain('!isCardPurchase &&')
    expect(code).toContain("frequency === 'once' &&")
    expect(code).toContain('isValidISODateInput(start) &&')
    expect(code).toContain('start <= todayISO')
    expect(code).toContain("const markAsPaid = canMarkPaid && paymentStatus === 'paid'")
    expect(code).toContain("{ value: 'pending', label: 'Pendiente', icon: 'clock' }")
    expect(code).toContain("{ value: 'paid', label: paidStatusLabel, icon: 'check' }")
    expect(code).toContain("'Ya recibido'")
    expect(code).toContain("'Ya pagado'")
    // El alta pagada solo puede guardar la regla y el pago juntos.
    const paidBranch = code.slice(
      code.indexOf('if (markAsPaid) {'),
      code.indexOf('offerRecordingUndo(payment.occurrenceKey)'),
    )
    expect(paidBranch).toContain('registerPaidRule(input, true)')
    expect(paidBranch).not.toContain('upsertRule(')
    expect(paidBranch).not.toContain('deleteRule(')
    expect(paidBranch).toMatch(
      /if \(!payment.ok\)[\s\S]*savingRef.current = false[\s\S]*reportErrors[\s\S]*return/,
    )
    expect(code).toContain('offerRecordingUndo(payment.occurrenceKey)')
    expect(code).toContain('Quedará registrado como pagado en tu proyección.')
    expect(code).toContain('Quedará registrado como recibido en tu proyección.')
    expect(code).toContain('Quedará pendiente en tu proyección.')
  })

  test('F16-T1-06: movement templates are data, not new rule types', () => {
    const domain = readProjectFile('src/domain/movementTemplates.ts')
    for (const templateId of [
      'salary',
      'extra_income',
      'rent_income',
      'rent',
      'utilities',
      'subscriptions',
      'groceries',
      'health',
      'education',
    ]) {
      expect(domain).toContain(`id: '${templateId}'`)
    }
    expect(domain).not.toContain('MovementRule')
    const form = readProjectFile('src/screens/movements/MovimientoFormSheet.tsx')
    expect(form).toContain('TemplatePicker')
    expect(form).toContain('MOVEMENT_TEMPLATES')
    expect(form).toContain('templateId')
    expect(form).toContain('MovementTemplateForm')
    const templateForm = readProjectFile('src/screens/movements/MovementTemplateForm.tsx')
    expect(templateForm).toContain('amountLabel')
    expect(templateForm).toContain('ctaLabel')
    expect(templateForm).not.toContain('AdvancedOptions')
  })

  test('F16-T1-07: capture tools share one menu card and completed transfers stay out of the tab', () => {
    const screen = readProjectFile('src/screens/movements/MovimientosYBolsillosScreen.tsx')
    expect(screen).toContain('CaptureSection')
    expect(screen).toContain('PendingTransfersCard')
    expect(screen).not.toContain('Transferencias realizadas')

    const capture = readProjectFile('src/screens/movements/CaptureSection.tsx')
    expect(capture).toContain('Comprobantes')
    expect(capture).toContain('Analizar mensaje')
    expect(capture).toContain('Abrir bandeja')

    const pending = readProjectFile('src/screens/movements/PendingTransfersCard.tsx')
    expect(pending).toContain('Transferencias programadas')
  })

  test('F16-T1-03: TransferirBolsillosSheet.tsx transfers between any two active pockets via pickers', () => {
    const code = readProjectFile('src/screens/movements/TransferirBolsillosSheet.tsx')
    // Source and destination are dynamic pockets, not the fixed operating <-> remunerated pair.
    expect(code).toContain('activePockets')
    expect(code).toContain('getPocket')
    expect(code).toContain('pocketBalance')
    expect(code).toContain('pocketName')
    expect(code).toContain('transferBetweenPockets')
    expect(code).not.toContain("'remunerated'")
    expect(code).toMatch(/type PickerSide = 'from' \| 'to'/)
    expect(code).toContain('<FrequencyPicker')
    expect(code).toContain("picker === 'from'")
    expect(code).toContain("picker === 'to'")
    expect(code).toContain('MoneyInput')
  })

  test('F16-T1-04: ConfigurarBolsilloSheet.tsx creates, edits & archives pockets with a per-pocket rate', () => {
    const code = readProjectFile('src/screens/movements/ConfigurarBolsilloSheet.tsx')
    expect(code).toContain('useFinancialActions')
    expect(code).toContain('useFinancialState')
    expect(code).toContain('createPocket')
    expect(code).toContain('updatePocket')
    expect(code).toContain('archivePocket')
    expect(code).toContain('SelectField')
    expect(code).toContain('rateEA')
    expect(code).not.toContain('updateRemuneratedRateEA')
    expect(code).toContain('Tasa efectiva anual')
    expect(code).toContain('route.params?.pocketId')
  })

  test('F16-T1-05: backup sheet separates example from destructive operations', () => {
    const code = readProjectFile('src/screens/movements/RespaldoJsonSheet.tsx')
    expect(code).toContain('exportBackupJson')
    expect(code).toContain('importBackupJson')
    expect(code).toMatch(/Reiniciar|reset/i)
    expect(code).toContain("navigate('EjemploSheet')")
    expect(code).toContain('useDataReplacement()')
    expect(code).not.toContain('loadSampleData')
  })

  // ---------------------------------------------------------------------------
  // F17: 4-Tab Native Navigation, Stacks, Predictive Back, Safe Area & Keyboard
  // ---------------------------------------------------------------------------
  test('F17-T1-01a: active controls use filled icons with an iOS outline fallback', () => {
    const catalog = readProjectFile('src/assets/icons/catalog.ts')
    const icon = readProjectFile('src/assets/icons/Icon.tsx')
    const generated = readProjectFile('src/assets/icons/generated/index.ts')
    const bar = readProjectFile('src/navigation/MainTabBar.tsx')
    const segmented = readProjectFile('src/components/ui/SegmentedControl.tsx')
    const header = readProjectFile('src/components/ui/FloatingHeader.tsx')
    const sidebar = readProjectFile('src/components/ui/AppSidebar.tsx')

    expect(catalog).toContain("filledSfSymbol: 'sun.max.fill'")
    expect(catalog).toContain("filledSfSymbol: 'wallet.pass.fill'")
    expect(catalog).toContain("filledSfSymbol: 'doc.text.fill'")
    expect(icon).toContain('filled?: boolean')
    expect(icon).toContain('definition.filledSfSymbol ?? definition.sfSymbol')
    expect(icon).toContain('filled ? phosphorFilledImages[name] : phosphorImages[name]')
    expect(generated).toContain('export const phosphorFilledImages = {')
    expect(bar.match(/<Icon\b[\s\S]{0,180}?filled=\{selected\}/g)?.length).toBeGreaterThanOrEqual(2)
    expect(segmented).toMatch(/<Icon\b[\s\S]{0,120}?filled=\{selected\}/)
    expect(header).toMatch(/<Icon\b[\s\S]{0,160}?filled=\{selected\}/)
    expect(sidebar).toMatch(/<Icon\b[\s\S]{0,160}?filled=\{selected\}/)
  })

  test('F17-T1-01: RootNavigator.tsx renders 4 primary tabs inside NavigationContainer', () => {
    const code = readProjectFile('src/navigation/RootNavigator.tsx')
    const imports = scanImports('src/navigation/RootNavigator.tsx').map((i) => i.path)
    expect(imports).toContain('nitro-ui-navigation')
    expect(code).toContain('createBottomTabNavigator')
    expect(code).toContain('NavigationContainer')
    expect(code).toContain('HoyTab')
    expect(code).toContain('PlanTab')
    expect(code).toContain('PlataTab')
    expect(code).toContain('AsistenteTab')
    expect(code.match(/<Tab\.Screen\b/g)).toHaveLength(4)
    expect(code).not.toContain('ResumenTab')
    expect(code).not.toContain('TimelineTab')
  })

  test('mobile tab bar keeps visible labels, accessible destinations and quick add', () => {
    const bar = readProjectFile('src/navigation/MainTabBar.tsx')
    // Restrict visual assertions to the mobile branch: the adaptive rail may show labels.
    const keyboardGuard = bar.indexOf('keyboardInset > 0 && tabs.some')
    expect(keyboardGuard).toBeGreaterThan(-1)
    const compact = bar.slice(keyboardGuard)
    expect(compact).toContain('tabs.map(')
    expect(compact).toContain('accessibilityLabel=')
    expect(compact).toContain('accessibilityIdentifier=')
    expect(compact).toContain('onPress={onPress}')
    expect(compact).toContain('<Icon')
    expect(compact).toMatch(/<Text\b[\s\S]*?\{label\}/)
    expect(compact).not.toContain('tab-bar-expand')
    expect(bar).not.toContain('useTabBarCollapsed')
    expect(readProjectFile('src/navigation/RootNavigator.tsx')).not.toContain(
      'TabBarScrollProvider',
    )
    expect(readProjectFile('src/components/ui/FloatingHeader.tsx')).not.toContain(
      'useTabBarScrollReporter',
    )
    expect(compact).toContain('<QuickAddFab docked')
    expect(compact).not.toContain('colors.outlineVariant')
    expect(compact).not.toMatch(/borderTop(?:Width|Color)?\s*:/)
  })

  test('compact bar height and assistant keyboard preserve safe positioning', () => {
    const header = readProjectFile('src/components/ui/FloatingHeader.tsx')
    const bar = readProjectFile('src/navigation/MainTabBar.tsx')
    expect(header).toMatch(/export const TAB_BAR_HEIGHT\s*=\s*72\b/)
    expect(header).toMatch(/export const TAB_BAR_DOCK_HEIGHT\s*=\s*56\b/)
    expect(header).toMatch(/export const TAB_BAR_FAB_GAP\s*=\s*10\b/)
    expect(bar).toContain('<MenuSurface')
    expect(bar).toContain('blurSourceRef={blurSourceRef}')
    expect(bar).toContain('bottom: bottom + TAB_BAR_BOTTOM_PADDING')
    expect(bar).not.toContain('accessibilityIdentifier="tab-bar-expand"')
    expect(bar).toContain('useKeyboardInset()')
    expect(bar).toContain('useAppKeyboardInset()')
    expect(bar).toMatch(/keyboardInset > 0 && tabs\.some\(.*AsistenteTab.*selected/)
    expect(bar).toMatch(/return <RecordingNotice keyboardInset=\{keyboardInset\} \/>/)
    expect(bar).toContain('if (layout.adaptive)')
    expect(bar).toContain('renderRail=')
    expect(header).toMatch(/TAB_BAR_BOTTOM_PADDING\s*=\s*spacing\.sm/)
    expect(header).toMatch(/TAB_BAR_ITEM_HEIGHT\s*=\s*TAB_BAR_HEIGHT\s*-\s*TAB_BAR_BOTTOM_PADDING/)
    expect(bar).toContain('flex: 1')
    expect(bar).toContain('height: dockHeight')
    const fab = readProjectFile('src/components/ui/QuickAddFab.tsx')
    expect(fab).toContain('insets.bottom + TAB_BAR_BOTTOM_PADDING')
    expect(fab).toContain('right: spacing.md')
  })

  test('mobile tab bar slides a shared active pill across equal columns', () => {
    const bar = readProjectFile('src/navigation/MainTabBar.tsx')
    expect(bar).toContain(
      'indicator.setTranslation((width * (previous.index - activeIndex)) / tabCount, 0, 0)',
    )
    expect(bar).toContain('.animateSpring(motion.selectionSlide, 0.85')
    expect(readProjectFile('src/theme/tokens.ts')).toContain('selectionSlide: 0.3')
    expect(bar).toContain('ref={indicatorRef}')
    expect(bar).toContain('isUserInteractionEnabled={false}')
    expect(bar).toContain('background: colors.surfaceContainer')
    expect(bar).not.toContain('background: selected ? colors.surfaceContainer : colors.canvas')
    expect(bar).not.toContain('tabWeight')
    const selectionStart = bar.indexOf('// Yoga owns the final position')
    const selectionEffect = bar.slice(
      selectionStart,
      bar.indexOf('if (layout.adaptive) {', selectionStart),
    )
    expect(selectionEffect).toContain('const width = rowWidthRef.current')
    expect(selectionEffect).not.toContain('getFrame')
    expect(selectionEffect).not.toContain(
      '[activeIndex, layout.adaptive, motion.stateChange, tabs]',
    )
  })

  test('sidebar button keeps its surface always visible without blocking the button', () => {
    const header = readProjectFile('src/components/ui/FloatingHeader.tsx')
    expect(header).not.toContain('sidebarSurface')
    expect(header).not.toContain('setSidebarSurface')
    expect(header).not.toContain('style={{ opacity: 0 }}')
    expect(header).toMatch(
      /isUserInteractionEnabled=\{false\}[\s\S]*?<GlassBackdrop[\s\S]*?cornerRadius=\{radii\.full\}[\s\S]*?blurSourceRef=\{blurSourceRef\}/,
    )
    expect(header).toContain('accessibilityLabel={sidebarButtonLabel}')
  })

  test('floating header buttons share the glass backdrop and receive the content source', () => {
    const header = readProjectFile('src/components/ui/FloatingHeader.tsx')
    const backdrop = readProjectFile('src/components/ui/GlassBackdrop.tsx')
    const menu = readProjectFile('src/components/ui/MenuSurface.tsx')
    expect(menu).toContain('<GlassBackdrop')
    expect(backdrop).toContain('<LiquidGlassView')
    expect(backdrop).toContain('attachLiveBlur(source, target, blurRadius, cornerRadius, isDark)')
    expect(backdrop).toContain('hairlineBorderStyle')
    expect(header).toContain('blurSourceRef?: RefObject<ViewRef | null>')
    expect(header).toContain('HeaderBlurContext.Provider value={blurSourceRef}')
    expect(header).toContain('export function FloatingBackButton')
    expect(header).toContain('if (title.current) title.current.opacity = 1 - next')
    expect(header).toContain('icon="moreVertical"')
    expect(header).toContain('resolveFloatingHeaderActionsMode')
    expect(header).not.toContain('showAvatarMenu')
    expect(header).not.toContain('titleMenu')
    expect(header).not.toContain('handleToggleAvatarMenu')
    const screens = [
      'src/screens/hoy/HoyScreen.tsx',
      'src/screens/plan/PlanScreen.tsx',
      'src/screens/movements/MovimientosYBolsillosScreen.tsx',
      'src/screens/movements/MovementPresentation.tsx',
      'src/screens/plan/MetasScreen.tsx',
      'src/screens/vehicle/MiMotoScreen.tsx',
      'src/screens/payroll/PrestacionesScreen.tsx',
      'src/screens/timeline/LineaTemporalScreen.tsx',
      'src/screens/debts/DeudasYPorCobrarScreen.tsx',
      'src/screens/debts/DeudaDetalleScreen.tsx',
      'src/screens/debts/PorCobrarDeudorScreen.tsx',
      'src/screens/assistant/components/ChatHeader.tsx',
    ]
    for (const file of screens) {
      expect(readProjectFile(file)).toContain('blurSourceRef')
    }
    expect(readProjectFile('src/screens/assistant/AssistantScreen.tsx')).toContain(
      'blurSourceRef={backdropRef}',
    )
    expect(readProjectFile('src/screens/movements/MovementPresentation.tsx')).toContain(
      '<FloatingBackButton',
    )
  })

  test('each registered screen has an adaptive acceptance scenario', () => {
    const navigator = readProjectFile('src/navigation/RootNavigator.tsx')
    const inventory = readProjectFile('docs/adaptive.md')
    const names = new Set([...navigator.matchAll(/name="(\w+)"/g)].map((match) => match[1]))
    expect(names.has('MainTabs')).toBe(true)
    const rows = inventory
      .split('\n')
      .filter((row) => row.startsWith('| '))
      .map((row) => row.split('|')[1].trim())
    const covered = new Set(rows.flatMap((row) => row.split(', ')))
    expect([...names].filter((name) => !covered.has(name))).toEqual([])
  })

  test('F17-T1-07: Hoy, Plan and onboarding compose the decision layer', () => {
    const hoy = readProjectFile('src/screens/hoy/HoyScreen.tsx')
    expect(hoy).toContain('useSafeToSpend')
    expect(hoy).toContain('useGoalProgress')
    const tabs = readProjectFile('src/navigation/MainTabBar.tsx')
    expect(tabs).toContain('<QuickAddFab docked')
    expect(readProjectFile('src/navigation/RootNavigator.tsx')).toContain('<MainTabBar')
    for (const screen of [
      hoy,
      readProjectFile('src/screens/plan/PlanScreen.tsx'),
      readProjectFile('src/screens/movements/MovimientosYBolsillosScreen.tsx'),
    ]) {
      expect(screen).not.toContain('<QuickAddFab')
      expect(screen).toContain('<ConnectedSurface')
    }

    const plan = readProjectFile('src/screens/plan/PlanScreen.tsx')
    expect(plan).toContain('ProjectionChart')
    expect(plan).toContain('MetasHome')

    const onboarding = readProjectFile('src/screens/onboarding/OnboardingScreen.tsx')
    expect(onboarding).toContain('completeOnboarding')
    expect(onboarding).toContain("replace('MainTabs')")

    const selectors = readProjectFile('src/state/financialSelectors.ts')
    expect(selectors).toContain('useSafeToSpend')
    expect(selectors).toContain('useCommitments')
    expect(selectors).toContain('useGoalProgress')
  })

  test('F21-T1-01: reminders compose payday, commitments, card cutoff and floor', () => {
    const domain = readProjectFile('src/domain/reminders.ts')
    expect(domain).toContain('buildReminderPlan')
    expect(domain).toContain('card_cutoff')
    expect(domain).toContain('floor_breach')

    const sheet = readProjectFile('src/screens/profile/RecordatoriosSheet.tsx')
    expect(sheet).toContain('useReminderPlan')
    expect(sheet).toContain('setReminderSettings')
  })

  test('F20-T1-01: budgets and subscriptions reuse the ledger and recurrence engines', () => {
    const budgets = readProjectFile('src/domain/budgets.ts')
    expect(budgets).toContain('monthlyExpensesByCategory')
    expect(budgets).toContain('suggestBudgets')

    const sheet = readProjectFile('src/screens/movements/ControlSheet.tsx')
    expect(sheet).toContain('useRecurrence')
    expect(sheet).toContain('setBudgets')
    expect(sheet).toContain('monthlyExpensesByCategory')

    const screen = readProjectFile('src/screens/movements/MovimientosYBolsillosScreen.tsx')
    expect(screen).toContain('buildBudgetOverview')
    expect(screen).toContain('ControlSheet')
  })

  test('F19-T1-01: income allocation is one atomic flow over debt, goal and cash', () => {
    const domain = readProjectFile('src/domain/incomeAllocation.ts')
    expect(domain).toContain('applyIncomeAllocation')
    expect(domain).toContain('recordExtraDebtPaymentInState')
    expect(domain).toContain('createPocketTransfer')
    expect(domain).toContain('appendLedgerEntry')

    const sheet = readProjectFile('src/screens/hoy/PlanPrimaSheet.tsx')
    expect(sheet).toContain('applyIncomeAllocation')
    expect(sheet).toContain('SelectField')

    const hoy = readProjectFile('src/screens/hoy/HoyScreen.tsx')
    expect(hoy).toContain('PlanPrimaSheet')
  })

  test('F18-T1-01: debt plan and payday closing compose existing state', () => {
    const planSheet = readProjectFile('src/screens/plan/DeudaPlanSheet.tsx')
    expect(planSheet).toContain('buildDebtPlan')
    expect(planSheet).toContain('avalanche')
    expect(planSheet).toContain('snowball')

    const debtPlan = readProjectFile('src/domain/debtPlan.ts')
    expect(debtPlan).toContain('avalanche')
    expect(debtPlan).toContain('snowball')
    expect(debtPlan).toContain('eaToMonthlyRate')

    const closingSheet = readProjectFile('src/screens/hoy/CierreQuincenaSheet.tsx')
    expect(closingSheet).toContain('dismissClosing')
    expect(closingSheet).toContain('periodKey')

    const closing = readProjectFile('src/domain/closing.ts')
    expect(closing).toContain('isEconomicMovement')
    expect(closing).toContain('payPeriods')
    expect(closing).toContain('effectiveDateISO')

    const hoy = readProjectFile('src/screens/hoy/HoyScreen.tsx')
    expect(hoy).toContain('useClosingSummary')
  })

  test('F17-T1-02: RootNavigator.tsx creates stacks matching the Hoy/Plan/Plata param lists', () => {
    const navCode = readProjectFile('src/navigation/RootNavigator.tsx')
    const typesCode = readProjectFile('src/navigation/types.ts')

    const stackCalls = navCode.match(/createStackNavigator\s*[<(]/g) ?? []
    expect(stackCalls.length).toBeGreaterThanOrEqual(4)

    expect(typesCode).toContain('RootTabParamList')
    expect(typesCode).toContain('HoyStackParamList')
    expect(typesCode).toContain('PlanStackParamList')
    expect(typesCode).toContain('PlataStackParamList')
  })

  test('F17-T1-03: RootNavigator.tsx enables Android predictive back (androidBackTransition & onAndroidBackPress)', () => {
    const code = readProjectFile('src/navigation/RootNavigator.tsx')
    expect(code).toContain('androidBackTransition')
    expect(code).toContain('onAndroidBackPress')
  })

  test('F17-T1-04: RootNavigator.tsx configures native modal sheets (presentation: modal) for all sheets', () => {
    const code = readProjectFile('src/navigation/RootNavigator.tsx')
    const modalCount = (code.match(/presentation\s*:\s*['"]modal['"]/g) ?? []).length
    expect(modalCount).toBeGreaterThanOrEqual(10)

    for (const sheetRoute of [
      'AjustarSaldoSheet',
      'EditarPisoSheet',
      'WhatIfSheet',
      'ExcepcionPuntualSheet',
      'SimularAbonoSheet',
      'DeudaFormSheet',
      'PorCobrarFormSheet',
      'MovimientoFormSheet',
      'TransferirBolsillosSheet',
      'ConfigurarBolsilloSheet',
      'RespaldoJsonSheet',
    ]) {
      expect(code).toContain(sheetRoute)
    }
  })

  test('F17-T1-08: assistant owns a tab stack without a duplicate quick action', () => {
    const code = readProjectFile('src/navigation/RootNavigator.tsx')
    expect(code).toMatch(/<Tab\.Screen\s+name="AsistenteTab"\s+component=\{AssistantStack\}/)
    expect(code).toMatch(/<Assistant\.Screen\s+name="Asistente"\s+component=\{AssistantScreen\}/)
    expect(code).not.toMatch(/<Root\.Screen\s+name="Asistente"/)
    const tabs = readProjectFile('src/navigation/MainTabBar.tsx')
    expect(tabs).toContain("AsistenteTab: 'sparkle'")
    expect(tabs).not.toContain('AssistantShortcut')
    expect(readProjectFile('src/components/ui/QuickAddFab.tsx')).not.toContain('AsistenteTab')
    const hoy = readProjectFile('src/screens/hoy/HoyScreen.tsx')
    expect(hoy).not.toContain('Preguntar al asistente')
    expect(hoy).toContain('<SpendingHero')
    expect(readProjectFile('src/screens/hoy/SpendingHero.tsx')).toContain(
      '<AssistantLink query="spend"',
    )
    expect(readProjectFile('src/screens/plan/PlanScreen.tsx')).toContain(
      '<AssistantLink query="upcoming"',
    )
  })

  test('F17-T1-10: Hoy and Plan keep links scoped to the chosen item and pending state', () => {
    const hoy = readProjectFile('src/screens/hoy/HoyScreen.tsx')
    expect(hoy).toContain("navigate('MetaFormSheet', { goalId })")
    expect(hoy).toContain('initialOverdueBeforeISO: todayISO')
    expect(hoy).toContain('pendingCount')
    expect(hoy).not.toContain('unseenCount')
    const plan = readProjectFile('src/screens/plan/PlanScreen.tsx')
    expect(plan).toContain("navigate('MovimientoDetalle', { occurrenceKey: event.key })")
    expect(plan).toContain("navigate('LineaTemporalHome')")
    expect(plan).toContain("navigate('MetasHome')")
  })

  test('F17-T1-09: every quick operation opens its matching root form or scanner', () => {
    const fab = readProjectFile('src/components/ui/QuickAddFab.tsx')
    const overlay = readProjectFile('src/quickadd/QuickAddOverlayApp.tsx')
    const primary = fab.match(/QUICK_ADD_FAB_ACTIONS = \[([\s\S]*?)\]/)?.[1]
    expect(primary).toMatch(/^\s*expense,\s*income,/)
    expect(primary).not.toMatch(/debt|receivable/)
    for (const source of [fab, overlay]) {
      expect(source).toMatch(
        /case 'expense':\s*case 'income':\s*(?:return )?navigation.navigate\('MovimientoFormSheet', \{ recordedKind: id \}\)/,
      )
    }
    expect(overlay).toMatch(/case 'debt':\s*navigation.navigate\('DeudaFormSheet'/)
    expect(overlay).toMatch(/case 'receivable':\s*navigation.navigate\('PorCobrarFormSheet'/)
    for (const [action, route] of Object.entries({
      movement: 'MovimientoFormSheet',
      receipt: 'EscanearComprobante',
      transfer: 'TransferirBolsillosSheet',
    })) {
      expect(fab).toMatch(
        new RegExp(`case '${action}':\\s+return navigation.navigate\\('${route}'`),
      )
    }
  })

  test('quick-add refreshes an open draft after returning from a notification action', () => {
    const activity = readProjectFile(
      'Modules/QuickAddOverlay/android/src/main/java/com/margelo/nitro/app/quickaddoverlay/QuickAddActivity.kt',
    )
    const overlay = readProjectFile('src/quickadd/QuickAddOverlayApp.tsx')
    expect(activity).toMatch(
      /override fun onResume\(\)\s*\{[^}]*QuickAddOverlayResumeBridge\.notifyMainAppResumed\(\)/,
    )
    expect(overlay).toMatch(
      /control\.setOnMainAppResumed\(\(\) => \{\s*reloadProfileRegistry\(\)\s*reloadFromStorage\(\)\s*\}\)/,
    )
    expect(overlay).toContain('return () => control.clearOnMainAppResumed()')
  })

  test('F17-T1-06: receipt flow uses full-screen root cards', () => {
    const code = readProjectFile('src/navigation/RootNavigator.tsx')
    for (const route of [
      'Comprobantes',
      'EscanearComprobante',
      'ComprobanteReview',
      'ComprobanteReviewSheet',
    ]) {
      expect(code).toContain(`name="${route}"`)
    }
    expect(code).toContain('ComprobantesScreen')
    expect(code).toContain('EscanearComprobanteScreen')
    expect(code).toContain('ComprobanteReviewScreen')
  })

  test('F17-T1-07: assistant composer attaches receipts with scan, paste and upload actions', () => {
    const composer = readProjectFile('src/screens/assistant/components/ChatComposer.tsx')
    expect(composer).toContain('Escanear con cámara')
    expect(composer).toContain('Pegar imagen')
    expect(composer).toContain('Subir imágenes')
    expect(composer).toContain('assistant-attachments')
    expect(composer).not.toContain('name="plus"')
    expect(composer).not.toContain('Nueva conversación')
    expect(composer).not.toContain('Abrir formulario')
    const header = readProjectFile('src/screens/assistant/components/ChatHeader.tsx')
    expect(header).toContain('Nueva conversación')
    expect(header).toContain('Historial (')

    const assistant = readProjectFile('src/screens/assistant/AssistantScreen.tsx')
    expect(assistant).toContain('ReceiptStackCard')
    expect(assistant).toContain('useReceiptAttachments')

    const card = readProjectFile('src/screens/assistant/components/ReceiptStackCard.tsx')
    expect(card).toContain('summarizeReceiptStack')
    expect(card).toContain('Ver los otros')
  })

  test('assistant clear action follows turns and retains history and accessible controls', () => {
    const assistant = readProjectFile('src/screens/assistant/AssistantScreen.tsx')
    const items = assistant.slice(
      assistant.indexOf('const listItems ='),
      assistant.indexOf('<AssistantTurnList'),
    )
    expect(items).toContain('items.push(...historyItems)')
    expect(items.match(/dataSource\.replaceData\(/g)).toHaveLength(1)
    expect(items).toContain('dataSource.replaceData([...listItems, ...tail], animateScroll)')
    expect(items).toMatch(/const animateScroll =\s*Platform\.OS === 'android' &&/)
    expect(items).toMatch(/questionId !== undefined &&\s*questionId !== publishedQuestion\.current/)
    expect(items).not.toContain('dataSource.insertItem')
    expect(items).toMatch(/if \(showIntro\)[\s\S]*?type: 'intro'/)
    expect(items).toMatch(
      /buildAssistantTurnItems\([\s\S]*?const tail = conversationTail\(preview, showIntro, turns.length\)/,
    )
    const layout = readProjectFile('src/screens/assistant/components/chatLayout.ts')
    expect(layout).toMatch(/if \(showIntro\) return \[\][\s\S]*?type: 'conversationClear'/)
    expect(assistant).not.toContain('conversationHeader')

    const clearRow = assistant.slice(
      assistant.indexOf('conversationClear: ({ item })'),
      assistant.indexOf('intro: ({ item })'),
    )
    expect(clearRow).toContain('title="Limpiar"')
    expect(clearRow).toContain('accessibilityLabel=')
    expect(clearRow).toContain('onPress={handleClear}')
    expect(assistant).toMatch(/const handleClear = useCallback\(\(\) => \{\s*clear\(\)/)
    expect(assistant).toContain('onNew={handleClear}')
  })

  test('assistant forms scroll with the conversation above the composer', () => {
    const assistant = readProjectFile('src/screens/assistant/AssistantScreen.tsx')
    const preview = assistant.slice(
      assistant.indexOf('const preview = showPreview'),
      assistant.indexOf('const questionId ='),
    )
    for (const card of [
      'Settlement',
      'Handoff',
      'Suggestion',
      'BatchSuggestion',
      'BankMessage',
      'Clarify',
    ]) {
      expect(preview).toContain(`<${card}Card`)
    }
    expect(assistant).toMatch(/preview: \(\{ item \}\) => \([\s\S]*?\{item.data\}/)
    const dock = assistant.slice(
      assistant.indexOf('ref={dockRef}'),
      assistant.indexOf('<ChatHeader'),
    )
    expect(dock).toContain('<ChatComposer')
    expect(dock).not.toContain('{preview}')
    expect(dock).not.toContain('<ScrollView')
  })

  test('assistant composer mounts status line only for busy or attachment hint', () => {
    const composer = readProjectFile('src/screens/assistant/components/ChatComposer.tsx')
    expect(composer).toMatch(
      /\{showBusy \|\| attachmentHint !== '' \? \([\s\S]*?Interpretando…[\s\S]*?\{attachmentHint\}[\s\S]*?\) : null\}/,
    )
  })

  test('header search overlays the header row with dismiss and conditional clear controls', () => {
    const header = readProjectFile('src/components/ui/FloatingHeader.tsx')
    expect(header).toContain('<SheetBackButton label={closeAccessibilityLabel')
    expect(header).toMatch(/\{value !== '' \? \(\s*<FloatingIconButton/)
    expect(header).toContain('syncFromProp={false}')
    expect(header).toContain("inputRef.current?.setText('')")
    const overlay = header.slice(
      header.indexOf('Search field overlays the header row'),
      header.indexOf('Actions dropdown menu overlay'),
    )
    expect(overlay).toContain('top: topY - spacing.xs')
    expect(overlay).toContain('left: contentInsets.left + spacing.pageMargin')
    expect(overlay).toContain('right: contentInsets.right + spacing.pageMargin')
    expect(overlay).toContain(
      '<HeaderSearchField inputRef={searchInputRef} onClose={closeSearch} {...search} />',
    )
    const historial = readProjectFile('src/screens/hoy/HistorialScreen.tsx')
    expect(historial).toContain('headerSearch={')
    expect(historial).not.toContain('<TextField')
  })

  test('adaptive rail and right edge stay edge-to-edge with live blur and safe-area insets', () => {
    const scaffold = readProjectFile('src/components/ui/Adaptive.tsx')
    const bar = readProjectFile('src/navigation/MainTabBar.tsx')
    const cutout = readProjectFile('android/app/src/main/res/values-v28/styles.xml')
    expect(scaffold).toContain('marginRight: 0')
    expect(scaffold).toContain('export function useAdaptiveContentInsets()')
    expect(scaffold).toContain('reportSplitScroll')
    expect(bar).toContain('<QuickAddFab\n          blurSourceRef={blurSourceRef}')
    expect(bar).toContain(
      'left: (layout.adaptive ? layout.safeArea.left + layout.navigationWidth : 0) + spacing.md',
    )
    expect(cutout).toContain('android:windowLayoutInDisplayCutoutMode">shortEdges')
  })

  test('F17-T1-05: Screens & sheets integrate useSafeAreaInsets() and useKeyboardInset()', () => {
    const screenFiles = listTsFiles('src/screens')
    expect(screenFiles.length).toBeGreaterThan(0)

    const safeAreaFiles = screenFiles.filter((f) =>
      readProjectFile(f).includes('useSafeAreaInsets'),
    )
    const keyboardFiles = screenFiles.filter((f) => readProjectFile(f).includes('useKeyboardInset'))
    expect(safeAreaFiles.length).toBeGreaterThanOrEqual(4)
    expect(keyboardFiles.length).toBeGreaterThanOrEqual(4)
  })
})
