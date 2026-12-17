import type { QuerySpec } from '../../domain/chat/query/types'
import type { ChatIntent, ChatSlot, MovementDraft, ParseResult } from '../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { frequencyShortLabel } from '../../domain/frequency'

export function clarifyProgress(
  draft: MovementDraft | undefined,
  missing: readonly ChatSlot[],
  pocket?: string,
) {
  const known: string[] = []
  if (draft) {
    const add = (slot: ChatSlot, text?: string) => {
      if (text && !missing.includes(slot) && draft.provenance[slot] === 'explicit') known.push(text)
    }
    add('title', draft.title?.trim())
    if (draft.amount !== undefined && draft.amount > 0) add('amount', formatCOP(draft.amount))
    if (draft.startDateISO) add('startDate', formatSpanishDate(draft.startDateISO, 'short'))
    add('kind', draft.kind === 'income' ? 'Ingreso' : 'Gasto')
    add('frequency', frequencyShortLabel(draft.frequency))
    if (draft.category !== draft.title) add('category', draft.category)
    add('pocket', pocket)
  }
  return {
    summary: known.join(' · '),
    completed: known.length,
    total: known.length + missing.length,
  }
}

const MIN_INPUT_WITHOUT_ENTITIES = 8

/** True once the text carries a concrete movement signal instead of a stray keystroke. */
export function hasUsefulParse(parsed: ParseResult, input: string): boolean {
  const { entities } = parsed
  const hasEntity =
    entities.amounts.length > 0 ||
    entities.dates.length > 0 ||
    entities.frequencies.length > 0 ||
    entities.pockets.length > 0 ||
    entities.categories.length > 0 ||
    entities.kind !== undefined

  if (parsed.query !== undefined || hasEntity) return true
  return input.trim().length >= MIN_INPUT_WITHOUT_ENTITIES
}

/** Turn label for a chip that patches the previous query. */
export function queryPatchLabel(patch: Partial<QuerySpec>): string {
  if (patch.compare === 'previous_period') return 'Comparar con el período anterior'
  if (patch.compare === 'same_period_last_year') return 'Comparar con el año pasado'
  if (patch.kind === 'breakdown') return 'Por categoría'
  if (patch.kind === 'events') return 'Ver lista'
  if (patch.kind === 'trend') return 'Ver tendencia'
  if (patch.kind === 'movements') return 'Ver total'
  if (patch.period) return patch.period.label
  if ('compare' in patch && patch.compare === undefined) return 'Quitar comparación'
  if (patch.scope === 'all') return 'Incluye pendientes'
  if (patch.scope === 'paid') return 'Solo lo pagado'
  if (patch.scope === 'registered') return 'Solo lo registrado'
  if (patch.horizonDays !== undefined) return `Próximos ${patch.horizonDays} días`
  if (patch.category) return `Solo ${patch.category.toLowerCase()}`
  if (patch.movementKind === 'income') return 'Solo ingresos'
  if (patch.movementKind === 'expense') return 'Solo gastos'
  return 'Ajustar consulta'
}

export function missingSlotCopy(slot: ChatSlot): { title: string; body: string } {
  switch (slot) {
    case 'amount':
      return {
        title: 'Falta el monto',
        body: 'Añade cuánto fue para registrarlo.',
      }
    case 'title':
      return {
        title: 'Falta el nombre',
        body: 'Añade una palabra para reconocerlo.',
      }
    case 'startDate':
      return {
        title: 'Falta la fecha',
        body: 'Dile para qué día lo registro.',
      }
    case 'frequency':
      return {
        title: 'Falta la frecuencia',
        body: 'Dile si se repite o es una sola vez.',
      }
    case 'category':
      return {
        title: 'Falta la categoría',
        body: 'Añade en qué lo clasificas.',
      }
    case 'pocket':
      return {
        title: 'Falta el bolsillo',
        body: 'Dile de dónde sale o a dónde entra.',
      }
    case 'kind':
      return {
        title: 'Falta el tipo',
        body: 'Dile si es un gasto o un ingreso.',
      }
  }
}

export interface ClarifyChipOption {
  label: string
  /** Text appended to the composer input; omitted when the slot needs typing. */
  insertText?: string
  /** Composer placeholder shown when the slot needs a typed answer. */
  placeholder?: string
}

/** Placeholder suggested in the composer for slots that must be typed. */
export function clarifySlotPlaceholder(slot: ChatSlot): string {
  switch (slot) {
    case 'amount':
      return 'Ej.: 45 mil'
    case 'title':
      return 'Ej.: almuerzo'
    case 'category':
      return 'Ej.: comida'
    case 'pocket':
      return 'Ej.: desde la cuenta operativa'
    case 'kind':
      return 'Ej.: gasto'
    case 'startDate':
      return 'Ej.: hoy'
    case 'frequency':
      return 'Ej.: cada mes'
  }
}

/** Actionable chips for one missing slot, shown by ClarifyCard. */
export function clarifyChipOptions(slot: ChatSlot): ClarifyChipOption[] {
  switch (slot) {
    case 'startDate':
      return [
        { label: 'Hoy', insertText: 'hoy' },
        { label: 'Ayer', insertText: 'ayer' },
        { label: 'Mañana', insertText: 'mañana' },
      ]
    case 'frequency':
      return [
        { label: 'Una vez', insertText: 'una vez' },
        { label: 'Cada mes', insertText: 'cada mes' },
        { label: 'Quincenal', insertText: 'quincenal' },
      ]
    case 'kind':
      return [
        { label: 'Gasto', insertText: 'gasto' },
        { label: 'Ingreso', insertText: 'ingreso' },
      ]
    case 'amount':
    case 'title':
    case 'category':
    case 'pocket':
      return [
        {
          label:
            slot === 'amount'
              ? 'Escribir el monto'
              : slot === 'title'
                ? 'Escribir el nombre'
                : slot === 'category'
                  ? 'Escribir la categoría'
                  : 'Escribir el bolsillo',
          placeholder: clarifySlotPlaceholder(slot),
        },
      ]
  }
}

export function unavailableIntentCopy(intent: ChatIntent | undefined): {
  title: string
  body: string
} {
  if (intent === 'create_debt') {
    return {
      title: 'Faltan datos de la deuda',
      body: 'Indica a quién le debes y cuánto, o entra en Plan → Deudas y cobros → Debo.',
    }
  }
  if (intent === 'create_receivable') {
    return {
      title: '¿Quién te debe y cuánto?',
      body: 'Escríbelo aquí o entra en Plan → Deudas y cobros → Me deben.',
    }
  }
  if (intent?.startsWith('query_')) {
    return {
      title: 'No pude preparar esa consulta',
      body: 'Prueba con «cuánto gasté este mes», «cuánto debo» o «qué pagos vienen».',
    }
  }
  if (intent === 'transfer_pockets') {
    // Transfers confirm from the handoff card (or the send arrow); this copy
    // only covers a transfer still missing its amount or pockets.
    return {
      title: 'Falta un dato para transferir',
      body: 'Dime cuánto quieres mover y de qué bolsillo a cuál.',
    }
  }
  return {
    title: 'No entendí',
    body: 'Prueba con «gasté 45 mil en almuerzo» o «me llegó el salario».',
  }
}
