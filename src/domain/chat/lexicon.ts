import { normalizePocketName } from '../pockets'
import type { MovementFrequency, MovementKind, Pocket, PocketId } from '../types'
import {
  hasWordAt,
  type NormalizedToken,
  normalizePhrase,
  normalizeText,
  tokenizeNormalized,
} from './normalize'
import type { CategoryEntity, FrequencyEntity, KindEntity, PocketEntity, TextSpan } from './types'

export interface PhraseMatch<T> {
  start: number
  end: number
  raw: string
  value: T
}

interface PhraseSpan {
  start: number
  end: number
  raw: string
}

// Input text is expected to be normalized already (lowercase, accent-free,
// single-spaced). Phrases are normalized again at load time so accents or
// casing authored in this file can never break a match.

const KIND_MARKER_SOURCE: ReadonlyArray<readonly [string, MovementKind]> = [
  ['me llego el recibo', 'expense'],
  ['me llego la factura', 'expense'],
  ['me llego la cuenta', 'expense'],
  ['me llego un cobro', 'expense'],
  ['me salio un trabajo', 'income'],
  ['me salio un camello', 'income'],
  ['me salio un negocio', 'income'],
  ['pago de quincena', 'income'],
  ['pago de salario', 'income'],
  ['pago de nomina', 'income'],
  ['pago de sueldo', 'income'],
  ['pago de prima', 'income'],
  ['me hicieron un nequi', 'income'],
  ['me transfirieron', 'income'],
  ['me reembolsaron', 'income'],
  ['me consignaron', 'income'],
  ['me descontaron', 'expense'],
  ['me devolvieron', 'income'],
  ['me debitaron', 'expense'],
  ['me cobraron', 'expense'],
  ['me clavaron', 'expense'],
  ['me pagaron', 'income'],
  ['me pago', 'income'],
  ['me abono', 'income'],
  ['me devolvio', 'income'],
  ['me giraron', 'income'],
  ['me pasaron', 'income'],
  ['me mecatie', 'expense'],
  ['me baje de', 'expense'],
  ['se me fue', 'expense'],
  ['me costo', 'expense'],
  ['me llego', 'income'],
  ['me eche', 'expense'],
  ['me cayo', 'income'],
  ['le envie', 'expense'],
  ['le gire', 'expense'],
  ['recargue', 'expense'],
  ['consigne', 'income'],
  ['consignaciones', 'income'],
  ['consignacion', 'income'],
  ['depositos', 'income'],
  ['deposito', 'income'],
  ['giros', 'income'],
  ['giro', 'income'],
  ['mecatie', 'expense'],
  ['tanquee', 'expense'],
  ['compre', 'expense'],
  ['recibi', 'income'],
  ['merque', 'expense'],
  ['mercar', 'expense'],
  ['corone', 'income'],
  ['solte', 'expense'],
  ['mande', 'expense'],
  ['puse', 'expense'],
  ['ingresos', 'income'],
  ['ingreso', 'income'],
  ['me paga', 'income'],
  ['ventas', 'income'],
  ['venta', 'income'],
  ['vende', 'income'],
  ['vendo', 'income'],
  ['cobrar', 'income'],
  ['cobro', 'income'],
  ['cobra', 'income'],
  ['pagan', 'income'],
  ['gaste', 'expense'],
  ['gastos', 'expense'],
  ['gasto', 'expense'],
  ['compro', 'expense'],
  ['compra', 'expense'],
  ['paga', 'expense'],
  ['pierdo', 'expense'],
  ['pague', 'expense'],
  ['pagar', 'expense'],
  ['pago', 'expense'],
  ['abone', 'expense'],
  ['abono', 'expense'],
  ['saque', 'expense'],
  ['costo', 'expense'],
  ['salieron', 'expense'],
  ['salio', 'expense'],
  ['perdi', 'expense'],
  ['cobre', 'income'],
  ['entro', 'income'],
  ['vendi', 'income'],
  ['gane', 'income'],
]

/** Ordered longest phrase first; findKind uses that order for ties. */
export const KIND_MARKERS: ReadonlyArray<{ phrase: string; kind: MovementKind }> =
  KIND_MARKER_SOURCE.map(([phrase, kind]) => ({ phrase: normalizePhrase(phrase), kind })).sort(
    (left, right) => right.phrase.length - left.phrase.length,
  )

