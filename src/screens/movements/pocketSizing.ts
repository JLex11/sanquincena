// Noto Sans Mono advances 0.6 em per glyph. Include the sign and separators
// in that budget and allow for pixel rounding in native text layout.
export function pocketAmountWidth(amount: string, fontSize: number) {
  return Math.ceil(amount.length * fontSize * 0.63)
}

export function pocketAmountStyle<T extends { fontSize: number }>(
  amount: string,
  width: number,
  styles: readonly T[],
) {
  return (
    styles.find((style) => pocketAmountWidth(amount, style.fontSize) <= width) ??
    styles[styles.length - 1]
  )
}

export function pocketCardWidth(viewport: number, count: number, gap: number, minimum: number) {
  const pair = Math.floor((viewport - gap) / 2)
  if (count <= 2 && pair >= minimum) return Math.min(240, pair)
  // Leave a visible portion of the next pocket, including on narrow phones
  // where the second pocket would otherwise end exactly at the right edge.
  const withPeek = Math.floor((viewport - gap * 2) / 2.25)
  if (count > 2 && withPeek >= minimum) return withPeek
  return Math.max(minimum, Math.floor((viewport - gap) / 1.6))
}
