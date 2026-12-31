import { type PersonalAlias, resolvePersonalEntityAlias } from '../cloudAssistant/personalAliases'
import { daysInTwelveMonthHorizon } from '../format'
import { projectCashFlow } from '../projection'
import type { Budget, FinancialState, ProjectionResult } from '../types'
import { type ChainedClauseSplit, splitChainedClausesDetailed } from './clauses'
import { isAffirmativeSi, normalizeText } from './normalize'
import { type ParseOptions, parseChatMessage } from './parse'
import { buildBoundAnswer, buildSpecComparison } from './query/engine'
import { parseFollowUp } from './query/followUp'
import { parseQueryPeriod, withPayPeriods } from './query/period'
import { resolveQueryReference } from './query/reference'
import { parseToolQuery } from './query/toolQuery'
import {
  type ChatAnswer,
  MAX_COMPOUND_QUERIES,
  type QueryReferenceKind,
  type QuerySpec,
  type TriageSnapshot,
} from './query/types'
import { resolveCandidates } from './resolve'
import type { SettlementDraft } from './settlement'
import { parseSettlement } from './settlementText'
import type { ChatCandidate, ParseResult } from './types'

export interface InterpretOptions extends ParseOptions {
  pendingSettlement?: SettlementDraft
  payCycleDays?: readonly number[]
  state: FinancialState
  /** Reuse the store's projection; otherwise a 12-month one is computed. */
  projection?: ProjectionResult
  /**
   * Previous query in the conversation. When present, short fragments such as
   * «y el mes pasado» patch it instead of starting a new query.
   */
  lastQuery?: QuerySpec
  /** Most recent queries first; enables «la anterior», «eso» and comparisons. */
  queryHistory?: readonly QuerySpec[]
  /** Monthly budgets (app preferences) for «cómo va mi presupuesto…» queries. */
  budgets?: readonly Budget[]
  /** Pending inbox/receipt items for «mensajes en la bandeja» / «comprobantes por revisar». */
  triage?: TriageSnapshot
}

export interface Interpretation {
  /** Requires a separate, explicit review. Never enters the movement execution path. */
  settlement?: SettlementDraft
  parsed: ParseResult
  /** Candidates already matched against the user's rules and history. */
  candidates: ChatCandidate[]
  /** Query contract resolved from the text, when the intent is a query. */
  query?: QuerySpec
  /** Answer computed from the state, ready to render as a frozen turn. */
  answer?: ChatAnswer
  /** Patch applied to the previous query, when this was a follow-up. */
  followUp?: Partial<QuerySpec>
  /** Set when the text referred to an earlier query instead of a new one. */
  reference?: QueryReferenceKind
  /**
   * Present when the input chained 2+ independent operations (e.g. multiple
   * expenses, income + transfer, or action + query). Each step is interpreted
   * independently in order.
   */
  steps?: Interpretation[]
}

/**
 * Hypothetical/conditional phrasing («si gasto…», «si pago…», «voy a poder…»)
 * must never emit a confirmable candidate: the user is asking about a
 * scenario, not registering a movement.
 */
export function isConditionalStepText(input: string): boolean {
  // "sí, gasté 20 mil…" / "sí gasté 20 mil…" register; only a real
  // conditional ("si gasto 200 mil… cuánto me queda") stays hypothetical.
  if (isAffirmativeSi(input)) return false
  const text = normalizeText(input).text
  return (
    /^\s*(y\s+)?si\b/.test(text) ||
    /\bsi\s+(gasto|gastas|gastaste|pago|pagas|pague|compro|compras|ahorro|ahorras|tengo|me\s+queda|recibo|llego)\b/.test(
      text,
    ) ||
    /\b(voy\s+a\s+poder|podre|podras|podria\s+llegar|que\s+pasa\s+si|en\s+caso\s+de)\b/.test(text)
  )
}

interface StepDedupeKey {
  /** Intent + amounts: the operation skeleton that must also match. */
  base: string
  /**
   * Normalized specific name (debt name, receivable debtor+title, or
   * transfer from>to). Empty when the phrasing names nothing specific
   * ("me prestaron 500k" leaks only the verb), which reaffirms any other
   * phrasing of the same amount.
   */
  name: string
}