const CATEGORY_ALIAS_SOURCE: ReadonlyArray<readonly [string, string]> = [
  ['comida', 'Comida'],
  ['almuerzo', 'Comida'],
  ['almuerzos', 'Comida'],
  ['cena', 'Comida'],
  ['desayuno', 'Comida'],
  ['mercado', 'Comida'],
  ['mercar', 'Comida'],
  ['supermercado', 'Comida'],
  ['rappi', 'Comida'],
  ['domicilio', 'Comida'],
  ['delivery', 'Comida'],
  ['restaurante', 'Comida'],
  ['cafe', 'Comida'],
  ['cafes', 'Comida'],
  ['pan', 'Comida'],
  ['arepa', 'Comida'],
  ['onces', 'Comida'],
  ['corrientazo', 'Comida'],
  ['tinto', 'Comida'],
  ['empanada', 'Comida'],
  ['empanadas', 'Comida'],
  ['galleta', 'Comida'],
  ['galletas', 'Comida'],
  ['arroz', 'Comida'],
  ['mecato', 'Comida'],
  ['panaderia', 'Comida'],
  ['fruver', 'Comida'],
  ['d1', 'Comida'],
  ['ara', 'Comida'],
  ['exito', 'Comida'],
  ['jumbo', 'Comida'],
  ['carulla', 'Comida'],
  ['olimpica', 'Comida'],
  ['frisby', 'Comida'],
  ['crepes', 'Comida'],
  ['corral', 'Comida'],
  ['tostao', 'Comida'],
  ['dulces', 'Comida'],
  ['hamburguesa', 'Comida'],
  ['pizza', 'Comida'],
  ['pollo', 'Comida'],
  ['transporte', 'Transporte'],
  ['uber', 'Transporte'],
  ['taxi', 'Transporte'],
  ['bus', 'Transporte'],
  ['transmilenio', 'Transporte'],
  ['metro', 'Transporte'],
  ['gasolina', 'Transporte'],
  ['parqueadero', 'Transporte'],
  ['peaje', 'Transporte'],
  ['didi', 'Transporte'],
  ['moto', 'Transporte'],
  ['pasaje', 'Transporte'],
  ['pasajes', 'Transporte'],
  ['sitp', 'Transporte'],
  ['mio', 'Transporte'],
  ['tullave', 'Transporte'],
  ['civica', 'Transporte'],
  ['indriver', 'Transporte'],
  ['indrive', 'Transporte'],
  ['cabify', 'Transporte'],
  ['picap', 'Transporte'],
  ['soat', 'Transporte'],
  ['tecnomecanica', 'Transporte'],
  ['mecanico', 'Transporte'],
  ['taller', 'Transporte'],
  ['tanqueada', 'Transporte'],
  ['bencina', 'Transporte'],
  ['nafta', 'Transporte'],
  ['llantas', 'Transporte'],
  ['vivienda', 'Vivienda'],
  ['arriendo', 'Vivienda'],
  ['alquiler', 'Vivienda'],
  ['administracion', 'Vivienda'],
  ['admin', 'Vivienda'],
  ['renta', 'Vivienda'],
  ['depa', 'Vivienda'],
  ['casa', 'Vivienda'],
  ['apartamento', 'Vivienda'],
  ['servicios', 'Servicios'],
  ['luz', 'Servicios'],
  ['agua', 'Servicios'],
  ['gas', 'Servicios'],
  ['internet', 'Servicios'],
  ['celular', 'Servicios'],
  ['telefono', 'Servicios'],
  ['energia', 'Servicios'],
  ['plan', 'Servicios'],
  ['recibo', 'Servicios'],
  ['claro', 'Servicios'],
  ['movistar', 'Servicios'],
  ['tigo', 'Servicios'],
  ['wom', 'Servicios'],
  ['etb', 'Servicios'],
  ['epm', 'Servicios'],
  ['enel', 'Servicios'],
  ['codensa', 'Servicios'],
  ['vanti', 'Servicios'],
  ['acueducto', 'Servicios'],
  ['salud', 'Salud'],
  ['medico', 'Salud'],
  ['medicina', 'Salud'],
  ['farmacia', 'Salud'],
  ['cita', 'Salud'],
  ['odontologo', 'Salud'],
  ['drogueria', 'Salud'],
  ['gym', 'Salud'],
  ['gimnasio', 'Salud'],
  ['eps', 'Salud'],
  ['copago', 'Salud'],
  ['pastillas', 'Salud'],
  ['ocio', 'Ocio'],
  ['cine', 'Ocio'],
  ['netflix', 'Ocio'],
  ['spotify', 'Ocio'],
  ['salida', 'Ocio'],
  ['rumba', 'Ocio'],
  ['juego', 'Ocio'],
  ['suscripcion', 'Ocio'],
  ['pola', 'Ocio'],
  ['polas', 'Ocio'],
  ['chela', 'Ocio'],
  ['chelas', 'Ocio'],
  ['birra', 'Ocio'],
  ['birras', 'Ocio'],
  ['cerveza', 'Ocio'],
  ['cervezas', 'Ocio'],
  ['farra', 'Ocio'],
  ['parche', 'Ocio'],
  ['trago', 'Ocio'],
  ['guaro', 'Ocio'],
  ['concierto', 'Ocio'],
  ['educacion', 'Educacion'],
  ['universidad', 'Educacion'],
  ['curso', 'Educacion'],
  ['matricula', 'Educacion'],
  ['libros', 'Educacion'],
  ['colegio', 'Educacion'],
  ['ropa', 'Ropa'],
  ['zapatos', 'Ropa'],
  ['camisa', 'Ropa'],
  ['tenis', 'Ropa'],
  ['vestido', 'Ropa'],
  ['mascotas', 'Mascotas'],
  ['mascota', 'Mascotas'],
  ['perro', 'Mascotas'],
  ['gato', 'Mascotas'],
  ['veterinario', 'Mascotas'],
  ['concentrado', 'Mascotas'],
  ['cuido', 'Mascotas'],
  ['familia', 'Familia'],
  ['mama', 'Familia'],
  ['papa', 'Familia'],
  ['hijos', 'Familia'],
  ['hijo', 'Familia'],
  ['hija', 'Familia'],
  ['hermano', 'Familia'],
  ['hermana', 'Familia'],
  ['esposo', 'Familia'],
  ['esposa', 'Familia'],
  ['novio', 'Familia'],
  ['novia', 'Familia'],
  ['abuela', 'Familia'],
  ['abuelo', 'Familia'],
  ['deudas', 'Deudas'],
  ['deuda', 'Deudas'],
  ['abonos', 'Deudas'],
  ['abono', 'Deudas'],
  ['tarjeta', 'Deudas'],
  ['credito', 'Deudas'],
  ['cuota', 'Deudas'],
  ['prestamo', 'Deudas'],
  ['ingresos', 'Ingresos'],
  ['salario', 'Ingresos'],
  ['salarios', 'Ingresos'],
  ['sueldo', 'Ingresos'],
  ['sueldos', 'Ingresos'],
  ['prima', 'Ingresos'],
  ['bono', 'Ingresos'],
  ['bonificacion', 'Ingresos'],
  ['freelance', 'Ingresos'],
  ['nomina', 'Ingresos'],
  ['quincena', 'Ingresos'],
  ['variables', 'Variables'],
  ['variable', 'Variables'],
  ['imprevisto', 'Variables'],
  ['varios', 'Variables'],
  ['ahorro', 'Ahorro'],
  ['ahorros', 'Ahorro'],
  ['alcancia', 'Ahorro'],
]

export const CATEGORY_ALIASES: ReadonlyArray<{ alias: string; category: string }> =
  CATEGORY_ALIAS_SOURCE.map(([alias, category]) => ({
    alias: normalizePhrase(alias),
    category,
  }))

