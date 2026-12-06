import {
  CATEGORY_ALIASES,
  FREQUENCY_MARKERS,
  isOneEditMatch,
  KIND_MARKERS,
  POCKET_MARKERS,
  QUERY_MARKERS,
  STOPWORDS,
  UNSUPPORTED_FREQUENCY_MARKERS,
} from './lexicon'

const NUMBER_WORDS = [
  'cero',
  'uno',
  'un',
  'dos',
  'tres',
  'cuatro',
  'cinco',
  'seis',
  'siete',
  'ocho',
  'nueve',
  'diez',
  'once',
  'doce',
  'trece',
  'catorce',
  'quince',
  'dieciseis',
  'diecisiete',
  'dieciocho',
  'diecinueve',
  'veinte',
  'treinta',
  'cuarenta',
  'cincuenta',
  'sesenta',
  'setenta',
  'ochenta',
  'noventa',
  'cien',
  'ciento',
  'doscientos',
  'trescientos',
  'cuatrocientos',
  'quinientos',
  'seiscientos',
  'setecientos',
  'ochocientos',
  'novecientos',
  'mil',
  'millon',
  'millones',
] as const

const MONTH_WORDS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'setiembre',
  'octubre',
  'noviembre',
  'diciembre',
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'set',
  'oct',
  'nov',
  'dic',
] as const

const WEEKDAY_WORDS = [
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
] as const

function wordsOf(phrases: readonly string[]): string[] {
  return phrases
    .flatMap((phrase) => phrase.split(/\s+/))
    .filter((word) => word.length > 1 && !STOPWORDS.has(word))
}

const KIND_WORDS = new Set(
  KIND_MARKERS.map((marker) => marker.phrase).filter((phrase) => !phrase.includes(' ')),
)

const KIND_PHRASE_WORDS_ANY = new Set(
  KIND_MARKERS.flatMap((marker) => marker.phrase.split(/\s+/)).filter(
    (word) =>
      word.length > 1 && (!STOPWORDS.has(word) || word === 'me' || word === 'se' || word === 'fue'),
  ),
)

const FINANCE_WORDS = ['plata', 'dinero', 'cuenta', 'tiene'] as const

const CONTENT_WORDS = new Set([
  ...KIND_WORDS,
  ...wordsOf(KIND_MARKERS.map((marker) => marker.phrase)),
  ...CATEGORY_ALIASES.map((entry) => entry.alias).filter((alias) => !alias.includes(' ')),
  ...wordsOf(FREQUENCY_MARKERS.map((marker) => marker.phrase)),
  ...wordsOf(POCKET_MARKERS.map((marker) => marker.phrase)),
  ...wordsOf(UNSUPPORTED_FREQUENCY_MARKERS),
  ...wordsOf(QUERY_MARKERS),
  ...NUMBER_WORDS,
  ...MONTH_WORDS,
  ...WEEKDAY_WORDS,
  ...FINANCE_WORDS,
])

const STRONG_WORDS = new Set<string>([
  ...KIND_WORDS,
  ...wordsOf(KIND_MARKERS.map((marker) => marker.phrase)),
  ...NUMBER_WORDS,
  'cada',
  'todos',
  'todas',
  'mensual',
  'mensualmente',
  'semanal',
  'semanalmente',
  'semestral',
  'semestralmente',
  'quincenal',
  'quincenalmente',
])

const WEAK_WORDS = new Set<string>(
  [...STOPWORDS].filter((word) => word.length > 1 && !CONTENT_WORDS.has(word)),
)

const PREFIXES = [...new Set([...STRONG_WORDS, ...WEAK_WORDS, ...CONTENT_WORDS])]
  .filter((word) => word.length >= 2)
  .sort((left, right) => right.length - left.length)

const KIND_PREFIX_WORDS = [
  ...new Set([...KIND_WORDS, ...KIND_MARKERS.flatMap((marker) => marker.phrase.split(/\s+/))]),
]
  .filter((word) => word.length >= 4)
  .sort((left, right) => right.length - left.length)

function bucketByFirstChar(words: readonly string[]): Map<string, readonly string[]> {
  const buckets = new Map<string, string[]>()
  for (const word of words) {
    const first = word[0]
    if (first === undefined) continue
    const bucket = buckets.get(first)
    if (bucket === undefined) buckets.set(first, [word])
    else bucket.push(word)
  }
  return buckets
}

const PREFIX_BUCKETS = bucketByFirstChar(PREFIXES)
const KIND_PREFIX_BUCKETS = bucketByFirstChar(KIND_PREFIX_WORDS)
const EMPTY_WORDS: readonly string[] = []

const KIND_REST_ARTICLES = [
  'para',
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'de',
  'del',
  'en',
  'por',
  'con',
  'al',
  'mi',
  'mis',
].sort((left, right) => right.length - left.length)

