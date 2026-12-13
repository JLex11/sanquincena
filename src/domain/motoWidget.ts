import { addDaysISO, daysBetweenISO, formatCOP, formatSpanishDate } from './format'
import type { ReminderAction } from './reminders'
import type { VehicleDocumentKind } from './types'
import { VEHICLE_DOCUMENT_KINDS, VEHICLE_DOCUMENT_META } from './vehicleDocuments'
import { VEHICLE_EXPENSE_KIND_LABELS } from './vehiclePresets'
import { savingsSchedule } from './vehicleSavings'
import type { VehicleDue, VehicleSummary } from './vehicles'

export const MOTO_WIDGET_SCHEMA_VERSION = 1 as const

/** Días futuros precalculados (mañana … +6) para que el countdown no caduque sin abrir la app. */
const FUTURE_DAYS = 6
/** Ventana de aviso «vence pronto»: la misma que ya usan los recordatorios de documentos. */
const TIGHT_WINDOW_DAYS = 30

export type MotoWidgetStatusTone = 'ok' | 'tight' | 'short'

const DOC_SHORT_LABELS: Record<VehicleDocumentKind, string> = {
  soat: 'SOAT',
  tecno: 'TECNO',
  tarjeta_propiedad: 'TARJ.',
  licencia: 'LIC.',
}

export interface MotoWidgetDocumentSnapshot {
  kind: VehicleDocumentKind
  labelText: string
  shortLabelText: string
  saved: boolean
  detailText: string
  a11yText: string
}

/**
 * Display-only payload for the home-screen widget «Mi moto». Displayed strings
 * arrive preformatted (COP, dates, countdowns) so the Kotlin provider only
 * paints; the countdown/status are resolved per future day and the provider
 * picks the snapshot for the local date, exactly like the «Hoy» widget.
 * Amounts are never masked: the widget shows plate and amounts as-is.
 */
export interface MotoWidgetDaySnapshot {
  statusLabel: string
  statusTone: MotoWidgetStatusTone
  /** Document countdown, or the average monthly cost without a document due. */
  heroText: string
  /** Secondary line under the hero (due type, date and amount). */
  captionText: string
  /** Short due text for the compact header («SOAT en 12 días»); empty without dues. */
  dueCompactText: string
  /** occurrenceKey of the next due («ruleId:dateISO»); empty without dues. */
  dueOccurrenceKey: string
  /** Ready-made mark_paid action JSON; only present when the next due is overdue. */
  payActionJson: string
  dueA11yText: string
  rootA11yText: string
  aliasText: string
  plateText: string
  hasPlate: boolean
  provisionLabel: 'FALTA HOY' | 'PRÓX. APORTE'
  /** Immediate shortfall or next contribution. Empty plans show «—». */
  provisionText: string
  spentMonthText: string
  /** «12m: $…» detail under this month; empty when nothing was spent in a year. */
  spentYearDetailText: string
  /** Bold expand-panel line for the second due; empty when there is none. */
  secondDueText: string
  secondDueOccurrenceKey: string
  /** Driving-licence line (expand panel); empty without a licence expiry. */
  licenseText: string
  /** Brand/model/year/km line (expand panel); empty when the ficha has none of it. */
  metaText: string
  documents: MotoWidgetDocumentSnapshot[]
}

export interface MotoWidgetSnapshotV1 extends MotoWidgetDaySnapshot {
  schemaVersion: typeof MOTO_WIDGET_SCHEMA_VERSION
  updatedAtText: string
  /** Precomputed snapshots for tomorrow … +6 days; the provider picks by local date. */
  future: Array<MotoWidgetDaySnapshot & { dateISO: string }>
}

export interface MotoWidgetSnapshotInput {
  summary: VehicleSummary
  /** Store today; overrides the date derived from `now`. */
  todayISO?: string
  /** Injectable for tests. */
  now?: Date
}

function clockLabel(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

function isoFromDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Same wording as the countdowns in Mi moto. */
function humanCountdown(daysUntil: number): string {
  if (daysUntil === 0) return 'Vence hoy'
  if (daysUntil === 1) return 'Mañana'
  if (daysUntil > 1) return `En ${daysUntil} días`
  if (daysUntil === -1) return 'Venció ayer'
  return `Venció hace ${Math.abs(daysUntil)} días`
}

function formatKm(km: number): string {
  return `${Math.round(km).toLocaleString('es-CO')} km`
}

type ShiftedDue = VehicleDue & { daysUntil: number; overdue: boolean }

function shiftedDues(dues: readonly VehicleDue[], dayISO: string): ShiftedDue[] {
  return dues
    .map((due) => {
      const daysUntil = daysBetweenISO(dayISO, due.dueDateISO)
      return { ...due, daysUntil, overdue: daysUntil < 0 }
    })
    .sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1
      return a.dueDateISO < b.dueDateISO ? -1 : 1
    })
}

