import type { FinancialState } from '../types'
import { parseAmounts } from './amounts'
import { parseDates } from './dates'
import { detectForeignCurrency } from './foreignCurrency'
import { findPockets } from './lexicon'
import { normalizeText } from './normalize'
import type { SettlementDraft } from './settlement'
import type { TextSpan } from './types'

const DATE_ISSUE = 'Indica una sola fecha válida, de hoy o anterior.'
const AMOUNT_ISSUE =
  'Indica un solo monto positivo en pesos colombianos, sin abreviaturas ambiguas.'
const POCKET_ISSUE = 'Indica un solo bolsillo para este pago.'

export function clearSettlementIssue(
  issue: string | undefined,
  field: 'date' | 'amount' | 'pocket',
) {
  const message = { date: DATE_ISSUE, amount: AMOUNT_ISSUE, pocket: POCKET_ISSUE }[field]
  return (
    issue
      ?.split('\n')
      .filter((item) => item !== message)
      .join('\n') || undefined
  )
}
const NOT_REPORT =
  /\b(no|nunca|tampoco|sin|ni|si|tal vez|quizas|creo|supongamos|ojala|podria|puedo|debo|deberia|quiero|voy a|va a|cuantos?|cuantas?|cual|falta|faltan|sabes|saber|revisa|ver|hubiera|habria|iba a|quisiera|puede|pueda|tengo que|cuando|como|quien|donde|por que|que pasa|consulta|muestra|dime|recuerda|simula|pendiente)\b/
const COLLECTION = /\bme (?:pago|abono|devolvio|reintegro|cancelo)\b/
const PERSONAL = /\ble (?:pague|abone|devolvi|cancele|hice un abono)\b/
const PAYMENT = /^(?:ya )?(?:pague|abone|cancele|complete|completar|hice un abono|abono|pago)\b/
const INSTRUMENT =
  /\b(?:cuota|capital|tarjeta|credito|prestamo|deuda|extracto|minimo|abono extra|que le debia)\b/
const RECIPIENT =
  /^(?:ya )?(?:pague|abone|abono|cancele) (?:a |al |todo\b|toda\b|la mitad\b|lo que le debia\b|desde\b)/
const NO_CASH =
  /\b(?:sin (?:afectar|tocar|cambiar) (?:mi |el )?saldo|ya (?:lo )?(?:desconte|inclui) (?:de |en )?(?:mi |el )?saldo)\b/

function omit(text: string, spans: TextSpan[]) {
  let result = text
  for (const { start, end } of spans) {
    result = result.slice(0, start) + ' '.repeat(end - start) + result.slice(end)
  }
  return result
}

function clean(text: string) {
  return text.replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()
}

function modeFor(text: string): SettlementDraft['mode'] {
  if (/\blo que le debia\b/.test(text)) return 'full'
  if (/\b(?:capital|abono extra)\b/.test(text)) return 'extra'
  if (/\bminimo\b/.test(text)) return 'minimum'
  if (/\bmitad\b/.test(text)) return 'half'
  if (/\bextracto\b/.test(text)) return 'statement'
  if (
    /\b(todo|toda|total|saldo completo)\b/.test(text) &&
    !/\b(?:toda la cuota|cuota completa)\b/.test(text)
  )
    return 'full'
  if (/\bcuota\b/.test(text)) return 'installment'
  return undefined
}

// Only strip grammar once an explicit repayment or a complete follow-up is recognized.
function subject(text: string) {
  return clean(
    text
      .replace(COLLECTION, ' ')
      .replace(PERSONAL, ' ')
      .replace(PAYMENT, ' ')
      .replace(/\b(?:lo )?que le debia\b/g, ' ')
      .replace(/\bextra\b/g, ' ')
      .replace(
        /\b(?:ya|a|al|el|la|las|los|mi|una?|de|del|por|para|y|en|desde|con|que|me|debia|debe|lo|pesos?|cop|todo|toda|total|saldo|complet[ao]|mitad|cuota|abono|pago|capital|tarjeta|credito|prestamo|deuda|extracto|minimo|bolsillo|llego|restante|resto|faltaba|faltante)\b/g,
        ' ',
      ),
  )
}

