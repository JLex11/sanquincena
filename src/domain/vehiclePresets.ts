import type { MovementFrequency, MovementRule, Vehicle, VehicleExpenseKind } from './types'

/**
 * Suggested motorcycle expenses in Colombia. A preset is only a starting
 * point for an ordinary MovementRule: it fixes kind/category/frequency and
 * the question the user still answers (amount + next due date for annual
 * documents, estimated monthly amount for running costs). Amounts are
 * never hardcoded: SOAT tariffs depend on engine size and change by
 * resolution, and the vehicle tax depends on the appraisal and department.
 */
export type VehiclePresetId =
  | 'soat'
  | 'tecno'
  | 'impuesto'
  | 'gasolina'
  | 'mantenimiento'
  | 'seguro'
  | 'parqueadero'

export interface VehicleExpensePreset {
  id: VehiclePresetId
  expenseKind: VehicleExpenseKind
  label: string
  detail: string
  defaultTitle: string
  frequency: MovementFrequency
  /** Annual documents ask for the next due date instead of a payment day. */
  documentDue: boolean
  /** The amount varies month to month (fuel, maintenance): an estimate. */
  variable: boolean
}

export const VEHICLE_EXPENSE_PRESETS: ReadonlyArray<VehicleExpensePreset> = [
  {
    id: 'soat',
    expenseKind: 'soat',
    label: 'SOAT',
    detail: 'Seguro obligatorio anual',
    defaultTitle: 'SOAT',
    frequency: 'annual',
    documentDue: true,
    variable: false,
  },
  {
    id: 'tecno',
    expenseKind: 'tecno',
    label: 'Revisión técnico-mecánica',
    detail: 'Tecno y emisiones',
    defaultTitle: 'Revisión técnico-mecánica',
    frequency: 'annual',
    documentDue: true,
    variable: false,
  },
  {
    id: 'impuesto',
    expenseKind: 'impuesto',
    label: 'Impuesto vehicular',
    detail: 'Pago anual según el departamento',
    defaultTitle: 'Impuesto vehicular',
    frequency: 'annual',
    documentDue: true,
    variable: false,
  },
  {
    id: 'gasolina',
    expenseKind: 'gasolina',
    label: 'Gasolina',
    detail: 'Estimado mensual',
    defaultTitle: 'Gasolina',
    frequency: 'monthly_buffer',
    documentDue: false,
    variable: true,
  },
  {
    id: 'mantenimiento',
    expenseKind: 'mantenimiento',
    label: 'Mantenimiento',
    detail: 'Aceite, frenos, llantas, taller',
    defaultTitle: 'Mantenimiento',
    frequency: 'monthly_buffer',
    documentDue: false,
    variable: true,
  },
  {
    id: 'seguro',
    expenseKind: 'seguro',
    label: 'Seguro todo riesgo',
    detail: 'Opcional, pago anual',
    defaultTitle: 'Seguro todo riesgo',
    frequency: 'annual',
    documentDue: true,
    variable: false,
  },
  {
    id: 'parqueadero',
    expenseKind: 'parqueadero',
    label: 'Parqueadero',
    detail: 'Estimado mensual',
    defaultTitle: 'Parqueadero',
    frequency: 'monthly_buffer',
    documentDue: false,
    variable: true,
  },
]

export const VEHICLE_CATEGORY = 'Moto'

export const VEHICLE_EXPENSE_KIND_LABELS: Record<VehicleExpenseKind, string> = {
  soat: 'SOAT',
  tecno: 'Revisión técnico-mecánica',
  impuesto: 'Impuesto vehicular',
  gasolina: 'Gasolina',
  mantenimiento: 'Mantenimiento',
  seguro: 'Seguro',
  parqueadero: 'Parqueadero',
  otro: 'Otro',
}

/** Annual documents that must be paid before they expire. */
export const VEHICLE_DOCUMENT_KINDS: ReadonlyArray<VehicleExpenseKind> = [
  'soat',
  'tecno',
  'impuesto',
  'seguro',
]

export function isVehicleDocumentKind(
  kind: VehicleExpenseKind | undefined,
): kind is 'soat' | 'tecno' | 'impuesto' | 'seguro' {
  return kind === 'soat' || kind === 'tecno' || kind === 'impuesto' || kind === 'seguro'
}

export function getVehicleExpensePreset(
  id: VehiclePresetId | string | undefined,
): VehicleExpensePreset | undefined {
  if (id === undefined) return undefined
  return VEHICLE_EXPENSE_PRESETS.find((preset) => preset.id === id)
}

export interface VehicleRuleDraftInput {
  preset: VehicleExpensePreset
  vehicle: Vehicle
  amount: number
  /** Next due date for annual presets; anchor date for monthly buffers. */
  startDateISO: string
  title?: string
}

/**
 * Builds the ordinary rule a preset saves as. Annual presets anchor on the
 * due date (the anniversary repeats every year); monthly buffers anchor on
 * their payment day within the month.
 */
export function vehicleRuleDraft(
  input: VehicleRuleDraftInput,
): Omit<MovementRule, 'id' | 'active'> {
  const { preset, vehicle } = input
  const dayOfMonth = Number(input.startDateISO.slice(8, 10)) || 1
  const title = input.title?.trim() ? input.title.trim() : preset.defaultTitle
  return {
    title,
    kind: 'expense',
    amount: Math.max(0, Math.round(input.amount)),
    frequency: preset.frequency,
    startDateISO: input.startDateISO,
    dayOfMonth: Math.min(Math.max(dayOfMonth, 1), 31),
    pocketId: 'operating',
    category: VEHICLE_CATEGORY,
    vehicleId: vehicle.id,
    vehicleExpenseKind: preset.expenseKind,
  }
}
