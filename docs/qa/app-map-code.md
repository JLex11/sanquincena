# SanQuincena — mapa de app desde el código (base para QA en dispositivo)

> Alcance: solo código. Sin dispositivo, sin Argent/adb, sin UI ejecutada.
> Método: leídos `AGENTS.md`, `.agents/skills/sanquincena-project-map/SKILL.md` y referencias 01, 02, 09, 10, 12, 14, 15 y 16; todo se contrastó contra el código real. **Si hay discrepancia mapa/código, gana el código** (marcado como «discrepancia»).
> Fecha de verificación: 2026-12-13. Stack: NitroUI 0.5.0 + React 19.3 + Bun (`package.json`), **no** React Native/Expo. App id: `com.sanquincena`.

---

## 1. Qué es la app, propuesta, público y modelo de dominio

### 1.1 Propuesta

Finanzas personales **locales, sin backend**, en COP, para Android (QA objetivo) e iOS. Tres preguntas tabulan el producto (`README.md`, `src/navigation/RootNavigator.tsx`):

| Pregunta | Tab | Ruta raíz | Archivo |
|---|---|---|---|
| ¿Cuánto puedo gastar? | Hoy | `HoyHome` | `src/screens/hoy/HoyScreen.tsx` |
| ¿Qué viene y cómo voy? | Plan | `PlanHome` | `src/screens/plan/PlanScreen.tsx` |
| ¿Dónde está mi plata y qué pasó? | Plata | `MovimientosHome` | `src/screens/movements/MovimientosYBolsillosScreen.tsx` |
| (4.ª tab real) | Asistente | `Asistente` | `src/screens/assistant/AssistantScreen.tsx` |

Persistencia 100 % local con MMKV (`nitro-mmkv`, `src/storage/kv.ts`). No hay cuentas ni servidor; sin red salvo (a) descarga **opcional** del modelo local del asistente desde URL pegada en Perfil (`src/screens/profile/PerfilConfigScreen.tsx`, `src/state/LocalModelStore.tsx`) y (b) módulos nativos del sistema (notificaciones, OCR, share target, widgets, shortcuts). Público implícito: asalariado colombiano con pago quincenal/mensual, tarjeta de crédito, bolsillos tipo Nequi/Daviplata, prima/cesantías. Interfaz íntegramente en español.

### 1.2 Las 4 tabs, no 3

El encargo menciona 3 tabs. **El código monta 4**: `HoyTab`, `PlanTab`, `PlataTab`, `AsistenteTab` (`src/navigation/types.ts: RootTabParamList`, `RootNavigator.tsx: MainTabs`, barra en `src/navigation/MainTabBar.tsx`). Cada tab tiene su propia pila; el botón de tab vuelve al home (`tabHomeTarget`, `src/navigation/tabReset.ts`). La barra se oculta si Asistente está seleccionado **y** el teclado está abierto (`MainTabBar.tsx`).

### 1.3 Dominio (`src/domain/types.ts`, `SCHEMA_VERSION = 4`)

- **Quincena**: no es entidad. Son fechas ISO y reglas de frecuencia. El ciclo de pago lo resuelve `src/domain/payCycle.ts` (`usePayCycle()`): días elegidos (`payCycleDays`, 1–4, ej. [15,30]) o derivados de la regla de salario.
- **Cuota**: (a) fila de amortización de deuda (`src/domain/amortization.ts#generateDebtSchedule`, abono en `debtPayment.ts`); (b) cuotas de compra a plazos con tarjeta: `CardInstallmentPlan` (`installmentsTotal/Paid`, `remainingPrincipal`).
- **Bolsillo (`Pocket`)**: `name`, `balance`, `rateEA` (0 = sin rendimiento), `archived`, `system`. El `operating` (`system:true`) **siempre existe, no se archiva, no devenga**; es la cuenta base de deudas/cobros en la UI. Extras: `accountRef` (cuenta/llave Bre-B para recibir; enmascarado `••••1234` fuera del editor) y `qrFileName` (PNG privado del módulo escáner; **no viaja en respaldo JSON**). `src/domain/pockets.ts`, `rates.ts`; editor `ConfigurarBolsilloSheet.tsx`.
- **Tarjeta**: una `Debt` con `kind:'credit_card'` (vs `loan`). `cutoffDay`, `paymentDay`, `paymentStrategy` (`fixed|minimum_estimated|full_cycle`), `cardLast4` (casa notificaciones/recibos), `installmentPlans`, `currentStatementOverride`. `src/domain/cardBilling.ts`, `cardPurchase.ts`, `debtCardPresets.ts` (color cosmético).
- **Ciclo**: ciclo tarjeta (corte→pago) y ciclo sueldo (`payCycle.ts`). Cierre (`src/domain/closing.ts`): solo ledger `cashAffected` por `effectiveDateISO`, ignora apertura/ajustes/transferencias.
- **Movimiento/regla (`MovementRule`)**: `kind income|expense`, `amount`, `frequency`, `pocketId`, `category`, `active`, `start/endDateISO`, `dayOfMonth`, `semimonthlyDays [15,30]`, `semiannualMonths`, `savingsLeadDays`. Frecuencias: `once, weekly, biweekly(14d), semimonthly, monthly, semiannual, annual, monthly_buffer` (colchón variable; **no** es bolsillo). `frequency.ts`, `ruleSchedule.ts`, `ruleOccurrence.ts`.
- **Ocurrencia**: instancia `ruleId:YYYY-MM-DD`. Pago: `toggleOccurrencePaid`/`payRuleOccurrence`/parcial (`registerOccurrencePartialPayment`, solo vía `PagoParcialSheet` en v1; chat y toggles rápidos no aceptan parciales). **Excepción** puntual (`OccurrenceException`: skipped/overrideAmount/fecha/título) sin tocar regla. Al pagar congela snapshot con `paidAtISO`.
- **Deuda (`Debt`)**: `balance`, `monthlyPayment`, `annualRateEA`, `cutoffDay`, `paymentDay`, `extraPayments`, `payments[]` (con `reversalBlocked`), `active`. Amortización negativa si cuota < intereses.
- **Cuenta por cobrar (`Receivable`)**: `debtor`, `contactPhone?`, `amount`, `expectedDateISO`, `includedInProjection`, `collected`, `collectionCredit`, `disbursementDebit` (prestar desde operativa saca caja; cobrar la devuelve).
- **Plantillas de movimiento**: fijan tipo/categoría/frecuencia y preguntan una sola cosa más. **No son tipo nuevo**: guardan `MovementRule` normal vía `upsertRule` (`src/domain/movementTemplates.ts`, 9): `salary` (semimonthly, día pago), `extra_income` (once, título/nota), `rent_income` (monthly def.1), `rent` (monthly def.1), `utilities` (monthly, proveedor Energía/Agua/Gas/Internet/Telefonía/Otro + día def.15, monto variable), `subscriptions` (monthly, Netflix/Spotify/Disney+/YouTube/iCloud/HBO Max/Otro + día def.15), `groceries` (once o `monthly_buffer`, variable), `health` (monthly def.15), `education` (monthly|semiannual def.1). Solo alta sin contexto muestra selector; editar/`draft` usa formulario genérico.
- **Meta (`Goal`)**: **es un bolsillo**, progreso = saldo de `pocketId`, aportar = transferencia (`contributeToGoal`). Dos activas no comparten bolsillo; archivar conserva bolsillo/historial.
- **Prestaciones (`PayrollProfile` opcional)**: salario bruto/neto detectado o manual, `salaryHistory` por tramos, inicio empleo, variables habituales, auxilio transporte, retención manual. Prima (30jun/20dic) e intereses cesantías (12% anual) se agendan como reglas `once` categoría Prestaciones; cesantías al fondo, **nunca** suman liquidez ni crean regla. Vacaciones, neto, liquidación. Horas extra: `src/domain/overtime.ts` (42h, divisor 210, tope 12h/sem). `domain/payroll/*`, `state/payrollSelectors.ts#usePayrollView`.
- **Mi moto (`Vehicle`)**: una activa v1 (segunda sin archivar rechazada). No mueve dinero: agrupa reglas con `vehicleId`+`vehicleExpenseKind` (soat/tecno/impuesto/gasolina/mantenimiento/seguro/parqueadero/otro) y documentos (soat/tecno/tarjeta_propiedad/licencia) archivos privados; bytes no viajan en respaldo. Provisión mensual informativa. `domain/vehicles.ts`, `vehiclePresets.ts` (sin montos hardcodeados), `vehicleSavings.ts`, `vehicleDocuments.ts`.
- **Snapshot/bandeja**: Bandeja mensajes (`domain/inbox/*`, `state/InboxStore.tsx`): escucha notificaciones bancos/Wallet/SMS y textos compartidos, enmascara saldo/cupo/cuentas/teléfonos/fechas antes de elegir monto, propone borrador `pending`; nunca muta solo; `card_payment` siempre a revisión, nunca como gasto. Snapshot sistema `AssistantSnapshotV1` (`domain/assistantBridge/snapshot.ts`, `SystemAssistantSync.tsx` → módulo `app-systemassistant`) para AppFunctions/App Intents. Widget `HomeWidgetSnapshotV2` (`HomeWidgetSync.tsx`) y moto widget: solo renderizan, no calculan.
- **OCR/comprobante**: escáner nativo (`Modules/ReceiptScanner/`, ML Kit), cola `state/ReceiptStore.tsx`, análisis `domain/receipt/*`. Auto-registro solo con confianza alta (`AUTO_REGISTER_CONFIDENCE`) + ajuste activo + sin duplicado; si no, revisión. Resultado = regla `once`. Desde asistente: cámara/portapapeles/galería → `ReceiptStackCard`.
- **Asistente**: chat local ES (`domain/chat/*` parser puro, `screens/assistant/useChatSession.ts`). Consultas (proyección, movimientos, deudas, metas, prestaciones), registro con recibo+undo (`state/chatActions.ts`), mensajes bancarios pegados → bandeja (`BankMessageCard`, sin alimentar parser chat). Modelo local opcional descargado refuerza; sin él, parser literal.

