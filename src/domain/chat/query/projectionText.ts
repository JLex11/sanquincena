import { parseAmounts } from '../amounts'

const SURVIVAL =
  /^(?:me (?:aguanta|dura|rinde|alcanza) (?:la plata )?|tengo (?:pa|para) (?:sobrevivir|aguantar) )/
const STATUS =
  /^(?:como (?:estoy|estare|voy|pinta esto)|cuanto tendre|cuant[oa] (?:plata )?me queda|me quedo corto|llego bien) /

// After normalization both "llego" and "llegó" can introduce a projection.
// Keep the subject anchored so "me llegó ... el finde" remains an income.
export function isFutureProjection(text: string): boolean {
  const subject = text.replace(/^(?:como |con esto |con lo que tengo |y |sera que |decime si )/, '')
  const arrival =
    /^(?:si )?(?:llego|llegare|aguanto|sobrevivo|alcanzo|voy a llegar|me da|me alcanza|me rinde la plata) /
  const deadline =
    /^(?:a|al|hasta|para|pa|pal) (?:el |este )?(?:finde|fin de? (?:semana|mes)|cierre del mes|ultimo dia del mes|domingo)\b/
  if (arrival.test(subject) && deadline.test(subject.replace(arrival, ''))) return true
  if (/^me alcanzan? .+ hasta (?:el )?(?:finde|fin de semana)\b/.test(text)) return true
  return (STATUS.test(text) || SURVIVAL.test(text)) && detectHorizonDays(text) !== undefined
}

// Relative months in the v3 contract are 30-day horizons. Calendar deadlines
// like "fin de mes" still use the actual last day in parseQueryPeriod.
const DAYS = { dia: 1, semana: 7, quincena: 15, mes: 30 }

export function detectHorizonDays(text: string): number | undefined {
  const relative = text.replace(SURVIVAL, 'para ')
  const match =
    /\b(?:proximos?|siguientes?|en|dentro de|de aqui a|para|proyeccion a) (\d{1,3}|[a-z]+) (?:(dia|semana|quincena)s?|(mes)(?:es)?)\b/.exec(
      relative,
    )
  if (!match) return undefined
  const count = match[1]!
  const value = count === 'un' || count === 'una' ? 1 : parseAmounts(count)[0]?.value
  if (!value) return undefined
  const unit = (match[2] ?? match[3]) as keyof typeof DAYS
  const days = value * DAYS[unit]
  return Number.isInteger(days) && days > 0 && days <= 366 ? days : undefined
}
