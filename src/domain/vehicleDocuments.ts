import { daysBetweenISO } from './format'
import type { Vehicle, VehicleDocumentFile, VehicleDocumentKind } from './types'

/** Document slots shown in "Mi moto", in display order. */
export const VEHICLE_DOCUMENT_KINDS: readonly VehicleDocumentKind[] = [
  'soat',
  'tecno',
  'tarjeta_propiedad',
  'licencia',
]

export interface VehicleDocumentMeta {
  kind: VehicleDocumentKind
  label: string
  detail: string
}

export const VEHICLE_DOCUMENT_META: Record<VehicleDocumentKind, VehicleDocumentMeta> = {
  soat: {
    kind: 'soat',
    label: 'SOAT',
    detail: 'Seguro obligatorio vigente',
  },
  tecno: {
    kind: 'tecno',
    label: 'Revisión técnico-mecánica',
    detail: 'Certificado de la última revisión',
  },
  tarjeta_propiedad: {
    kind: 'tarjeta_propiedad',
    label: 'Tarjeta de propiedad',
    detail: 'Del registro del vehículo',
  },
  licencia: {
    kind: 'licencia',
    label: 'Licencia de conducción',
    detail: 'Tu licencia A1/A2',
  },
}

export function isVehicleDocumentKind(value: unknown): value is VehicleDocumentKind {
  return (
    value === 'soat' || value === 'tecno' || value === 'tarjeta_propiedad' || value === 'licencia'
  )
}

/** Bare file name for the private image store, or undefined when unusable. */
export function sanitizeVehicleDocumentFileName(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.trim() === '') return undefined
  const fileName = raw.trim().split(/[\\/]/).pop()?.slice(0, 80)
  return fileName !== undefined && fileName !== '' ? fileName : undefined
}

function isValidISODateField(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  try {
    daysBetweenISO(value, value)
    return true
  } catch {
    return false
  }
}

/**
 * Tolerant cleanup of stored/imported document slots: unknown kinds and
 * invalid entries are dropped (never the whole vehicle), and an empty
 * result collapses to undefined so the documents field stays absent when unused.
 */
export function sanitizeVehicleDocuments(
  raw: unknown,
): Partial<Record<VehicleDocumentKind, VehicleDocumentFile>> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  const documents: Partial<Record<VehicleDocumentKind, VehicleDocumentFile>> = {}
  for (const kind of VEHICLE_DOCUMENT_KINDS) {
    const entry = record[kind]
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const fileName = sanitizeVehicleDocumentFileName((entry as Record<string, unknown>).fileName)
    if (fileName === undefined) continue
    const addedAtISO = (entry as Record<string, unknown>).addedAtISO
    documents[kind] = {
      fileName,
      ...(isValidISODateField(addedAtISO) ? { addedAtISO } : {}),
    }
  }
  return Object.keys(documents).length > 0 ? documents : undefined
}

/** Every private-store file a vehicle references: photo first, then documents. */
export function vehicleStoredFileNames(vehicle: Vehicle): string[] {
  const names: string[] = []
  if (vehicle.photoFileName !== undefined && vehicle.photoFileName !== '') {
    names.push(vehicle.photoFileName)
  }
  for (const kind of VEHICLE_DOCUMENT_KINDS) {
    const fileName = vehicle.documents?.[kind]?.fileName
    if (fileName !== undefined && fileName !== '') names.push(fileName)
  }
  return names
}
