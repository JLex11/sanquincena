import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { BreakdownAnswer } from './BreakdownAnswer'
import { ClarifyAnswer } from './ClarifyAnswer'
import { ComparisonAnswer } from './ComparisonAnswer'
import { DebtsAnswer } from './DebtsAnswer'
import { EventsAnswer } from './EventsAnswer'
import { MetricAnswer } from './MetricAnswer'
import { ProjectionAnswer } from './ProjectionAnswer'
import { ReceivablesAnswer } from './ReceivablesAnswer'
import { TrendAnswer } from './TrendAnswer'
import type { AnswerHandlers } from './types'

export interface AnswerCardProps extends AnswerHandlers {
  answer: ChatAnswer
}

/** Pure presentational card for every ChatAnswer kind. */
export function AnswerCard({
  answer,
  onSuggestion,
  onOpenFilter,
  onMarkPaid,
  onCollectReceivable,
  onPayDebt,
}: AnswerCardProps) {
  switch (answer.kind) {
    case 'metric':
      return (
        <MetricAnswer answer={answer} onSuggestion={onSuggestion} onOpenFilter={onOpenFilter} />
      )
    case 'breakdown':
      return <BreakdownAnswer answer={answer} onOpenFilter={onOpenFilter} />
    case 'trend':
      return <TrendAnswer answer={answer} />
    case 'comparison':
      return (
        <ComparisonAnswer answer={answer} onSuggestion={onSuggestion} onOpenFilter={onOpenFilter} />
      )
    case 'events':
      return <EventsAnswer answer={answer} onOpenFilter={onOpenFilter} onMarkPaid={onMarkPaid} />
    case 'projection':
      return <ProjectionAnswer answer={answer} />
    case 'debts':
      return <DebtsAnswer answer={answer} onPayDebt={onPayDebt} />
    case 'receivables':
      return <ReceivablesAnswer answer={answer} onCollectReceivable={onCollectReceivable} />
    case 'clarify':
      return <ClarifyAnswer answer={answer} onSuggestion={onSuggestion} />
  }
}
