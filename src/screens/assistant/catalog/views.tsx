import { View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { Button } from '../../../components/ui'
import type {
  MetricAnswerData,
  PresentationBlock,
  PresentationSpec,
  ResolvedAnswerView,
  ViewAnswerMap,
  ViewId,
} from '../../../domain/assistantViews'
import {
  composeCompound,
  resolveAnswerView,
  resolvePresentation,
} from '../../../domain/assistantViews'
import type { Debt } from '../../../domain/types'
import { useTheme } from '../../../theme/tokens'
import { InteractiveBalanceAnswer } from '../components/answer/BalanceMetricBody'
import { BreakdownAnswer } from '../components/answer/BreakdownAnswer'
import { ClarifyAnswer } from '../components/answer/ClarifyAnswer'
import { ComparisonAnswer } from '../components/answer/ComparisonAnswer'
import { CompoundAnswer } from '../components/answer/CompoundAnswer'
import { DebtsAnswer } from '../components/answer/DebtsAnswer'
import { EventsAnswer } from '../components/answer/EventsAnswer'
import {
  AffordabilityAnswerCard,
  IncomeSplitAnswerCard,
  NetWorthAnswerCard,
  RateComparisonAnswerCard,
} from '../components/answer/InsightAnswerCards'
import { AnswerPulseContext, MetricAnswer } from '../components/answer/MetricAnswer'
import { ProjectionAnswer } from '../components/answer/ProjectionAnswer'
import { ReceivablesAnswer } from '../components/answer/ReceivablesAnswer'
import { InteractiveSimulationAnswer } from '../components/answer/SimulationMetricBody'
import { TrendAnswer } from '../components/answer/TrendAnswer'
import { InboxAnswer, ReceiptsAnswer } from '../components/answer/TriageAnswers'
import type { AnswerHandlers } from '../components/answer/types'
import type { AnswerLinkNode, AnswerLinkSpec } from './sessionPolicy'

export interface AnswerViewEnvironment {
  handlers: AnswerHandlers
  debts?: readonly Debt[]
  todayISO?: string
  readOnly?: boolean
}

export interface AnswerViewProps<K extends ViewId> extends AnswerViewEnvironment {
  answer: ViewAnswerMap[K]
  blocks: readonly PresentationBlock[]
}

export type AnswerViewRenderer<K extends ViewId> = (props: AnswerViewProps<K>) => ReactNode

export type AnswerViewRegistry = {
  readonly [K in ViewId]: AnswerViewRenderer<K>
}

type MetricViewProps = {
  answer: MetricAnswerData
  blocks: readonly PresentationBlock[]
  handlers: AnswerHandlers
  todayISO?: string
}

function renderMetric({ answer, handlers, todayISO, blocks }: MetricViewProps): ReactNode {
  return (
    <MetricAnswer
      answer={answer}
      todayISO={todayISO}
      blocks={blocks}
      onSuggestion={handlers.onSuggestion}
      onOpenFilter={handlers.onOpenFilter}
    />
  )
}

const ANSWER_VIEW_REGISTRY: AnswerViewRegistry = {
  'answer.compound': ({ answer, handlers, blocks, debts, todayISO, readOnly }) => (
    <CompoundAnswer
      answer={answer}
      model={composeCompound(answer).model}
      blocks={blocks}
      renderSection={(section) => {
        const view = resolveAnswerView(section)
        // A section has no independent turn for suggestions, payments or undo.
        const { onOpenFilter, onOpenInbox, onOpenReceipt, onOpenReceipts } = handlers
        const spec = resolvePresentation(view, { readOnly, filter: !!onOpenFilter })
        return renderAnswerView(
          view,
          {
            handlers: { onOpenFilter, onOpenInbox, onOpenReceipt, onOpenReceipts },
            debts,
            todayISO,
            readOnly,
          },
          spec,
        )
      }}
    />
  ),
  'answer.metric.generic': renderMetric,
  'answer.metric.tool': renderMetric,
  'answer.metric.vehicle': renderMetric,
  'answer.metric.goals': renderMetric,
  'answer.metric.balance': (props) =>
    props.blocks[0]?.source === 'balance.selection' ? (
      <AnswerPulseContext.Consumer>
        {(pulseEnabled) => (
          <InteractiveBalanceAnswer
            answer={props.answer}
            rows={props.answer.detail.rows}
            blocks={props.blocks}
            pulseEnabled={pulseEnabled}
          />
        )}
      </AnswerPulseContext.Consumer>
    ) : (
      renderMetric(props)
    ),
  'answer.metric.movements': renderMetric,
  'answer.metric.available': renderMetric,
  'answer.metric.briefing': renderMetric,
  'answer.metric.simulation': (props) => {
    const params = props.answer.detail.params
    return props.blocks[0]?.source === 'answer.native' && params ? (
      <AnswerPulseContext.Consumer>
        {(pulseEnabled) => (
          <InteractiveSimulationAnswer
            params={params}
            debts={props.debts}
            todayISO={props.todayISO}
            pulseEnabled={pulseEnabled}
          />
        )}
      </AnswerPulseContext.Consumer>
    ) : (
      renderMetric(props)
    )
  },
  'answer.metric.affordability': ({ answer, readOnly }) => (
    <AnswerPulseContext.Consumer>
      {(pulseEnabled) => (
        <AffordabilityAnswerCard answer={answer} readOnly={readOnly} pulseEnabled={pulseEnabled} />
      )}
    </AnswerPulseContext.Consumer>
  ),
  'answer.metric.net_worth': ({ answer, readOnly, blocks }) => (
    <AnswerPulseContext.Consumer>
      {(pulseEnabled) => (
        <NetWorthAnswerCard
          answer={answer}
          readOnly={readOnly}
          blocks={blocks}
          pulseEnabled={pulseEnabled}
        />
      )}
    </AnswerPulseContext.Consumer>
  ),
  'answer.metric.rate_comparison': ({ answer, blocks }) => (
    <RateComparisonAnswerCard answer={answer} blocks={blocks} />
  ),
  'answer.metric.income_split': ({ answer, readOnly, blocks }) => (
    <AnswerPulseContext.Consumer>
      {(pulseEnabled) => (
        <IncomeSplitAnswerCard
          answer={answer}
          readOnly={readOnly}
          blocks={blocks}
          pulseEnabled={pulseEnabled}
        />
      )}
    </AnswerPulseContext.Consumer>
  ),
  'answer.breakdown': ({ answer, handlers, todayISO }) => (
    <BreakdownAnswer
      answer={answer}
      todayISO={todayISO}
      onSuggestion={handlers.onSuggestion}
      onOpenFilter={handlers.onOpenFilter}
    />
  ),
  'answer.trend': ({ answer, handlers, todayISO }) => (
    <TrendAnswer
      answer={answer}
      todayISO={todayISO}
      onSuggestion={handlers.onSuggestion}
      onOpenFilter={handlers.onOpenFilter}
    />
  ),
  'answer.comparison': ({ answer, handlers }) => (
    <ComparisonAnswer
      answer={answer}
      onSuggestion={handlers.onSuggestion}
      onOpenFilter={handlers.onOpenFilter}
    />
  ),
  'answer.events': ({ answer, handlers, todayISO }) => (
    <EventsAnswer
      answer={answer}
      todayISO={todayISO}
      onSuggestion={handlers.onSuggestion}
      onOpenFilter={handlers.onOpenFilter}
      onMarkPaid={handlers.onMarkPaid}
      onUndoEventPaid={handlers.onUndoEventPaid}
      inlinePaidKeys={handlers.inlinePaidKeys}
    />
  ),
  'answer.projection': ({ answer, readOnly }) => (
    <ProjectionAnswer answer={answer} readOnly={readOnly} />
  ),
  'answer.debts': ({ answer, handlers, debts, todayISO, readOnly }) => (
    <DebtsAnswer
      answer={answer}
      onPayDebt={handlers.onPayDebt}
      inlineDebtPayment={handlers.inlineDebtPayment}
      onUndoDebtPayment={handlers.onUndoDebtPayment}
      debts={debts}
      todayISO={todayISO}
      readOnly={readOnly}
    />
  ),
  'answer.receivables': ({ answer, handlers }) => (
    <ReceivablesAnswer
      answer={answer}
      onCollectReceivable={handlers.onCollectReceivable}
      inlineCollections={handlers.inlineCollections}
      onUndoReceivable={handlers.onUndoReceivable}
    />
  ),
  'answer.inbox': ({ answer, handlers }) => (
    <InboxAnswer answer={answer} onOpenInbox={handlers.onOpenInbox} />
  ),
  'answer.receipts': ({ answer, handlers }) => (
    <ReceiptsAnswer
      answer={answer}
      onOpenReceipts={handlers.onOpenReceipts}
      onOpenReceipt={handlers.onOpenReceipt}
    />
  ),
  'answer.clarify': ({ answer, handlers }) => (
    <ClarifyAnswer
      answer={answer}
      onSuggestion={handlers.onSuggestion}
      onOpenFilter={handlers.onOpenFilter}
    />
  ),
}

function renderResolvedAnswerView<K extends ViewId>(
  view: { id: K; answer: ViewAnswerMap[K] },
  environment: AnswerViewEnvironment,
  blocks: readonly PresentationBlock[],
): ReactNode {
  const render = ANSWER_VIEW_REGISTRY[view.id]
  return render({ ...environment, answer: view.answer, blocks })
}

/** Dispatches a resolved answer to its typed presentation recipe. */
export function renderAnswerView(
  view: ResolvedAnswerView,
  environment: AnswerViewEnvironment,
  spec: PresentationSpec,
): ReactNode {
  return renderResolvedAnswerView(view, environment, spec.blocks)
}

function ActionLinkButton({ link }: { link: AnswerLinkSpec }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      title={link.title}
      {...(link.accessibilityLabel !== undefined
        ? { accessibilityLabel: link.accessibilityLabel }
        : {})}
      {...(link.layout === 'start' ? { layout: { alignSelf: 'flex-start' as const } } : {})}
      onPress={link.onPress}
    />
  )
}

/** Renders the ordered post-card links produced by the session policy. */
export function AnswerActionLinks({ nodes }: { nodes: readonly AnswerLinkNode[] }) {
  const { spacing } = useTheme()
  if (nodes.length === 0) return null
  return (
    <>
      {nodes.map((node) =>
        node.kind === 'row' ? (
          <View key={node.key} layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {node.links.map((link) => (
              <ActionLinkButton key={`${link.action}-${link.title}`} link={link} />
            ))}
          </View>
        ) : (
          <ActionLinkButton key={node.key} link={node.link} />
        ),
      )}
    </>
  )
}
