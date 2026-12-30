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

import type { ChatHistoryEntry } from '../domain/chat/session'
import type {
  DebtHandoffPrefill,
  MovementDraft,
  ReceivableHandoffPrefill,
  TransferHandoffPrefill,
} from '../domain/chat/types'
import type { MovementTemplateId } from '../domain/movementTemplates'
import type { PocketId, SimulationPatch, VehicleDocumentKind } from '../domain/types'
import type { VehiclePresetId } from '../domain/vehiclePresets'

export type PerfilTabId = 'perfil' | 'preferencias' | 'captura'

export type RootStackParamList = {
  MainTabs:
    | { screen: keyof RootTabParamList }
    | { screen: 'AsistenteTab'; params: { screen: 'Asistente'; params: AssistantQueryLink } }
    | undefined
  Onboarding: undefined
  MetaFormSheet:
    | {
        goalId?: string
        contribution?: number
        prefill?: { title?: string; targetAmount?: number; targetDateISO?: string }
      }
    | undefined
  PlanPrimaSheet:
    | {
        amount?: number
        debtId?: string
        debtAmount?: number
        goalId?: string
        goalAmount?: number
      }
    | undefined
  MarcarPagoSheet: {
    occurrenceKey: string
    fallbackTitle: string
    fallbackAmount: number
    fallbackDateISO: string
  }
  PagoParcialSheet: { occurrenceKey: string }
  RecordatoriosSheet: undefined
  BancosSheet: undefined
  MensajesSheet: undefined
  DiasPagoSheet: undefined
  AjustarSaldoSheet: { pocketId?: PocketId } | undefined
  PerfilConfig: { tab?: PerfilTabId; assistantFirst?: boolean } | undefined
  RespaldoJsonSheet: undefined
  EjemploSheet: undefined
  AnalizarMensajeSheet: { prefill?: string; inboxItemId?: string } | undefined
  BandejaSheet: undefined
  HistorialAsistenteSheet: {
    entries: ChatHistoryEntry[]
    onResume: (id: string) => void
    onClearAll?: () => void
    onDelete?: (id: string) => void
  }
  Comprobantes: { notice?: string; noticeKind?: 'info' | 'error' } | undefined
  EscanearComprobante: undefined
  ComprobanteReview: { itemId: string }
  ComprobanteReviewSheet: { itemId: string }
  SharedImageDestinationSheet: { itemId: string; preselectedDocument?: boolean }
  // Add forms live on the root stack so any tab can open them.
  MovimientoFormSheet: {
    /** Correct this payment only, without editing the schedule. */
    paymentKey?: string
    /** Direct entry for a transaction that already happened. */
    recordedKind?: 'expense' | 'income'
    ruleId?: string
    draft?: MovementDraft
    recurrencePatternKey?: string
    subscription?: true
    /** Contextual form chosen in the picker; undefined opens the picker. */
    templateId?: MovementTemplateId
  }
  DeudaFormSheet: { debtId?: string; prefill?: DebtHandoffPrefill & { annualRateEA?: number } }
  RepartoDeudaSheet: { groupId: string } | { linkedEntryIds: string[] }
  PorCobrarFormSheet: {
    receivableId?: string
    prefill?: ReceivableHandoffPrefill
    origin?: 'account'
  }
  PorCobrarCuentaSheet: { receivableId: string }
  RegistrarCobroSheet: {
    receivableId?: string
    debtorKey?: string
    origin?: 'header' | 'account'
  }
  TransferirBolsillosSheet: { prefill?: TransferHandoffPrefill } | undefined
  Prestaciones: undefined
  PrestacionesConfigSheet: { firstRun?: boolean } | undefined
  HistorialSalarialSheet: { prefillAmount?: number; prefillFromISO?: string } | undefined
  PrestacionDetalleSheet: { periodKey: string }
  SalarioNetoSheet: undefined
  VacacionesSheet: undefined
  LiquidacionSheet: undefined
  HorasExtraSheet: undefined
  EmpleadoFormSheet: { employeeId?: string } | undefined
  CorridaNominaSheet: { periodKey?: string } | undefined
  NovedadNominaSheet: { employeeId: string; periodKey: string }
}

export type RootTabParamList = {
  HoyTab: undefined
  PlanTab: undefined
  PlataTab: undefined
  AsistenteTab: undefined
}

export type AssistantQueryLink = { prompt: string; linkId: string }
export type AssistantStackParamList = { Asistente: AssistantQueryLink | undefined }