/**
 * Brand/merchant aliases kept inside `CATEGORY_ALIASES` for expense creation
 * (`gasté 30k en Rappi` -> Comida), while read queries use `QuerySpec.search`
 * so `cuánto gasté en Rappi antier` does not sum the whole parent category.
 */
export const MERCHANT_CATEGORY_ALIASES: ReadonlySet<string> = new Set([
  'rappi',
  'd1',
  'ara',
  'exito',
  'jumbo',
  'carulla',
  'olimpica',
  'frisby',
  'crepes',
  'corral',
  'tostao',
  'uber',
  'didi',
  'indriver',
  'indrive',
  'cabify',
  'picap',
  'claro',
  'movistar',
  'tigo',
  'wom',
  'etb',
  'epm',
  'enel',
  'codensa',
  'vanti',
  'netflix',
  'spotify',
])

const FREQUENCY_MARKER_SOURCE: ReadonlyArray<readonly [string, MovementFrequency]> = [
  ['por unica vez', 'once'],
  ['solo esta vez', 'once'],
  ['unica vez', 'once'],
  ['una vez', 'once'],
  ['unico', 'once'],
  ['cada semana', 'weekly'],
  ['semanalmente', 'weekly'],
  ['cada 7 dias', 'weekly'],
  ['semanal', 'weekly'],
  ['cada dos semanas', 'biweekly'],
  ['cada 14 dias', 'biweekly'],
  ['cada quincena', 'semimonthly'],
  ['cada 15 dias', 'semimonthly'],
  ['todos los 15 y 30', 'semimonthly'],
  ['el 15 y 30', 'semimonthly'],
  ['los 15 y 30', 'semimonthly'],
  ['cada 15 y 30', 'semimonthly'],
  ['quincenalmente', 'semimonthly'],
  ['quincenal', 'semimonthly'],
  ['todos los meses', 'monthly'],
  ['cada 30 dias', 'monthly'],
  ['mensualmente', 'monthly'],
  ['todo mes', 'monthly'],
  ['cada mes', 'monthly'],
  ['mensual', 'monthly'],
  ['semestralmente', 'semiannual'],
  ['cada seis meses', 'semiannual'],
  ['cada 6 meses', 'semiannual'],
  ['semestral', 'semiannual'],
  ['colchon mensual', 'monthly_buffer'],
  ['presupuesto variable', 'monthly_buffer'],
  ['gastos variables', 'monthly_buffer'],
  ['gasto variable', 'monthly_buffer'],
  ['colchon', 'monthly_buffer'],
]

export const FREQUENCY_MARKERS: ReadonlyArray<{ phrase: string; frequency: MovementFrequency }> =
  FREQUENCY_MARKER_SOURCE.map(([phrase, frequency]) => ({
    phrase: normalizePhrase(phrase),
    frequency,
  }))

const POCKET_MARKER_SOURCE: ReadonlyArray<readonly [string, PocketId]> = [
  ['cuenta operativa', 'operating'],
  ['cuenta principal', 'operating'],
  ['dia a dia', 'operating'],
  ['operativa', 'operating'],
  ['operativo', 'operating'],
  ['efectivo', 'operating'],
  ['cuenta remunerada', 'remunerated'],
  ['cuenta que renta', 'remunerated'],
  ['remunerada', 'remunerated'],
  ['remunerado', 'remunerated'],
  ['ahorros', 'remunerated'],
  ['ahorro', 'remunerated'],
  ['alcancia', 'remunerated'],
]

export const POCKET_MARKERS: ReadonlyArray<{ phrase: string; pocketId: PocketId }> =
  POCKET_MARKER_SOURCE.map(([phrase, pocketId]) => ({
    phrase: normalizePhrase(phrase),
    pocketId,
  }))

const STOPWORD_SOURCE: ReadonlyArray<string> = [
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'en',
  'por',
  'para',
  'con',
  'y',
  'e',
  'o',
  'a',
  'al',
  'que',
  'mi',
  'mis',
  'me',
  'se',
  'lo',
  'le',
  'les',
  'su',
  'sus',
  'hoy',
  'ayer',
  'manana',
  'anteayer',
  'antier',
  'este',
  'esta',
  'estos',
  'estas',
  'proximo',
  'proxima',
  'cada',
  'todos',
  'todas',
  'todo',
  'mas',
  'menos',
  'sobre',
  'desde',
  'hasta',
  'fue',
  'son',
  'es',
  'como',
  'cuanto',
  'cuantos',
  'cuanta',
  'cuantas',
  'cuando',
  'donde',
  'si',
  'no',
  'ya',
  'muy',
  'super',
  're',
  'mil',
  'millones',
  'millon',
  'pesos',
  'peso',
  'luca',
  'lucas',
  'luquita',
  'luquitas',
  'plata',
  'movimiento',
  'movimientos',
  'gasto',
  'gastos',
  'ingreso',
  'ingresos',
]

export const STOPWORDS: ReadonlySet<string> = new Set(STOPWORD_SOURCE.map(normalizePhrase))

const QUERY_MARKER_SOURCE: ReadonlyArray<string> = [
  'cuanto',
  'cuantos',
  'cuanta',
  'cuantas',
  'saldo',
  'como voy',
  'que pagos',
  'proximos',
  'proximo',
  'debo',
  'cuanto tengo',
  'cuanto hay',
  'cuanto debo',
  'quien me debe',
  'quien tiene',
  'por cobrar',
  'me deben',
  'me debes',
  'como gaste',
  'como se gasto',
  'en que gaste',
  'proyectado',
  'proyeccion',
  'grafica',
  'resumen',
  'este mes',
  'mes pasado',
  'ultimos',
  'ultimas',
  'total',
  'cuando',
  'plata libre',
  'cuanto puedo gastar',
  'puedo gastar',
  'en que categoria',
  'cuanto vale',
  'cuanto cuesta',
  'cmo voy',
]

export const QUERY_MARKERS: ReadonlyArray<string> = QUERY_MARKER_SOURCE.map(normalizePhrase)

// Every frequency the app supports has a marker above: "quincenal" means
// semimonthly (twice a month) and "cada 14 dias" means biweekly. Keep this
// mechanism for future markers the app cannot represent yet.
const UNSUPPORTED_FREQUENCY_MARKER_SOURCE: ReadonlyArray<string> = []

