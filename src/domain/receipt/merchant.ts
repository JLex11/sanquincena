import { digitsOnly, foldLine, normalizeMerchantName } from './text'

const GENERIC_HEADER =
  /^(?:factura|documento|resoluci[oó]n|dian|nit|cuenta|fecha|hora|caja|vendedor|cliente|direcci[oó]n|tel[eé]fono|tel|cel|email|correo|www|sucursal|punto|pos|recibo|ticket|comprobante|autorizaci[oó]n|total|subtotal|iva|propina|cambio|efectivo|tarjeta|d[eé]bito|cr[eé]dito|transferencia|banco|nequi|daviplata|bancolombia|gracias|bienvenido|atendido|mesa|orden|pedido|items?|art[ií]culos?|cantidad|valor|precio|descuento|ahorro|pago|vuelto|serial|terminal|aprobaci[oó]n|regimen|r[eé]gimen|responsable|actividad|sede|caja|movimientos?|transacciones?|extracto|resumen|estado|periodo|saldo|disponible|balance|cupo)\b/i

const ADDRESS_HEADER =
  /^(?:cl|cll|calle|cra|carrera|kr|av|avenida|diag|diagonal|trans|transversal|autopista|centro comercial|cc|local|torre|edificio|manzana|mz|barrio)\b/i

const CITY_WORDS = new Set([
  'bogota',
  'medellin',
  'cali',
  'barranquilla',
  'cartagena',
  'cucuta',
  'bucaramanga',
  'pereira',
  'manizales',
  'santa marta',
  'ibague',
  'villavicencio',
  'neiva',
  'pasto',
  'armenia',
  'monteria',
  'sincelejo',
  'valledupar',
  'tunja',
  'popayan',
])

export interface MerchantExtraction {
  merchant?: string
  lineIndex?: number
}

export function extractNit(lines: readonly string[]): string | undefined {
  for (const line of lines) {
    const match = /\bNIT\b[^0-9]{0,8}([0-9][0-9.\s-]{5,20})/i.exec(line)
    if (!match?.[1]) continue
    const digits = digitsOnly(match[1])
    if (digits.length >= 6 && digits.length <= 15) return digits
  }
  return undefined
}

function explicitMerchant(lines: readonly string[]): MerchantExtraction {
  const label =
    /\b(?:vendedor|raz[oó]n\s+social|nombre\s+comercial|establecimiento|comercio|negocio)\b\s*[:-]?\s*(.*)$/i
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    const match = label.exec(line)
    if (!match) continue
    const inline = normalizeMerchantName(match[1] ?? '')
    if (inline.length >= 2) return { merchant: inline, lineIndex: index }
    const next = normalizeMerchantName(lines[index + 1] ?? '')
    if (next.length >= 2) return { merchant: next, lineIndex: index + 1 }
  }
  return {}
}

function plausibleMerchant(line: string): boolean {
  const cleaned = normalizeMerchantName(line)
  if (cleaned.length < 2 || cleaned.length > 80) return false
  if (!/[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]/.test(cleaned)) return false
  if (GENERIC_HEADER.test(cleaned) || ADDRESS_HEADER.test(cleaned)) return false
  if (/^\d+$/.test(cleaned)) return false
  if (/\bNIT\b/i.test(cleaned)) return false
  if (/\b\d{1,2}\s*[/-]\s*\d{1,2}\s*[/-]\s*\d{2,4}\b/.test(cleaned)) return false
  // Item lines and truncated captures such as «LECHE 4.500» or «EXITO $ 50»
  // are not merchant names.
  if (/\b(?:COP|\$)\s?\d|\b\d{1,3}(?:[.,]\d{3})+\b/.test(cleaned)) return false
  if (/\s\d{3,}\s*$/.test(cleaned) || /^\d{3,}\s/.test(cleaned)) return false
  if (/^\d{1,2}:\d{2}/.test(cleaned)) return false
  const folded = foldLine(cleaned)
  if (CITY_WORDS.has(folded)) return false
  return true
}

export function extractMerchant(
  lines: readonly string[],
  totalLineIndex: number | undefined,
): MerchantExtraction {
  const explicit = explicitMerchant(lines)
  if (explicit.merchant !== undefined) return explicit

  const limit = Math.min(lines.length, 14)
  for (let index = 0; index < limit; index += 1) {
    if (index === totalLineIndex) continue
    const line = lines[index] ?? ''
    if (!plausibleMerchant(line)) continue
    return { merchant: normalizeMerchantName(line), lineIndex: index }
  }

  return {}
}

export function extractPaymentMethod(text: string, foldedText?: string): string | undefined {
  const folded = foldedText ?? foldLine(text)
  if (/\bnequi\b/.test(folded)) return 'Nequi'
  if (/\bdaviplata\b/.test(folded)) return 'Daviplata'
  if (/\bpse\b/.test(folded)) return 'PSE'
  if (/\btarjeta\s+(?:de\s+)?cr[eé]dito\b|\bcr[eé]dito\b/.test(folded)) return 'Tarjeta crédito'
  if (/\btarjeta\s+(?:de\s+)?d[eé]bito\b|\bd[eé]bito\b/.test(folded)) return 'Tarjeta débito'
  if (/\btransferencia\b/.test(folded)) return 'Transferencia'
  if (/\befectivo\b|\bcontado\b/.test(folded)) return 'Efectivo'
  return undefined
}

/**
 * Last 4 digits explicitly labelled as an account ("cuenta/cta …") on the
 * receipt. Unlike `extractCardLast4`, a bare masked number or a card label
 * does not count: only an account label may identify a pocket.
 */
export function extractAccountLast4(text: string, foldedText?: string): string | undefined {
  const folded = foldedText ?? foldLine(text)
  const labelled =
    /\b(?:cuenta|cta)\b[^\n]{0,40}?\b(?:n[uú]mero|no\.?|#)?\s*[*x#]*\s*(\d{4})\b/.exec(folded)
  return labelled?.[1]
}

export function extractCardLast4(text: string, foldedText?: string): string | undefined {
  const folded = foldedText ?? foldLine(text)
  const masked = /\*{2,}\s*(\d{4})\b/.exec(folded)
  if (masked?.[1]) return masked[1]
  const labelled =
    /\b(?:tarjeta|cuenta|cta)\b[^\n]{0,40}?\b(?:n[uú]mero|no\.?|#)?\s*[*x#]*\s*(\d{4})\b/.exec(
      folded,
    )
  return labelled?.[1]
}
