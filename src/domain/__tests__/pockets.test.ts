import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import {
  applyPocketDeltas,
  createDefaultPockets,
  DEFAULT_REMUNERATED_POCKET_ID,
  isPocketNameTaken,
  isPocketQrFileNameTaken,
  maskedPocketAccountRef,
  nextPocketId,
  normalizePocketAccountRef,
  normalizePocketDeltas,
  normalizePocketName,
  OPERATING_POCKET_ID,
  operatingPocket,
  pocketAccountLast4,
  pocketDisplayLabel,
  primaryYieldPocket,
  sumPocketDeltas,
  totalPocketBalance,
  validatePocketAccountRef,
  validatePocketName,
  validatePocketQrFileName,
} from '../pockets'
import type { FinancialState, Pocket } from '../types'

const TODAY = '2026-01-15'

function stateWith(pockets: Pocket[]): FinancialState {
  return { ...createEmptyFinancialState(TODAY), pockets }
}

function pocket(overrides: Partial<Pocket> & Pick<Pocket, 'id' | 'name'>): Pocket {
  return {
    balance: 0,
    rateEA: 0,
    createdAtISO: TODAY,
    ...overrides,
  }
}

describe('createDefaultPockets', () => {
  test('crea operativa protegida y remunerado archivables', () => {
    const pockets = createDefaultPockets(TODAY)
    expect(pockets).toHaveLength(2)
    expect(pockets[0]).toMatchObject({
      id: OPERATING_POCKET_ID,
      name: 'Cuenta operativa',
      balance: 0,
      rateEA: 0,
      system: true,
    })
    expect(pockets[1]).toMatchObject({
      id: DEFAULT_REMUNERATED_POCKET_ID,
      name: 'Bolsillo remunerado',
      balance: 0,
      rateEA: 0,
    })
    expect(pockets[1]?.system).toBeUndefined()
  })
})

describe('identificadores y nombres', () => {
  test('nextPocketId continúa la secuencia pk-N', () => {
    const pockets = [
      pocket({ id: 'operating', name: 'Cuenta operativa', system: true }),
      pocket({ id: 'pk-2', name: 'Ahorro' }),
      pocket({ id: 'pk-7', name: 'Viaje' }),
    ]
    expect(nextPocketId(pockets)).toBe('pk-8')
  })

  test('normaliza acentos, mayúsculas y espacios', () => {
    expect(normalizePocketName('  Ahorró   Emergencia ')).toBe('ahorro emergencia')
  })

  test('detecta nombres duplicados sin distinguir acentos ni mayúsculas', () => {
    const pockets = [pocket({ id: 'pk-1', name: 'Ahorro' })]
    expect(isPocketNameTaken(pockets, 'AHORRO')).toBe(true)
    expect(isPocketNameTaken(pockets, 'Ahorró')).toBe(true)
    expect(isPocketNameTaken(pockets, 'Ahorro', 'pk-1')).toBe(false)
  })

  test('valida nombre vacío, largo y caracteres de control', () => {
    expect(validatePocketName('')).not.toBeNull()
    expect(validatePocketName('   ')).not.toBeNull()
    expect(validatePocketName('x'.repeat(33))).not.toBeNull()
    expect(validatePocketName('Ahorro\u0000')).not.toBeNull()
    expect(validatePocketName('Ahorro emergencia')).toBeNull()
  })
})

