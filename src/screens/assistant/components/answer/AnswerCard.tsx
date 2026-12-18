import type { ChatAnswer } from '../../../../domain/chat/query/types'
import type { Debt } from '../../../../domain/types'
import { BreakdownAnswer } from './BreakdownAnswer'
import { ClarifyAnswer } from './ClarifyAnswer'
import { ComparisonAnswer } from './ComparisonAnswer'
import { DebtsAnswer } from './DebtsAnswer'
import { EventsAnswer } from './EventsAnswer'
import { MetricAnswer } from './MetricAnswer'
import { ProjectionAnswer } from './ProjectionAnswer'
import { ReceivablesAnswer } from './ReceivablesAnswer'
import { TrendAnswer } from './TrendAnswer'
import { InboxAnswer, ReceiptsAnswer } from './TriageAnswers'
import type { AnswerHandlers } from './types'

export interface AnswerCardProps extends AnswerHandlers {
  answer: ChatAnswer
  /** Full debt records for the inline extra-payment estimate, when available. */
  debts?: readonly Debt[]
  /** Reference date for the extra-payment estimate. Defaults to today. */
  todayISO?: string
}

/** The conversation owns the surface and page margins for every answer. */
export function AnswerCard({
  answer,
  onSuggestion,
  onOpenFilter,
  onMarkPaid,
  inlinePaidKeys,
  onCollectReceivable,
  inlineCollections,
  onUndoReceivable,
  onPayDebt,
  inlineDebtPayment,
  onUndoDebtPayment,
  onOpenInbox,
  onOpenReceipts,
  onOpenReceipt,
  debts,
  todayISO,
}: AnswerCardProps) {
  switch (answer.kind) {
    case 'metric':
      return (
        <MetricAnswer
          answer={answer}
          todayISO={todayISO}
          onSuggestion={onSuggestion}
          onOpenFilter={onOpenFilter}
        />
      )
    case 'breakdown':
      return (
        <BreakdownAnswer
          answer={answer}
          todayISO={todayISO}
          onSuggestion={onSuggestion}
          onOpenFilter={onOpenFilter}
        />
      )
    case 'trend':
      return (
        <TrendAnswer
          answer={answer}
          todayISO={todayISO}
          onSuggestion={onSuggestion}
          onOpenFilter={onOpenFilter}
        />
      )
    case 'comparison':
      return (
        <ComparisonAnswer answer={answer} onSuggestion={onSuggestion} onOpenFilter={onOpenFilter} />
      )
    case 'events':
      return (
        <EventsAnswer
          answer={answer}
          todayISO={todayISO}
          onSuggestion={onSuggestion}
          onOpenFilter={onOpenFilter}
          onMarkPaid={onMarkPaid}
          inlinePaidKeys={inlinePaidKeys}
        />
      )
    case 'projection':
      return <ProjectionAnswer answer={answer} />
    case 'debts':
      return (
        <DebtsAnswer
          answer={answer}
          onPayDebt={onPayDebt}
          inlineDebtPayment={inlineDebtPayment}
          onUndoDebtPayment={onUndoDebtPayment}
          debts={debts}
          todayISO={todayISO}
        />
      )
    case 'receivables':
      return (
        <ReceivablesAnswer
          answer={answer}
          onCollectReceivable={onCollectReceivable}
          inlineCollections={inlineCollections}
          onUndoReceivable={onUndoReceivable}
        />
      )
    case 'inbox':
      return <InboxAnswer answer={answer} onOpenInbox={onOpenInbox} />
    case 'receipts':
      return (
        <ReceiptsAnswer
          answer={answer}
          onOpenReceipts={onOpenReceipts}
          onOpenReceipt={onOpenReceipt}
        />
      )
    case 'clarify':
      return (
        <ClarifyAnswer answer={answer} onSuggestion={onSuggestion} onOpenFilter={onOpenFilter} />
      )
  }
}
