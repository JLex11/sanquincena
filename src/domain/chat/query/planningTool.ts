import { daysInMonth, formatCOP, formatSpanishDate } from '../../format'
import type { FinancialState } from '../../types'
import { parseAmounts } from '../amounts'
import { parseDates } from '../dates'
import { normalizeText, toOriginalSpan } from '../normalize'
import type { ChatAnswer, QuerySpec, ToolReview } from './types'

function ask(title: string, body: string, review?: ToolReview): ChatAnswer {
  return { kind: 'clarify', title, body, suggestions: [], review }
}

function named<T>(items: T[], label: (item: T) => string, text: string) {
  const matches = items.filter((item) =>
    (' ' + text + ' ').includes(' ' + normalizeText(label(item)).text + ' '),
  )
  return matches.length === 1 ? matches[0] : undefined
}

function allocation(text: string, state: FinancialState): ChatAnswer {
  // Keep separators between allocations distinct from thousands separators.
  const clean = normalizeText(text.replace(/[,;:]\s+/g, ' y ')).text
  const amounts = parseAmounts(clean)
  const total = amounts[0]
  const help =
    'Indica el ingreso primero y luego cada destino. Por ejemplo, «Reparte un millón, 300 mil a deuda y 200 mil a mi meta».'
  if (!total || total.ambiguous || total.value <= 0 || /%|por ciento/.test(text))
    return ask('¿Cuánto recibiste en pesos?', help, { kind: 'allocation' })
  const review: Extract<ToolReview, { kind: 'allocation' }> = {
    kind: 'allocation',
    amount: total.value,
  }
  const rows: { label: string; amount: number }[] = []
  const debts = state.debts.filter((d) => d.active && d.balance > 0)
  const goals = (state.goals ?? []).filter((g) => g.status === 'active')
  const unclear = () =>
    ask('Revisa el reparto', help + ' Elige el destino y el monto en el formulario.', {
      kind: 'allocation',
      amount: total.value,
    })
  for (let i = 1; i < amounts.length; i++) {
    const part = amounts[i]!
    if (part.ambiguous || part.value <= 0) return unclear()
    const target = clean.slice(part.end, amounts[i + 1]?.start).trim()
    const debt = named(debts, (d) => d.name, target)
    const goal = named(goals, (g) => g.title, target)
    const toDebt = !!debt || /\b(?:deuda|tarjeta|credito|prestamo)\b/.test(target)
    const toGoal = !!goal || /\b(?:meta|ahorro|ahorrar)\b/.test(target)
    if (toDebt === toGoal) return unclear()
    if (toDebt) {
      const item =
        debt ??
        (debts.length === 1 &&
        /^(?:(?:a|para|en) )?(?:(?:mi|la) )?(?:deuda|tarjeta|credito|prestamo)(?: y)?$/.test(target)
          ? debts[0]
          : undefined)
      if (!item || review.debtId) return unclear()
      review.debtId = item.id
      review.debtAmount = part.value
      rows.push({ label: item.name, amount: Math.min(Math.round(item.balance), part.value) })
    } else {
      const item =
        goal ??
        (goals.length === 1 &&
        /^(?:(?:a|para|en) )?(?:(?:mi|la) )?(?:meta|ahorro|ahorrar)(?: y)?$/.test(target)
          ? goals[0]
          : undefined)
      if (!item || review.goalId) return unclear()
      review.goalId = item.id
      review.goalAmount = part.value
      rows.push({ label: item.title, amount: part.value })
    }
  }
  if ((review.debtAmount ?? 0) + (review.goalAmount ?? 0) > total.value)
    return ask('El reparto supera el ingreso', help)
  const kept = total.value - rows.reduce((n, row) => n + row.amount, 0)
  return {
    kind: 'metric',
    title: rows.length ? 'Queda en tu cuenta' : 'Ingreso por repartir',
    amount: kept,
    overline: 'Simulación',
    caption: rows.length
      ? 'El abono se limita al saldo de la deuda. Confirma solo si aún no registraste este ingreso.'
      : 'Puedes elegir cuánto destinar a una deuda, cuánto ahorrar y cuánto conservar. Confirma solo si el ingreso es nuevo.',
    secondary: rows.length ? { label: 'Ingreso extra', amount: total.value } : undefined,
    detail: { kind: 'tool', rows },
    filter: {},
    review,
  }
}