### 1.4 Invariantes de dominio (no son bugs)

1. Todo incluido en proyección al cargar (`domain/projectionInclusion.ts`); no hay toggles de inclusión.
2. Disponible Hoy = líquido − metas activas − piso/colchón − pendientes hasta próximo pago (`domain/safeToSpend.ts`); única fuente Hoy/asistente/notificaciones/widget.
3. `domain/` puro; pantallas no tocan MMKV: todo vía store (`state/FinancialStore.tsx`).
4. Ledger append-only, reversos con `reversesId`; borrar regla conserva pagos (`signedAmount:0`). Caja (`pocketDeltas`) ≠ economía (`amount`).
5. Escenario `SimulationPatch` nunca muta estado ni entra en respaldo.
6. Experiencia `simple` (defecto nuevas) oculta escenarios/tasas/detalle legal; `advanced` muestra. Nunca borra datos.

---

## 2. Mapa de navegación completo

Fuente: `src/navigation/RootNavigator.tsx` (montaje) + `types.ts` (params). Secundarias perezosas (`deferredScreen`+`require`): primera navegación evalúa módulo (frío lento ≠ cuelgue).

### 2.1 Árbol real

```
NavigationContainer
└─ RootStack (initial = Onboarding | MainTabs, decidido una vez)
   ├─ Onboarding (solo si !initialized && !onboardingDismissed)
   ├─ MainTabs (AppSidebarProvider + puentes share/shortcuts)
   │  ├─ HoyTab→HoyStack: HoyHome · MovimientoDetalle · ExcepcionPuntualSheet · PagoParcialSheet · CierreQuincenaSheet · AjustarSaldoSheet · EditarPisoSheet · WhatIfSheet
   │  ├─ PlanTab→PlanStack: PlanHome · LineaTemporalHome · MovimientoDetalle · ExcepcionPuntualSheet · PagoParcialSheet · DeudasHome · DeudaDetalle · SimularAbonoSheet · WhatIfSheet · EditarPisoSheet · MetasHome · MiMotoHome · MotoDetalleSheet · MotoCalendarioSheet · MotoFormSheet · MotoAhorroSheet · MotoGastoSheet · VehicleDocumentCaptureSheet · VehicleDocumentViewerSheet · DeudaPlanSheet · CreditSimulatorSheet
   │  ├─ PlataTab→PlataStack: MovimientosHome · ReglaDetalle · ConfigurarBolsilloSheet · ControlSheet
   │  └─ AsistenteTab→AssistantStack: Asistente
   ├─ PerfilConfig (+RecordatoriosSheet·BancosSheet·MensajesSheet·DiasPagoSheet)
   ├─ Prestaciones (+PrestacionesConfigSheet·HistorialSalarialSheet·PrestacionDetalleSheet·SalarioNetoSheet·VacacionesSheet·LiquidacionSheet·HorasExtraSheet)
   ├─ RespaldoJsonSheet·AjustarSaldoSheet·MetaFormSheet·PlanPrimaSheet·MarcarPagoSheet·PagoParcialSheet
   ├─ AnalizarMensajeSheet·BandejaSheet·HistorialAsistenteSheet
   ├─ Comprobantes·EscanearComprobante·ComprobanteReview·ComprobanteReviewSheet·SharedImageDestinationSheet
   └─ MovimientoFormSheet·DeudaFormSheet·PorCobrarFormSheet·TransferirBolsillosSheet
```

Entradas montadas: 33 raíz (incl. MainTabs/Onboarding), 8 Hoy, 21 Plan, 4 Plata, 1 Asistente. Varias comparten componente (MovimientoDetalle Hoy/Plan shared element `event-<key>`; PagoParcial Hoy/Plan/raíz; ComprobanteReview pantalla+modal).

**Discrepancias código vs mapa (gana código):**
- `src/screens/resumen/ResumenScreen.tsx` existe pero **no montado**; tipos `ResumenStackParamList` etc. en `types.ts` huérfanos. No buscar pantalla Resumen.
- Mapa 09/10 no lista `VehicleDocumentCaptureSheet/ViewerSheet` ni `SharedImageDestinationSheet`; código sí (Plan/raíz).
- `AjustarSaldoSheet` en Hoy y raíz; accesos vivos por raíz. `WhatIfSheet`/`EditarPisoSheet` registradas en Hoy y Plan.

