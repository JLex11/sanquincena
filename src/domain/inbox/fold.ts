// Length-preserving fold: every code unit in the input keeps its offset, so
// regex spans map directly to the original body. This is deliberately different
// from chat/normalize.ts, which drops punctuation such as * / - : and therefore
// destroys card masks, dates and times in bank messages.
const ACCENT_FOLD: Record<string, string> = {
  á: 'a',
  é: 'e',
  í: 'i',
  ó: 'o',
  ú: 'u',
  ü: 'u',
  ñ: 'n',
  à: 'a',
  è: 'e',
  ì: 'i',
  ò: 'o',
  ù: 'u',
  â: 'a',
  ê: 'e',
  î: 'i',
  ô: 'o',
  û: 'u',
}

export function foldMessage(text: string): string {
  let out = ''
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code < 128) {
      // ASCII fast path: only uppercase letters need remapping.
      out += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : text[index]
      continue
    }
    const char = text[index]!
    const lower = char.toLowerCase()
    if (lower.length !== 1) {
      out += char
      continue
    }
    out += ACCENT_FOLD[lower] ?? lower
  }
  return out
}