// Verb forms the debt handoff can leak as a pseudo-name; they name no
// concrete debt, so they must not distinguish two handoffs.
const NON_SPECIFIC_NAME_TOKENS: ReadonlySet<string> = new Set([
  'me',
  'le',
  'se',
  'su',
  'debo',
  'debe',
  'deben',
  'deuda',
  'deudas',
  'debiendo',
  'quede',
  'quedo',
  'prestaron',
  'presto',
  'prestaba',
  'prestado',
  'prestada',
  'fiaron',
  'fio',
  'encime',
])

function normalizeDedupeName(value: string): string {
  return normalizeText(value)
    .text.split(/\s+/)
    .filter((token) => token.length > 0 && !NON_SPECIFIC_NAME_TOKENS.has(token))
    .join(' ')
}

function stepDedupeKey(step: Interpretation): StepDedupeKey | null {
  const handoff = step.parsed.handoff
  if (handoff !== undefined) {
    // Equivalent handoffs reaffirm each other only when they name the same
    // operation: same intent, same amount and the same normalized specific
    // name ("debo 500 mil de la tarjeta y debo 500 mil al banco" names two
    // different debts, so both survive; "me prestaron 500k y le debo 500k
    // al banco" says one debt twice because the first naming is generic).
    const prefill = handoff.prefill as unknown as Record<string, unknown>
    const amountKey = [prefill.balance ?? prefill.amount ?? '', prefill.monthlyPayment ?? ''].join(
      ':',
    )
    let name = ''
    if (handoff.intent === 'create_debt') {
      name = normalizeDedupeName(String(prefill.name ?? ''))
    } else if (handoff.intent === 'create_receivable') {
      name = normalizeDedupeName(`${String(prefill.debtor ?? '')} ${String(prefill.title ?? '')}`)
    } else if (handoff.intent === 'transfer_pockets') {
      name = `${String(prefill.from ?? '')}>${String(prefill.to ?? '')}`
    }
    return { base: 'handoff:' + handoff.intent + ':' + amountKey, name }
  }
  // Repeated movements written out twice by the user ("gaste 20 mil en
  // almuerzo y gaste 20 mil en almuerzo") are two legitimate steps and are
  // never deduplicated here.
  const top = step.candidates[0]
  if (top !== undefined && top.intent === 'mark_paid') {
    return { base: top.intent + ':' + top.ruleId + ':' + top.occurrenceKey, name: '' }
  }
  if (step.query !== undefined) {
    return {
      base:
        'query:' +
        step.query.kind +
        ':' +
        (step.query.period?.label ?? '') +
        ':' +
        (step.query.movementKind ?? ''),
      name: '',
    }
  }
  return null
}

// The operation splitter requires distinct intents to protect registrations.
// Read-only questions can share an intent and differ only by category or date.
const QUERY_SEPARATOR =
  /[;\n]+|,(?!\d)|[?.](?=\s|¿)|\s+(?:(?:y\s+)?(?:adem[aá]s|tambi[eé]n|luego|despu[eé]s)|y|e)\s+/i

function readClause(part: string, text: string): string {
  if (/^cuanto he gastado\b/.test(text)) return text.replace('he gastado', 'gaste')
  if (/^cuanto he recibido\b/.test(text)) return text.replace('he recibido', 'recibi')
  if (/^cuanto me queda para gastar\b/.test(text))
    return text.replace('me queda para gastar', 'puedo gastar')
  if (/^(?:mis )?cuentas por cobrar$/.test(text)) return 'por cobrar'
  if (/^(?:mis )?(?:proximos pagos|pagos pendientes)$/.test(text)) return 'qué pagos vienen'
  if (/^como estoy de plata (este mes|esta quincena)$/.test(text))
    return text.replace('estoy de plata', 'voy')
  return part
}

