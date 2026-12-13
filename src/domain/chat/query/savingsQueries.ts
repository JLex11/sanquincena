import { parseQueryPeriod } from './period'
import type { QuerySpec } from './types'

const VEHICLE =
  /\b(?:moto|motocicleta|vehiculo|soat|(?:tecno|tecnico)\s*mecanica|impuesto vehicular|kit de arrastre)\b/
const GOAL = /\bmetas?\b/
const SAVED =
  /\b(?:ahorre|ahorrad[oa]s?|reservad[oa]s?|apartad[oa]s?|guardad[oa]s?|llevo|tengo (?:en|para)|saldo)\b/
const REMAINING = /\b(?:faltan?|faltantes?|restantes?|me queda por|pendiente por ahorrar)\b/
const CONTRIBUTION =
  /\b(?:aport(?:ar|o|es?)|apart(?:ar|o)|separ(?:ar|o)|guard(?:ar|o)|ahorr(?:ar|o)|reserv(?:ar|o)|destin(?:ar|o)|por cobro|por quincena|cada (?:pago|cobro|quincena))\b/
const OTHER_TOPIC = /\b(?:credito|deuda|prestamo|financiacion|comprar|compre|venta|vendi)\b/

// Short requests without punctuation, e.g. «mis metas» or «vencimientos de mi moto».
// A registration verb or a bare amount must keep its normal intent.
export function isSavingsRequest(text: string): boolean {
  return (
    (GOAL.test(text) || (VEHICLE.test(text) && !OTHER_TOPIC.test(text))) &&
    /^(?:mi moto|moto|motocicleta|soat|(?:tecno|tecnico)\s*mecanica|impuesto vehicular|(?:mis? )?metas?(?: .+)?|(?:como|cuando|que|cual|cuant[oa]s?|por que|dime|muestrame|ver|resumen|progreso|estado|ahorro|vencimientos?|presupuesto|gastos|costos|proximos? (?:pagos?|aportes?)|aportes?|cuota|saldo) .+)$/.test(
      text,
    )
  )
}

export function vehicleExpenseName(text: string): string | undefined {
  if (/\bsoat\b/.test(text)) return 'soat'
  if (/\b(?:tecno|tecnico)(?:\s*mecanica)?\b/.test(text)) return 'tecnomecanica'
  if (/\bimpuestos?\b/.test(text)) return 'impuesto'
  if (/\bseguro\b/.test(text)) return 'seguro'
  if (/\b(?:gasolina|combustible)\b/.test(text)) return 'gasolina'
  if (/\b(?:parqueadero|estacionamiento)\b/.test(text)) return 'parqueadero'
  if (/\baceite\b/.test(text)) return 'cambio de aceite'
  if (/\bllantas?\b/.test(text)) return 'llantas'
  if (/\bkit de arrastre\b/.test(text)) return 'kit de arrastre'
  if (/\bfrenos?\b/.test(text)) return 'frenos'
  if (/\bmantenimientos?\b/.test(text)) return 'mantenimiento'
  return undefined
}

function goalQuery(text: string): QuerySpec {
  const goalView = /\b(?:antes|mas rapido|acelerar|adelantar)\b/.test(text)
    ? 'pace'
    : REMAINING.test(text)
      ? 'remaining'
      : SAVED.test(text)
        ? 'saved'
        : CONTRIBUTION.test(text.replace(/\bmeta[s]? de ahorro\b/, ''))
          ? 'contribution'
          : 'overview'
  // Ignore timing and frequency qualifiers, but retain multi-word goal names.
  const name = text
    .split(/\bmeta\b/)[1]
    ?.trim()
    .replace(/^(?:(?:de|del|para|llamada) )?(?:ahorro(?: de| para)?(?: |$))?/, '')
    .split(
      /\b(?:antes|mas rapido|a tiempo|este mes|hoy|por (?:pago|cobro|quincena)|cada (?:pago|cobro|quincena)|en (?:el|la) proxim[oa]|para (?:llegar|alcanzar|cumplir)|voy|esta atrasada|va al dia|al dia)\b/,
    )[0]
    ?.trim()
  return {
    kind: 'goals',
    goalView,
    ...(name ? { category: name.charAt(0).toUpperCase() + name.slice(1) } : {}),
  }
}

function vehicleDetails(
  text: string,
  todayISO: string,
  expense?: string,
): Pick<QuerySpec, 'vehicleView' | 'period'> {
  if (REMAINING.test(text)) return { vehicleView: 'remaining' }
  if (CONTRIBUTION.test(text)) return { vehicleView: 'contribution' }
  if (/\b(?:presupuesto|presupuestad[oa]|habituales?|estimados?)\b/.test(text))
    return { vehicleView: 'budget' }
  if (/\b(?:promedio|cuesta al mes|al mes|mensualmente|costo mensual)\b/.test(text))
    return { vehicleView: 'average' }
  if (
    /\b(?:gaste|gastado|pague|pagado|gastos?)\b/.test(text) &&
    !/\b(?:proximos?|pendientes?|programados?|vencidos?)\b/.test(text)
  ) {
    if (/\b(?:ultimos (?:12|doce) meses|ultimo ano)\b/.test(text))
      return { vehicleView: 'spent_year' }
    const period = parseQueryPeriod(text, todayISO, 'current', true)
    if (period && period.id !== 'this_month') return { vehicleView: 'spent_period', period }
    if (!period && /\b(?:ultimos?|pasad[oa]|hace|\d+)\b/.test(text))
      return { vehicleView: 'spent_period' }
    return { vehicleView: 'spent_month' }
  }
  if (SAVED.test(text)) return { vehicleView: 'saved' }
  if (expense === 'gasolina' || expense === 'parqueadero') return { vehicleView: 'budget' }
  return {
    vehicleView:
      expense ||
      /\b(?:vencen?|vencimientos?|vencid[oa]s?|caduca|pagar|pagos?|documentos?|renovar|pendientes?|programados?|cuando)\b/.test(
        text,
      )
        ? 'dues'
        : 'contribution',
  }
}

export function parseSavingsQuery(text: string, todayISO: string): QuerySpec | undefined {
  if (GOAL.test(text)) return goalQuery(text)
  if (!VEHICLE.test(text) || OTHER_TOPIC.test(text)) return undefined
  const expense = vehicleExpenseName(text)
  return {
    kind: 'vehicle',
    ...vehicleDetails(text, todayISO, expense),
    ...(expense ? { vehicleExpense: expense } : {}),
  }
}
