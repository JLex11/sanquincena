import { foldMessage } from '../inbox/fold'

const OCR_DIGIT_MAP: Record<string, string> = {
  O: '0',
  o: '0',
  D: '0',
  Q: '0',
  l: '1',
  I: '1',
  i: '1',
  S: '5',
  s: '5',
  B: '8',
  Z: '2',
  z: '2',
  T: '7',
}

const NUMERIC_TOKEN_RE = /[0-9OoDQlIiSsBZzT.,]+/g
const SPLIT_MONTH_RE =
  /\b(\d{1,2})\s+de\s+(ic|diciem|di|septiem|setiem|octub|octu|noviem)\s+bre\s+de\s+(\d{4})/gi

export function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(cleanLine)
    .filter((line) => line !== '')
}

export function cleanLine(line: string): string {
  return line.replace(/\s+/g, ' ').trim()
}

export function foldLine(line: string): string {
  return foldMessage(line)
}

/**
 * Repairs the classic OCR confusions that appear inside amounts and dates.
 * Only tokens that already contain a digit are touched, so merchant names and
 * labels such as TOTAL stay intact.
 */
export function repairNumericOcr(value: string): string {
  return value.replace(NUMERIC_TOKEN_RE, (token) => {
    const digits = (token.match(/\d/g) ?? []).length
    // Labels such as T0TAL contain a digit by accident (O/0 confusion). Only
    // repair tokens where digits clearly dominate, so the label survives.
    if (digits === 0 || digits / token.length < 0.5) return token
    // Only a leading zero/one confusion is safe to repair. Other leading
    // letters are item codes: turning the S in "S13780-41K00-000" into 5
    // created a phantom $513.780 that could beat the real total.
    if (!/^[0-9OoDQlIi]/.test(token)) return token
    return token.replace(/[OoDQlIiSsBZzT]/g, (char) => OCR_DIGIT_MAP[char] ?? char)
  })
}

function monthForSplitFragment(fragment: string): string {
  switch (fragment.toLowerCase()) {
    case 'septiem':
    case 'setiem':
      return 'septiembre'
    case 'octub':
    case 'octu':
      return 'octubre'
    case 'noviem':
      return 'noviembre'
    default:
      return 'diciembre'
  }
}

/**
 * OCR sometimes splits a month name at the line break, as in «01 de ic» /
 * «bre de 2026» when a marker crosses the date. Joining those fragments back
 * lets the date parser keep the document date instead of falling back to today.
 */
export function repairSplitMonth(text: string): string {
  return text.replace(
    SPLIT_MONTH_RE,
    (_, day: string, fragment: string, year: string) =>
      `${day} de ${monthForSplitFragment(fragment)} de ${year}`,
  )
}

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, '')
}

export function normalizeMerchantName(value: string): string {
  return value
    .replace(/\bNIT\b.*$/i, '')
    .replace(/\b(?:TEL|CEL|TELÉFONO|TELEFONO|DIRECCIÓN|DIRECCION)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:#*-]+|[\s.,;:#*-]+$/g, '')
    .trim()
}

export function merchantKey(value: string | undefined): string {
  return foldMessage(value ?? '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 48)
}

export function looksLikeOcrNoise(lines: readonly string[]): boolean {
  const joined = lines.join('\n')
  const bad = (joined.match(/[|¦�]/g) ?? []).length
  return bad >= 3 || bad / Math.max(1, joined.length) > 0.01
}