// Short weak tokens that look like Spanish prefixes/suffixes inside valid words
// (e.g. "escena" -> "es cena", "sueldos" -> "su el dos", "pagare" -> "paga re").
const NON_GLUED_WEAK_PREFIXES = new Set(['es', 'su', 're', 'le', 'lo', 'si', 'no', 'ya'])
const NON_GLUED_TRAILING_WEAK = new Set([
  're',
  'es',
  'le',
  'al',
  'lo',
  'su',
  'mi',
  'si',
  'no',
  'un',
])

function isKnownWord(token: string): boolean {
  if (CONTENT_WORDS.has(token) || WEAK_WORDS.has(token)) return true
  if (token.length >= 5 && token.endsWith('s') && CONTENT_WORDS.has(token.slice(0, -1))) {
    return true
  }
  if (token.length >= 6 && token.endsWith('es') && CONTENT_WORDS.has(token.slice(0, -2))) {
    return true
  }
  return false
}

const SHORT_ALPHANUMERIC_TOKEN_RE = /^(?:[a-z]{1,2}\d|\d[a-z]|mp[34]|b2b)$/

function insertDigitBoundaries(text: string): string {
  // Keep short alphanumeric identifiers intact ("d1", "ps5", "4k", "5g", "mp3")
  // while still splitting glued words/amounts ("gaste45mil", "3millones", "a1b2c").
  return text
    .split(' ')
    .map((token) =>
      SHORT_ALPHANUMERIC_TOKEN_RE.test(token)
        ? token
        : token.replace(/([a-z])(?=[0-9])|([0-9])(?=[a-z])/g, '$& '),
    )
    .join(' ')
}

function segmentToken(token: string, depth = 0): string[] | null {
  if (isKnownWord(token)) return [token]
  if (depth >= 6 || token.length < 5) return null

  for (const prefix of PREFIX_BUCKETS.get(token[0] ?? '') ?? EMPTY_WORDS) {
    if (!token.startsWith(prefix)) continue
    if (NON_GLUED_WEAK_PREFIXES.has(prefix)) continue
    const rest = token.slice(prefix.length)
    if (rest.length < 2) continue

    const remainder = segmentToken(rest, depth + 1)
    if (!remainder) continue
    if (remainder.length === 1 && NON_GLUED_TRAILING_WEAK.has(remainder[0]!)) continue

    const strong = STRONG_WORDS.has(prefix)
    const prefixIsContent = CONTENT_WORDS.has(prefix)
    const remainderHasContent = remainder.some(
      (part) => CONTENT_WORDS.has(part) || KIND_PHRASE_WORDS_ANY.has(part),
    )
    if (strong || prefixIsContent || remainderHasContent) {
      return [prefix, ...remainder]
    }
  }

  return segmentAfterKind(token, depth)
}

function segmentRestAfterKind(rest: string, depth: number): string[] | null {
  const normal = segmentToken(rest, depth)
  if (normal && !(normal.length === 1 && NON_GLUED_TRAILING_WEAK.has(normal[0]!))) {
    return normal
  }

  for (const article of KIND_REST_ARTICLES) {
    if (!rest.startsWith(article)) continue
    const tail = rest.slice(article.length)
    if (tail.length >= 3 && /^[a-z]+$/.test(tail)) {
      return [article, tail]
    }
  }

  return null
}

function segmentAfterKind(token: string, depth: number): string[] | null {
  if (depth >= 6 || token.length < 5) return null

  const kindPrefixes = KIND_PREFIX_BUCKETS.get(token[0] ?? '') ?? EMPTY_WORDS
  for (const kind of kindPrefixes) {
    if (!token.startsWith(kind)) continue
    const rest = token.slice(kind.length)
    if (rest.length < 2) continue
    const parts = segmentRestAfterKind(rest, depth + 1)
    if (parts) return [kind, ...parts]
  }

  for (const kind of kindPrefixes) {
    for (let length = kind.length - 1; length <= kind.length + 1; length += 1) {
      if (length < 4 || length >= token.length) continue
      const prefix = token.slice(0, length)
      if (!isOneEditMatch(prefix, kind)) continue
      const rest = token.slice(length)
      const parts = segmentRestAfterKind(rest, depth + 1)
      if (parts) return [prefix, ...parts]
    }
  }

  return null
}

/**
 * Repairs the two glued-word patterns people type on mobile: words joined to
 * numbers ("gaste45mil") and function words joined to the next word
 * ("pagueelarriendo"). Unknown tokens are left untouched.
 */
export function segmentGluedText(text: string): string {
  if (text === '') return text

  return insertDigitBoundaries(text)
    .split(' ')
    .map((token) => {
      if (token.length < 5) return token
      const parts = segmentToken(token)
      return parts ? parts.join(' ') : token
    })
    .join(' ')
}
