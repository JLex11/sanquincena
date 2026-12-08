import { Platform } from 'nitro-ui-core'
import {
  createBottomTabNavigator,
  createStackNavigator,
  defaultBackTransition,
  NavigationContainer,
} from 'nitro-ui-navigation'
import { icons } from '../assets/icons'
import { AssistantScreen } from '../screens/assistant'
import {
  DeudaDetalleScreen,
  DeudaFormSheet,
  DeudasYPorCobrarScreen,
  PorCobrarFormSheet,
  SimularAbonoSheet,
} from '../screens/debts'
import { AnalizarMensajeSheet } from '../screens/inbox/AnalizarMensajeSheet'
import { BandejaSheet } from '../screens/inbox/BandejaSheet'
import { ConfigurarBolsilloSheet } from '../screens/movements/ConfigurarBolsilloSheet'
import { MovimientoFormSheet } from '../screens/movements/MovimientoFormSheet'
import { MovimientosYBolsillosScreen } from '../screens/movements/MovimientosYBolsillosScreen'
import { RespaldoJsonSheet } from '../screens/movements/RespaldoJsonSheet'
import { TransferirBolsillosSheet } from '../screens/movements/TransferirBolsillosSheet'
import {
  LiquidacionSheet,
  PayrollConfigSheet,
  PrestacionDetalleSheet,
  PrestacionesScreen,
  SalarioNetoSheet,
  VacacionesSheet,
} from '../screens/payroll'
import { PerfilConfigScreen } from '../screens/profile'
import { ComprobanteReviewScreen } from '../screens/receipts/ComprobanteReviewScreen'
import { ComprobantesScreen } from '../screens/receipts/ComprobantesScreen'
import { EscanearComprobanteScreen } from '../screens/receipts/EscanearComprobanteScreen'
import { AjustarSaldoSheet, EditarPisoSheet, ResumenScreen, WhatIfSheet } from '../screens/resumen'
import {
  ExcepcionPuntualSheet,
  LineaTemporalScreen,
  MovimientoDetalleScreen,
} from '../screens/timeline'
import { ReceiptShareSync } from '../state/ReceiptShareSync'
import { radii } from '../theme/tokens'
import type {
  DebtsStackParamList,
  MovementsStackParamList,
  ResumenStackParamList,
  RootStackParamList,
  RootTabParamList,
  TimelineStackParamList,
} from './types'

const Root = createStackNavigator<RootStackParamList>()
const Tab = createBottomTabNavigator<RootTabParamList>()
const Resumen = createStackNavigator<ResumenStackParamList>()
const Timeline = createStackNavigator<TimelineStackParamList>()
const Debts = createStackNavigator<DebtsStackParamList>()
const Movements = createStackNavigator<MovementsStackParamList>()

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

function ResumenStack() {
  return (
    <Resumen.Navigator screenOptions={stackOptions}>
      <Resumen.Screen name="ResumenHome" component={ResumenScreen} />
      <Resumen.Screen
        name="AjustarSaldoSheet"
        component={AjustarSaldoSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Resumen.Screen
        name="EditarPisoSheet"
        component={EditarPisoSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
      <Resumen.Screen
        name="WhatIfSheet"
        component={WhatIfSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
    </Resumen.Navigator>
  )
}

function TimelineStack() {
  return (
    <Timeline.Navigator screenOptions={stackOptions}>
      <Timeline.Screen name="LineaTemporalHome" component={LineaTemporalScreen} />
      <Timeline.Screen
        name="MovimientoDetalle"
        component={MovimientoDetalleScreen}
        options={({ route }) => ({
          headerShown: true,
          sharedElementId: `event-${route.params.occurrenceKey}`,
        })}
      />
      <Timeline.Screen
        name="ExcepcionPuntualSheet"
        component={ExcepcionPuntualSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
    </Timeline.Navigator>
  )
}

function DebtsStack() {
  return (
    <Debts.Navigator screenOptions={stackOptions}>
      <Debts.Screen name="DeudasHome" component={DeudasYPorCobrarScreen} />
      <Debts.Screen
        name="DeudaDetalle"
        component={DeudaDetalleScreen}
        options={({ route }) => ({
          headerShown: true,
          sharedElementId: `debt-${route.params.debtId}`,
        })}
      />
      <Debts.Screen
        name="SimularAbonoSheet"
        component={SimularAbonoSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
    </Debts.Navigator>
  )
}

function MovementsStack() {
  return (
    <Movements.Navigator screenOptions={stackOptions}>
      <Movements.Screen name="MovimientosHome" component={MovimientosYBolsillosScreen} />
      <Movements.Screen
        name="ConfigurarBolsilloSheet"
        component={ConfigurarBolsilloSheet}
        options={{ ...sheetOptions, presentation: 'modal' }}
      />
    </Movements.Navigator>
  )
}

function MainTabs() {
  return (
    <Tab.Navigator>
      <Tab.Screen
        name="ResumenTab"
        component={ResumenStack}
        options={{
          title: 'Resumen',
          tabBarIcon: Platform.select({
            ios: { sfSymbol: 'chart.line.uptrend.xyaxis' },
            android: icons.resumen,
          }),
        }}
      />
      <Tab.Screen
        name="TimelineTab"
        component={TimelineStack}
        options={{
          title: 'Línea temporal',
          tabBarIcon: Platform.select({ ios: { sfSymbol: 'calendar' }, android: icons.timeline }),
        }}
      />
      <Tab.Screen
        name="DebtsTab"
        component={DebtsStack}
        options={{
          title: 'Deudas',
          tabBarIcon: Platform.select({ ios: { sfSymbol: 'creditcard' }, android: icons.debts }),
        }}
      />
      <Tab.Screen
        name="MovementsTab"
        component={MovementsStack}
        options={{
          title: 'Movimientos',
          tabBarIcon: Platform.select({
            ios: { sfSymbol: 'arrow.left.arrow.right' },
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
      <MainTabs />
      <ReceiptShareSync />
    </>
  )
}

export function RootNavigator() {
  return (
    <NavigationContainer>
      <Root.Navigator screenOptions={stackOptions}>
        <Root.Screen name="MainTabs" component={MainTabsWithShare} />
        <Root.Screen
          name="PerfilConfig"
          component={PerfilConfigScreen}
          options={{ headerShown: true, title: 'Perfil y configuración' }}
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
          name="RespaldoJsonSheet"
          component={RespaldoJsonSheet}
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
}
