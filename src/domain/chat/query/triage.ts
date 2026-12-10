import type { AnswerTriageRow, ChatAnswer, TriageSnapshot } from './types'

const MAX_TRIAGE_PREVIEW = 3

function loadingAnswer(title: string, body: string): ChatAnswer {
  return { kind: 'clarify', title, body, suggestions: [] }
}

function buildTriageAnswer(args: {
  kind: 'inbox' | 'receipts'
  title: string
  items: readonly AnswerTriageRow[]
  singular: string
  plural: string
  emptyCaption: string
}): ChatAnswer {
  const sorted = [...args.items].sort((a, b) =>
    a.dateISO < b.dateISO ? 1 : a.dateISO > b.dateISO ? -1 : 0,
  )
  const total = sorted.length
  if (total === 0) {
    return {
      kind: args.kind,
      title: args.title,
      total,
      items: [],
      hasMore: false,
      caption: args.emptyCaption,
    }
  }
  const reviewCount = sorted.filter((item) => item.status === 'review').length
  const noun = total === 1 ? args.singular : args.plural
  const caption =
    reviewCount > 0
      ? `${total} ${noun} por revisar · ${reviewCount} ${reviewCount === 1 ? 'requiere' : 'requieren'} revisión`
      : `${total} ${noun} por revisar`
  return {
    kind: args.kind,
    title: args.title,
    total,
    items: sorted.slice(0, MAX_TRIAGE_PREVIEW),
    hasMore: total > MAX_TRIAGE_PREVIEW,
    caption,
  }
}

/** Pending inbox messages from the triage snapshot; clarify while it loads. */
export function buildInboxAnswer(snapshot: TriageSnapshot | undefined): ChatAnswer {
  if (!snapshot?.inboxLoaded) {
    return loadingAnswer(
      'Bandeja aún no lista',
      'Todavía estoy cargando la bandeja. Inténtalo en unos segundos.',
    )
  }
  return buildTriageAnswer({
    kind: 'inbox',
    title: 'Bandeja',
    items: snapshot.inbox,
    singular: 'mensaje',
    plural: 'mensajes',
    emptyCaption: 'Nada por revisar en la bandeja.',
  })
}

/** Pending receipt scans from the triage snapshot; clarify while they load. */
export function buildReceiptsAnswer(snapshot: TriageSnapshot | undefined): ChatAnswer {
  if (!snapshot?.receiptsLoaded) {
    return loadingAnswer(
      'Comprobantes aún no listos',
      'Todavía estoy cargando los comprobantes. Inténtalo en unos segundos.',
    )
  }
  return buildTriageAnswer({
    kind: 'receipts',
    title: 'Comprobantes por revisar',
    items: snapshot.receipts,
    singular: 'comprobante',
    plural: 'comprobantes',
    emptyCaption: 'Nada por revisar.',
  })
}