function compoundQuestion(
  input: string,
  normalized: string,
  options: InterpretOptions,
  split: ChainedClauseSplit | null,
): QuerySpec | undefined {
  if (
    !QUERY_SEPARATOR.test(input) ||
    isConditionalStepText(input) ||
    /\b(?:compara\w*|versus|vs|contra|entre|frente a|diferencia|registra\w*|anota\w*|transfiere)\b/.test(
      normalized,
    )
  )
    return
  const parts = input
    .split(QUERY_SEPARATOR)
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length < 2) return
  const queries: QuerySpec[] = []
  for (const [index, part] of parts.entries()) {
    const text = normalizeText(part).text
    const previous = queries.at(-1)
    const implicitQuestion =
      previous?.kind === 'movements' &&
      /^(?:gaste|recibi)(?: (?:hoy|ayer|este mes|esta semana|esta quincena|el mes pasado))?$/.test(
        text,
      )
    if (!implicitQuestion && /^(?:pague|abone|cobre|gaste|recibi|compre|paga|cobra)\b/.test(text))
      return
    const clause = implicitQuestion ? `cuánto ${text}` : readClause(part, text)
    const cached = split?.rawClauses[index] === clause ? split.parsedClauses[index] : undefined
    const parsed =
      cached ??
      parseChatMessage(clause, {
        todayISO: options.todayISO,
        pockets: options.state.pockets,
        personalAliases: options.personalAliases,
      })
    let query = parsed.query
    // «Cuánto gasté en comida y en transporte» shares a verb and period.
    if (
      !query &&
      previous?.kind === 'movements' &&
      /^en /.test(text) &&
      !parsed.entities.amounts.length &&
      !parsed.handoff
    ) {
      const patch = parseFollowUp(part, previous, options.todayISO, options.state.pockets)
      if (patch?.category || patch?.period) query = { ...previous, ...patch }
    } else if (parsed.handoff || parsed.candidates.length) return
    if (
      !query ||
      (query.explicitNet && query.kind !== 'net_worth') ||
      query.kind === 'tool' ||
      query.kind === 'compound' ||
      query.kind === 'what_if' ||
      query.compare ||
      query.comparePeriod
    )
      return
    if (queries.length === MAX_COMPOUND_QUERIES) return { kind: 'compound', overflow: true }
    // In «cuánto gasté en comida y cuánto en transporte» the second
    // question already has a filter, but lacks the direction of the movement.
    if (
      previous?.kind === 'movements' &&
      previous.movementKind &&
      query.kind === 'movements' &&
      !query.movementKind &&
      !query.measure &&
      /^cuanto\b/.test(text) &&
      (query.category || parseQueryPeriod(part, options.todayISO))
    ) {
      query = { ...query, movementKind: previous.movementKind }
    }
    if (
      query.movementKind === 'income' &&
      query.category === 'Ingresos' &&
      /^(?:mis )?ingresos(?: |$)/.test(text)
    ) {
      query = { ...query, category: undefined }
    }
    queries.push(query)
  }
  // A single explicit period applies to adjacent movement questions only.
  for (let start = 0; start < queries.length; ) {
    if (queries[start]?.kind !== 'movements') {
      start++
      continue
    }
    let end = start + 1
    while (queries[end]?.kind === 'movements') end++
    if (end - start > 1) {
      const dated = queries
        .slice(start, end)
        .filter((_, i) => parseQueryPeriod(parts[start + i]!, options.todayISO))
      if (dated.length === 1 && dated[0]?.period) {
        for (let i = start; i < end; i++) queries[i] = { ...queries[i]!, period: dated[0].period }
      }
    }
    start = end
  }
  return { kind: 'compound', queries }
}

function applyEntityAliasesToQuery(
  query: QuerySpec,
  aliases: readonly PersonalAlias[] | undefined,
): QuerySpec {
  if (!aliases?.length) return query
  const nextSearch = resolvePersonalEntityAlias(query.search, aliases)
  const nextDebtName = resolvePersonalEntityAlias(query.debtName, aliases)
  if (!nextSearch && !nextDebtName) return query
  return {
    ...query,
    ...(nextSearch ? { search: nextSearch } : {}),
    ...(nextDebtName ? { debtName: nextDebtName } : {}),
  }
}

