import { stripAccents } from './normalize'

// Foreign-currency words/codes. Letters must bound the token, so
// "dolores" does not match "dolar" and "usable" matches no code; digits may
// glue to it instead ("USD50", "50USD" are how people actually type it).
// Multi-word names are listed explicitly ("libras esterlinas" and "pesos
// mexicanos" yes; bare "libras" no, see below).
const FOREIGN_WORD_RE =
  /(?<![a-z])(?:dolares|dolar|euros|euro|yenes|yen|yuanes|yuan|usd|eur|gbp|jpy|libras esterlinas|pesos mexicanos|pesos argentinos|pesos chilenos)(?![a-z])/

// Symbols are unambiguous on their own and may be glued to the amount
// ("€30", "US$100", "U$S 100"), so word boundaries would miss them. The
// "us$"/"u$s" forms still require a token start and a non-letter after.
const FOREIGN_SYMBOL_RE = /(?:(?<![a-z0-9])(?:us\$|u\$s)(?![a-z])|[€£¥])/

/**
 * Returns true when the text mentions a foreign currency (USD, EUR, GBP,
 * JPY or their symbols/Spanish names), as opposed to a COP amount.
 *
 * "libras" is intentionally excluded: in Colombian Spanish it usually means
 * a weight ("2 libras de café"), not pounds sterling.
 */
export function detectForeignCurrency(text: string): boolean {
  // stripAccents applies NFD and removes combining marks; lowercase after,
  // so "dólares" and "dolares" match the same way.
  const normalized = stripAccents(text).toLowerCase()
  return FOREIGN_WORD_RE.test(normalized) || FOREIGN_SYMBOL_RE.test(normalized)
}