export const UNSUPPORTED_FREQUENCY_MARKERS: ReadonlyArray<string> =
  UNSUPPORTED_FREQUENCY_MARKER_SOURCE.map(normalizePhrase)

function findPhraseSpans(text: string, phrase: string): PhraseSpan[] {
  const spans: PhraseSpan[] = []
  if (phrase.length === 0) return spans
  let from = 0
  while (from <= text.length - phrase.length) {
    const start = text.indexOf(phrase, from)
    if (start === -1) break
    if (hasWordAt(text, phrase, start)) {
      spans.push({
        start,
        end: start + phrase.length,
        raw: text.slice(start, start + phrase.length),
      })
    }
    from = start + 1
  }
  return spans
}

interface IndexedEntry<T> {
  phrase: string
  value: T
  /** Declaration order, used to preserve tie-breaking of the legacy collection. */
  order: number
}

interface EntryIndex<T> {
  list: ReadonlyArray<IndexedEntry<T>>
  byInitial: Map<string, ReadonlyArray<IndexedEntry<T>>>
}

interface LocatedMatch<T> extends PhraseMatch<T> {
  order: number
}

function buildEntryIndex<T>(entries: ReadonlyArray<{ phrase: string; value: T }>): EntryIndex<T> {
  const byInitial: Map<string, IndexedEntry<T>[]> = new Map()
  const list: IndexedEntry<T>[] = []
  let order = 0
  for (const entry of entries) {
    const first = entry.phrase[0]
    if (first === undefined) continue
    const indexed: IndexedEntry<T> = { phrase: entry.phrase, value: entry.value, order }
    order += 1
    list.push(indexed)
    const bucket = byInitial.get(first)
    if (bucket === undefined) byInitial.set(first, [indexed])
    else bucket.push(indexed)
  }
  return { list, byInitial }
}

function isWordCode(code: number): boolean {
  return (code >= 97 && code <= 122) || (code >= 48 && code <= 57)
}

interface FuzzyIndex<T> {
  firstByLength: Map<number, Map<string, T[]>>
  secondByLength: Map<number, Map<string, T[]>>
}

function addFuzzyBucket<T>(
  index: Map<number, Map<string, T[]>>,
  length: number,
  char: string,
  entry: T,
): void {
  let byChar = index.get(length)
  if (byChar === undefined) {
    byChar = new Map()
    index.set(length, byChar)
  }
  const bucket = byChar.get(char)
  if (bucket === undefined) byChar.set(char, [entry])
  else bucket.push(entry)
}

function buildFuzzyIndex<T>(
  entries: ReadonlyArray<T>,
  textOf: (entry: T) => string,
): FuzzyIndex<T> {
  const firstByLength = new Map<number, Map<string, T[]>>()
  const secondByLength = new Map<number, Map<string, T[]>>()
  for (const entry of entries) {
    const text = textOf(entry)
    const first = text[0]
    if (first === undefined) continue
    addFuzzyBucket(firstByLength, text.length, first, entry)
    const second = text[1]
    if (second !== undefined) addFuzzyBucket(secondByLength, text.length, second, entry)
  }
  return { firstByLength, secondByLength }
}

/**
 * Visits only aliases that can be one edit away. When the first letter differs,
 * the edit must involve position 0: a confusable substitution, a swapped first
 * pair, or a dropped/added leading letter.
 */
function forEachFuzzyCandidate<T>(
  index: FuzzyIndex<T>,
  word: string,
  textOf: (entry: T) => string,
  visit: (entry: T) => void,
): void {
  const first = word[0]
  if (first === undefined) return
  const second = word[1]

  const shorter = index.firstByLength.get(word.length - 1)
  if (shorter !== undefined) {
    const firstBucket = shorter.get(first)
    if (firstBucket !== undefined) for (const entry of firstBucket) visit(entry)
    if (second !== undefined && second !== first) {
      const secondBucket = shorter.get(second)
      if (secondBucket !== undefined) for (const entry of secondBucket) visit(entry)
    }
    // Phonetic first letters can change the length too ("quincena" -> "kincena",
    // "llantas" -> "yantas"): visit partner-initial buckets of the shorter length.
    for (const partner of getConfusablePartners().get(first) ?? EMPTY_STRINGS) {
      const partnerBucket = shorter.get(partner)
      if (partnerBucket !== undefined) for (const entry of partnerBucket) visit(entry)
    }
  }

  const same = index.firstByLength.get(word.length)
  if (same !== undefined) {
    const firstBucket = same.get(first)
    if (firstBucket !== undefined) for (const entry of firstBucket) visit(entry)
    if (second !== undefined && second !== first) {
      const secondBucket = same.get(second)
      if (secondBucket !== undefined) for (const entry of secondBucket) visit(entry)
    }
    for (const partner of getConfusablePartners().get(first) ?? EMPTY_STRINGS) {
      const partnerBucket = same.get(partner)
      if (partnerBucket !== undefined) for (const entry of partnerBucket) visit(entry)
    }
  }

  const longerFirst = index.firstByLength.get(word.length + 1)
  if (longerFirst !== undefined) {
    const firstBucket = longerFirst.get(first)
    if (firstBucket !== undefined) for (const entry of firstBucket) visit(entry)
    for (const partner of getConfusablePartners().get(first) ?? EMPTY_STRINGS) {
      const partnerBucket = longerFirst.get(partner)
      if (partnerBucket !== undefined) for (const entry of partnerBucket) visit(entry)
    }
  }
  const longerSecond = index.secondByLength.get(word.length + 1)
  if (longerSecond !== undefined) {
    const secondBucket = longerSecond.get(first)
    if (secondBucket !== undefined) {
      for (const entry of secondBucket) {
        if (textOf(entry)[0] !== first) visit(entry)
      }
    }
  }
}

const SHORT_TEXT_LEGACY_THRESHOLD = 4096

function collectMatchesLegacy<T>(
  text: string,
  entries: ReadonlyArray<IndexedEntry<T>>,
): LocatedMatch<T>[] {
  const matches: LocatedMatch<T>[] = []
  for (const entry of entries) {
    for (const span of findPhraseSpans(text, entry.phrase)) {
      matches.push({ ...span, value: entry.value, order: entry.order })
    }
  }
  return matches
}