function dueLabel(due: ShiftedDue): string {
  return VEHICLE_EXPENSE_KIND_LABELS[due.expenseKind ?? 'otro']
}

function occurrenceKeyOf(due: ShiftedDue): string {
  return `${due.ruleId}:${due.occurrenceDateISO}`
}

function payActionJsonFor(due: ShiftedDue): string {
  const action: ReminderAction = {
    type: 'mark_paid',
    occurrenceKey: occurrenceKeyOf(due),
    ruleId: due.ruleId,
    dateISO: due.occurrenceDateISO,
    title: due.title,
    amount: due.amount,
  }
  return JSON.stringify(action)
}

function buildDayContent(input: {
  summary: VehicleSummary
  dayISO: string
  todayISO: string
  documents: MotoWidgetDocumentSnapshot[]
  staticTexts: {
    aliasText: string
    plateText: string
    hasPlate: boolean
    spentMonthText: string
    spentYearDetailText: string
    metaText: string
  }
}): MotoWidgetDaySnapshot {
  const { summary, dayISO } = input
  const plan = summary.savingsPlan
  // Today's plan already discounts posted transfers. Future days only know
  // today's balances, so never assume a recommended contribution happened.
  let immediate = plan.immediate
  let upcoming = plan.nextContribution
  if (dayISO !== input.todayISO) {
    immediate = 0
    upcoming = 0
    for (const item of plan.items) {
      const day = savingsSchedule(item.remaining, item.targetDateISO, dayISO, plan.paydays, [])
      immediate += day.immediate
      upcoming += day.nextContribution
    }
  }
  const provisionText = plan.items.length > 0 ? formatCOP(immediate || upcoming) : '—'
  const dues = shiftedDues(summary.documentDues, dayISO)
  const next = dues[0]
  const second = dues[1]

  let statusTone: MotoWidgetStatusTone
  let statusLabel: string
  if (next === undefined) {
    statusTone = immediate > 0 ? 'short' : 'ok'
    statusLabel =
      immediate > 0 ? 'Falta hoy' : plan.items.length > 0 ? 'Pagos programados' : 'Sin vencimientos'
  } else if (next.overdue) {
    statusTone = 'short'
    statusLabel = 'Vencido'
  } else if (next.daysUntil <= TIGHT_WINDOW_DAYS) {
    statusTone = 'tight'
    statusLabel = 'Vence pronto'
  } else {
    statusTone = 'ok'
    statusLabel = 'Al día'
  }

  const amountText = next !== undefined ? formatCOP(next.amount) : ''
  const heroText =
    next !== undefined
      ? humanCountdown(next.daysUntil)
      : summary.monthlyProvision > 0
        ? formatCOP(summary.monthlyProvision)
        : summary.vehicle.alias
  const captionText =
    next === undefined
      ? summary.monthlyProvision > 0
        ? 'Costo mensual promedio'
        : plan.items.length > 0
          ? 'Consulta tus pagos en Mi moto'
          : 'Registra tus documentos en Mi moto'
      : next.overdue
        ? `${dueLabel(next)} · ${formatSpanishDate(next.dueDateISO, 'short')} · ${amountText} · Toca para pagar`
        : `${dueLabel(next)} · ${formatSpanishDate(next.dueDateISO, 'short')} · ${amountText}`
  const dueCompactText =
    next === undefined
      ? ''
      : next.overdue
        ? `${dueLabel(next)} ${humanCountdown(next.daysUntil).toLowerCase()}`
        : next.daysUntil === 0
          ? `${dueLabel(next)} vence hoy`
          : next.daysUntil === 1
            ? `${dueLabel(next)} mañana`
            : `${dueLabel(next)} en ${next.daysUntil} días`

  const licenseExpiryISO = summary.vehicle.licenseExpiryISO
  const licenseText =
    licenseExpiryISO !== undefined
      ? `Licencia · ${formatSpanishDate(licenseExpiryISO, 'medium')} · ${humanCountdown(daysBetweenISO(dayISO, licenseExpiryISO))}`
      : ''

  const rootParts = [
    input.staticTexts.hasPlate ? input.staticTexts.plateText : input.staticTexts.aliasText,
    statusLabel,
    heroText,
    captionText,
  ]
  if (plan.items.length > 0) {
    rootParts.push(`${immediate > 0 ? 'Falta hoy' : 'Próximo aporte'} ${provisionText}`)
  }

  return {
    statusLabel,
    statusTone,
    provisionLabel: immediate > 0 ? 'FALTA HOY' : 'PRÓX. APORTE',
    provisionText,
    heroText,
    captionText,
    dueCompactText,
    dueOccurrenceKey: next !== undefined ? occurrenceKeyOf(next) : '',
    payActionJson: next?.overdue ? payActionJsonFor(next) : '',
    dueA11yText:
      next === undefined
        ? ''
        : next.overdue
          ? `Pagar ${dueLabel(next)}, ${amountText}. Toca para pagar.`
          : `Ver detalle de ${dueLabel(next)}, ${formatSpanishDate(next.dueDateISO, 'short')}, ${amountText}.`,
    rootA11yText: `${rootParts.join('. ')}.`,
    ...input.staticTexts,
    secondDueText:
      second !== undefined
        ? `Siguiente: ${dueLabel(second)} · ${formatSpanishDate(second.dueDateISO, 'short')} · ${formatCOP(second.amount)}`
        : '',
    secondDueOccurrenceKey: second !== undefined ? occurrenceKeyOf(second) : '',
    licenseText,
    documents: input.documents,
  }
}

