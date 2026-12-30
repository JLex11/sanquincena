import type { DestinationId, DestinationParamsMap } from '../../../domain/assistantActions'
import type { AnswerFilter, ToolReview, ToolTopic } from '../../../domain/chat/query/types'
import { markExplicitSubPageNavigation } from '../../../navigation/tabReset'
import type { RootStackParamList, StackNavigationProp } from '../../../navigation/types'
import { answerFilterToTimelineParams } from '../assistantFilterLink'
import { findToolTopic, type ToolTopicDestination } from './toolTopics'

export type AssistantNavigation = StackNavigationProp<RootStackParamList>

type Tab = 'HoyTab' | 'PlanTab' | 'PlataTab'
type TabScreen =
  | 'HoyHome'
  | 'PlanHome'
  | 'DeudasHome'
  | 'DeudaPlanSheet'
  | 'WhatIfSheet'
  | 'CreditSimulatorSheet'
  | 'EditarPisoSheet'
  | 'MiMotoHome'
  | 'MetasHome'
  | 'NominaEquipoHome'
  | 'MovimientosHome'
  | 'ControlSheet'

export interface AssistantNavigationAdapter {
  /** Executes a logical destination from the assistant catalog. */
  go<K extends DestinationId>(destination: K, params: DestinationParamsMap[K]): void
  /** Opens a tool topic, prioritizing an explicit review payload. */
  openTool(topic: ToolTopic, review?: ToolReview): void
}

export interface AssistantNavigationOptions {
  blurInput?: () => void
}

export function createAssistantNavigationAdapter(
  navigation: AssistantNavigation,
  options: AssistantNavigationOptions = {},
): AssistantNavigationAdapter {
  const blurInput = () => options.blurInput?.()

  const openTab = (
    tab: Tab,
    screen: TabScreen,
    pop = true,
    params?: { section: 'subscriptions' },
  ) => {
    blurInput()
    markExplicitSubPageNavigation()
    const target = {
      screen: tab,
      params: {
        screen,
        initial: false,
        ...(pop ? { pop: true } : {}),
        ...(params ? { params } : {}),
      },
    }
    navigation.navigate('MainTabs', target)
  }

  const destinations: {
    readonly [K in DestinationId]: (params: DestinationParamsMap[K]) => void
  } = {
    'timeline.filter': (filter: AnswerFilter) => {
      blurInput()
      const navigateNested = navigation.navigate as unknown as (
        name: string,
        params: unknown,
      ) => void
      markExplicitSubPageNavigation()
      navigateNested('MainTabs', {
        screen: 'PlanTab',
        params: {
          screen: 'LineaTemporalHome',
          initial: false,
          pop: true,
          params: {
            ...answerFilterToTimelineParams(filter),
            linkId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          },
        },
      })
    },
    'inbox.sheet': () => {
      navigation.navigate('BandejaSheet')
    },
    'receipts.comprobantes': () => {
      navigation.navigate('Comprobantes')
    },
    'receipt.review': (itemId) => {
      navigation.navigate('ComprobanteReviewSheet', { itemId })
    },
    'plan.debts': () => openTab('PlanTab', 'DeudasHome'),
    'plan.debt_plan': () => openTab('PlanTab', 'DeudaPlanSheet'),
    'plan.what_if': () => openTab('PlanTab', 'WhatIfSheet'),
    'plan.home': () => openTab('PlanTab', 'PlanHome'),
    'plan.credit_simulator': () => openTab('PlanTab', 'CreditSimulatorSheet'),
    'plan.floor': () => openTab('PlanTab', 'EditarPisoSheet'),
    'plan.moto': () => openTab('PlanTab', 'MiMotoHome'),
    'plan.goals': () => openTab('PlanTab', 'MetasHome'),
    'plan.business_payroll': () => openTab('PlanTab', 'NominaEquipoHome'),
    'plata.movements': () => openTab('PlataTab', 'MovimientosHome'),
    'plata.control': () => openTab('PlataTab', 'ControlSheet'),
    'plata.subscriptions': () =>
      openTab('PlataTab', 'ControlSheet', true, { section: 'subscriptions' }),
    'hoy.home': () => openTab('HoyTab', 'HoyHome'),
    'tool.goal_form': (review) => {
      blurInput()
      navigation.navigate('MetaFormSheet', { goalId: review.goalId, prefill: review.prefill })
    },
    'tool.allocation_form': (review) => {
      blurInput()
      if (review === undefined) {
        navigation.navigate('PlanPrimaSheet')
      } else {
        navigation.navigate('PlanPrimaSheet', review)
      }
    },
    'tool.net_salary': () => {
      blurInput()
      navigation.navigate('SalarioNetoSheet')
    },
    'tool.overtime': () => {
      blurInput()
      navigation.navigate('HorasExtraSheet')
    },
    'tool.settlement': () => {
      blurInput()
      navigation.navigate('LiquidacionSheet')
    },
    'tool.vacation': () => {
      blurInput()
      navigation.navigate('VacacionesSheet')
    },
    'tool.benefits': () => {
      blurInput()
      navigation.navigate('Prestaciones')
    },
    'sheet.debt_form': ({ prefill }) => {
      navigation.navigate('DeudaFormSheet', prefill !== undefined ? { prefill } : {})
    },
    'sheet.receivable_form': ({ prefill }) => {
      navigation.navigate('PorCobrarFormSheet', prefill !== undefined ? { prefill } : {})
    },
    'sheet.transfer_pockets': ({ prefill }) => {
      navigation.navigate('TransferirBolsillosSheet', { prefill })
    },
  }

  const go = <K extends DestinationId>(destination: K, params: DestinationParamsMap[K]): void => {
    destinations[destination](params)
  }

  const openToolDestination = (
    destination: ToolTopicDestination,
    params?: Extract<ToolReview, { kind: 'allocation' }>,
  ) => {
    if (destination === 'tool.allocation_form') {
      go(destination, params)
      return
    }
    go(destination, undefined)
  }

  return {
    go,
    openTool(topic, review) {
      if (review?.kind === 'goal') {
        go('tool.goal_form', review)
        return
      }
      if (review?.kind === 'allocation') {
        go('tool.allocation_form', review)
        return
      }
      const spec = findToolTopic(topic)
      if (spec === undefined) return
      openToolDestination(spec.destination)
    },
  }
}
