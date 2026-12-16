/** Shared with history recovery for queries saved before dailySpending existed. */
export function asksForDailySpending(normalized: string) {
  return /\b(hoy|gastar ahora|diari[oa]|al dia|por dia|cada dia)\b/.test(normalized)
}