export type HoyStackParamList = {
  HoyHome: undefined
  Historial: { initialPeriod: string; initialCategory?: string } | undefined
  MovimientoDetalle: { occurrenceKey: string }
  ExcepcionPuntualSheet: { ruleId: string; originalDateISO: string }
  PagoParcialSheet: { occurrenceKey: string }
  CierreQuincenaSheet: { periodKey: string }
  TransferirBolsillosSheet: RootStackParamList['TransferirBolsillosSheet']
  AjustarSaldoSheet: { pocketId?: PocketId } | undefined
  EditarPisoSheet: undefined
  WhatIfSheet:
    | {
        intent?: ScenarioIntentParam
        prefill?: Partial<SimulationPatch>
      }
    | undefined
}

export type PlanStackParamList = {
  PlanHome: undefined
  LineaTemporalHome: TimelineFilterParams | undefined
  MovimientoDetalle: { occurrenceKey: string }
  ExcepcionPuntualSheet: { ruleId: string; originalDateISO: string }
  PagoParcialSheet: { occurrenceKey: string }
  DeudasHome: undefined
  DeudaDetalle: { debtId: string }
  PorCobrarDeudor: { debtorKey: string }
  SimularAbonoSheet: { debtId: string }
  WhatIfSheet:
    | {
        intent?: ScenarioIntentParam
        prefill?: Partial<SimulationPatch>
      }
    | undefined
  EditarPisoSheet: undefined
  MetasHome: undefined
  NominaEquipoHome: undefined
  MiMotoHome: undefined
  MotoDetalleSheet: { ruleId: string }
  MotoCalendarioSheet: undefined
  MotoFormSheet: undefined
  MotoGastoSheet:
    | {
        presetId?: VehiclePresetId
        scheduled?: boolean
        title?: string
        amount?: number
        savingsLeadDays?: number
      }
    | undefined
  MotoAhorroSheet: { mode: 'configure' | 'contribute' | 'calculation'; ruleId?: string }
  VehicleDocumentCaptureSheet: { kind: VehicleDocumentKind }
  VehicleDocumentViewerSheet: { kind: VehicleDocumentKind }
  DeudaPlanSheet: { debtId?: string } | undefined
  CreditSimulatorSheet: undefined
  ResumenAnualSheet: undefined
}

export type PlataStackParamList = {
  MovimientosHome: undefined
  MovimientoDetalle: { occurrenceKey: string }
  ExcepcionPuntualSheet: { ruleId: string; originalDateISO: string }
  PagoParcialSheet: { occurrenceKey: string }
  ReglaDetalle: { ruleId: string; filter?: 'all' | 'income' | 'expense' }
  BolsilloDetalle: { pocketId: PocketId }
  ConfigurarBolsilloSheet: { pocketId?: PocketId } | undefined
  AjustarSaldoSheet: RootStackParamList['AjustarSaldoSheet']
  TransferirBolsillosSheet: RootStackParamList['TransferirBolsillosSheet']
  ControlSheet: { section: 'subscriptions' } | undefined
}

export type ScenarioIntentParam =
  | 'purchase'
  | 'income'
  | 'expense'
  | 'debt'
  | 'adjust-rule'
  | 'financing'
  | 'income-delay'
  | 'custom'

export type ResumenStackParamList = {
  ResumenHome: undefined
  AjustarSaldoSheet: { pocketId?: PocketId } | undefined
  EditarPisoSheet: undefined
  WhatIfSheet:
    | {
        intent?: ScenarioIntentParam
        prefill?: Partial<SimulationPatch>
      }
    | undefined
}

export type TimelineFilterParams = {
  /** Changes on every assistant link so identical filters reapply. */
  linkId?: string
  initialFilter?: 'all' | 'income' | 'expense' | 'pending' | 'yield'
  initialRecordStatus?: 'paid' | 'pending'
  initialOverdueBeforeISO?: string
  initialMonthKey?: string
  initialCategory?: string
  initialSearch?: string
  initialPocketId?: PocketId
  initialRange?: { startISO: string; endISO: string; scheduled?: boolean }
}

export type TimelineStackParamList = {
  LineaTemporalHome: TimelineFilterParams | undefined
  MovimientoDetalle: { occurrenceKey: string }
  ExcepcionPuntualSheet: { ruleId: string; originalDateISO: string }
  PagoParcialSheet: { occurrenceKey: string }
}

export type DebtsStackParamList = {
  DeudasHome: undefined
  DeudaDetalle: { debtId: string }
  PorCobrarDeudor: { debtorKey: string }
  SimularAbonoSheet: { debtId: string }
}

export type MovementsStackParamList = PlataStackParamList
