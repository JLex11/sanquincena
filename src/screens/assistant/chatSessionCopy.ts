import type { ChatIntent, ChatSlot, ParseResult } from '../../domain/chat/types'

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

  if (hasEntity) return true
  return input.trim().length >= MIN_INPUT_WITHOUT_ENTITIES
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

export function unavailableIntentCopy(intent: ChatIntent | undefined): {
  title: string
  body: string
} {
  if (intent === 'create_debt') {
    return {
      title: 'Todavía no puedo crear deudas',
      body: 'Usa la pestaña Deudas para registrarla.',
    }
  }
  if (intent === 'create_receivable') {
    return {
      title: 'Todavía no puedo crear cuentas por cobrar',
      body: 'Usa Deudas → Por cobrar para registrarla.',
    }
  }
  if (intent?.startsWith('query_')) {
    return {
      title: 'Todavía no puedo consultar',
      body: 'Las consultas y gráficas llegan en la próxima versión. Por ahora puedo registrar gastos e ingresos.',
    }
  }
  if (intent === 'transfer_pockets') {
    return {
      title: 'Todavía no puedo transferir',
      body: 'Puedes mover dinero entre bolsillos desde la pestaña Movimientos.',
    }
  }
  return {
    title: 'No entendí',
    body: 'Prueba con «gasté 45 mil en almuerzo» o «me llegó el salario».',
  }
}