describe('referencia de cuenta', () => {
  test('normaliza quitando espacios y valida formato', () => {
    expect(normalizePocketAccountRef('  0300 123 4567 ')).toBe('03001234567')
    expect(validatePocketAccountRef('03001234567')).toBeNull()
    expect(validatePocketAccountRef('3001234567')).toBeNull()
    expect(validatePocketAccountRef('llave@bancolombia.com')).toBeNull()
    expect(validatePocketAccountRef('123')).not.toBeNull()
    expect(validatePocketAccountRef('cuenta con espacios')).not.toBeNull()
    expect(validatePocketAccountRef('x'.repeat(41))).not.toBeNull()
  })

  test('deriva los últimos 4 dígitos y enmascara cuentas/teléfonos', () => {
    const nequi = pocket({ id: 'pk-1', name: 'Nequi', accountRef: '3001234567' })
    expect(pocketAccountLast4(nequi)).toBe('4567')
    expect(maskedPocketAccountRef(nequi)).toBe('••••4567')
    expect(pocketDisplayLabel(nequi)).toBe('Nequi ••••4567')

    const bancolombia = pocket({ id: 'pk-2', name: 'Bancolombia', accountRef: '030098765432' })
    expect(maskedPocketAccountRef(bancolombia)).toBe('••••5432')
  })

  test('enmascara llaves Bre-B conservando el dominio y alias sin dígitos', () => {
    const llave = pocket({ id: 'pk-1', name: 'Bre-B', accountRef: 'alex@nequi.com' })
    expect(maskedPocketAccountRef(llave)).toBe('a•••@nequi.com')
    expect(pocketAccountLast4(llave)).toBeUndefined()

    const alias = pocket({ id: 'pk-2', name: 'Alias', accountRef: 'ahorroalex' })
    expect(maskedPocketAccountRef(alias)).toBe('ah•••ex')
  })

  test('sin referencia no hay máscara ni últimos 4', () => {
    const plain = pocket({ id: 'pk-1', name: 'Ahorro' })
    expect(pocketAccountLast4(plain)).toBeUndefined()
    expect(maskedPocketAccountRef(plain)).toBeUndefined()
    expect(pocketDisplayLabel(plain)).toBe('Ahorro')
  })

  test('detecta QR ya asignado a otro bolsillo', () => {
    const pockets = [
      pocket({ id: 'pk-1', name: 'Nequi', qrFileName: 'qr-1.png' }),
      pocket({ id: 'pk-2', name: 'Ahorro' }),
    ]
    expect(isPocketQrFileNameTaken(pockets, 'qr-1.png')).toBe(true)
    expect(isPocketQrFileNameTaken(pockets, 'qr-1.png', 'pk-1')).toBe(false)
    expect(isPocketQrFileNameTaken(pockets, 'otro.png', 'pk-2')).toBe(false)
  })

  test('valida nombres de archivo QR sin rutas', () => {
    expect(validatePocketQrFileName('qr-1.png')).toBeNull()
    expect(validatePocketQrFileName('../qr.png')).not.toBeNull()
    expect(validatePocketQrFileName('carpeta/qr.png')).not.toBeNull()
    expect(validatePocketQrFileName('')).not.toBeNull()
  })
})

describe('saldos', () => {
  test('applyPocketDeltas actualiza solo los bolsillos afectados', () => {
    const pockets = [
      pocket({ id: 'operating', name: 'Cuenta operativa', balance: 100, system: true }),
      pocket({ id: 'pk-1', name: 'Ahorro', balance: 50 }),
    ]
    const next = applyPocketDeltas(pockets, { 'pk-1': 25, operating: -10 })
    expect(next.map((item) => item.balance)).toEqual([90, 75])
    expect(pockets[0]?.balance).toBe(100)
    expect(applyPocketDeltas(pockets, {})).toBe(pockets)
  })

  test('totalPocketBalance ignora archivados', () => {
    const state = stateWith([
      pocket({ id: 'operating', name: 'Cuenta operativa', balance: 100, system: true }),
      pocket({ id: 'pk-1', name: 'Ahorro', balance: 50 }),
      pocket({ id: 'pk-2', name: 'Viejo', balance: 999, archived: true }),
    ])
    expect(totalPocketBalance(state)).toBe(150)
  })

  test('normalizePocketDeltas descarta ceros y redondea', () => {
    expect(normalizePocketDeltas({ a: 0, b: 1.0000004, c: -0 })).toEqual({ b: 1 })
    expect(sumPocketDeltas({ a: 10, b: -3 })).toBe(7)
  })

  test('operatingPocket falla si el estado perdió la cuenta base', () => {
    const state = stateWith([pocket({ id: 'pk-1', name: 'Ahorro' })])
    expect(() => operatingPocket(state)).toThrow()
  })
})

describe('rendimiento', () => {
  test('primaryYieldPocket prefiere el remunerado legacy y luego el primero con tasa', () => {
    const legacy = stateWith([
      pocket({ id: 'operating', name: 'Cuenta operativa', system: true }),
      pocket({ id: 'remunerated', name: 'Bolsillo remunerado', rateEA: 0.1 }),
      pocket({ id: 'pk-1', name: 'Ahorro', rateEA: 0.2 }),
    ])
    expect(primaryYieldPocket(legacy)?.id).toBe('remunerated')

    const custom = stateWith([
      pocket({ id: 'operating', name: 'Cuenta operativa', system: true }),
      pocket({ id: 'remunerated', name: 'Bolsillo remunerado', rateEA: 0 }),
      pocket({ id: 'pk-1', name: 'Ahorro', rateEA: 0.2 }),
    ])
    expect(primaryYieldPocket(custom)?.id).toBe('pk-1')

    const none = stateWith([pocket({ id: 'operating', name: 'Cuenta operativa', system: true })])
    expect(primaryYieldPocket(none)).toBeUndefined()
  })
})
