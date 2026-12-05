import type { MovementFrequency, MovementKind, PocketId } from '../types'
import { hasWordAt, stripAccents, tokenizeNormalized } from './normalize'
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
const normalizePhrase = (phrase: string): string => stripAccents(phrase).toLowerCase().trim()

const KIND_MARKER_SOURCE: ReadonlyArray<readonly [string, MovementKind]> = [
  ['me consignaron', 'income'],
  ['me pagaron', 'income'],
  ['se me fue', 'expense'],
  ['me costo', 'expense'],
  ['me llego', 'income'],
  ['consigne', 'income'],
  ['compre', 'expense'],
  ['recibi', 'income'],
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
  ['supermercado', 'Comida'],
  ['rappi', 'Comida'],
  ['domicilio', 'Comida'],
  ['delivery', 'Comida'],
  ['restaurante', 'Comida'],
  ['cafe', 'Comida'],
  ['pan', 'Comida'],
  ['arepa', 'Comida'],
  ['onces', 'Comida'],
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
  ['vivienda', 'Vivienda'],
  ['arriendo', 'Vivienda'],
  ['alquiler', 'Vivienda'],
  ['administracion', 'Vivienda'],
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
  ['salud', 'Salud'],
  ['medico', 'Salud'],
  ['medicina', 'Salud'],
  ['farmacia', 'Salud'],
  ['cita', 'Salud'],
  ['odontologo', 'Salud'],
  ['drogueria', 'Salud'],
  ['ocio', 'Ocio'],
  ['cine', 'Ocio'],
  ['netflix', 'Ocio'],
  ['spotify', 'Ocio'],
  ['salida', 'Ocio'],
  ['rumba', 'Ocio'],
  ['juego', 'Ocio'],
  ['suscripcion', 'Ocio'],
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
  ['familia', 'Familia'],
  ['mama', 'Familia'],
  ['papa', 'Familia'],
  ['hijos', 'Familia'],
  ['hijo', 'Familia'],
  ['hija', 'Familia'],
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
  ['sueldo', 'Ingresos'],
  ['prima', 'Ingresos'],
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
  ['cada quincena', 'biweekly'],
  ['cada 15 dias', 'biweekly'],
  ['quincenalmente', 'biweekly'],
  ['quincenal', 'biweekly'],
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
  'lucas',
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
]

export const QUERY_MARKERS: ReadonlyArray<string> = QUERY_MARKER_SOURCE.map(normalizePhrase)

// Quincenal used to live here because the app could only express once or
// monthly. Frequencies are supported now, so the parser can offer biweekly
// directly. Keep the mechanism for future markers the app cannot represent.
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

function collectMatches<T>(
  text: string,
  entries: ReadonlyArray<{ phrase: string; value: T }>,
): PhraseMatch<T>[] {
  const matches: PhraseMatch<T>[] = []
  for (const entry of entries) {
    for (const span of findPhraseSpans(text, entry.phrase)) {
      matches.push({ ...span, value: entry.value })
    }
  }
  return matches
}

/** Keeps the longest match and drops any shorter match overlapping it. */
function selectLongest<T>(matches: PhraseMatch<T>[]): PhraseMatch<T>[] {
  const byPriority = [...matches].sort(
    (left, right) => right.end - right.start - (left.end - left.start) || left.start - right.start,
  )
  const selected: PhraseMatch<T>[] = []
  for (const match of byPriority) {
    const overlaps = selected.some((kept) => match.start < kept.end && kept.start < match.end)
    if (!overlaps) selected.push(match)
  }
  return selected.sort((left, right) => left.start - right.start)
}

export function findKind(text: string): KindEntity | undefined {
  const matches = collectMatches(
    text,
    KIND_MARKERS.map((marker) => ({ phrase: marker.phrase, value: marker.kind })),
  )
  let best: PhraseMatch<MovementKind> | undefined
  for (const match of matches) {
    if (best === undefined || match.end - match.start > best.end - best.start) {
      best = match
    }
  }
  if (best === undefined) return undefined
  return { start: best.start, end: best.end, kind: best.value }
}

const SINGLE_WORD_KINDS = KIND_MARKERS.filter((marker) => !marker.phrase.includes(' '))

const FUZZY_KIND_MARKERS: ReadonlyArray<{ phrase: string; kind: MovementKind }> = [
  ...SINGLE_WORD_KINDS,
  ...KIND_MARKERS.filter((marker) => marker.phrase.includes(' ')).flatMap((marker) =>
    marker.phrase
      .split(' ')
      .filter((word) => word.length >= 4 && !STOPWORDS.has(word))
      .map((word) => ({ phrase: word, kind: marker.kind })),
  ),
]

const KNOWN_CONTENT = new Set<string>([
  ...CATEGORY_ALIASES.map((entry) => entry.alias),
  ...FREQUENCY_MARKERS.map((marker) => marker.phrase),
  ...POCKET_MARKERS.map((marker) => marker.phrase),
  ...STOPWORDS,
])

