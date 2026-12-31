import {
  createBottomTabNavigator,
  createStackNavigator,
  defaultBackTransition,
  NavigationContainer,
  useNavigation,
} from 'nitro-ui-navigation'
import type { ViewRef } from 'nitro-ui-renderer'
import {
  type ComponentType,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { getTabIcon } from '../assets/icons'
import { AppSidebarProvider, useAppSidebar } from '../components/ui'
import { AdaptiveLayoutProvider, AdaptiveScaffold } from '../components/ui/Adaptive'
import { MagdalenaCamera, usePrepareMagdalena } from '../components/ui/Magdalena'
import { MovementLight } from '../components/ui/MovementLight'
import { hapticSelection } from '../native/haptics'
import { HoyScreen } from '../screens/hoy/HoyScreen'
import { afterFirstPaint } from '../state/afterFirstPaint'
import { useFinancialPreferences, useFinancialState } from '../state/financialSelectors'
import { InboxPromptLinkSync } from '../state/InboxPromptLinkSync'
import { consumePendingPostSwitchRoute } from '../state/ProfileStore'
import { ReceiptShareSync } from '../state/ReceiptShareSync'
import { ReminderSync } from '../state/ReminderSync'
import { ShortcutSync } from '../state/ShortcutSync'
import { TextShareSync } from '../state/TextShareSync'
import { radii } from '../theme/tokens'
import { MainTabBar } from './MainTabBar'
import { PRIMARY_TAB, shouldReturnToPrimaryTabOnBack, tabHomeTarget } from './tabReset'
import type {
  AssistantStackParamList,
  HoyStackParamList,
  PlanStackParamList,
  PlataStackParamList,
  RootStackParamList,
  RootTabParamList,
  StackNavigationProp,
} from './types'

declare const require: (specifier: string) => Record<string, unknown>

const Root = createStackNavigator<RootStackParamList>()
const Tab = createBottomTabNavigator<RootTabParamList>()
const Hoy = createStackNavigator<HoyStackParamList>()
const Plan = createStackNavigator<PlanStackParamList>()
const Plata = createStackNavigator<PlataStackParamList>()
const Assistant = createStackNavigator<AssistantStackParamList>()

// Leaving onAndroidBackPress unset lets the native stack handle Back and its
// predictive gesture, including cancelling an incomplete gesture.
const stackOptions = {
  headerShown: false,
  androidBackTransition: defaultBackTransition,
  onAndroidBackPress: undefined,
}
const sheetOptions = {
  headerShown: false,
  sheetGrabberVisible: true,
  sheetCornerRadius: radii['2xl'],
}

// Secondary screens and sheets are required on first mount instead of at
// startup: the bundler turns each literal require() into lazy module init,
// so their module graphs evaluate on first navigation, not on cold start.
// Resumen sheets import their files directly (never the dead ResumenScreen
// barrel). Wrapper names keep the exact symbols the navigation contracts use.
type DeferredScreenProps = Record<string, unknown>
type DeferredScreenComponent = ComponentType<DeferredScreenProps>

function deferredScreen(load: () => DeferredScreenComponent): DeferredScreenComponent {
  let CachedComponent: DeferredScreenComponent | undefined
  // biome-ignore lint/correctness/noComponentHookFactories: wrappers are created once at module scope, keeping stable screen identities for the navigators
  return function DeferredScreen(props: DeferredScreenProps) {
    if (!CachedComponent) CachedComponent = load()
    const Component = CachedComponent
    return <Component {...props} />
  }
}

const OnboardingScreen = deferredScreen(
  () =>
    require('../screens/onboarding/OnboardingScreen').OnboardingScreen as DeferredScreenComponent,
)
const CierreQuincenaSheet = deferredScreen(
  () =>
    require('../screens/hoy/CierreQuincenaSheet').CierreQuincenaSheet as DeferredScreenComponent,
)
const MarcarPagoSheet = deferredScreen(
  () => require('../screens/hoy/MarcarPagoSheet').MarcarPagoSheet as DeferredScreenComponent,
)
const PlanPrimaSheet = deferredScreen(
  () => require('../screens/hoy/PlanPrimaSheet').PlanPrimaSheet as DeferredScreenComponent,
)
const AjustarSaldoSheet = deferredScreen(
  () =>
    require('../screens/resumen/AjustarSaldoSheet').AjustarSaldoSheet as DeferredScreenComponent,
)
const EditarPisoSheet = deferredScreen(
  () => require('../screens/resumen/EditarPisoSheet').EditarPisoSheet as DeferredScreenComponent,
)
const WhatIfSheet = deferredScreen(
  () => require('../screens/resumen/WhatIfSheet').WhatIfSheet as DeferredScreenComponent,
)
const CreditSimulatorSheet = deferredScreen(
  () =>
    require('../screens/plan/CreditSimulatorSheet').CreditSimulatorSheet as DeferredScreenComponent,
)
const DeudaPlanSheet = deferredScreen(
  () => require('../screens/plan/DeudaPlanSheet').DeudaPlanSheet as DeferredScreenComponent,
)
const ResumenAnualSheet = deferredScreen(
  () => require('../screens/plan/ResumenAnualSheet').ResumenAnualSheet as DeferredScreenComponent,
)
const MetasScreen = deferredScreen(
  () => require('../screens/plan/MetasScreen').MetasScreen as DeferredScreenComponent,
)
const NominaEquipoScreen = deferredScreen(
  () =>
    require('../screens/businessPayroll/NominaEquipoScreen')
      .NominaEquipoScreen as DeferredScreenComponent,
)
const EmpleadoFormSheet = deferredScreen(
  () =>
    require('../screens/businessPayroll/EmpleadoFormSheet')
      .EmpleadoFormSheet as DeferredScreenComponent,
)
const CorridaNominaSheet = deferredScreen(
  () =>
    require('../screens/businessPayroll/CorridaNominaSheet')
      .CorridaNominaSheet as DeferredScreenComponent,
)
const NovedadNominaSheet = deferredScreen(
  () =>
    require('../screens/businessPayroll/NovedadNominaSheet')
      .NovedadNominaSheet as DeferredScreenComponent,
)
const MiMotoScreen = deferredScreen(
  () => require('../screens/vehicle/MiMotoScreen').MiMotoScreen as DeferredScreenComponent,
)
const MotoFormSheet = deferredScreen(
  () => require('../screens/vehicle/MotoFormSheet').MotoFormSheet as DeferredScreenComponent,
)
const MotoGastoSheet = deferredScreen(
  () => require('../screens/vehicle/MotoGastoSheet').MotoGastoSheet as DeferredScreenComponent,
)
const MotoDetalleSheet = deferredScreen(
  () => require('../screens/vehicle/MotoDetalleSheet').MotoDetalleSheet as DeferredScreenComponent,
)
const MotoCalendarioSheet = deferredScreen(
  () =>
    require('../screens/vehicle/MotoCalendarioSheet')
      .MotoCalendarioSheet as DeferredScreenComponent,
)
const MotoAhorroSheet = deferredScreen(
  () => require('../screens/vehicle/MotoAhorroSheet').MotoAhorroSheet as DeferredScreenComponent,
)
const VehicleDocumentCaptureSheet = deferredScreen(
  () =>
    require('../screens/vehicle/VehicleDocumentCaptureSheet')
      .VehicleDocumentCaptureSheet as DeferredScreenComponent,
)
const VehicleDocumentViewerSheet = deferredScreen(
  () =>
    require('../screens/vehicle/VehicleDocumentViewerSheet')
      .VehicleDocumentViewerSheet as DeferredScreenComponent,
)
const ExcepcionPuntualSheet = deferredScreen(
  () =>
    require('../screens/timeline/ExcepcionPuntualSheet')
      .ExcepcionPuntualSheet as DeferredScreenComponent,
)
const PagoParcialSheet = deferredScreen(
  () => require('../screens/timeline/PagoParcialSheet').PagoParcialSheet as DeferredScreenComponent,
)
const LineaTemporalScreen = deferredScreen(
  () =>
    require('../screens/timeline/LineaTemporalScreen')
      .LineaTemporalScreen as DeferredScreenComponent,
)
const MovimientoDetalleScreen = deferredScreen(
  () =>
    require('../screens/timeline/MovimientoDetalleScreen')
      .MovimientoDetalleScreen as DeferredScreenComponent,
)
const DeudaDetalleScreen = deferredScreen(
  () =>
    require('../screens/debts/DeudaDetalleScreen').DeudaDetalleScreen as DeferredScreenComponent,
)
const DeudaFormSheet = deferredScreen(
  () => require('../screens/debts/DeudaFormSheet').DeudaFormSheet as DeferredScreenComponent,
)
const RepartoDeudaSheet = deferredScreen(
  () => require('../screens/debts/RepartoDeudaSheet').RepartoDeudaSheet as DeferredScreenComponent,
)
const DeudasYPorCobrarScreen = deferredScreen(
  () =>
    require('../screens/debts/DeudasYPorCobrarScreen')
      .DeudasYPorCobrarScreen as DeferredScreenComponent,
)
const PorCobrarFormSheet = deferredScreen(
  () =>
    require('../screens/debts/PorCobrarFormSheet').PorCobrarFormSheet as DeferredScreenComponent,
)
const PorCobrarDeudorScreen = deferredScreen(
  () =>
    require('../screens/debts/PorCobrarDeudorScreen')
      .PorCobrarDeudorScreen as DeferredScreenComponent,
)
const PorCobrarCuentaSheet = deferredScreen(
  () =>
    require('../screens/debts/PorCobrarCuentaSheet')
      .PorCobrarCuentaSheet as DeferredScreenComponent,
)
const RegistrarCobroSheet = deferredScreen(
  () =>
    require('../screens/debts/RegistrarCobroSheet').RegistrarCobroSheet as DeferredScreenComponent,
)
const SimularAbonoSheet = deferredScreen(
  () => require('../screens/debts/SimularAbonoSheet').SimularAbonoSheet as DeferredScreenComponent,
)
const BolsilloDetalleScreen = deferredScreen(
  () =>
    require('../screens/movements/BolsilloDetalleScreen')
      .BolsilloDetalleScreen as DeferredScreenComponent,
)
const ConfigurarBolsilloSheet = deferredScreen(
  () =>
    require('../screens/movements/ConfigurarBolsilloSheet')
      .ConfigurarBolsilloSheet as DeferredScreenComponent,
)
const ControlSheet = deferredScreen(
  () => require('../screens/movements/ControlSheet').ControlSheet as DeferredScreenComponent,
)
const MovimientoFormSheet = deferredScreen(
  () =>
    require('../screens/movements/MovimientoFormSheet')
      .MovimientoFormSheet as DeferredScreenComponent,
)
const ReglaDetalleScreen = deferredScreen(
  () =>
    require('../screens/movements/ReglaDetalleScreen')
      .ReglaDetalleScreen as DeferredScreenComponent,
)
const EjemploSheet = deferredScreen(
  () => require('../screens/hoy/EjemploSheet').EjemploSheet as DeferredScreenComponent,
)
const RespaldoJsonSheet = deferredScreen(
  () =>
    require('../screens/movements/RespaldoJsonSheet').RespaldoJsonSheet as DeferredScreenComponent,
)
const TransferirBolsillosSheet = deferredScreen(
  () =>
    require('../screens/movements/TransferirBolsillosSheet')
      .TransferirBolsillosSheet as DeferredScreenComponent,
)
const HistorialSalarialSheet = deferredScreen(
  () =>
    require('../screens/payroll/HistorialSalarialSheet')
      .HistorialSalarialSheet as DeferredScreenComponent,
)
const HorasExtraSheet = deferredScreen(
  () => require('../screens/payroll/HorasExtraSheet').HorasExtraSheet as DeferredScreenComponent,
)
const LiquidacionSheet = deferredScreen(
  () => require('../screens/payroll/LiquidacionSheet').LiquidacionSheet as DeferredScreenComponent,
)
const PayrollConfigSheet = deferredScreen(
  () =>
    require('../screens/payroll/PayrollConfigSheet').PayrollConfigSheet as DeferredScreenComponent,
)
const PrestacionDetalleSheet = deferredScreen(
  () =>
    require('../screens/payroll/PrestacionDetalleSheet')
      .PrestacionDetalleSheet as DeferredScreenComponent,
)
const PrestacionesScreen = deferredScreen(
  () =>
    require('../screens/payroll/PrestacionesScreen').PrestacionesScreen as DeferredScreenComponent,
)
const SalarioNetoSheet = deferredScreen(
  () => require('../screens/payroll/SalarioNetoSheet').SalarioNetoSheet as DeferredScreenComponent,
)
const VacacionesSheet = deferredScreen(
  () => require('../screens/payroll/VacacionesSheet').VacacionesSheet as DeferredScreenComponent,
)
const PerfilConfigScreen = deferredScreen(
  () =>
    require('../screens/profile/PerfilConfigScreen').PerfilConfigScreen as DeferredScreenComponent,
)
const RecordatoriosSheet = deferredScreen(
  () =>
    require('../screens/profile/RecordatoriosSheet').RecordatoriosSheet as DeferredScreenComponent,
)
const BancosSheet = deferredScreen(
  () => require('../screens/profile/BancosSheet').BancosSheet as DeferredScreenComponent,
)
const MensajesSheet = deferredScreen(
  () => require('../screens/profile/MensajesSheet').MensajesSheet as DeferredScreenComponent,
)
const DiasPagoSheet = deferredScreen(
  () => require('../screens/profile/DiasPagoSheet').DiasPagoSheet as DeferredScreenComponent,
)
const PlanScreen = deferredScreen(
  () => require('../screens/plan/PlanScreen').PlanScreen as DeferredScreenComponent,
)
const MovimientosYBolsillosScreen = deferredScreen(
  () =>
    require('../screens/movements/MovimientosYBolsillosScreen')
      .MovimientosYBolsillosScreen as DeferredScreenComponent,
)
const loadAssistant = () =>
  require('../screens/assistant/AssistantScreen').AssistantScreen as DeferredScreenComponent
const AssistantScreen = deferredScreen(loadAssistant)
const AnalizarMensajeSheet = deferredScreen(
  () =>
    require('../screens/inbox/AnalizarMensajeSheet')
      .AnalizarMensajeSheet as DeferredScreenComponent,
)
const BandejaSheet = deferredScreen(
  () => require('../screens/inbox/BandejaSheet').BandejaSheet as DeferredScreenComponent,
)
const HistorialAsistenteSheet = deferredScreen(
  () =>
    require('../screens/assistant/components/ConversationHistorySheet')
      .ConversationHistorySheet as DeferredScreenComponent,
)
const ComprobanteReviewScreen = deferredScreen(
  () =>
    require('../screens/receipts/ComprobanteReviewScreen')
      .ComprobanteReviewScreen as DeferredScreenComponent,
)
const SharedImageDestinationSheet = deferredScreen(
  () =>
    require('../screens/receipts/SharedImageDestinationSheet')
      .SharedImageDestinationSheet as DeferredScreenComponent,
)
const ComprobantesScreen = deferredScreen(
  () =>
    require('../screens/receipts/ComprobantesScreen').ComprobantesScreen as DeferredScreenComponent,
)
const EscanearComprobanteScreen = deferredScreen(
  () =>
    require('../screens/receipts/EscanearComprobanteScreen')
      .EscanearComprobanteScreen as DeferredScreenComponent,
)
const MetaFormSheet = deferredScreen(
  () => require('../screens/goals/MetaFormSheet').MetaFormSheet as DeferredScreenComponent,
)

const HistorialScreen = deferredScreen(
  () => require('../screens/hoy/HistorialScreen').HistorialScreen as DeferredScreenComponent,
)

function HoyStack() {
  return (
    <Hoy.Navigator screenOptions={stackOptions}>
      <Hoy.Screen name="HoyHome" component={HoyScreen} />
      <Hoy.Screen name="Historial" component={HistorialScreen} />
      {/* Same detail as Plan's: Hoy's upcoming card pushes it here so back
          returns to Hoy; its exception/partial sheets come along. */}
      <Hoy.Screen
        name="MovimientoDetalle"
        component={MovimientoDetalleScreen}
        options={({ route }) => ({
          sharedElementId: `event-${route.params.occurrenceKey}`,
        })}
      />
      <Hoy.Screen
        name="ExcepcionPuntualSheet"
        component={ExcepcionPuntualSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Hoy.Screen
        name="PagoParcialSheet"
        component={PagoParcialSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Hoy.Screen
        name="CierreQuincenaSheet"
        component={CierreQuincenaSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Hoy.Screen
        name="TransferirBolsillosSheet"
        component={TransferirBolsillosSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Hoy.Screen
        name="AjustarSaldoSheet"
        component={AjustarSaldoSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Hoy.Screen
        name="EditarPisoSheet"
        component={EditarPisoSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Hoy.Screen
        name="WhatIfSheet"
        component={WhatIfSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
    </Hoy.Navigator>
  )
}

function PlanStack() {
  return (
    <Plan.Navigator screenOptions={stackOptions}>
      <Plan.Screen name="PlanHome" component={PlanScreen} />
      <Plan.Screen name="LineaTemporalHome" component={LineaTemporalScreen} />
      <Plan.Screen
        name="MovimientoDetalle"
        component={MovimientoDetalleScreen}
        options={({ route }) => ({
          sharedElementId: `event-${route.params.occurrenceKey}`,
        })}
      />
      <Plan.Screen
        name="ExcepcionPuntualSheet"
        component={ExcepcionPuntualSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="PagoParcialSheet"
        component={PagoParcialSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen name="DeudasHome" component={DeudasYPorCobrarScreen} />
      <Plan.Screen
        name="DeudaDetalle"
        component={DeudaDetalleScreen}
        options={({ route }) => ({
          sharedElementId: `debt-${route.params.debtId}`,
        })}
      />
      <Plan.Screen
        name="PorCobrarDeudor"
        component={PorCobrarDeudorScreen}
        options={({ route }) => ({
          sharedElementId: `receivable-${encodeURIComponent(route.params.debtorKey)}`,
        })}
      />
      <Plan.Screen
        name="SimularAbonoSheet"
        component={SimularAbonoSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="WhatIfSheet"
        component={WhatIfSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="EditarPisoSheet"
        component={EditarPisoSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen name="MetasHome" component={MetasScreen} />
      <Plan.Screen name="NominaEquipoHome" component={NominaEquipoScreen} />
      <Plan.Screen name="MiMotoHome" component={MiMotoScreen} />
      <Plan.Screen
        name="MotoDetalleSheet"
        component={MotoDetalleSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="MotoCalendarioSheet"
        component={MotoCalendarioSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="MotoFormSheet"
        component={MotoFormSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="MotoAhorroSheet"
        component={MotoAhorroSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="MotoGastoSheet"
        component={MotoGastoSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="VehicleDocumentCaptureSheet"
        component={VehicleDocumentCaptureSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="VehicleDocumentViewerSheet"
        component={VehicleDocumentViewerSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="DeudaPlanSheet"
        component={DeudaPlanSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="CreditSimulatorSheet"
        component={CreditSimulatorSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen
        name="ResumenAnualSheet"
        component={ResumenAnualSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
    </Plan.Navigator>
  )
}

function PlataStack() {
  return (
    <Plata.Navigator screenOptions={stackOptions}>
      <Plata.Screen name="MovimientosHome" component={MovimientosYBolsillosScreen} />
      <Plata.Screen name="ReglaDetalle" component={ReglaDetalleScreen} />
      <Plata.Screen name="BolsilloDetalle" component={BolsilloDetalleScreen} />
      <Plata.Screen
        name="MovimientoDetalle"
        component={MovimientoDetalleScreen}
        options={({ route }) => ({
          sharedElementId: `event-${route.params.occurrenceKey}`,
        })}
      />
      <Plata.Screen
        name="ExcepcionPuntualSheet"
        component={ExcepcionPuntualSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plata.Screen
        name="PagoParcialSheet"
        component={PagoParcialSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plata.Screen
        name="AjustarSaldoSheet"
        component={AjustarSaldoSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plata.Screen
        name="TransferirBolsillosSheet"
        component={TransferirBolsillosSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plata.Screen
        name="ConfigurarBolsilloSheet"
        component={ConfigurarBolsilloSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plata.Screen
        name="ControlSheet"
        component={ControlSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
    </Plata.Navigator>
  )
}

function AssistantStack() {
  return (
    <Assistant.Navigator screenOptions={stackOptions}>
      <Assistant.Screen name="Asistente" component={AssistantScreen} />
    </Assistant.Navigator>
  )
}

/**
 * Bridges Android Back on secondary tabs (Plan, Plata, Asistente) to return to
 * the primary Hoy tab before exiting the app. Child tab stacks register their
 * own native back callbacks after RootStack, so in-tab subscreens and header
 * search still pop first; this only fires at the root of a secondary tab.
 */
function MainTabBackSync({ activeTab }: { activeTab: keyof RootTabParamList | undefined }) {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const sidebar = useAppSidebar()
  const shouldReturnToHoy = shouldReturnToPrimaryTabOnBack(activeTab)

  const goToHoyTab = useCallback(() => {
    navigation.navigate('MainTabs', tabHomeTarget(PRIMARY_TAB))
  }, [navigation])

  useLayoutEffect(() => {
    if (!sidebar) return
    sidebar.setFallbackBackHandler(shouldReturnToHoy ? goToHoyTab : undefined)
    return () => sidebar.setFallbackBackHandler(undefined)
  }, [goToHoyTab, shouldReturnToHoy, sidebar])

  return null
}

const tabOptions = {
  HoyTab: { title: 'Hoy', tabBarIcon: getTabIcon('hoyTab') },
  PlanTab: { title: 'Plan', tabBarIcon: getTabIcon('planTab') },
  PlataTab: { title: 'Plata', tabBarIcon: getTabIcon('plataTab') },
  AsistenteTab: { title: 'Asistente', tabBarIcon: getTabIcon('sparkle') },
}

// Preparing the other stacks must not rebuild the glass dock or its recognizers.
const TabDock = memo(function TabDock({
  active,
  routes,
  navigation,
  backdropRef,
}: {
  active: keyof RootTabParamList
  routes: readonly { name: keyof RootTabParamList }[]
  navigation: StackNavigationProp<RootStackParamList>
  backdropRef: React.RefObject<ViewRef | null>
}) {
  return (
    <MainTabBar
      blurSourceRef={backdropRef}
      tabs={routes.map(({ name }) => ({
        name,
        label: tabOptions[name].title,
        selected: name === active,
        onPress: () => {
          if (name !== active) hapticSelection()
          navigation.navigate('MainTabs', tabHomeTarget(name))
        },
      }))}
    />
  )
})

function MainTabs() {
  const [prepared, setPrepared] = useState(0)
  useEffect(() => {
    if (prepared === 2) return afterFirstPaint(loadAssistant)
    return afterFirstPaint(() => setPrepared(prepared + 1))
  }, [prepared])
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const backdropRef = useRef<ViewRef | null>(null)
  return (
    <Tab.Navigator
      nativeTabBar={false}
      layout={({ state, children }) => (
        <>
          <MainTabBackSync activeTab={state.routes[state.index]?.name} />
          <MagdalenaCamera
            index={state.index}
            onSelect={(index) => {
              const route = state.routes[index]
              if (!route || state.index === index) return
              hapticSelection()
              navigation.navigate('MainTabs', tabHomeTarget(route.name))
            }}
          >
            <AdaptiveScaffold backdropRef={backdropRef}>{children}</AdaptiveScaffold>
          </MagdalenaCamera>
          <TabDock
            active={state.routes[state.index]!.name}
            routes={state.routes}
            navigation={navigation}
            backdropRef={backdropRef}
          />
        </>
      )}
    >
      <Tab.Screen name="HoyTab" component={HoyStack} options={tabOptions.HoyTab} />
      <Tab.Screen
        name="PlanTab"
        component={PlanStack}
        options={{ ...tabOptions.PlanTab, lazy: prepared < 1 }}
      />
      <Tab.Screen
        name="PlataTab"
        component={PlataStack}
        options={{ ...tabOptions.PlataTab, lazy: prepared < 2 }}
      />
      <Tab.Screen
        name="AsistenteTab"
        component={AssistantStack}
        options={tabOptions.AsistenteTab}
      />
    </Tab.Navigator>
  )
}

/** Reopens a transient sheet after a profile switch remounts the navigator tree. */
function PostSwitchRouteSync() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  useEffect(() => {
    const target = consumePendingPostSwitchRoute()
    if (!target) return
    const timer = setTimeout(() => {
      navigation.navigate(target)
    }, 0)
    return () => clearTimeout(timer)
  }, [navigation])
  return null
}

/** Mounts the share bridge where `useNavigation` resolves the root stack. */
function MainTabsWithShare() {
  return (
    <>
      <AdaptiveLayoutProvider inTabs>
        <AppSidebarProvider>
          <MainTabs />
        </AppSidebarProvider>
      </AdaptiveLayoutProvider>
      <PostSwitchRouteSync />
      <ReceiptShareSync />
      <ReminderSync />
      <TextShareSync />
      <InboxPromptLinkSync />
      <ShortcutSync />
    </>
  )
}

interface RootNavigatorContentProps {
  initialRouteName: 'Onboarding' | 'MainTabs'
}

/**
 * Memoized so a financial commit does not re-render the whole navigation tree
 * just because the wrapper read the state to decide the first route.
 */
const RootNavigatorContent = memo(function RootNavigatorContent({
  initialRouteName,
}: RootNavigatorContentProps) {
  return (
    <NavigationContainer>
      <Root.Navigator screenOptions={stackOptions} initialRouteName={initialRouteName}>
        <Root.Screen name="Onboarding" component={OnboardingScreen} options={stackOptions} />
        <Root.Screen name="MainTabs" component={MainTabsWithShare} />
        <Root.Screen name="PerfilConfig" component={PerfilConfigScreen} />
        <Root.Screen
          name="RecordatoriosSheet"
          component={RecordatoriosSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="BancosSheet"
          component={BancosSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="MensajesSheet"
          component={MensajesSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="DiasPagoSheet"
          component={DiasPagoSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen name="Prestaciones" component={PrestacionesScreen} />
        <Root.Screen
          name="PrestacionesConfigSheet"
          component={PayrollConfigSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="HistorialSalarialSheet"
          component={HistorialSalarialSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="PrestacionDetalleSheet"
          component={PrestacionDetalleSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="SalarioNetoSheet"
          component={SalarioNetoSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="VacacionesSheet"
          component={VacacionesSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="LiquidacionSheet"
          component={LiquidacionSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="HorasExtraSheet"
          component={HorasExtraSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="EmpleadoFormSheet"
          component={EmpleadoFormSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="CorridaNominaSheet"
          component={CorridaNominaSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="NovedadNominaSheet"
          component={NovedadNominaSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="EjemploSheet"
          component={EjemploSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="RespaldoJsonSheet"
          component={RespaldoJsonSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="AjustarSaldoSheet"
          component={AjustarSaldoSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="MetaFormSheet"
          component={MetaFormSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="PlanPrimaSheet"
          component={PlanPrimaSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="MarcarPagoSheet"
          component={MarcarPagoSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="PagoParcialSheet"
          component={PagoParcialSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="AnalizarMensajeSheet"
          component={AnalizarMensajeSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="BandejaSheet"
          component={BandejaSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="HistorialAsistenteSheet"
          component={HistorialAsistenteSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen name="Comprobantes" component={ComprobantesScreen} options={stackOptions} />
        <Root.Screen
          name="EscanearComprobante"
          component={EscanearComprobanteScreen}
          options={stackOptions}
        />
        <Root.Screen
          name="ComprobanteReview"
          component={ComprobanteReviewScreen}
          options={stackOptions}
        />
        <Root.Screen
          name="ComprobanteReviewSheet"
          component={ComprobanteReviewScreen}
          options={{
            ...sheetOptions,
            presentation: 'modal',
            sheetAllowedDetents: [1],
            sheetGrabberVisible: false,
          }}
        />
        <Root.Screen
          name="SharedImageDestinationSheet"
          component={SharedImageDestinationSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="MovimientoFormSheet"
          component={MovimientoFormSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="RepartoDeudaSheet"
          component={RepartoDeudaSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="DeudaFormSheet"
          component={DeudaFormSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="PorCobrarFormSheet"
          component={PorCobrarFormSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="PorCobrarCuentaSheet"
          component={PorCobrarCuentaSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="RegistrarCobroSheet"
          component={RegistrarCobroSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="TransferirBolsillosSheet"
          component={TransferirBolsillosSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
      </Root.Navigator>
    </NavigationContainer>
  )
})

// Ephemeral reader: reports the initial route once (in the layout effect,
// before paint) and unmounts, so RootNavigator itself never stays subscribed
// to the financial state/preferences just to pick the first route.
function InitialRouteReader({ onRoute }: { onRoute: (route: 'Onboarding' | 'MainTabs') => void }) {
  const state = useFinancialState()
  usePrepareMagdalena(state.initialized)
  const preferences = useFinancialPreferences()
  const initialRouteName: 'Onboarding' | 'MainTabs' =
    !state.initialized && !preferences.onboardingDismissed ? 'Onboarding' : 'MainTabs'
  useLayoutEffect(() => {
    onRoute(initialRouteName)
  }, [initialRouteName, onRoute])
  return null
}

export function RootNavigator() {
  const light = useRef<(() => void) | null>(null)
  const [initialRouteName, setInitialRouteName] = useState<'Onboarding' | 'MainTabs' | null>(null)
  if (initialRouteName === null) {
    return <InitialRouteReader onRoute={setInitialRouteName} />
  }
  return (
    <MovementLight.Provider value={light}>
      <RootNavigatorContent initialRouteName={initialRouteName} />
    </MovementLight.Provider>
  )
}
