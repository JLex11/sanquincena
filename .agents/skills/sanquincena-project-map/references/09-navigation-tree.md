> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

## 4. Mapa de navegación

### 4.1 Árbol

```text
NavigationContainer
└─ RootStack
   ├─ Onboarding          ← solo si !initialized && !onboardingDismissed
   ├─ MainTabs
   │  ├─ HoyTab    → HoyStack:    HoyHome + Historial + MovimientoDetalle + ajustes
   │  ├─ PlanTab   → PlanStack:   PlanHome + línea temporal + deudas + PorCobrarDeudor + metas + escenarios + MiMotoHome (+ MotoFormSheet/MotoGastoSheet) + DeudaPlanSheet/CreditSimulatorSheet
   │  ├─ PlataTab  → PlataStack:  MovimientosHome (cuentas, reglas y captura) + ReglaDetalle, MovimientoDetalle y sus hojas, ConfigurarBolsilloSheet, ControlSheet
   │  └─ AsistenteTab → AssistantStack: Asistente
   ├─ PerfilConfig
   ├─ RecordatoriosSheet
   ├─ BancosSheet
   ├─ MensajesSheet
   ├─ DiasPagoSheet
   ├─ Prestaciones
   ├─ PrestacionesConfigSheet
   ├─ HistorialSalarialSheet
   ├─ PrestacionDetalleSheet
   ├─ SalarioNetoSheet
   ├─ VacacionesSheet
   ├─ LiquidacionSheet
   ├─ HorasExtraSheet
   ├─ RespaldoJsonSheet
   ├─ AjustarSaldoSheet
   ├─ MetaFormSheet
   ├─ PlanPrimaSheet
   ├─ MarcarPagoSheet
   ├─ PagoParcialSheet
   ├─ HistorialAsistenteSheet
   ├─ AnalizarMensajeSheet
   ├─ BandejaSheet
   ├─ Comprobantes
   ├─ EscanearComprobante
   ├─ ComprobanteReview
   ├─ ComprobanteReviewSheet
   ├─ MovimientoFormSheet
   ├─ DeudaFormSheet
   ├─ RepartoDeudaSheet
   ├─ PorCobrarFormSheet
   ├─ PorCobrarCuentaSheet
   ├─ RegistrarCobroSheet
   └─ TransferirBolsillosSheet
```

**Hoy / Plan / Plata.** La app se organiza por pregunta, no por tipo de dato. `ResumenScreen`
queda como referencia histórica y no se monta: su gráfico se compone en `PlanScreen` y su héroe
se reemplazó por el disponible de `HoyScreen`. `LineaTemporalScreen` y `DeudasYPorCobrarScreen`
se reutilizan dentro de `PlanStack`. El `QuickAddFab` de la app tiene tres acciones (registrar,
escanear, preguntar); la burbuja Android conserva sus cuatro flujos de captura.

Los formularios de alta rápida viven en la **pila raíz** a propósito: el `QuickAddFab` los abre
desde cualquier pestaña. No los muevas a la pila de una tab.

El overlay Android tiene su propio árbol en el proceso `:quickadd`:

```text
NavigationContainer
└─ RootStack
   ├─ QuickAddOverlayHome   ← menú anclado a la burbuja
   ├─ MovimientoFormSheet
   ├─ DeudaFormSheet
   ├─ PorCobrarFormSheet
   └─ TransferirBolsillosSheet
```

Las cuatro hojas son las mismas que usa la app; solo cambia el navigator que las presenta.