type FuzzyEdit = 'insertion' | 'transposition' | 'substitution'

// Spanish spellings that sound alike. A substitution is only accepted when the
// two letters are in this set; otherwise a real noun such as "venda" would be
// read as the verb "vendi".
const CONFUSABLE_PAIRS = new Set(['bv', 'cs', 'cz', 'gh', 'gj', 'iy', 'sc', 'sz', 'yi', 'zc', 'zs'])

function isConfusablePair(left: string, right: string): boolean {
  return CONFUSABLE_PAIRS.has([left, right].sort().join(''))
}

function fuzzyEdit(left: string, right: string): FuzzyEdit | null {
  if (left === right) return null
  if (Math.abs(left.length - right.length) > 1) return null

  if (left.length === right.length) {
    const differences: number[] = []
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) {
        differences.push(index)
        if (differences.length > 2) return null
      }
    }

    const first = differences[0]
    const second = differences[1]
    if (first === undefined) return null
    if (second === undefined) {
      const leftChar = left[first] ?? ''
      const rightChar = right[first] ?? ''
      return isConfusablePair(leftChar, rightChar) ? 'substitution' : null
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

export function isOneEditMatch(left: string, right: string): boolean {
  return fuzzyEdit(left, right) !== null
}

/**
 * Best-effort verb detection for typos such as "gase", "gastte" or "paguue".
 * Only single-word markers of four or more letters are considered, and the
 * match must be unique so an unrelated word never changes the movement kind.
 */
export function findFuzzyKind(text: string): KindEntity | undefined {
  for (const token of tokenizeNormalized(text)) {
    const word = token.text
    if (word.length < 4 || KNOWN_CONTENT.has(word)) continue

    const exactMarker = FUZZY_KIND_MARKERS.find((marker) => marker.phrase === word)
    if (exactMarker !== undefined) {
      return { start: token.start, end: token.end, kind: exactMarker.kind }
    }

    let matchedKind: MovementKind | undefined
    let bestPriority = 0
    let ambiguous = false

    for (const marker of FUZZY_KIND_MARKERS) {
      if (marker.phrase.length < 4) continue
      const edit = fuzzyEdit(word, marker.phrase)
      if (edit === null) continue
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
    }

    if (ambiguous) continue
    if (matchedKind !== undefined) {
      return { start: token.start, end: token.end, kind: matchedKind }
    }
  }

  return undefined
}

export function findCategories(text: string): CategoryEntity[] {
  const matches = collectMatches(
    text,
    CATEGORY_ALIASES.map((entry) => ({ phrase: entry.alias, value: entry.category })),
  )
  return selectLongest(matches).map((match) => ({
    start: match.start,
    end: match.end,
    category: match.value,
    alias: match.raw,
  }))
}

const FUZZY_CATEGORY_ALIASES = CATEGORY_ALIASES.filter(
  (entry) => !entry.alias.includes(' ') && entry.alias.length >= 6,
)

/**
 * Recovers long category typos ("almuerso", "restaurnte") without touching
 * exact words, short aliases (uber, cine) or function words.
 */
export function findFuzzyCategories(
  text: string,
  occupied: readonly TextSpan[] = [],
): CategoryEntity[] {
  const categories: CategoryEntity[] = []

  for (const token of tokenizeNormalized(text)) {
    const word = token.text
    if (word.length < 6 || KNOWN_CONTENT.has(word)) continue
    if (occupied.some((span) => token.start < span.end && span.start < token.end)) continue

    let matchedCategory: string | undefined
    let bestPriority = 0
    let ambiguous = false

    for (const entry of FUZZY_CATEGORY_ALIASES) {
      const edit = fuzzyEdit(word, entry.alias)
      if (edit === null) continue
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
    }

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
  const matches = collectMatches(
    text,
    FREQUENCY_MARKERS.map((entry) => ({ phrase: entry.phrase, value: entry.frequency })),
  )
  return selectLongest(matches).map((match) => ({
    start: match.start,
    end: match.end,
    frequency: match.value,
    raw: match.raw,
  }))
}

export function findPockets(text: string): PocketEntity[] {
  const matches = collectMatches(
    text,
    POCKET_MARKERS.map((entry) => ({ phrase: entry.phrase, value: entry.pocketId })),
  )
  return selectLongest(matches).map((match) => ({
    start: match.start,
    end: match.end,
    pocketId: match.value,
    raw: match.raw,
  }))
}

export function isStopword(token: string): boolean {
  const normalized = normalizePhrase(token)
  return normalized.length > 0 && STOPWORDS.has(normalized)
}

export function hasAnyPhrase(text: string, phrases: ReadonlyArray<string>): boolean {
  return phrases.some((phrase) => findPhraseSpans(text, normalizePhrase(phrase)).length > 0)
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