// Preserve connectors inside a stored name («Contacto de ejemplo», «María
// de la Cruz») without treating an unrelated word as part of that name.
function settlementParty(text: string, state: FinancialState, collect: boolean) {
  const key = subject(text)
  const names = collect
    ? state.receivables.flatMap((r) => [r.debtor, r.title])
    : state.debts.flatMap((d) => [d.creditor, d.name])
  let best = key
  for (const name of names) {
    if (!name) continue
    const literal = normalizeText(name).text
    if (
      literal.length > best.length &&
      ` ${text} `.includes(` ${literal} `) &&
      subject(literal) === key
    )
      best = literal
  }
  return best || undefined
}

export function parseSettlement(
  text: string,
  state: FinancialState,
  todayISO: string,
  previous?: SettlementDraft,
): SettlementDraft | undefined {
  if (/[¿?]/.test(text)) return undefined
  // Normalization otherwise joins all the digits of a numeric date into a COP amount.
  const raw = text
    .replace(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/g, '$3/$2/$1')
    .replace(
      /\b(\d{1,2})[-/](\d{1,2})(?:[-/](\d{2,4}))?\b/g,
      (match) => ` ${match.replace(/-/g, '/')} `,
    )
  const folded = raw
    .split('/')
    .map((part) => normalizeText(part).text)
    .join('/')
    .replace(/\b(?:paggo|pagoo|pgao|pgo|paogo)\b/g, 'pago')
    .replace(/\b(?:page|paguee|pagueh|pgue)\b/g, 'pague')
    .replace(/\b(?:abno|abnoo|abonoo|avono)\b/g, 'abono')
    .replace(/\b(?:devolio|debolvio|devolbio)\b/g, 'devolvio')
    .replace(/\b(?:cuoat|cutoa|cuata|cuot|cuta)\b/g, 'cuota')
    .replace(/\b(?:tarjta|targeta|tarjtea)\b/g, 'tarjeta')
    .replace(/\b(?:millonn|milon)\b/g, 'millon')
  const noCash = NO_CASH.test(folded)
  const normalized = folded.replace(NO_CASH, ' ').trim()
  if (
    NOT_REPORT.test(normalized) ||
    /\b(?:a credito|cuota de manejo|con credito)\b/.test(normalized) ||
    /\b(?:con|en|usando) (?:la |mi |una )?tarjeta\b/.test(normalized)
  )
    return undefined
  if (
    !previous &&
    !COLLECTION.test(normalized) &&
    !PERSONAL.test(normalized) &&
    !INSTRUMENT.test(normalized) &&
    !/\b(?:pague|abone|abono|cancele)\b/.test(normalized)
  )
    return undefined
  const dates = parseDates(normalized, todayISO)
  const withoutDates = omit(normalized, dates)
  const badDate =
    dates.length > 1 ||
    dates.some(
      (d) =>
        d.dateISO > todayISO ||
        (d.precision === 'exact' &&
          Number(d.raw.match(/\d+/)?.[0]) !== Number(d.dateISO.slice(-2))),
    ) ||
    /\d\/\d|\bel \d{1,2}\b|\bhace\b/.test(withoutDates)
  const undated = withoutDates.replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
  const amounts = parseAmounts(undated)
  const amount = amounts[0]
  const words = omit(undated, amounts)
  const badAmount =
    amounts.length > 1 ||
    (amount && (amount.ambiguous || !Number.isSafeInteger(amount.value) || amount.value <= 0)) ||
    /[-−–]\s*\$?\s*\d/.test(raw) ||
    /\b(?:menos|mil|millon|millones|cero)\b|%|\d/.test(words) ||
    detectForeignCurrency(text) ||
    /\d[.,]\d{1,2}\b(?!\s*(?:mil|millon|millones|k|m)\b)/.test(undated)
  const recipient = RECIPIENT.test(clean(words))
  const report =
    COLLECTION.test(words) || PERSONAL.test(words) || INSTRUMENT.test(words) || recipient
  // A bank can name both the credit card and a cash account. Require a source
  // preposition for such names when the payment names a debt instrument.
  const pockets = findPockets(words, state.pockets).filter(
    (p) =>
      !report ||
      /\b(?:en|por|desde|con|al bolsillo|del bolsillo)\s*$/.test(words.slice(0, p.start)) ||
      (COLLECTION.test(words) && /\ba\s*$/.test(words.slice(0, p.start))) ||
      p.raw === 'efectivo',
  )
  const unassigned = clean(omit(words, pockets))
  const unknownPocket = /\b(?:por|en|desde|con|a) (?:nequi|daviplata|ahorros|efectivo)$/
  const missingPocket =
    !pockets.length && unknownPocket.test(unassigned) && !/\b(?:pague|abone) a /.test(unassigned)
  const remaining = (
    missingPocket ? unassigned.replace(unknownPocket, '').trim() : unassigned
  ).replace(/^(?:perdon|corrijo|correccion|en realidad) ?/, '')
  const mode =
    COLLECTION.test(remaining) && /\bcuota\b/.test(remaining) ? undefined : modeFor(remaining)
  // With an open draft a short account name is an answer to “¿Cuál?”.
  if (previous && remaining && !amount && !dates.length && !pockets.length && !mode) {
    const name = remaining.replace(/^(?:era |es |a )/, '')
    const known =
      previous.direction === 'collect'
        ? state.receivables.some((r) =>
            [r.debtor, r.title].some((s) => normalizeText(s).text === name),
          )
        : state.debts.some((d) =>
            [d.creditor, d.name].some((s) => s && normalizeText(s).text === name),
          )
    if (known)
      return {
        ...previous,
        party: name,
        targetId: undefined,
        allocations: undefined,
        extraIncome: undefined,
        expectedDueDateISO: undefined,
      }
  }
  const collect = COLLECTION.test(remaining)
  const personal = PERSONAL.test(remaining)
  const instrument =
    INSTRUMENT.test(remaining) &&
    (PAYMENT.test(remaining) ||
      (/^(?:la )?(?:cuota|tarjeta|minimo|extracto)\b/.test(remaining) && !!(mode || amount)))
  const fresh = collect || personal || instrument || (recipient && PAYMENT.test(remaining))
  let draft: SettlementDraft
  if (fresh) {
    if (
      (/\bpor (?:el|la)\b/.test(remaining) && !INSTRUMENT.test(remaining)) ||
      /\b(?:compre|gaste|almuerzo|mercado|arriendo|sueldo|nomina|servicios|salario)\b/.test(
        remaining,
      ) ||
      (collect && personal)
    )
      return undefined
    draft = {
      direction: collect ? 'collect' : 'pay',
      ...(!collect && /\b(?:tarjeta|extracto|minimo)\b/.test(remaining) ? { cardOnly: true } : {}),
      party: settlementParty(remaining, state, collect),
      dateISO: todayISO,
      affectsCash: true,
    }
  } else {
    // A follow-up must consist entirely of slot values and correction grammar.
    if (
      !previous ||
      (!amount &&
        !dates.length &&
        !pockets.length &&
        !mode &&
        !badDate &&
        !noCash &&
        !missingPocket)
    )
      return undefined
    const rest = remaining
      .replace(
        /\b(?:fue|fueron|era|eran|me llego|me entro|salio|mas bien|en|a|desde|con|por|de|del|el|la|al|bolsillo|y|pesos?|cop|todo|total|mitad|minimo|extracto|capital)\b/g,
        '',
      )
      .trim()
    if (rest) return undefined
    draft = { ...previous }
  }

  const issues = new Set(draft.issue?.split('\n'))
  if (noCash) draft.affectsCash = false
  if (amount || mode || badAmount) {
    draft.amount = badAmount ? undefined : amount?.value
    draft.mode = mode ?? (draft.mode === 'extra' ? 'extra' : undefined)
    draft.allocations = undefined
    draft.extraIncome = undefined
    draft.independent = undefined
    issues.delete(AMOUNT_ISSUE)
  }
  if (dates[0] && !badDate) {
    draft.dateISO = dates[0].dateISO
    issues.delete(DATE_ISSUE)
  }
  if (pockets[0]) {
    draft.pocketId = pockets[0].pocketId
    issues.delete(POCKET_ISSUE)
  }
  if (badDate) issues.add(DATE_ISSUE)
  if (badAmount) issues.add(AMOUNT_ISSUE)
  if (missingPocket || pockets.length > 1) issues.add(POCKET_ISSUE)
  draft.issue = [...issues].join('\n') || undefined
  return draft
}