### 2.2 Tabs

`MainTabBar.tsx` (`nativeTabBar=false`): 4 destinos, `accessibilityIdentifier`=nombre ruta (`HoyTab`…`AsistenteTab`), label «X, seleccionada». Hueco central para FAB (Plata `marginLeft:50`). Iconos `getTabIcon(hoyTab|planTab|plataTab)` + `sparkle`.

### 2.3 Sidebar

`components/ui/AppSidebar.tsx`, destinos `navigation/sidebarDestinations.ts`: tabs Hoy/Plan/Plata/Asistente; Perfil (avatar→PerfilConfig); «Planificación» Línea temporal/Deudas/Metas; «Gestión» Bandeja (contador), Comprobantes, Mi moto, Prestaciones. Encima resumen pendientes (`state/sidebarSummary.ts`: atrasados, pago hoy, cierre, sobres). Gesto swipe-derecha solo en 4 raíces tab (`SIDEBAR_GESTURE_ROUTES`); exclusión sobre carrusel Plata y gráfico Plan (§5.3).

### 2.4 FAB «+» (`components/ui/QuickAddFab.tsx`, `<QuickAddFab docked/>` en tab bar)

5 acciones in-app en orden: `movement` Registrar movimiento→MovimientoFormSheet{}; `receipt` Escanear comprobante→EscanearComprobante; `transfer` Transferir entre bolsillos→TransferirBolsillosSheet; `debt` Nueva deuda→DeudaFormSheet{}; `receivable` Nueva cuenta por cobrar→PorCobrarFormSheet{}. Formularios en pila raíz a propósito. IDs: FAB `quick-add-fab`, filas `quick-add-<id>`. Labels: «Abrir/Cerrar acciones rápidas / menú de acciones».

Burbuja Android (`src/quickadd/QuickAddOverlayApp.tsx`, proceso `:quickadd`): **4 acciones sin escaneo** (`QUICK_ADD_ACTIONS`: movimiento, deuda, por cobrar, transferir), mismas 4 hojas en navigator propio.

### 2.5 Selector plantillas y MovimientoFormSheet

`MovimientoFormSheet.tsx` 3 modos: sin contexto→selector (primarias + «Más tipos»); con `templateId`→mini-form (`MovementTemplateForm.tsx`); con `ruleId`/`draft`→genérico completo con «Más detalles». Detalle plantillas §1.3. Guardado=`upsertRule`. Monto fijo prefilla ledger (`domain/movementMemory.ts`, «Último registro: $…»/«Usar último: $…»); servicios/mercado arrancan 0. Compra tarjeta en genérico: cuotas 1–120 + día primer pago + preview impacto; no es plantilla.

### 2.6 Ruta → archivo

| Ruta | Pila | Archivo |
|---|---|---|
| Onboarding | Raíz | `screens/onboarding/OnboardingScreen.tsx` |
| HoyHome | Hoy | `screens/hoy/HoyScreen.tsx` |
| CierreQuincenaSheet | Hoy | `screens/hoy/CierreQuincenaSheet.tsx` |
| PlanHome | Plan | `screens/plan/PlanScreen.tsx` |
| LineaTemporalHome | Plan | `screens/timeline/LineaTemporalScreen.tsx` |
| MovimientoDetalle | Hoy/Plan | `screens/timeline/MovimientoDetalleScreen.tsx` |
| ExcepcionPuntualSheet | Hoy/Plan | `screens/timeline/ExcepcionPuntualSheet.tsx` |
| PagoParcialSheet | Hoy/Plan/Raíz | `screens/timeline/PagoParcialSheet.tsx` |
| DeudasHome | Plan | `screens/debts/DeudasYPorCobrarScreen.tsx` |
| DeudaDetalle | Plan | `screens/debts/DeudaDetalleScreen.tsx` |
| SimularAbonoSheet | Plan | `screens/debts/SimularAbonoSheet.tsx` |
| DeudaPlanSheet | Plan | `screens/plan/DeudaPlanSheet.tsx` |
| CreditSimulatorSheet | Plan | `screens/plan/CreditSimulatorSheet.tsx` |
| MetasHome | Plan | `screens/plan/MetasScreen.tsx` |
| MiMotoHome | Plan | `screens/vehicle/MiMotoScreen.tsx` |
| MotoFormSheet | Plan | `screens/vehicle/MotoFormSheet.tsx` |
| MotoGastoSheet | Plan | `screens/vehicle/MotoGastoSheet.tsx` |
| MotoAhorroSheet | Plan | `screens/vehicle/MotoAhorroSheet.tsx` |
| MotoDetalleSheet | Plan | `screens/vehicle/MotoDetalleSheet.tsx` |
| MotoCalendarioSheet | Plan | `screens/vehicle/MotoCalendarioSheet.tsx` |
| VehicleDocumentCaptureSheet | Plan | `screens/vehicle/VehicleDocumentCaptureSheet.tsx` |
| VehicleDocumentViewerSheet | Plan | `screens/vehicle/VehicleDocumentViewerSheet.tsx` |
| MovimientosHome | Plata | `screens/movements/MovimientosYBolsillosScreen.tsx` |
| ReglaDetalle | Plata | `screens/movements/ReglaDetalleScreen.tsx` |
| ConfigurarBolsilloSheet | Plata | `screens/movements/ConfigurarBolsilloSheet.tsx` |
| ControlSheet | Plata | `screens/movements/ControlSheet.tsx` |
| Asistente | Asistente | `screens/assistant/AssistantScreen.tsx` |
| HistorialAsistenteSheet | Raíz | `screens/assistant/components/ConversationHistorySheet.tsx` |
| PerfilConfig | Raíz | `screens/profile/PerfilConfigScreen.tsx` |
| RecordatoriosSheet | Raíz | `screens/profile/RecordatoriosSheet.tsx` |
| BancosSheet | Raíz | `screens/profile/BancosSheet.tsx` |
| MensajesSheet | Raíz | `screens/profile/MensajesSheet.tsx` |
| DiasPagoSheet | Raíz | `screens/profile/DiasPagoSheet.tsx` |
| Prestaciones | Raíz | `screens/payroll/PrestacionesScreen.tsx` |
| PrestacionesConfigSheet | Raíz | `screens/payroll/PayrollConfigSheet.tsx` |
| HistorialSalarialSheet | Raíz | `screens/payroll/HistorialSalarialSheet.tsx` |
| PrestacionDetalleSheet | Raíz | `screens/payroll/PrestacionDetalleSheet.tsx` |
| SalarioNetoSheet | Raíz | `screens/payroll/SalarioNetoSheet.tsx` |
| VacacionesSheet | Raíz | `screens/payroll/VacacionesSheet.tsx` |
| LiquidacionSheet | Raíz | `screens/payroll/LiquidacionSheet.tsx` |
| HorasExtraSheet | Raíz | `screens/payroll/HorasExtraSheet.tsx` |
| RespaldoJsonSheet | Raíz | `screens/movements/RespaldoJsonSheet.tsx` |
| AjustarSaldoSheet | Raíz/Hoy | `screens/resumen/AjustarSaldoSheet.tsx` |
| EditarPisoSheet | Hoy/Plan | `screens/resumen/EditarPisoSheet.tsx` |
| WhatIfSheet | Hoy/Plan | `screens/resumen/WhatIfSheet.tsx` |
| MetaFormSheet | Raíz | `screens/goals/MetaFormSheet.tsx` |
| PlanPrimaSheet | Raíz | `screens/hoy/PlanPrimaSheet.tsx` |
| MarcarPagoSheet | Raíz | `screens/hoy/MarcarPagoSheet.tsx` |
| AnalizarMensajeSheet | Raíz | `screens/inbox/AnalizarMensajeSheet.tsx` |
| BandejaSheet | Raíz | `screens/inbox/BandejaSheet.tsx` |
| Comprobantes | Raíz | `screens/receipts/ComprobantesScreen.tsx` |
| EscanearComprobante | Raíz | `screens/receipts/EscanearComprobanteScreen.tsx` |
| ComprobanteReview / ComprobanteReviewSheet | Raíz | `screens/receipts/ComprobanteReviewScreen.tsx` |
| SharedImageDestinationSheet | Raíz | `screens/receipts/SharedImageDestinationSheet.tsx` |
| MovimientoFormSheet | Raíz+overlay | `screens/movements/MovimientoFormSheet.tsx` |
| DeudaFormSheet | Raíz+overlay | `screens/debts/DeudaFormSheet.tsx` |
| PorCobrarFormSheet | Raíz+overlay | `screens/debts/PorCobrarFormSheet.tsx` |
| TransferirBolsillosSheet | Raíz+overlay | `screens/movements/TransferirBolsillosSheet.tsx` |

