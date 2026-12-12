import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import type { Vehicle } from '../types'
import {
  sanitizeVehicleDocumentFileName,
  sanitizeVehicleDocuments,
  vehicleStoredFileNames,
} from '../vehicleDocuments'
import { sanitizeVehicles } from '../vehicles'

function vehicle(overrides: Partial<Vehicle> = {}): Vehicle {
  return {
    id: 'veh-1',
    kind: 'moto',
    alias: 'Mi moto',
    createdAtISO: '2026-01-01',
    ...overrides,
  }
}

describe('sanitizeVehicleDocuments', () => {
  test('keeps valid slots for every kind', () => {
    expect(
      sanitizeVehicleDocuments({
        soat: { fileName: 'soat.png', addedAtISO: '2026-12-01' },
        tecno: { fileName: 'tecno.png' },
        tarjeta_propiedad: { fileName: 'tarjeta.png', addedAtISO: '2026-11-15' },
        licencia: { fileName: 'licencia.png' },
      }),
    ).toEqual({
      soat: { fileName: 'soat.png', addedAtISO: '2026-12-01' },
      tecno: { fileName: 'tecno.png' },
      tarjeta_propiedad: { fileName: 'tarjeta.png', addedAtISO: '2026-11-15' },
      licencia: { fileName: 'licencia.png' },
    })
  })

  test('drops unknown kinds and entries without a usable file name', () => {
    expect(
      sanitizeVehicleDocuments({
        soat: { fileName: 'soat.png' },
        impuesto: { fileName: 'imp.png' },
        tecno: { addedAtISO: '2026-01-01' },
        licencia: 'licencia.png',
      }),
    ).toEqual({ soat: { fileName: 'soat.png' } })
  })

  test('strips paths from file names like the moto photo', () => {
    expect(sanitizeVehicleDocuments({ soat: { fileName: '../fuera/soat.png' } })).toEqual({
      soat: { fileName: 'soat.png' },
    })
    expect(sanitizeVehicleDocumentFileName('a/b/c.png')).toBe('c.png')
    expect(sanitizeVehicleDocumentFileName(42)).toBeUndefined()
    expect(sanitizeVehicleDocumentFileName('   ')).toBeUndefined()
  })

  test('drops an invalid addedAtISO but keeps the file', () => {
    expect(
      sanitizeVehicleDocuments({ soat: { fileName: 'soat.png', addedAtISO: 'ayer' } }),
    ).toEqual({ soat: { fileName: 'soat.png' } })
  })

  test('collapses empty or non-object input to undefined', () => {
    expect(sanitizeVehicleDocuments({})).toBeUndefined()
    expect(sanitizeVehicleDocuments({ soat: { fileName: '' } })).toBeUndefined()
    expect(sanitizeVehicleDocuments(null)).toBeUndefined()
    expect(sanitizeVehicleDocuments('soat.png')).toBeUndefined()
    expect(sanitizeVehicleDocuments([{ fileName: 'soat.png' }])).toBeUndefined()
  })
})

describe('sanitizeVehicles with documents', () => {
  test('round-trips documents alongside the vehicle fields', () => {
    const cleaned = sanitizeVehicles([
      vehicle({
        documents: {
          soat: { fileName: 's.png', addedAtISO: '2026-12-01' },
          licencia: { fileName: 'l.png' },
        },
      }),
    ])
    expect(cleaned[0]?.documents).toEqual({
      soat: { fileName: 's.png', addedAtISO: '2026-12-01' },
      licencia: { fileName: 'l.png' },
    })
  })

  test('corrupt documents never drop the vehicle', () => {
    const cleaned = sanitizeVehicles([vehicle({ documents: { soat: 42 } as never })])
    expect(cleaned).toHaveLength(1)
    expect(cleaned[0]?.documents).toBeUndefined()
  })
})

describe('vehicleStoredFileNames', () => {
  test('lists photo first, then documents in slot order, skipping empties', () => {
    expect(
      vehicleStoredFileNames(
        vehicle({
          photoFileName: 'foto.png',
          documents: {
            licencia: { fileName: 'lic.png' },
            soat: { fileName: 'soat.png' },
          },
        }),
      ),
    ).toEqual(['foto.png', 'soat.png', 'lic.png'])
    expect(vehicleStoredFileNames(vehicle())).toEqual([])
  })
})

describe('vehicle documents backup round-trip', () => {
  test('documents travel in the JSON backup like the moto photo', () => {
    const state = createEmptyFinancialState('2026-12-10')
    state.vehicles = [
      vehicle({
        photoFileName: 'moto.png',
        documents: {
          soat: { fileName: 'soat.png', addedAtISO: '2026-12-01' },
          tarjeta_propiedad: { fileName: 'tarjeta.png' },
        },
      }),
    ]
    const result = importBackupJson(exportBackupJson(state))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.vehicles?.[0]?.documents).toEqual({
      soat: { fileName: 'soat.png', addedAtISO: '2026-12-01' },
      tarjeta_propiedad: { fileName: 'tarjeta.png' },
    })
  })

  test('tolerates corrupt documents on import without rejecting the backup', () => {
    const state = createEmptyFinancialState('2026-12-10')
    state.vehicles = [vehicle({ documents: { soat: { fileName: 'soat.png' } } })]
    const parsed = JSON.parse(exportBackupJson(state)) as {
      state: { vehicles: Array<Record<string, unknown>> }
    }
    parsed.state.vehicles[0] = {
      ...parsed.state.vehicles[0],
      documents: { soat: { fileName: 123 }, tecno: { fileName: '../x/tecno.png' } },
    }
    const result = importBackupJson(JSON.stringify(parsed))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.vehicles?.[0]?.documents).toEqual({
      tecno: { fileName: 'tecno.png' },
    })
  })
})
