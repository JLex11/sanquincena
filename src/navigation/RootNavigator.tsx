import { Platform } from 'nitro-ui-core'
import {
  createBottomTabNavigator,
  createStackNavigator,
  defaultBackTransition,
  NavigationContainer,
} from 'nitro-ui-navigation'
import { memo, useState } from 'react'
import { icons } from '../assets/icons'
import { AppSidebarProvider } from '../components/ui'
import { AssistantScreen } from '../screens/assistant'
import {
  DeudaDetalleScreen,
  DeudaFormSheet,
  DeudasYPorCobrarScreen,
  PorCobrarFormSheet,
  SimularAbonoSheet,
} from '../screens/debts'
import { MetaFormSheet } from '../screens/goals'
import { HoyScreen, MarcarPagoSheet, PlanPrimaSheet } from '../screens/hoy'
import { CierreQuincenaSheet } from '../screens/hoy/CierreQuincenaSheet'
import { AnalizarMensajeSheet } from '../screens/inbox/AnalizarMensajeSheet'
import { BandejaSheet } from '../screens/inbox/BandejaSheet'
import { ConfigurarBolsilloSheet } from '../screens/movements/ConfigurarBolsilloSheet'
import { ControlSheet } from '../screens/movements/ControlSheet'
import { MovimientoFormSheet } from '../screens/movements/MovimientoFormSheet'
import { MovimientosYBolsillosScreen } from '../screens/movements/MovimientosYBolsillosScreen'
import { RespaldoJsonSheet } from '../screens/movements/RespaldoJsonSheet'
import { TransferirBolsillosSheet } from '../screens/movements/TransferirBolsillosSheet'
import { OnboardingScreen } from '../screens/onboarding'
import {
  HorasExtraSheet,
  LiquidacionSheet,
  PayrollConfigSheet,
  PrestacionDetalleSheet,
  PrestacionesScreen,
  SalarioNetoSheet,
  VacacionesSheet,
} from '../screens/payroll'
import { CreditSimulatorSheet, DeudaPlanSheet, MetasScreen, PlanScreen } from '../screens/plan'
import { PerfilConfigScreen, RecordatoriosSheet } from '../screens/profile'
import { ComprobanteReviewScreen } from '../screens/receipts/ComprobanteReviewScreen'
import { ComprobantesScreen } from '../screens/receipts/ComprobantesScreen'
import { EscanearComprobanteScreen } from '../screens/receipts/EscanearComprobanteScreen'
import { AjustarSaldoSheet, EditarPisoSheet, WhatIfSheet } from '../screens/resumen'
import {
  ExcepcionPuntualSheet,
  LineaTemporalScreen,
  MovimientoDetalleScreen,
} from '../screens/timeline'
import { useFinancialPreferences, useFinancialState } from '../state/financialSelectors'
import { ReceiptShareSync } from '../state/ReceiptShareSync'
import { ReminderSync } from '../state/ReminderSync'
import { radii } from '../theme/tokens'
import type {
  HoyStackParamList,
  PlanStackParamList,
  PlataStackParamList,
  RootStackParamList,
  RootTabParamList,
} from './types'

const Root = createStackNavigator<RootStackParamList>()
const Tab = createBottomTabNavigator<RootTabParamList>()
const Hoy = createStackNavigator<HoyStackParamList>()
const Plan = createStackNavigator<PlanStackParamList>()
const Plata = createStackNavigator<PlataStackParamList>()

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

function HoyStack() {
  return (
    <Hoy.Navigator screenOptions={stackOptions}>
      <Hoy.Screen name="HoyHome" component={HoyScreen} />
      <Hoy.Screen
        name="CierreQuincenaSheet"
        component={CierreQuincenaSheet}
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
          headerShown: true,
          sharedElementId: `event-${route.params.occurrenceKey}`,
        })}
      />
      <Plan.Screen
        name="ExcepcionPuntualSheet"
        component={ExcepcionPuntualSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Plan.Screen name="DeudasHome" component={DeudasYPorCobrarScreen} />
      <Plan.Screen
        name="DeudaDetalle"
        component={DeudaDetalleScreen}
        options={({ route }) => ({
          headerShown: true,
          sharedElementId: `debt-${route.params.debtId}`,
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
    </Plan.Navigator>
  )
}

function PlataStack() {
  return (
    <Plata.Navigator screenOptions={stackOptions}>
      <Plata.Screen name="MovimientosHome" component={MovimientosYBolsillosScreen} />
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

function MainTabs() {
  return (
    <Tab.Navigator>
      <Tab.Screen
        name="HoyTab"
        component={HoyStack}
        options={{
          title: 'Hoy',
          tabBarIcon: Platform.select({
            ios: { sfSymbol: 'sun.max' },
            android: icons.resumen,
          }),
        }}
      />
      <Tab.Screen
        name="PlanTab"
        component={PlanStack}
        options={{
          title: 'Plan',
          tabBarIcon: Platform.select({ ios: { sfSymbol: 'calendar' }, android: icons.timeline }),
        }}
      />
      <Tab.Screen
        name="PlataTab"
        component={PlataStack}
        options={{
          title: 'Plata',
          tabBarIcon: Platform.select({
            ios: { sfSymbol: 'wallet.pass' },
            android: icons.movements,
          }),
        }}
      />
    </Tab.Navigator>
  )
}

/** Mounts the share bridge where `useNavigation` resolves the root stack. */
function MainTabsWithShare() {
  return (
    <>
      <AppSidebarProvider>
        <MainTabs />
      </AppSidebarProvider>
      <ReceiptShareSync />
      <ReminderSync />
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
        <Root.Screen
          name="PerfilConfig"
          component={PerfilConfigScreen}
          options={{ headerShown: true, title: 'Perfil y configuración' }}
        />
        <Root.Screen
          name="RecordatoriosSheet"
          component={RecordatoriosSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
        <Root.Screen
          name="Prestaciones"
          component={PrestacionesScreen}
          options={{ headerShown: true, title: 'Prestaciones' }}
        />
        <Root.Screen
          name="PrestacionesConfigSheet"
          component={PayrollConfigSheet}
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
          name="RespaldoJsonSheet"
          component={RespaldoJsonSheet}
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
          name="Asistente"
          component={AssistantScreen}
          // Full-screen card instead of a sheet: the sheet host insets the dialog
          // window by the navigation bar, which cut the empty-state bloom 20 dp
          // above the bottom edge.
          options={{ headerShown: false, presentation: 'card' }}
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
          name="MovimientoFormSheet"
          component={MovimientoFormSheet}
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
          name="TransferirBolsillosSheet"
          component={TransferirBolsillosSheet}
          options={{ ...sheetOptions, presentation: 'modal' }}
        />
      </Root.Navigator>
    </NavigationContainer>
  )
})

export function RootNavigator() {
  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const [initialRouteName] = useState<'Onboarding' | 'MainTabs'>(() =>
    !state.initialized && !preferences.onboardingDismissed ? 'Onboarding' : 'MainTabs',
  )
  return <RootNavigatorContent initialRouteName={initialRouteName} />
}