Externos que navegan: shortcuts launcher (`state/ShortcutSync.tsx`: gasto/ingreso→Movimiento, escanear→Escanear, cierre→Hoy/Cierre), tile QS, widget Hoy/moto (`hoy`, `plan`, `moto:doc:`, `moto:add:`), notificación recordatorio→MarcarPago (revalida), bandeja→sheet `:inboxaction`, share texto→BandejaSheet, share imagen→revisión o SharedImageDestinationSheet.

---

## 3. Funcionalidad por funcionalidad

Acción = store `FinancialStore.tsx` vía `useFinancialActions()` salvo otro store. Persistencia §3.13.

### 3.1 Onboarding
Entrada: `!initialized && !onboardingDismissed` (una vez, `RootNavigator.InitialRouteReader`); también desde vacío Hoy. Flujo (`OnboardingScreen.tsx`): días pago→saldo→ingreso (crea regla salario)→fijos→deuda opcional→meta opcional→finalizar; «Saltar por ahora». Acción `completeOnboarding`/`dismissOnboarding`. Salario detectado solo propone, no crea prestaciones auto.

### 3.2 Hoy
Héroe=`useSafeToSpend()` + `HeroChartBackground` (Canvas estático fuera listas). Próximos con badge «Atrasado», metas (progreso=bolsillo), cierre, aviso bandeja, tarjeta recordatorios apagados, «Llegó un ingreso extra»→`PlanPrimaSheet` (`applyIncomeAllocation` atómico deuda/meta/operativa). Navega: compromiso→MovimientoDetalle (pila Hoy), metas→MetaFormSheet raíz, cierre→CierreQuincenaSheet, recordatorios, bandeja. Vacío: `EmptyStateCard` «Empieza con tus pagos» (~998). Urgente: atrasados visibles aunque período < `pendingSinceISO`.

### 3.3 Plata
Carrusel `PocketCarousel` (saldo, tasa, QR), reglas, captura. Bolsillos: «Nuevo bolsillo»/tarjeta→`ConfigurarBolsilloSheet` (`create/update/archive/restorePocket`, accountRef+QR; archivar exige saldo 0, reasignar reglas, completar transferencias; operativa no archivable). Reglas: fila→`ReglaDetalle`→Editar abre Movimiento raíz; «Nuevo movimiento»→selector; sugerencias recurrencia (`RecurrenceSuggestionRow`, «No volver a sugerir…») desde ledger. Captura: Comprobantes, Bandeja, Analizar, Transferir, Control (sobres por categoría+sugeridos 3 meses, suscripciones recurrentes), Saldo inicial→`AjustarSaldoSheet`, Respaldo. Vacío: «Sin movimientos configurados» (~690). Archivado oculto en selectores, historial resuelve por id; `PendingTransfersCard` hasta `confirmPocketTransfer`.

### 3.4 Plan, línea temporal, escenarios
Gráfico `ProjectionChart` (único Canvas interactivo) + scrub; panel día `resumen/DayMovementsPanel.tsx` explica proyección (deltas vs `balanceAfter`, omite transferencias/compras tarjeta/pagadas aparte). Accesos Plan: línea temporal, deudas (+plan pago, +simular crédito), metas, Mi moto, prestaciones, horas extra, colchón→EditarPiso, escenarios→WhatIf **solo avanzado**. `WhatIfSheet`: hipótesis temporal, escenarios ≤3+activo MMKV `sanquincena:scenarios`, veredicto peor punto+piso no saldo final. `LineaTemporalScreen`: filtro anclado título (Todos/Ingresos/Gastos/Pendientes/Rendimientos, activo en accessibilityLabel+secondaryRow), deep link asistente `linkId` reaplica tras Limpiar, fila→MovimientoDetalle. Vacíos `EmptyStateCard` ×2.

### 3.5 Detalle ocurrencia / pago / parcial / excepción
`MovimientoDetalleScreen`: monto, estado (pagada/pendiente/atrasada/parcial faltante), marcar pagada (fallback pasada `ruleOccurrenceEventFor`), parcial→`PagoParcialSheet` (cuotas bolsillo+fecha; snapshot al primero; revertir solo última; tras reconciliar no toca saldo), excepción→`ExcepcionPuntualSheet` (saltar/override monto-fecha-título solo esa vez), editar→Movimiento{ruleId}. Vacío si ocurrencia no existe. Con parciales: toggle no paga (abre detalle), no mover start regla ni borrar con faltante.

### 3.6 Deudas y por cobrar
Lista `DeudasYPorCobrarScreen`+`DebtCardPager` (tarjetas preset color), por cobrar agrupado `ReceivableGroupCard`. Alta: `DeudaFormSheet` (`upsertDebt`, estrategia tarjeta, planes cuotas preview), `PorCobrarFormSheet` (`upsertReceivable`, teléfono contacto sistema). Detalle `DeudaDetalleScreen`: cronograma, abono extra (`recordExtraDebtPayment`; `SimularAbonoSheet` solo simula), cuota (`pay/undoDebtInstallment`), compra (`recordCardPurchase`), override extracto. `DeudaPlanSheet` (`debtPlan.ts` avalancha/bola nieve, **simula no paga**, cuota atorada sin fecha). `CreditSimulatorSheet` no crea deuda. Por cobrar: `markReceivableCollected`.