function goalRequest(
  raw: string,
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
): ChatAnswer {
  const creating = spec.topic === 'goal_create'
  raw = raw.replace(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/g, (_, day, month, year) =>
    [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-'),
  )
  const iso = raw.match(/\b(\d{4})-(\d\d)-(\d\d)\b/)
  if (
    iso &&
    (+iso[2]! < 1 || +iso[2]! > 12 || +iso[3]! < 1 || +iso[3]! > daysInMonth(+iso[1]!, +iso[2]!))
  )
    return ask('Fecha inválida', 'Indica el día, mes y año de tu meta.')
  const source = iso ? raw.replace(iso[0], ' ') : raw
  const norm = normalizeText(source)
  const text = norm.text
  const dates = parseDates(text, todayISO)
  const amounts = parseAmounts(text).filter(
    (a) => !dates.some((d) => a.start < d.end && a.end > d.start),
  )
  if (
    amounts.length > 1 ||
    dates.length + Number(!!iso) > 1 ||
    amounts[0]?.ambiguous ||
    /%/.test(raw)
  )
    return ask(
      'Aclara el objetivo',
      'Escribe un único monto en pesos y, si quieres, una fecha completa.',
    )
  const amount = amounts[0]
  let targetDateISO = iso?.[0] ?? dates[0]?.dateISO
  const statedDay = dates[0]?.raw.match(/^(?:el )?(\d{1,2}) de /)?.[1]
  if (statedDay && Number(statedDay) !== Number(targetDateISO?.slice(-2)))
    return ask('Fecha inválida', 'Revisa el día y el mes de la fecha objetivo.')
  if (
    !iso &&
    targetDateISO &&
    targetDateISO < todayISO &&
    dates[0]?.precision === 'exact' &&
    !/\b\d{4}\b/.test(dates[0].raw)
  ) {
    const year = Number(todayISO.slice(0, 4)) + 1
    targetDateISO = String(year) + targetDateISO.slice(4)
  }
  if (targetDateISO && targetDateISO < todayISO)
    return ask('La fecha ya pasó', 'Indica una fecha futura para la meta.')
  if (
    targetDateISO &&
    Number(targetDateISO.slice(-2)) >
      daysInMonth(Number(targetDateISO.slice(0, 4)), Number(targetDateISO.slice(5, 7)))
  )
    return ask('Fecha inválida', 'Revisa el día y el mes de la fecha objetivo.')
  const fields = { targetAmount: amount?.value, targetDateISO }
  const titleFrom = (name: string) => {
    const start = text.lastIndexOf(name)
    const span = toOriginalSpan(norm, { start, end: start + name.length })
    return source.slice(span.start, span.end)
  }
  if (creating) {
    let title = text.includes('meta')
      ? text.slice(text.indexOf('meta') + 4)
      : (text.split('ahorrar ')[1] ?? '')
    for (const token of [dates[0], amount])
      if (token) title = title.replace(text.slice(token.start, token.end), ' ')
    title = title
      .trim()
      .replace(/\s+/g, ' ')
      .replace(
        /^(?:(?:de|del|para|el|por|con|llamada|nombre|ahorro|un|una|monto|objetivo|fecha|pesos)\b *)+/,
        '',
      )
      .replace(/(?: (?:de|por|para|el|al|con|fecha|pesos|hasta|en|monto|objetivo))+$/, '')
    if (
      /\b(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/.test(
        title,
      ) &&
      !targetDateISO
    )
      return ask(
        '¿Qué día quieres alcanzar la meta?',
        'Indica la fecha completa, con día, mes y año.',
      )
    const original = title && text.includes(title) ? titleFrom(title) : undefined
    const prefill = {
      ...fields,
      title: original ? original[0]!.toUpperCase() + original.slice(1) : undefined,
    }
    return ask(
      'Nueva meta',
      [
        prefill.title,
        amount ? formatCOP(amount.value) : 'Completa el monto',
        targetDateISO ? formatSpanishDate(targetDateISO) : 'Sin fecha',
      ]
        .filter(Boolean)
        .join(' · ') + '. Revisa los datos antes de crearla.',
      { kind: 'goal', prefill },
    )
  }
  const active = (state.goals ?? []).filter((g) => g.status === 'active')
  if (!active.length) return ask('Sin metas activas', 'Crea una meta antes de editarla.')
  const rename = /\brenombr\w*|nombre\b/.test(text)
  const newTitle = rename
    ? text
        .split(/\b(?:a|por|como)\b/)
        .slice(1)
        .join(' a ')
        .trim()
    : ''
  const original = rename && newTitle ? text.slice(0, text.lastIndexOf(newTitle)) : text
  const chosen = spec.selectionId
    ? active.find((g) => g.id === spec.selectionId)
    : named(active, (g) => g.title, original)
  if (!chosen)
    return {
      kind: 'clarify',
      title: '¿Qué meta quieres editar?',
      body: 'Elige una de tus metas activas.',
      suggestions: active.map((g) => ({ label: g.title, patch: { selectionId: g.id } })),
    }
  if (chosen.vehicleRuleId)
    return ask(
      'Meta de Mi moto',
      'El monto y el vencimiento se editan en el gasto de la moto para mantenerlos sincronizados.',
    )
  if (
    amount &&
    /\b(?:aumenta|sube|reduce)\b/.test(text) &&
    !/\ba\s*$/.test(text.slice(0, amount.start))
  ) {
    fields.targetAmount = chosen.targetAmount + (/\breduce\b/.test(text) ? -1 : 1) * amount.value
    if (fields.targetAmount <= 0)
      return ask('Revisa el monto', 'El objetivo debe quedar por encima de cero.')
  }
  const prefill = {
    ...fields,
    title: newTitle && text.includes(newTitle) ? titleFrom(newTitle) : undefined,
  }
  return ask(
    'Editar ' + chosen.title,
    [
      prefill.title,
      fields.targetAmount ? formatCOP(fields.targetAmount) : undefined,
      targetDateISO ? formatSpanishDate(targetDateISO) : undefined,
      'Confirma los cambios en la meta.',
    ]
      .filter(Boolean)
      .join(' · '),
    { kind: 'goal', goalId: chosen.id, prefill },
  )
}

export function buildPlanningAnswer(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
): ChatAnswer {
  const raw = spec.toolText ?? ''
  if (
    parseAmounts(normalizeText(raw).text).some(
      (a) => !Number.isSafeInteger(a.value) || a.value <= 0,
    )
  )
    return ask('Revisa los importes', 'Usa valores positivos en pesos enteros.')
  if (/(?:^|[\s$])[-−]\s*\$?\d/.test(raw))
    return ask('Revisa el monto', 'Escribe los importes en pesos y mayores que cero.')
  return spec.topic === 'allocation'
    ? allocation(raw, state)
    : goalRequest(raw, spec, state, todayISO)
}
