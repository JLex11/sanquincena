import type { Pocket } from '../../domain/types'

export function pocketDistribution(active: readonly Pocket[], selectedId?: string) {
  const positive = active.filter((p) => p.balance > 0)
  if (active.length < 2 || !positive.length) return null
  const total = positive.reduce((sum, p) => sum + p.balance, 0)
  const basis = active.some((p) => p.balance < 0) ? 'de los saldos positivos' : 'del saldo'
  const segments = positive.map(({ id, name, balance }) => {
    const percent = (balance / total) * 100
    const share =
      percent < 0.1
        ? '<0,1 %'
        : positive.length > 1 && percent >= 99.95
          ? '>99,9 %'
          : `${Number(percent.toFixed(1)).toString().replace('.', ',')} %`
    return { id, name, balance, share, basis }
  })
  const selected = segments.find((p) => p.id === selectedId)
  return { segments, selected }
}