### 3.7 Metas
`MetasScreen` lista progreso=bolsillo; `MetaFormSheet` raíz `create/update/archiveGoal`, `contributeToGoal`=transferencia. Desde Hoy/Plan/sidebar/asistente.

### 3.8 Mi moto
`MiMotoScreen`: foto, placa normalizada, km, documentos vencimientos, gasto mes, provisión. `MotoFormSheet` (`upsertVehicle` una activa). `MotoGastoSheet` inmediato/programado (presets sin montos, `savingsLeadDays` antelación) reglas con `vehicleExpenseKind`. `MotoAhorroSheet` configure/contribute/calculation (`configure/contributeVehicleGoals`). `MotoDetalleSheet{ruleId}`, `MotoCalendarioSheet`, `VehicleDocumentCapture/ViewerSheet{kind}` (bytes privados, nombre en estado, no en respaldo). Vacío `EmptyStateCard` (~69).

### 3.9 Comprobantes OCR y share imágenes
Manual: FAB→`EscanearComprobanteScreen` escáner directo `scanDocument(10)`; galería `pickImages`. `Comprobantes` cola; fila→`ComprobanteReview` (preview+hoja revisión; modal `ComprobanteReviewSheet` sin grabber detent[1], única excepción). `ReceiptStore`: OCR secuencial timeout 20s/imagen, análisis puro+modelo local opcional, dedupe bandeja/ledger. **Auto-registro** solo si ajuste on + confianza≥`AUTO_REGISTER_CONFIDENCE` + sin duplicado; si no `review` confirmar/editar/ignorar/reintentar. Al registrar escribe `movementRegistry`, borra ocrText guardado, poda protegiendo abiertos (`receiptPruning`). Share Android (`ReceiptShareSync`+`MainActivity`): `ACTION_SEND(_MULTIPLE) image/*` normaliza proceso principal **no JS**. Entradas: normal + «SanQuincena · Documentos» (`.ShareDocumentActivity`→MainActivity, `preselectedDocument`). Varias/sin moto→OCR normal→revisión/lista (notice). **Una** con moto→retenida sin OCR: `SharedImageDestinationSheet` (comprobante→OCR; documento soat/tecno/propiedad/licencia→`setVehicleDocument` tal cual sin OCR; cerrar sin elegir→comprobante). Lista usa vacío artesanal propio (excepción DS).

### 3.10 Bandeja mensajes y avisos confirmación
Captura Perfil→Captura: listener notificaciones (bancos/Wallet/mensajes), SMS sistema (permiso), «Pedir confirmación». Ingesta dedupe; hidratación antes drenar cola (`MessageInboxSync` espera `InboxStore`; `pending.jsonl` «vacío» = ya drenado). `BandejaSheet`+`BandejaItemCard`: confirmar/ignorar/deshacer; día usa `useChatActions`, anteriores a ancla `affectBalance=false` fecha mensaje; **siempre** toggle «Afectar saldo»; `card_payment` nunca confirmar como gasto; duplicado registry→«Posible duplicado»+«Registrar de todos modos». Manual `AnalizarMensajeSheet` (submit `analyze-submit`, conserva `inboxItemId` si venía bandeja); share texto→envelope paste→BandejaSheet sin permisos. Vacío copy según captura on/off (~39). Avisos: canal «Movimientos por confirmar», solo `pending` claros, `VISIBILITY_SECRET`; Registrar **no abre app**: sheet `:inboxaction` vía `PendingIntent.getActivity` (§4.4); nativo solo publica/cancela/encola, lógica JS; al resolver emite `com.sanquincena.inbox.RESOLVED`, solo proceso principal escribe resumen y solo lote nuevo (republicar resucita resueltos).

### 3.11 Perfil/configuración
`PerfilConfigScreen` tabs `perfil|preferencias|captura` (param `tab`, `PerfilPager` gesto). Perfil: nombre visible («Nombre visible opcional», «Editar nombre/Listo»), Saldo inicial, Respaldo, Prestaciones, modelo local (activar, URL, descargar/cancelar/eliminar, Copiar JSONL, Limpiar casos). Preferencias: Apariencia light/dark/auto (tema sistema sembrado `MainActivity` pre-super.onCreate), Experiencia, Horizonte 90/365, Recordatorios+permiso+ocultar montos, Días pago→DiasPagoSheet, Prestaciones, Respaldo, Botón flotante (overlay+notificaciones; si SO revoca, `App.tsx` apaga ajuste). Captura: acceso notificaciones, Bancos (switches `allowedPackages`), Mensajes/SMS, Pedir confirmación (oculto bloqueado), Registrar automáticamente (§3.9). Avatar FloatingHeader→popup sin sombra→Perfil; validar en frío empaquetado (Fast Refresh lo mostraba bajo contenido = artefacto recarga).

### 3.12 Prestaciones + pantalla global error
`PrestacionesScreen`: `PayrollSummaryCard`, estados Agendado/Recibido/Parcial/Consignada/Falta agendar (`usePayrollView`), vacío (~169)→configurar. `PrestacionesConfigSheet{firstRun}` confirma salario/inicio/variables/auxilio/retención, agenda prima/intereses/cesantías bolsillo. `HistorialSalarialSheet` tramos (`saveSalaryHistory`, prorrateo). `PrestacionDetalleSheet{periodKey}`; parcial nómina vía PagoParcial raíz. `SalarioNeto/Vacaciones/LiquidacionSheet` vacíos sin perfil; `HorasExtraSheet` desde Plan/Prestaciones (`overtime.ts` tope12h). `syncPayrollSchedule` respeta ediciones/pagadas, no resucita `dismissedPeriodKeys`, no toca manual adoptada; detección solo propone. Error global `App.tsx`: fecha dispositivo futura o error numérico/proyección → tarjeta «Guardar respaldo JSON», tras error cálculo «Seleccionar respaldo»→confirmar o «Reiniciar datos» doble confirmación; copias viejas conservadas (recovery).

### 3.13 Asistente
`AssistantScreen`+`useChatSession`: composer (IME Android composición aceptada, iOS no descartar markedTextRange), preview vivo compacta `LiveAnswerPreview` (teclado abierto oculta caption/secundario, «Responder» visible), al responder congela `AnswerCard` query vivo. Chips tarjeta vieja parchean **esa** tarjeta (`respond(patch,sourceQuery)`). Tipos respuesta en `components/answer/*`: métrica/eventos/gráfica(projection sparkline barras nativas sin Canvas listas)/comparación período anterior equivalente (mes en curso mismos días)/deudas/por cobrar/clarify(solo sin respuesta)/follow-ups/referencias linkId. Registrar: `ChatMovementCard` misma preview/recibo vuelo `motion.sharedElement`, ejecutar `chatActions` undo, «Registrar y pagar» atómico, pagar tarjeta refresca (`stateRevision`→«Actualizar respuesta»). Adjunto comprobante cámara/galería/portapapeles→`ReceiptStackCard`→ReviewSheet. Handoffs deuda/porcobrar/transfer/meta/reparto prefilla formulario, parser no mueve dinero. Bancario pegado: `looksLikeBankMessage`→`BankMessageCard` suprime preview/envío parser. Historial activo persiste cada cambio; nueva archiva tope20×30; `HistorialAsistenteSheet` sheet nativo params callbacks; pull carga anteriores sin tocar activa `historical` readOnly; turnos guardan query no tarjeta (reconstruye estado actual). Vacío intro ítem en única List (pull refresca vacío). Recordatorios no chat: `domain/reminders.ts`→`Modules/Reminders` AlarmManager, plan completo `plan_json`+BootReceiver reconstruye sin JS.

