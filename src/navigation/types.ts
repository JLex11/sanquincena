export type { StackNavigationProp, TabNavigationProp } from 'nitro-ui-navigation'

export type ScreenRouteProp<
  ParamList extends Record<string, object | undefined>,
  RouteName extends keyof ParamList & string,
> = {
  readonly key: string
  readonly name: RouteName
} & (undefined extends ParamList[RouteName]
  ? { readonly params?: ParamList[RouteName] }
  : { readonly params: ParamList[RouteName] })

import type { MovementDraft } from '../domain/chat/types'

export type RootStackParamList = {
  MainTabs: undefined
  PerfilConfig: undefined
  RespaldoJsonSheet: undefined
  Asistente: undefined
  // Add forms live on the root stack so any tab can open them.
  MovimientoFormSheet: { ruleId?: string; draft?: MovementDraft }
  DeudaFormSheet: { debtId?: string }
  PorCobrarFormSheet: { receivableId?: string }
  TransferirBolsillosSheet: undefined
}

export type RootTabParamList = {
  ResumenTab: undefined
  TimelineTab: undefined
  DebtsTab: undefined
  MovementsTab: undefined
}

export type ResumenStackParamList = {
  ResumenHome: undefined
  AjustarSaldoSheet: undefined
  EditarPisoSheet: undefined
  WhatIfSheet: undefined
}

export type TimelineStackParamList = {
  LineaTemporalHome: undefined
  MovimientoDetalle: { occurrenceKey: string }
  ExcepcionPuntualSheet: { ruleId: string; originalDateISO: string }
}

export type DebtsStackParamList = {
  DeudasHome: undefined
  DeudaDetalle: { debtId: string }
  SimularAbonoSheet: { debtId: string }
}

export type MovementsStackParamList = {
  MovimientosHome: undefined
  ConfigurarBolsilloSheet: undefined
}