function interpretSingleMessage(
  input: string,
  options: InterpretOptions,
  preParsed?: ParseResult,
  sharedProjection?: () => ProjectionResult,
): Interpretation {
  const parsed =
    preParsed ??
    parseChatMessage(input, {
      todayISO: options.todayISO,
      pockets: options.state.pockets,
      personalAliases: options.personalAliases,
      activeProfile: options.activeProfile,
    })
  // The 12-month projection is computed at most once per interpret call,
  // even when a chained input is interpreted step by step.
  const projection =
    sharedProjection ??
    (() =>
      options.projection ??
      projectCashFlow(options.state, {
        startDateISO: options.todayISO,
        horizonDays: daysInTwelveMonthHorizon(options.todayISO),
      }))

  // Immediately after a quincena, «la anterior» means the previous pay period.
  // Explicit recall («vuelve a la anterior») still refers to another turn.
  const queryHistory = options.queryHistory ?? (options.lastQuery ? [options.lastQuery] : [])
  const lastQuery =
    options.lastQuery?.kind === 'compound' ? options.lastQuery.queries?.at(-1) : options.lastQuery
  const periodFollowUp =
    lastQuery?.period?.id === 'this_semimonth' &&
    /^(?:y )?(?:la )?(?:pasada|anterior|previa)$/.test(parsed.normalized)
  const reference =
    !periodFollowUp &&
    resolveQueryReference(
      parsed.normalized,
      lastQuery && queryHistory[0]?.kind === 'compound'
        ? [lastQuery, ...queryHistory.slice(1)]
        : queryHistory,
      options.todayISO,
      {
        alreadyNormalized: true,
      },
    )
  if (reference) {
    if (reference.kind === 'recall' || reference.kind === 'events') {
      const query = reference.query
      const answer = buildBoundAnswer(query, options.state, options.todayISO, projection(), {
        payCycleDays: options.payCycleDays,
        budgets: options.budgets,
        triage: options.triage,
      })
      parsed.query = query
      return { parsed, candidates: [], query, answer, reference: reference.kind }
    }

    const answer = buildSpecComparison(
      reference.current,
      reference.previous,
      options.state,
      options.todayISO,
      projection(),
    )
    if (answer) {
      const query = reference.current
      parsed.query = query
      return { parsed, candidates: [], query, answer, reference: reference.kind }
    }
    // An unusable comparison falls through to the normal follow-up handling.
  }

  const followUp =
    lastQuery && parsed.query?.kind !== 'tool' && parsed.query?.kind !== 'compound'
      ? parseFollowUp(
          periodFollowUp ? 'la quincena pasada' : parsed.normalized,
          lastQuery,
          options.todayISO,
          options.state.pockets,
          {
            alreadyNormalized: true,
          },
        )
      : null
  if (lastQuery && followUp) {
    const query = applyEntityAliasesToQuery(
      withPayPeriods(
        {
          ...lastQuery,
          ...(followUp.period ? { compare: undefined, comparePeriod: undefined } : {}),
          ...followUp,
        },
        options.state,
        options.todayISO,
        options.payCycleDays,
      ),
      options.personalAliases,
    )
    const answer = buildBoundAnswer(query, options.state, options.todayISO, projection(), {
      payCycleDays: options.payCycleDays,
      budgets: options.budgets,
      triage: options.triage,
    })
    parsed.query = query
    return { parsed, candidates: [], query, answer, followUp }
  }

  const candidates = isConditionalStepText(input)
    ? []
    : resolveCandidates(parsed.candidates, {
        state: options.state,
        todayISO: options.todayISO,
      })

  if (!parsed.query) return { parsed, candidates }
  parsed.query = applyEntityAliasesToQuery(
    withPayPeriods(parsed.query, options.state, options.todayISO, options.payCycleDays),
    options.personalAliases,
  )

  const answer = buildBoundAnswer(parsed.query, options.state, options.todayISO, projection(), {
    payCycleDays: options.payCycleDays,
    budgets: options.budgets,
    triage: options.triage,
  })
  return { parsed, candidates, query: parsed.query, answer }
}

/**
 * Single entry point for the chat core: text in, ranked executable suggestions
 * and a ready query answer out. Pure and synchronous, so it can run on every
 * keystroke.
 */