### 3.14 Cierre, ingreso extra, ajuste saldo, respaldo, ejemplo
Cierre `CierreQuincenaSheet`: ledger efectiva período terminado (o pago hoy), solo cashAffected, vs compromisos; `closingsSeen` ≤12 no repetir. Ingreso extra `PlanPrimaSheet`: `applyIncomeAllocation` atómico deuda+meta+resto operativa (falla destino=no commitea). `AjustarSaldoSheet`: `reconcileBalanceToday` sin ingreso, reinicia ancla/devengo. `EditarPisoSheet`: `setLiquidityFloor`. Respaldo `RespaldoJsonSheet`+`domain/backup.ts` v4{state,prefs}, acepta v3+migra goals[], rechaza <v3; importar limpia chat/comprobantes/dedupe/escenarios y QR/doc vehículos no referenciados (bytes no viajan, nombre colgado→icono). `loadSampleData` incluye yield_accrual histórico cashAffected:false probar rendimientos sin mover saldo.

### 3.15 Persistencia MMKV
Adaptador `storage/kv.ts#createMMKVStore`. Principal `sanquincena.main`:

| Doc | Clave | Archivo |
|---|---|---|
| Estado v4 | `sanquincena:financial_state` | `storage/repository.ts` |
| Preferencias+sobres | `sanquincena:preferences` | idem |
| Nombre | `sanquincena:profile_name` | idem |
| Recovery ilegible | `sanquincena:financial_state_recovery` | idem |
| Bandeja | `sanquincena:inbox` (MMKV `sanquincena.inbox`) | `storage/inboxRepository.ts` |
| Comprobantes | `sanquincena:receipts` (+`:recovery`) | `storage/receiptRepository.ts` |
| Recurrencia | `sanquincena:recurrence` | `storage/recurrenceRepository.ts` |
| Chat | `sanquincena:chat_history` (MMKV `sanquincena.chat`) | `storage/chatHistoryRepository.ts` |
| Escenarios | `sanquincena:scenarios` | `storage/scenarioRepository.ts` |
| Modelo local | `sanquincena:local_model` / misses | `storage/localModelRepository.ts` |
| Dedupe inverso | `sanquincena:movement-registry` (MMKV `sanquincena.dedupe`) | `state/movementRegistry.ts` |

Esquemas propios bandeja/comprobantes/etc no tocan `SCHEMA_VERSION`. Multiproceso overlay/inboxaction exige parche MMKV multiproceso + `reloadFromStorage()` al reanudar antes escribir.

### 3.16 Arranque `App.tsx`
Providers Financial→Recurrence→LocalModel→Inbox→Receipt→KeyboardInset, `ApplyTheme`, syncs tras primer frame (Home/MotoWidget, SystemAssistant, Live, burbuja). Error fecha futura/cálculo → tarjeta recuperación (§3.12) en vez tabs. Alcanzable cambiando fecha emulador.

---

## 4. UI/DS, temas, motion, accesibilidad e invariantes nativas

### 4.1 Primitivas (`components/ui/index.ts`, `theme/tokens.ts`)
`SheetFormLayout` 42 pantallas importan; grabber nativo `sheetGrabberVisible:true` radio 2xl, no píldora propia ni `SheetHeader.showGrabber` (OFF); excepción `ComprobanteReviewSheet` sin grabber detent[1]. Teclado sheets `max(local,global)`, restaura detent al cerrar. `FloatingHeader` (título/píldora, menú título, sidebar, avatar, secondaryRow) offsets `getFloatingHeader/BottomContentOffset`, `TAB_BAR_HEIGHT` nunca mágicos. Campos TextField/Select/Segmented/Toggle/SettingsRow/FieldQuickSelect/PopupMenu(sin sombra)/SheetStepper+FormChapter/AdvancedOptions/FormActions(`useDiscardGuard`); borradores `useSheetDraft.tsx`+`state/sheetDrafts.ts`. Montos `MoneyInput` (numeric, maxDigits12) + `formatCOP` tabular (compacto MM ≥1e9), prohibido `$` manual. Card solo unidades independientes, Badge, ProgressBar, AllocationRow, EmptyStateCard, AnimatedHeight. Sin Canvas en List (solo ProjectionChart+HeroChartBackground). Busy=`disabled={busy}` layout estable, sin spinner inventado en botones.

### 4.2 Temas/tipografía
`light|dark|auto` sistema, paletas tokens, fondo raíz frame0 (`index.tsx`) sin destello oscuro. `fontScale` nativo una vez clamp[1,1.3] solo tipografía, no spacing/radios; zonas derivadas (exclusión gesto) recalcular escala viva no constantes. Widget colores con tema sistema (`Resources.getSystem()`), no contexto app forzado.

### 4.3 Motion (`.agents/motion.md`, tokens)
`surfaceEnter .24s`, `surfaceExit .16s`, `stateChange`, `sharedElement` solo vuelos tarjeta, stagger filas. Sin Animated. Exit-mount: salir+timer surfaceExit+~30ms, reabrir cancela. Sparkle busy composer única decorativa. QA: sombra fantasma menú (menú sin sombra, FAB sí), back predictivo sidebar módulo `Modules/SidebarBack`, con teclado Back esconde teclado antes cerrar sheet/descartar.

### 4.4 Accesibilidad e IDs estables reales
Español+rol+estado, ≥44×44 (excepciones DS05), color nunca única señal (atrasado badge). `useAccessibility`. IDs (`accessibilityIdentifier=` grep):

| ID | Qué |
|---|---|
| `HoyTab PlanTab PlataTab AsistenteTab` | tabs |
| `quick-add-fab` | FAB |
| `quick-add-movement/-receipt/-transfer/-debt/-receivable` | filas menú (4 en burbuja) |
| `sheet-close` | cerrar SheetHeader sin back |
| `movement-amount` | monto Movimiento **y PorCobrar (colisión)** |
| `transfer-amount` | monto Transferir |
| `analyze-submit` | enviar AnalizarMensaje |
| `inbox-action-undo/-done/-close/-review` | sheet confirmación bandeja |

Resto por label español exacta (Button título=label; campos su etiqueta). **No hay testID producto.**