/**
 * Single pass over word starts. Any phrase must begin on a word boundary, so
 * this visits ~one position per token instead of scanning the whole text once
 * per phrase. Short inputs still win with the native indexOf scan.
 */
function collectMatches<T>(text: string, index: EntryIndex<T>): LocatedMatch<T>[] {
  if (text.length <= SHORT_TEXT_LEGACY_THRESHOLD) {
    return collectMatchesLegacy(text, index.list)
  }

  const matches: LocatedMatch<T>[] = []
  const length = text.length
  for (let start = 0; start < length; start += 1) {
    const code = text.charCodeAt(start)
    if (!isWordCode(code)) continue
    if (start > 0 && isWordCode(text.charCodeAt(start - 1))) continue

    const bucket = index.byInitial.get(text[start]!)
    if (bucket === undefined) continue

    for (const entry of bucket) {
      const phrase = entry.phrase
      const end = start + phrase.length
      if (end > length) continue
      if (!text.startsWith(phrase, start)) continue
      if (end < length && isWordCode(text.charCodeAt(end))) continue
      matches.push({
        start,
        end,
        raw: text.slice(start, end),
        value: entry.value,
        order: entry.order,
      })
    }
  }
  return matches
}

/**
 * Keeps the longest match and drops any shorter match overlapping it. Selected
 * intervals are disjoint, so a candidate can only overlap its neighbours.
 */
function selectLongest<T>(matches: ReadonlyArray<PhraseMatch<T>>): PhraseMatch<T>[] {
  if (matches.length < 2) return [...matches]

  const byPriority = [...matches].sort(
    (left, right) => right.end - right.start - (left.end - left.start) || left.start - right.start,
  )
  const selected: PhraseMatch<T>[] = []

  for (const match of byPriority) {
    let low = 0
    let high = selected.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (selected[middle]!.start < match.start) low = middle + 1
      else high = middle
    }
    const before = low > 0 ? selected[low - 1]! : undefined
    const after = low < selected.length ? selected[low]! : undefined
    const overlaps =
      (before !== undefined && match.start < before.end) ||
      (after !== undefined && match.end > after.start)
    if (!overlaps) selected.splice(low, 0, match)
  }

  return selected
}

// Entry indexes are built on first use instead of at module load: importing
// the chat graph (cold start) should not pay to index every marker, because
// most sessions never open the assistant.
let kindEntryIndex: EntryIndex<MovementKind> | undefined
let categoryEntryIndex: EntryIndex<string> | undefined
let frequencyEntryIndex: EntryIndex<MovementFrequency> | undefined
let pocketEntryIndex: EntryIndex<PocketId> | undefined

function getKindEntryIndex(): EntryIndex<MovementKind> {
  return (kindEntryIndex ??= buildEntryIndex(
    KIND_MARKERS.map((marker) => ({ phrase: marker.phrase, value: marker.kind })),
  ))
}

function getCategoryEntryIndex(): EntryIndex<string> {
  return (categoryEntryIndex ??= buildEntryIndex(
    CATEGORY_ALIASES.map((entry) => ({ phrase: entry.alias, value: entry.category })),
  ))
}

function getFrequencyEntryIndex(): EntryIndex<MovementFrequency> {
  return (frequencyEntryIndex ??= buildEntryIndex(
    FREQUENCY_MARKERS.map((marker) => ({ phrase: marker.phrase, value: marker.frequency })),
  ))
}

function getPocketEntryIndex(): EntryIndex<PocketId> {
  return (pocketEntryIndex ??= buildEntryIndex(
    POCKET_MARKERS.map((marker) => ({ phrase: marker.phrase, value: marker.pocketId })),
  ))
}

export function findKind(text: string): KindEntity | undefined {
  let best: PhraseMatch<MovementKind> | undefined
  let bestLength = 0
  let bestOrder = Number.POSITIVE_INFINITY

  for (const match of collectMatches(text, getKindEntryIndex())) {
    const length = match.end - match.start
    // Ties keep the earliest declared marker, exactly like the legacy scan.
    if (length > bestLength || (length === bestLength && match.order < bestOrder)) {
      best = match
      bestLength = length
      bestOrder = match.order
    }
  }

  if (best === undefined) return undefined
  return { start: best.start, end: best.end, kind: best.value }
}

// Explicit verb words from multi-word kind markers so nouns like "recibo" or
// "nomina" never leak into fuzzy verb detection.
const MULTI_WORD_FUZZY_VERBS: ReadonlyArray<{ phrase: string; kind: MovementKind }> = [
  { phrase: 'consignaron', kind: 'income' },
  { phrase: 'pagaron', kind: 'income' },
  { phrase: 'llego', kind: 'income' },
  { phrase: 'costo', kind: 'expense' },
  { phrase: 'cobraron', kind: 'expense' },
  { phrase: 'descontaron', kind: 'expense' },
  { phrase: 'debitaron', kind: 'expense' },
]

const FUZZY_KIND_BLOCKLIST: ReadonlySet<string> = new Set([
  'centro',
  'dentro',
  'obra',
  'sobra',
  'viendo',
  'coto',
  'pedi',
  'plaga',
])

const RECEIPT_BILL_CONTEXT: ReadonlyArray<string> = [
  'luz',
  'agua',
  'gas',
  'internet',
  'celular',
  'telefono',
  'energia',
  'servicios',
  'factura',
  'arriendo',
  'administracion',
]

interface FuzzyKindTables {
  exact: ReadonlyMap<string, MovementKind>
  index: FuzzyIndex<{ phrase: string; kind: MovementKind }>
}

let fuzzyKindTables: FuzzyKindTables | undefined
let knownContent: ReadonlySet<string> | undefined