export function interpretChatMessage(input: string, options: InterpretOptions): Interpretation {
  // Parts of a comparison or distribution may look like independent transactions.
  const normalized = normalizeText(input).text
  if (parseToolQuery(normalized, input, { activeProfile: options.activeProfile }))
    return interpretSingleMessage(input, options)
  const split = splitChainedClausesDetailed(input, options.todayISO, options.state.pockets)
  const settlement = parseSettlement(
    input,
    options.state,
    options.todayISO,
    options.pendingSettlement,
  )
  // A batch must never turn a collection or a debt payment into an ordinary
  // movement, or silently execute only the other half of the message.
  const mixed = split?.clauses
    .map((text) => parseSettlement(text, options.state, options.todayISO))
    .find(Boolean)
  const draft = settlement ?? mixed
  if (draft) {
    const parsed = parseChatMessage(input, {
      todayISO: options.todayISO,
      pockets: options.state.pockets,
    })
    delete parsed.handoff
    delete parsed.query
    return {
      parsed: {
        ...parsed,
        intent: draft.direction === 'collect' ? 'collect_receivable' : 'pay_debt',
        candidates: [],
        missing: [],
      },
      candidates: [],
      settlement: mixed
        ? { ...draft, issue: 'Escribe el pago o cobro en un mensaje separado.' }
        : draft,
    }
  }
  const compound = compoundQuestion(input, normalized, options, split)
  if (compound) {
    const parsed = parseChatMessage(input, {
      todayISO: options.todayISO,
      pockets: options.state.pockets,
    })
    delete parsed.handoff
    return interpretSingleMessage(input, options, {
      ...parsed,
      intent: 'query_compound',
      query: compound,
      missing: [],
      candidates: [],
    })
  }
  if (split !== null) {
    let sharedProjectionCache: ProjectionResult | undefined
    const sharedProjection = (): ProjectionResult =>
      (sharedProjectionCache ??=
        options.projection ??
        projectCashFlow(options.state, {
          startDateISO: options.todayISO,
          horizonDays: daysInTwelveMonthHorizon(options.todayISO),
        }))
    const steps = split.clauses.map((clause, index) =>
      interpretSingleMessage(
        clause,
        options,
        clause === split.rawClauses[index] ? split.parsedClauses[index] : undefined,
        sharedProjection,
      ),
    )
    // Drop duplicate steps (same intent/amount/label or repeated handoff) and
    // any conditional step, so they never surface as confirmable candidates.
    const seenStepKeys: StepDedupeKey[] = []
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index]!
      if (isConditionalStepText(split.clauses[index] ?? '')) step.candidates = []
      const key = stepDedupeKey(step)
      if (key !== null) {
        // Duplicate only when intent+amount match and the specific names
        // match too — or when either side names nothing specific.
        const duplicate = seenStepKeys.some(
          (seen) =>
            seen.base === key.base &&
            (seen.name === '' || key.name === '' || seen.name === key.name),
        )
        if (duplicate) {
          step.candidates = []
          delete step.parsed.handoff
        } else {
          seenStepKeys.push(key)
        }
      }
    }
    const primary = steps[0]!
    const candidates: ChatCandidate[] = []
    for (let index = 0; index < steps.length; index += 1) {
      const top = steps[index]?.candidates[0]
      if (top) candidates.push({ ...top, id: 's' + String(index + 1) + '-' + top.id })
    }
    const queryStep = steps.find((step) => step.query !== undefined && step.answer !== undefined)
    return {
      parsed: primary.parsed,
      candidates,
      ...(queryStep?.query !== undefined ? { query: queryStep.query } : {}),
      ...(queryStep?.answer !== undefined ? { answer: queryStep.answer } : {}),
      steps,
    }
  }

  return interpretSingleMessage(input, options)
}
/**
 * Pre-warms the lazy tables behind the first chat keystroke (lexicon scans,
 * glued-word segmentation, query period/kind detection) so the first real
 * message does not pay the cold-start cost. Safe to call repeatedly.
 */
const warmupSamples = [
  'cuanto gaste en comida este mes',
  'gaste 50000 en supermercado hoy',
  'cuanto tengo en ahorros',
  'en que gaste la semana pasada',
  'cuantogasteeste mes',
  'cuanto me queda libre hoy',
  'que pagos vienen la proxima semana',
]
let warmedDate: string | undefined

/** Each call runs one sample and returns whether there is more work. */
export function createChatWarmup(todayISO: string) {
  let index = 0
  return () => {
    if (warmedDate === todayISO) return false
    try {
      if (index < warmupSamples.length) {
        parseChatMessage(warmupSamples[index++]!, { todayISO })
        return true
      }
      normalizeText('Cuánto gasté en el supermercado')
      parseQueryPeriod('esta quincena', todayISO)
      parseQueryPeriod('el mes pasado', todayISO)
      parseQueryPeriod('desde el lunes', todayISO)
      warmedDate = todayISO
    } catch {
      // Leave interrupted or failed warmups eligible for a later retry.
    }
    return false
  }
}

export function warmChatEngine(todayISO = new Date().toISOString().slice(0, 10)): void {
  const step = createChatWarmup(todayISO)
  while (step()) {
    // Synchronous callers explicitly request the entire warmup.
  }
}