### 4.5 Invariantes nativas Android
1. Quick-add: burbuja+QuickAddActivity proceso `:quickadd`, **una Activity/proceso**, nunca principal, no quitar parche MMKV multiproceso. Burbuja oculta dentro app. Servicio desde `MainActivity.onResume` no JS sin foco. Debug «Dev Servers» si falta URL dev (This computer/bundle). Menú anclado coordenadas edge-to-edge sin restar insets. Permisos overlay+notificación permanente.
2. Share: `ACTION_SEND(_MULTIPLE) image/*` recibe `MainActivity` proceso principal, **no mover a JS**. Entradas normal + alias Documentos (`.ShareDocumentActivity`→MainActivity preselecciona). Una imagen+ moto retenida SharedImageDestination en vez OCR.
3. Inbox prompts: `PendingIntent.getActivity` directo `InboxActionActivity` proceso `:inboxaction` translúcida — trampolines prohibidos Android12+. Registrar **no abre app**. Nativo solo publica/cancela/encola; lógica JS. Solo `pending` claros, `VISIBILITY_SECRET`.

---

## 5. Riesgos/olores del código — checklist vivo QA

1. **Teclado sheets+asistente (alto).** Sheets inset local 0 si por encima teclado→`max(local,global)`+restaurar detent. Back con teclado: primero esconder (parche ModalSheet.syncBackEnabled; stack handler gate JS `useKeyboardInset`). Asistente adjustResize+global duplica padding→composer al header; preview compacta mantiene Responder. Probar: cada form input-a-input, Back teclado, Gboard composición, pegar rápido composer/campo bandeja (pierde caracteres; emulador paste, físico input text por tandas), primer tap tras paste consumido cerrando teclado Nativo (Back antes pulsar).
2. **Montos COP largos+fontScale (alto).** formatCOP compacta ≥1e9 a $xMM pero cientos millones en filas/héroes; 1.3 debe truncar numberOfLines/flexShrink sin romper ejes. Probar $999.999.999 y $1.234.567.890 en Hoy/Plan/Plata/DeudaDetalle/recibos chat/widget, claro+oscuro, nombres largos ES escala1.3.
3. **Gestos compiten (alto).** Exclusión sidebar anclada pantalla no scroll: reposo cubre carrusel, tras scroll franja desarmada (aceptado pero visible); derivada tipografía 269@1.0→302@1.3, cambiar PocketCarousel sin sidebarGesture.ts rompe. Probar deslizar carrusel/gráfico bordes, swipe-derecha 4 raíces, predictive back sidebar peek/cancel/commit, menú FAB sin sombra fantasma/alineado.
4. **Colisión `movement-amount` + escasez IDs.** PorCobrar reusa ID movimiento; ~15 IDs total resto labels ES. Automatización acotar por pantalla.
5. **Permisos/procesos Android12+/OEM.** Overlay sin draw-overlays no burbuja y ajuste auto-apaga; multiproceso sin reload⇒datos viejos tras overlay. Notific. 13+ sin permiso sin avisos; negativa permanente recordatorios abre ajustes no diálogo. Listener notificaciones ajuste sistema. SMS permiso runtime. Cámara/galería OCR/QR degradan flujo. Probar denegado/permanente, revocar overlay sistema, aviso bandeja bloqueado (no aparecer), recordatorio tras reinicio (BootReceiver plan_json).
6. **Share/documentos (nuevo, alto error).** Retención depende 1 imagen+moto; 2+/sin moto OCR directo. Alias Documentos preselecciona. Sin moto texto registra moto. Bytes QR/foto/doc no en respaldo→import limpio nombres colgados icono. Probar 1 vs2+, con/sin moto, ambas entradas, cerrar chooser, respaldo→limpio sin huecos rotos.
7. **Sheets grabber/esquinas/detents/frío.** Duplicado grabber si showGrabber; cuadrado si falta sheetCornerRadius/clip. Diferidas primer toque lento ≠ cuelgue. Probar abrir cada form, drag grabber, tap fuera, radio claro/oscuro. ReviewSheet sin grabber intencional.
8. **Deep links asistente modal.** navigate MainTabs con modal abierto falla→goBack+tick siguiente linkId; mismo filtro sin linkId no reaplica tras Limpiar. Probar Ver detalle chat, limpiar timeline relanzar, scrub no desfase teclado.
9. **Primer arranque/recursos.** SVG nuevo JS bien pero nativo blanco=APK sin recompilar (bun run android, recarga JS no). Emulador reiniciado sin relanzar dev client crash registerRoot entorno no producto. Menú perfil/fast-refresh artefacto; oscuro primer frame sin recrear Activity setColorScheme. Probar build empaquetada fría.
10. **OEM/listas.** Binding row warning dev ruido; release vigilar filas pesadas (eventRow 19-24ms dev). POCO físico paste e2e no soportado teclear tandas/emulador. Probar scroll timeline meses densos, chat gráficas sin Canvas en filas (si aparece = defecto).

---

## 6. Tabla cobertura