function getFuzzyKindTables(): FuzzyKindTables {
  if (fuzzyKindTables !== undefined) return fuzzyKindTables
  const singleWordKinds = KIND_MARKERS.filter((marker) => !marker.phrase.includes(' '))
  const markers: ReadonlyArray<{ phrase: string; kind: MovementKind }> = [
    ...singleWordKinds,
    ...MULTI_WORD_FUZZY_VERBS,
  ]
  const exact = new Map<string, MovementKind>()
  for (const marker of markers) {
    if (!exact.has(marker.phrase)) exact.set(marker.phrase, marker.kind)
  }
  fuzzyKindTables = { exact, index: buildFuzzyIndex(markers, (marker) => marker.phrase) }
  return fuzzyKindTables
}

function getKnownContent(): ReadonlySet<string> {
  return (knownContent ??= new Set<string>([
    ...CATEGORY_ALIASES.map((entry) => entry.alias),
    ...FREQUENCY_MARKERS.map((marker) => marker.phrase),
    ...POCKET_MARKERS.map((marker) => marker.phrase),
    ...STOPWORDS,
  ]))
}

type FuzzyEdit = 'insertion' | 'transposition' | 'substitution'

// Spanish spellings that sound alike. A substitution is only accepted when the
// two letters are in this set; otherwise a real noun such as "venda" would be
// read as the verb "vendi".
const CONFUSABLE_BASE_PAIRS = [
  'bv',
  'cs',
  'cz',
  'gh',
  'gj',
  'iy',
  'kq',
  'sc',
  'sz',
  'yi',
  'zc',
  'zs',
]
const CONFUSABLE_PAIRS: ReadonlySet<string> = new Set(
  CONFUSABLE_BASE_PAIRS.flatMap((pair) => [pair, pair[1]! + pair[0]!]),
)
let confusablePartners: ReadonlyMap<string, readonly string[]> | undefined

function getConfusablePartners(): ReadonlyMap<string, readonly string[]> {
  if (confusablePartners !== undefined) return confusablePartners
  const partners = new Map<string, string[]>()
  for (const pair of CONFUSABLE_BASE_PAIRS) {
    const left = pair[0]!
    const right = pair[1]!
    const leftPartners = partners.get(left)
    if (leftPartners === undefined) partners.set(left, [right])
    else leftPartners.push(right)
    const rightPartners = partners.get(right)
    if (rightPartners === undefined) partners.set(right, [left])
    else rightPartners.push(left)
  }
  // "ll" (llantas) can be typed "y" (yantas) at the start of a word. This is
  // only a candidate-visiting hint; fuzzyEdit still decides the match.
  const addPartner = (from: string, to: string): void => {
    const list = partners.get(from)
    if (list === undefined) partners.set(from, [to])
    else if (!list.includes(to)) list.push(to)
  }
  addPartner('y', 'l')
  addPartner('l', 'y')
  confusablePartners = partners
  return partners
}
const EMPTY_STRINGS: readonly string[] = []

function isConfusablePair(left: string, right: string): boolean {
  return CONFUSABLE_PAIRS.has(left + right)
}

function fuzzyEditBase(left: string, right: string): FuzzyEdit | null {
  if (left === right) return null
  const lengthDelta = left.length - right.length
  if (lengthDelta > 1 || lengthDelta < -1) return null

  if (lengthDelta === 0) {
    // One allocation-free pass: at most two differences are allowed.
    let first = -1
    let second = -1
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] === right[index]) continue
      if (first === -1) first = index
      else if (second === -1) second = index
      else return null
    }

    if (first === -1) return null
    if (second === -1) {
      return isConfusablePair(left[first]!, right[first]!) ? 'substitution' : null
    }

    // Adjacent swapped letters ("gsate" -> "gaste") are a common mobile typo.
    if (second === first + 1 && left[first] === right[second] && left[second] === right[first]) {
      return 'transposition'
    }
    return null
  }

  const shorter = left.length < right.length ? left : right
  const longer = left.length < right.length ? right : left
  let shortIndex = 0
  let longIndex = 0
  let skipped = false

  while (shortIndex < shorter.length && longIndex < longer.length) {
    if (shorter[shortIndex] === longer[longIndex]) {
      shortIndex += 1
      longIndex += 1
      continue
    }
    if (skipped) return null
    skipped = true
    longIndex += 1
  }

  return 'insertion'
}

// Spanish digraphs that sound like a single letter. Replacing exactly one
// occurrence of a digraph by its single-letter twin counts as one bounded
// substitution ("quincena" -> "kincena", "llantas" -> "yantas"); anything
// needing more than that still fails fuzzyEditBase and stays rejected by the
// uniqueness checks in the fuzzy finders.
const PHONETIC_DIGRAPHS: ReadonlyArray<readonly [string, string]> = [
  ['qu', 'k'],
  ['ll', 'y'],
]

function phoneticDigraphMatch(left: string, right: string): boolean {
  for (const [long, short] of PHONETIC_DIGRAPHS) {
    for (const [source, target] of [
      [left, right],
      [right, left],
    ] as const) {
      let from = 0
      while (from <= source.length - long.length) {
        const at = source.indexOf(long, from)
        if (at === -1) break
        const variant = source.slice(0, at) + short + source.slice(at + long.length)
        if (variant === target || fuzzyEditBase(variant, target) !== null) return true
        from = at + 1
      }
    }
  }
  return false
}

function fuzzyEdit(left: string, right: string): FuzzyEdit | null {
  const base = fuzzyEditBase(left, right)
  if (base !== null) return base
  if (left === right) return null
  return phoneticDigraphMatch(left, right) ? 'substitution' : null
}

export function isOneEditMatch(left: string, right: string): boolean {
  return fuzzyEdit(left, right) !== null
}

/**
 * Best-effort verb detection for typos such as "gase", "gastte" or "paguue".
 * Only single-word markers of four or more letters are considered, and the
 * match must be unique so an unrelated word never changes the movement kind.
 */