/**
 * Builds the frozen V1 payload consumed by the Android «Mi moto» widget from
 * the same `VehicleSummary` the screen renders. Nothing is masked: plate and
 * amounts always travel as displayed.
 */
export function buildMotoWidgetSnapshot(input: MotoWidgetSnapshotInput): MotoWidgetSnapshotV1 {
  const now = input.now ?? new Date()
  const todayISO = input.todayISO ?? isoFromDate(now)
  const { summary } = input
  const vehicle = summary.vehicle

  const hasPlate = vehicle.plate !== undefined && vehicle.plate !== ''
  const metaParts: string[] = [
    ...(vehicle.brand !== undefined && vehicle.brand.trim() !== '' ? [vehicle.brand] : []),
    ...(vehicle.model !== undefined && vehicle.model.trim() !== '' ? [vehicle.model] : []),
    ...(vehicle.year !== undefined ? [vehicle.year.toString()] : []),
    ...(vehicle.currentKm !== undefined ? [formatKm(vehicle.currentKm)] : []),
  ]

  const documents: MotoWidgetDocumentSnapshot[] = VEHICLE_DOCUMENT_KINDS.map((kind) => {
    const meta = VEHICLE_DOCUMENT_META[kind]
    const savedDoc = vehicle.documents?.[kind]
    const saved = savedDoc !== undefined
    const detailText = saved
      ? savedDoc.addedAtISO !== undefined
        ? `Guardado · ${formatSpanishDate(savedDoc.addedAtISO, 'medium')}`
        : 'Guardado'
      : 'Sin guardar'
    return {
      kind,
      labelText: meta.label,
      shortLabelText: DOC_SHORT_LABELS[kind],
      saved,
      detailText,
      a11yText: saved
        ? `${meta.label}. ${detailText}. Toca para ver.`
        : `${meta.label}. Sin guardar. Toca para agregar.`,
    }
  })

  const staticTexts = {
    aliasText: vehicle.alias,
    plateText: hasPlate ? (vehicle.plate ?? '') : vehicle.alias,
    hasPlate,
    spentMonthText: formatCOP(summary.spentThisMonth),
    spentYearDetailText:
      summary.spentLast12Months > 0 ? `12m: ${formatCOP(summary.spentLast12Months)}` : '',
    metaText: metaParts.join(' · '),
  }

  const main = buildDayContent({
    summary,
    todayISO,
    dayISO: todayISO,
    documents,
    staticTexts,
  })
  const future: MotoWidgetSnapshotV1['future'] = []
  for (let offset = 1; offset <= FUTURE_DAYS; offset += 1) {
    const dateISO = addDaysISO(todayISO, offset)
    future.push({
      dateISO,
      ...buildDayContent({ summary, todayISO, dayISO: dateISO, documents, staticTexts }),
    })
  }

  return {
    schemaVersion: MOTO_WIDGET_SCHEMA_VERSION,
    ...main,
    updatedAtText: `Actualizado ${clockLabel(now)}`,
    future,
  }
}