| Pantalla/flujo | Archivo | Cómo probar en dispositivo | Selector/label estable |
|---|---|---|---|
| Onboarding | `screens/onboarding/OnboardingScreen.tsx` | Limpio→días pago/saldo/salario/fijos/deuda/meta; Saltar; no reaparece | «Saltar por ahora»,«Atrás»,«Incluir una deuda/meta» |
| Hoy | `screens/hoy/HoyScreen.tsx` | Héroe disponible, atrasados, metas, cierre; vacío «Empieza con tus pagos» | `HoyTab`;«Ver plan»«Ver todas»«Crear mi primera meta»«Nueva meta»«Ver cierre»«Configurar recordatorios»«Llegó un ingreso extra» |
| Cierre quincena | `screens/hoy/CierreQuincenaSheet.tsx` | Desde Hoy/sidebar/shortcut período cerrado; no repite revisado | «Ver cierre» |
| Plan+scrub | `screens/plan/PlanScreen.tsx` | Gráfico, panel día, piso, accesos | `PlanTab`;«Ver todos los movimientos en la línea temporal» |
| Línea temporal | `screens/timeline/LineaTemporalScreen.tsx` | Filtro título, Limpiar, deep link mismo filtro | «Ver todos»; filtro en label disparador |
| Detalle ocurrencia | `screens/timeline/MovimientoDetalleScreen.tsx` | Desde Hoy/Plan; pagada/parcial/excepción; back origen | «\<título\>. \<detalle\>. Ver detalle» |
| Pago parcial | `screens/timeline/PagoParcialSheet.tsx` | Dos cuotas, cerrar otro total, revertir última | botón sheet |
| Excepción | `screens/timeline/ExcepcionPuntualSheet.tsx` | Saltar/override solo esa vez | botón sheet |
| Deudas/por cobrar | `screens/debts/DeudasYPorCobrarScreen.tsx` | Pager, vacío, cobrar | «Deudas y por cobrar»«Plan de pago»«Simular crédito» |
| Detalle deuda | `screens/debts/DeudaDetalleScreen.tsx` | Cronograma, abono real vs Simular (no muta), cuota+undo, compra cuotas | — |
| Plan pago/Simulador crédito | `screens/plan/DeudaPlanSheet.tsx`,`CreditSimulatorSheet.tsx` | No muta; atorada sin fecha | «Plan de pago»«Simular crédito» |
| Metas | `screens/plan/MetasScreen.tsx`,`screens/goals/MetaFormSheet.tsx` | Crear bolsillo vinculado, aportar, archivar conserva bolsillo | «Metas»«Nueva meta» |
| Mi moto/docs | `screens/vehicle/MiMotoScreen.tsx`+`Moto*Sheet.tsx`+`VehicleDocument*.tsx` | Alta, gasto programado antelación, SOAT/licencia, calendario; vacío | «Mi moto» |
| Plata | `screens/movements/MovimientosYBolsillosScreen.tsx` | Carrusel, nuevo bolsillo, archivar saldo/reglas, vacío | `PlataTab`;«Nuevo bolsillo»«Nuevo movimiento»«No volver a sugerir…» |
| Regla detalle | `screens/movements/ReglaDetalleScreen.tsx` | Editar genérico raíz | — |
| Control sobres | `screens/movements/ControlSheet.tsx` | Límites sugeridos 3m, progreso real, suscripciones | «Control» |
| Asistente | `screens/assistant/AssistantScreen.tsx` | Consulta/follow-up/comparación/registrar undo/adjunto/bancario/historial/pull | `AsistenteTab`;«Actualizar respuesta» |
| Historial asistente | `screens/assistant/components/ConversationHistorySheet.tsx` | Reanudar, borrar, histórico readOnly | menú título chat |
| Perfil/prefs/captura | `screens/profile/PerfilConfigScreen.tsx`(+PerfilTab/PreferenciasTab/CapturaTab) | Nombre, tema, horizonte, experiencia, modelo local, permisos | «Editar nombre/Listo»«Permitir mostrarse sobre otras apps»«Activar avisos de confirmación» |
| Recordatorios | `screens/profile/RecordatoriosSheet.tsx` | Permiso permanente→ajustes, ocultar montos, acción→MarcarPago | «Configurar recordatorios» |
| Bancos/Mensajes | `screens/profile/BancosSheet.tsx`,`MensajesSheet.tsx` | Switches paquete, SMS, listener | — |
| Días pago | `screens/profile/DiasPagoSheet.tsx` | Preset/custom 1-4 efecto ciclo Hoy | «Días de pago» |
| Prestaciones/cálculos | `screens/payroll/*Screen.tsx`+sheets | Confirmar salario, historial tramos, agenda, vacío, HE tope12h | «Prestaciones»«Horas extra» |
| Respaldo | `screens/movements/RespaldoJsonSheet.tsx` | Export/import v4+v3; limpieza chat/escenarios/QR | «Respaldo y datos»«Respaldo de datos» |
| Ajustar saldo/piso | `screens/resumen/AjustarSaldoSheet.tsx`,`EditarPisoSheet.tsx` | Reconciliar sin ingreso; brechas piso | «Saldo inicial»«Colchón» |
| Ingreso extra | `screens/hoy/PlanPrimaSheet.tsx` | Reparto atómico, fallo no commitea | «Llegó un ingreso extra» |
| Marcar pago notif. | `screens/hoy/MarcarPagoSheet.tsx` | Acción aviso revalida monto/fecha | acción notificación |
| Selector plantillas+forms mov. | `screens/movements/MovimientoFormSheet.tsx`,`MovementTemplateForm.tsx` | FAB→9 plantillas, Usar último, editar genérico, compra tarjeta cuotas | `quick-add-fab`,`quick-add-movement`,`movement-amount` |
| FAB deuda/porcobrar/transferir | `screens/debts/DeudaFormSheet.tsx`,`PorCobrarFormSheet.tsx`,`screens/movements/TransferirBolsillosSheet.tsx` | 5 menú + 4 burbuja; pendiente confirmar | `quick-add-debt/-receivable/-transfer`;`transfer-amount`; por cobrar reusa `movement-amount` |
| Comprobantes OCR | `screens/receipts/ComprobantesScreen.tsx`,`EscanearComprobanteScreen.tsx`,`ComprobanteReviewScreen.tsx` | Escanear≤10, galería, revisión, reintentar, auto alta confianza, duplicado | «Escanear comprobante» `quick-add-receipt` |
| Share imgs/docs | `screens/receipts/SharedImageDestinationSheet.tsx` | 1 vs 2+, alias Docs, con/sin moto §5.6 | selector sistema |
| Bandeja/Analizar | `screens/inbox/BandejaSheet.tsx`,`AnalizarMensajeSheet.tsx` | Confirmar/ignorar/undo, Posible duplicado, Afectar saldo, card_payment revisión, vacíos | `analyze-submit` |
| Sheet confirmación notif. | `screens/inbox/InboxActionSheet.tsx` | Registrar aviso **no abre app**; undo/cerrar/revisar | `inbox-action-undo/-done/-close/-review` |
| Burbuja overlay | `src/quickadd/QuickAddOverlayApp.tsx` | Perfil activar, arrastrar sobre otra app, 4 acciones, revocar permiso | `quick-add-<id>` ×4 |
| Escenarios | `screens/resumen/WhatIfSheet.tsx` | Avanzado, guardar/recuperar, veredicto peor punto, no muta | acceso Plan |

---

## 7. Lo que NO existe (no inventar en QA)

- **No pantalla Resumen montada** (`ResumenScreen.tsx` muerto, comentario RootNavigator); sheets sí (piso/what-if/ajustar).
- **Sin backend/cuentas/login/nube/red** salvo descarga modelo local opcional y sistema (notif/share).
- **Sin testID producto** (§4.4).
- **Burbuja sin escaneo**: cámara solo FAB in-app/shortcuts/asistente.
- **Parcial no desde chat/toggles**: solo PagoParcialSheet.
- **Sin entidad quincena** ni motores paralelos moto/prestaciones: reglas/deudas/bolsillos normales.
- **Plantillas no tipo distinto; handoffs parser no mueven dinero** solo prefilla.

## Apéndice archivos ancla

Navegación `navigation/RootNavigator.tsx,types.ts,MainTabBar.tsx,sidebarDestinations.ts,tabReset.ts`. Estado `state/FinancialStore.tsx,financialSelectors.ts,payrollSelectors.ts,chatActions.ts,InboxStore.tsx,ReceiptStore.tsx,movementRegistry.ts` + `*Sync.tsx` (MessageInbox, ReceiptShare, TextShare, Shortcut, Home/MotoWidget, SystemAssistant, Live, Reminder). Dominio `domain/types.ts,safeToSpend.ts,projection.ts,movementTemplates.ts,payCycle.ts,closing.ts,debtPlan.ts,cardBilling.ts,payroll/*,inbox/*,receipt/*,chat/*`. Persistencia `storage/kv.ts,repository.ts,inboxRepository.ts,receiptRepository.ts,chatHistoryRepository.ts,scenarioRepository.ts,recurrenceRepository.ts,localModelRepository.ts`. Nativo `android/app/src/main/AndroidManifest.xml` (`:quickadd`,`:inboxaction`,`.ShareDocumentActivity`), `Modules/MessageInbox/*` (`InboxPromptBridge.kt,InboxActionActivity.kt`), `Modules/QuickAddOverlay/*`, `Modules/ReceiptScanner/*`, `Modules/Reminders/*`. Entrada proceso `src/index.tsx`, `quickadd/QuickAddOverlayApp.tsx`, `inboxaction/InboxActionApp.tsx`.