export function findFuzzyKind(
  text: string,
  tokens?: readonly NormalizedToken[],
): KindEntity | undefined {
  const { exact: fuzzyKindExact, index: fuzzyKindIndex } = getFuzzyKindTables()
  const knownContentSet = getKnownContent()
  for (const token of tokens ?? tokenizeNormalized(text)) {
    const word = token.text
    if (word.length < 4 || knownContentSet.has(word) || FUZZY_KIND_BLOCKLIST.has(word)) continue

    const exactKind = fuzzyKindExact.get(word)
    if (exactKind !== undefined) {
      return { start: token.start, end: token.end, kind: exactKind }
    }

    let matchedKind: MovementKind | undefined
    let bestPriority = 0
    let ambiguous = false

    // Only aliases one edit away in length/initial can match.
    forEachFuzzyCandidate(
      fuzzyKindIndex,
      word,
      (marker) => marker.phrase,
      (marker) => {
        if (marker.phrase.length < 4) return
        const edit = fuzzyEdit(word, marker.phrase)
        if (edit === null) return
        // Do not match a leading-letter insertion/deletion on short verbs
        // (e.g. "centro"/"dentro" -> "entro", "obra" -> "cobra", "bono" -> "abono").
        if (edit === 'insertion' && word[0] !== marker.phrase[0]) return
        // Dropped/extra/swapped letters are more likely than a changed letter.
        const priority = edit === 'insertion' ? 3 : edit === 'transposition' ? 2 : 1
        if (priority > bestPriority) {
          bestPriority = priority
          matchedKind = marker.kind
          ambiguous = false
        } else if (
          priority === bestPriority &&
          matchedKind !== undefined &&
          matchedKind !== marker.kind
        ) {
          ambiguous = true
        }
      },
    )

    if (ambiguous) continue
    if (matchedKind !== undefined) {
      return { start: token.start, end: token.end, kind: matchedKind }
    }
  }

  return undefined
}

export function findCategories(text: string): CategoryEntity[] {
  const matches = collectMatches(text, getCategoryEntryIndex())
  return selectLongest(matches).map((match) => ({
    start: match.start,
    end: match.end,
    category: match.value,
    alias: match.raw,
  }))
}

let fuzzyCategoryIndex: FuzzyIndex<{ alias: string; category: string }> | undefined

function getFuzzyCategoryIndex(): FuzzyIndex<{ alias: string; category: string }> {
  return (fuzzyCategoryIndex ??= buildFuzzyIndex(
    CATEGORY_ALIASES.filter((entry) => !entry.alias.includes(' ') && entry.alias.length >= 6),
    (entry) => entry.alias,
  ))
}

/**
 * Recovers long category typos ("almuerso", "restaurnte") without touching
 * exact words, short aliases (uber, cine) or function words.
 */
export function findFuzzyCategories(
  text: string,
  occupied: readonly TextSpan[] = [],
  tokens?: readonly NormalizedToken[],
): CategoryEntity[] {
  const categories: CategoryEntity[] = []
  const knownContentSet = getKnownContent()
  const fuzzyCategoryIndex = getFuzzyCategoryIndex()

  for (const token of tokens ?? tokenizeNormalized(text)) {
    const word = token.text
    if (word.length < 6 || knownContentSet.has(word)) continue
    if (occupied.some((span) => token.start < span.end && span.start < token.end)) continue

    let matchedCategory: string | undefined
    let bestPriority = 0
    let ambiguous = false

    forEachFuzzyCandidate(
      fuzzyCategoryIndex,
      word,
      (entry) => entry.alias,
      (entry) => {
        const edit = fuzzyEdit(word, entry.alias)
        if (edit === null) return
        const priority = edit === 'insertion' ? 3 : edit === 'transposition' ? 2 : 1
        if (priority > bestPriority) {
          bestPriority = priority
          matchedCategory = entry.category
          ambiguous = false
        } else if (
          priority === bestPriority &&
          matchedCategory !== undefined &&
          matchedCategory !== entry.category
        ) {
          ambiguous = true
        }
      },
    )

    if (ambiguous || matchedCategory === undefined) continue
    categories.push({
      start: token.start,
      end: token.end,
      category: matchedCategory,
      alias: word,
    })
  }

  return categories.sort((left, right) => left.start - right.start)
}

export function findFrequencies(text: string): FrequencyEntity[] {
  const matches = collectMatches(text, getFrequencyEntryIndex())
  return selectLongest(matches).map((match) => ({
    start: match.start,
    end: match.end,
    frequency: match.value,
    raw: match.raw,
  }))
}

/** Shortest name worth matching; one- or two-letter names would hit ordinary words. */
const MIN_DYNAMIC_POCKET_PHRASE_LENGTH = 3

/**
 * Turns a pocket name into the same normalized form as the parsed text, so
 * "Ahorro Viaje" matches "desde ahorro viaje" and punctuation or accents in the
 * name never prevent the match. `normalizePocketName` is the canonical key.
 */
function pocketPhrase(name: string): string {
  return normalizeText(normalizePocketName(name)).text
}

/** The store reuses the same pockets array between keystrokes, so build once. */
const DYNAMIC_POCKET_INDEX_CACHE = new WeakMap<readonly Pocket[], EntryIndex<PocketId> | null>()

/**
 * Pocket names are dynamic, so they are indexed per pockets array. Active
 * pockets only: archived pockets stay in history and must not capture new
 * wording.
 */
function dynamicPocketIndex(pockets: readonly Pocket[] | undefined): EntryIndex<PocketId> | null {
  if (pockets === undefined || pockets.length === 0) return null
  const cached = DYNAMIC_POCKET_INDEX_CACHE.get(pockets)
  if (cached !== undefined) return cached

  const entries: Array<{ phrase: string; value: PocketId }> = []
  for (const pocket of pockets) {
    if (pocket.archived === true) continue
    const phrase = pocketPhrase(pocket.name)
    if (phrase.length < MIN_DYNAMIC_POCKET_PHRASE_LENGTH) continue
    entries.push({ phrase, value: pocket.id })
  }
  const index = entries.length > 0 ? buildEntryIndex(entries) : null
  DYNAMIC_POCKET_INDEX_CACHE.set(pockets, index)
  return index
}

/**
 * Pocket mentions in the text. The legacy aliases ("remunerada", "cuenta
 * operativa", "ahorro") keep working, and the names of the user's active
 * pockets are matched too, so "desde Ahorro" resolves the pocket's real id.
 * A user-named pocket wins over a legacy alias with the same wording.
 */
export function findPockets(text: string, pockets?: readonly Pocket[]): PocketEntity[] {
  const dynamic = dynamicPocketIndex(pockets)
  const matches =
    dynamic === null
      ? collectMatches(text, getPocketEntryIndex())
      : [...collectMatches(text, dynamic), ...collectMatches(text, getPocketEntryIndex())]
  return selectLongest(matches).map((match) => ({
    start: match.start,
    end: match.end,
    pocketId: match.value,
    raw: match.raw,
  }))
}

function spansOverlap(left: TextSpan, right: TextSpan): boolean {
  return left.start < right.end && right.start < left.end
}

function overlapsAny(span: TextSpan, spans: readonly TextSpan[]): boolean {
  for (const other of spans) {
    if (spansOverlap(span, other)) return true
  }
  return false
}

export interface CategoryScan {
  kind?: KindEntity
  frequencies: FrequencyEntity[]
  unsupportedSpans: TextSpan[]
  categories: CategoryEntity[]
}

/**
 * Shared by the message parser and follow-up reader. Keeps the exact precedence
 * rules in one place: frequency markers win over aliases, a fuzzy income
 * category beats a fuzzy verb, and a resolved verb drops overlapping fuzzy
 * categories.
 */
export function scanCategoryEntities(
  text: string,
  tokens?: readonly NormalizedToken[],
): CategoryScan {
  const frequencies = findFrequencies(text)
  const unsupportedSpans = findUnsupportedFrequencySpans(text)
  const exactKind = findKind(text)
  let exactCategories = findCategories(text).filter(
    (category) => !overlapsAny(category, unsupportedSpans) && !overlapsAny(category, frequencies),
  )

  // "recibo" is a utility bill when accompanied by service words or "recibo de/del ...",
  // otherwise ("cada mes recibo 1.5 millones") it is the present-tense verb recibir.
  let inferredReciboKind: KindEntity | undefined
  if (exactKind === undefined) {
    const reciboCat = exactCategories.find((category) => category.alias === 'recibo')
    if (reciboCat !== undefined) {
      const afterRecibo = text.slice(reciboCat.end).trimStart()
      const looksLikeBill =
        hasAnyPhrase(text, RECEIPT_BILL_CONTEXT) || /^(?:de|del)\b/.test(afterRecibo)
      if (!looksLikeBill) {
        inferredReciboKind = { start: reciboCat.start, end: reciboCat.end, kind: 'income' }
        exactCategories = exactCategories.filter((category) => category !== reciboCat)
      }
    }
  }

  const preliminaryFuzzyCategories = findFuzzyCategories(text, exactCategories, tokens)

  let kind = exactKind ?? inferredReciboKind
  if (!kind) {
    const fuzzyKind = findFuzzyKind(text, tokens)
    if (fuzzyKind) {
      const incomeCategory = preliminaryFuzzyCategories.find(
        (category) => category.category === 'Ingresos' && spansOverlap(category, fuzzyKind),
      )
      if (!incomeCategory) kind = fuzzyKind
    }
  }

  const fuzzyCategories = preliminaryFuzzyCategories.filter(
    (category) => !(kind !== undefined && spansOverlap(category, kind)),
  )
  const sortedCategories = [...exactCategories, ...fuzzyCategories].sort(
    (left, right) => left.start - right.start,
  )
  // "gaste en la quincena pasada": "quincena" names the period, not an income
  // category, when the explicit verb is an expense. Keep Ingresos only for
  // income-led phrases such as "me pagaron la quincena".
  const categories =
    kind?.kind === 'expense'
      ? sortedCategories.filter(
          (category) => !(category.alias === 'quincena' && category.category === 'Ingresos'),
        )
      : sortedCategories

  return { ...(kind !== undefined ? { kind } : {}), frequencies, unsupportedSpans, categories }
}

export function isStopword(token: string): boolean {
  const normalized = normalizePhrase(token)
  return normalized.length > 0 && STOPWORDS.has(normalized)
}

const NORMALIZED_PHRASE_CACHE = new Map<string, string>()
const NORMALIZED_PHRASE_CACHE_LIMIT = 2048
const NORMALIZED_PHRASE_LIST_CACHE = new WeakMap<ReadonlyArray<string>, readonly string[]>()

function normalizedPhrase(phrase: string): string {
  const cached = NORMALIZED_PHRASE_CACHE.get(phrase)
  if (cached !== undefined) return cached
  if (NORMALIZED_PHRASE_CACHE.size >= NORMALIZED_PHRASE_CACHE_LIMIT) NORMALIZED_PHRASE_CACHE.clear()
  const normalized = normalizePhrase(phrase)
  NORMALIZED_PHRASE_CACHE.set(phrase, normalized)
  return normalized
}

/** Normalizes a phrase list once; the marker arrays are module constants. */
function normalizedPhraseList(phrases: ReadonlyArray<string>): readonly string[] {
  const cached = NORMALIZED_PHRASE_LIST_CACHE.get(phrases)
  if (cached !== undefined) return cached
  const normalized = phrases.map(normalizedPhrase)
  NORMALIZED_PHRASE_LIST_CACHE.set(phrases, normalized)
  return normalized
}

function containsWordPhrase(text: string, phrase: string): boolean {
  if (phrase.length === 0) return false
  let from = 0
  while (from <= text.length - phrase.length) {
    const start = text.indexOf(phrase, from)
    if (start === -1) return false
    if (hasWordAt(text, phrase, start)) return true
    from = start + 1
  }
  return false
}

export function hasAnyPhrase(text: string, phrases: ReadonlyArray<string>): boolean {
  for (const phrase of normalizedPhraseList(phrases)) {
    if (containsWordPhrase(text, phrase)) return true
  }
  return false
}

/** Spans of unsupported frequencies, so the parser can keep them out of titles and amounts. */
export function findUnsupportedFrequencySpans(text: string): TextSpan[] {
  const spans: TextSpan[] = []
  for (const phrase of UNSUPPORTED_FREQUENCY_MARKERS) {
    for (const span of findPhraseSpans(text, phrase)) {
      spans.push({ start: span.start, end: span.end })
    }
  }
  return spans.sort((left, right) => left.start - right.start)
}
