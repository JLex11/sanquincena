# Mapa del proyecto y glosario — SanQuincena

> Índice de navegación para agentes. Léelo antes de explorar el repositorio: evita búsquedas
> largas, imports con profundidad equivocada y decisiones que ya se probaron y se descartaron.
>
> **Fuente de verdad:** el código y las pruebas. Este documento solo indexa; si algo no coincide,
> gana el código. Actualízalo cuando muevas o renombres archivos, rutas, acciones del store o
> primitivas.
>
> **Documentos hermanos:** [AGENTS.md](../AGENTS.md) (reglas), [design-system.md](design-system.md)
> (UI y tokens), [motion.md](motion.md) (animaciones y recetas), [docs/patches.md](../docs/patches.md)
> (parches de NitroUI), [README.md](../README.md) (producto).
>
> Revisión: 2026-12-06 · NitroUI 0.3.0 · 1.388 pruebas en 115 archivos.

## 1. En 30 segundos

SanQuincena es una app **nativa** de finanzas personales en COP para Android e iOS. Usa
**NitroUI 0.3.0 + Bun**, no React Native ni Expo. Todo se guarda localmente con MMKV; no hay
backend. La app tiene cuatro pestañas (Resumen, Línea temporal, Deudas, Movimientos), detalles
con *shared elements* y formularios en *bottom sheets*.

```text
src/index.tsx
  └─ src/App.tsx                       providers, tema y recuperación global
      └─ src/navigation/RootNavigator.tsx
          ├─ 4 tabs → pilas propias
          └─ pila raíz → Perfil, respaldo y formularios de alta rápida
              └─ src/screens/**  ←  UI de cada flujo
                  ├─ src/components/ui/**  ←  primitivas compartidas
                  ├─ src/state/FinancialStore.tsx  ←  estado y acciones
                  │   └─ src/domain/**  ←  reglas puras
                  │       └─ src/storage/**  ←  MMKV / repositorio
                  └─ src/theme/tokens.ts  ←  paleta, spacing, tipografía
```

En Android, `src/index.tsx` elige entre `App` y `src/quickadd/QuickAddOverlayApp.tsx` según el
proceso. La burbuja flotante y su Activity viven en el proceso `:quickadd`; no las muevas al
proceso principal (NitroUI 0.3.0 solo permite una Activity por proceso).

Regla de oro: **no empieces con `find .`**. Busca la tarea en la tabla de la sección 3, abre los
archivos en el orden indicado y solo después explora vecinos.

## 2. Inventario anotado

### 2.1 Raíz y capas

| Ruta | Rol | Entra aquí si… |
| --- | --- | --- |
| `src/index.tsx` | Registro del root nativo; elige `App` o `QuickAddOverlayApp` y fija el fondo transparente del overlay. | Necesitas ver cómo arranca la app o cambia el root. |
| `src/quickadd/QuickAddOverlayApp.tsx` | App mínima del proceso `:quickadd`: menú anclado, las 4 hojas y el cierre de la Activity. | Tocas la burbuja, el menú flotante o sus formularios. |
| `src/App.tsx` | `FinancialStoreProvider`, `InboxProvider`, `ReceiptProvider`, `AppKeyboardInsetProvider`, tema, estado global de error/fecha, respaldo de recuperación, `MessageInboxSync`, sincronización del overlay y recarga al reanudar. | Tocas el arranque, el tema global, la recarga del store, la bandeja, los comprobantes o la pantalla de error. |
| `src/state/FinancialStore.tsx` | Fuente de estado: carga, normalización, rendimiento, proyección, acciones y persistencia. Expone `useFinancialStore()` por compatibilidad. | Cualquier acción que cambie datos o necesites una acción nueva. |
| `src/state/financialSelectors.ts` | Contextos y hooks granulares (`useFinancialState`, `useFinancialActions`, `useProjection`, `useTodayISO`, `useStateRevision`, `useFinancialFlags`…). Las acciones tienen identidad estable; el estado, la proyección y la simulación cambian por separado. | Consumes o expones datos del store en una pantalla o componente; prefiere el hook más estrecho. |
| `src/state/chatActions.ts` | Ejecuta y deshace candidatas del asistente; incluye «Registrar y pagar» atómico y undo compuesto. | Tocas el registro, el pago o el deshacer del chat. |
| `src/state/chatHistory.ts` | Historial local del asistente en MMKV `sanquincena.chat` (clave `sanquincena:chat_history`): conversación activa, archivo con tope, guardar/archivar, lectura con `getArchived` y `clearChatHistory()`. Las respuestas se guardan como query, no como tarjeta renderizada. | Tocas la persistencia del chat, el historial o la limpieza al reiniciar/importar. |
| `src/state/inboxActions.ts` | Confirma borradores del motor de mensajes. Caja reutiliza `useChatActions`; los mensajes anteriores al ancla registran con `affectBalance=false` y fecha efectiva del mensaje. | Tocas la confirmación, el undo o el efecto en caja de la bandeja. |
| `src/state/InboxStore.tsx` | `InboxProvider`/`useInbox`: bandeja persistida en MMKV `sanquincena.inbox`, ingesta con dedupe, confirmar/ignorar/deshacer y ajustes de captura; hidrata antes de drenar la cola nativa. Antes de confirmar consulta el registro de movimientos recientes y, si hay un duplicado, muestra «Posible duplicado» con override explícito. | Tocas la bandeja, su persistencia, el dedupe inverso o el ciclo de vida de los items. |
| `src/state/MessageInboxSync.tsx` | Empuja ajustes al módulo nativo, drena `files/message-inbox/pending.jsonl` en arranque/resume y escucha `onMessagesCaptured`; espera la hidratación para evitar la carrera de arranque. | Tocas la captura nativa, el drenaje de la cola o el puente JS↔Kotlin. |
| `src/state/SystemAssistantSync.tsx` | Publica el Read-Model `AssistantSnapshotV1` al módulo nativo `app-systemassistant` en cada cambio de estado y drena `pending.jsonl` en arranque/resume/callback usando `upsertRule`, `payRuleOccurrence`, `payDebtInstallment`/`recordExtraDebtPayment` y `movementRegistry`. | Tocas Jetpack AppFunctions (Android), App Intents (iOS) o el puente nativo de asistente. |
| `src/state/ReceiptStore.tsx` | `ReceiptProvider`/`useReceipts`: cola persistida en MMKV `sanquincena.receipts`, captura nativa, OCR secuencial, análisis puro, dedupe contra bandeja/ledger y registro automático solo con confianza alta; registra la identidad final en `movementRegistry`, poda con `pruneFilesKeeping` y `receiptPruning` protegiendo comprobantes abiertos, y expone confirmar/ignorar/deshacer/reintentar. | Tocas la cola de comprobantes, el auto-registro, la deduplicación, la poda o el ciclo de vida del procesador. |
| `src/state/ReceiptShareSync.tsx` | Drena las imágenes compartidas desde Android (`ReceiptScanner.takeSharedImages()`), las encola en `ReceiptStore` y navega a la revisión o a la lista con un aviso. | Tocas el share target, la cola nativa `files/receipt-share/pending.json` o la navegación tras compartir. |
| `src/state/movementRegistry.ts` | Registro persistente y best-effort de movimientos registrados (MMKV `sanquincena.dedupe`): claves fuerte/suave, monto firmado, fecha y contraparte, con retención y tope. Permite detectar una notificación posterior al registro de un comprobante. | Tocas el dedupe inverso, la retención del registro o el override de duplicados. |
| `src/state/receiptPruning.ts` | Lista pura de `pageFileNames` de comprobantes abiertos que la poda nativa debe conservar. | Cambias qué estados protegen sus imágenes o cómo se poda. |
| `src/storage/kv.ts` | Adaptador síncrono MMKV/memoria. | Pruebas o inicialización de almacenamiento. |
| `src/storage/repository.ts` | Claves, lectura/escritura y recuperación. | Cambias el formato persistido o agregas una preferencia. |
| `src/storage/inboxRepository.ts` | Documento de la bandeja en la clave `sanquincena:inbox` con esquema propio: valida items y settings, descarta basura y devuelve settings frescos (sin compartir `allowedPackages`). No toca el `SCHEMA_VERSION` financiero. | Cambias el formato de la bandeja o sus ajustes. |
| `src/storage/receiptRepository.ts` | Documento de comprobantes en `sanquincena:receipts`: esquema propio, validación de items, settings de auto-registro y retención, y poda de resueltos. No toca el `SCHEMA_VERSION` financiero. | Cambias el formato de la cola OCR o sus ajustes. |
| `src/storage/recurrenceRepository.ts` | Documento de decisiones de recurrencia en `sanquincena:recurrence`: ignorar, posponer o aceptar patrones. Esquema propio; no toca el estado financiero. | Cambias la persistencia de sugerencias o sus decisiones. |
| `src/storage/chatHistoryRepository.ts` | Documento del historial del asistente en `sanquincena:chat_history`: valida turnos y recibos, descarta basura, deriva títulos y aplica los topes (20 conversaciones × 30 turnos). Esquema propio; no toca el estado financiero. | Cambias el formato persistido del chat o su validación. |
| `src/storage/scenarioRepository.ts` | Documento de escenarios en `sanquincena:scenarios`: escenario activo + hasta 3 guardados, normaliza fechas/montos y descarta basura. Esquema propio; no toca el estado financiero ni el respaldo. | Cambias el formato de escenarios o su validación. |
| `src/theme/tokens.ts` | Paletas clara/oscura, spacing, radios, tipografía escalada por el ajuste del sistema (`fontScale` 1–1.3), motion, fuentes y helpers. | Cualquier decisión visual o de accesibilidad tipográfica. |
| `src/types/bun-test.d.ts` | Tipos de `bun:test`. | Rara vez; no es código de producto. |

### 2.2 Dominio puro (`src/domain`) — sin React, UI, storage ni estado

| Archivo | Responsabilidad |
| --- | --- |
| `types.ts` | Contrato de datos, `SCHEMA_VERSION` (v2), tipos de proyección, deuda y ledger. |
| `projection.ts` | Motor de proyección: puntos diarios, eventos, rendimiento, piso y simulación. También renderiza pagos huérfanos de reglas borradas sin tocar el saldo. |
| `ruleSchedule.ts` | Calendario puro de reglas: `isRuleOccurrence`, `ruleOccurrenceDatesBetween` y `nextRuleOccurrence` para `once`, `weekly`, `biweekly`, `monthly`, `semiannual` y `monthly_buffer`. |
| `ledger.ts` | Libro append-only de movimientos reales: montos económicos, deltas por bolsillo, reversos, resúmenes por rango y utilidades de búsqueda. |
| `pocketTransfer.ts` | Crear/confirmar transferencias; registra la inmediata y deja la futura pendiente. |
| `ruleLifecycle.ts` | Borrar una regla sin borrar su historial de pagos. |
| `amortization.ts` | Tabla de deuda, cuota, interés/capital y simulación de abonos extra. |
| `debtPayment.ts` | Registrar/revertir cuotas y bloquear reversiones inválidas. |
| `receivable.ts` | Marcar/desmarcar cobros. |
| `occurrencePayment.ts` | Marcar ocurrencias pagadas y ajustar saldos. |
| `occurrenceException.ts` | Crear/quitar excepciones por ocurrencia. |
| `projectionInclusion.ts` | Normaliza `active`/`includedInProjection` a `true` (invariante). |
| `reconciliation.ts` | Reconciliar saldo real de hoy y fijar el ancla. |
| `advanceDate.ts` | Avanzar fechas y devengar rendimiento pasado. |
| `rates.ts` | Conversión de tasa E.A. a diaria/mensual. |
| `format.ts` | COP, fechas ISO/españolas, días entre fechas y matemática de calendario. |
| `frequency.ts` | Lenguaje único de frecuencias: etiquetas/detalles, `describeRuleSchedule` y normalización de los días quincenales (`semimonthly`). |
| `movementTemplates.ts` | Catálogo puro de plantillas de alta (salario, arriendo, servicios, mercado…): defaults, copy y layout del mini-form; no crea un tipo nuevo de regla. |
| `movementMemory.ts` | Sugerencia del último monto real desde el ledger (match exacto y por palabra completa); prellena plantillas fijas y deja el chip "Usar último" en las variables. Sin React ni storage. |
| `backup.ts` | Estado vacío/de ejemplo, exportar e importar con validación estricta; acepta v1 y lo migra a v2 con backfill del ledger. |
| `chat/` | Motor del asistente en lenguaje natural: normalización, segmentación de palabras pegadas, montos, fechas, léxico, intención, parseo, resolución contra reglas, borradores y handoffs prefilled para deudas/cobros/transferencias (`handoff.ts`). Punto de entrada: `interpret.ts`. Sin React ni storage. |
| `chat/query/` | Consultas: contratos `QuerySpec`/`ChatAnswer`, períodos, parser de consulta, ledger pagado/registrado, motor de respuestas (tendencia, desglose, eventos y rendimientos), comparación de períodos, seguimientos (`followUp.ts`) y referencias a consultas anteriores (`reference.ts`). Las filas pagadas exponen la fecha programada original cuando difiere de la efectiva. Entrada: `parseQuery.ts`, `followUp.ts`, `reference.ts` y `engine.ts`. |
| `inbox/` | Motor de mensajes bancarios: fold que preserva offsets y puntuación, fechas/horas, cuentas y tarjetas, teléfonos, montos COP (formatos `3.200,00` y `1,750,000.00`), saldo/cupo, referencias, clasificador, dirección (los pagos a tarjeta se clasifican como `card_payment` y siempre van a revisión), comercio, categoría, confianza y dedupe. Entrada: `pipeline.ts` (`analyzeMessage`). Perfil inicial: `issuers/bancolombia.ts`; el resto cae en `generic`. Sin React ni storage. |
| `receipt/` | Motor OCR de comprobantes: clasificación tirilla vs. captura bancaria, `list.ts` (listas/resúmenes), reparación de confusiones OCR, selección de total (subtotal/IVA/propina), fechas, NIT, comercio, método de pago, confianza, `confirm.ts` (confirmación manual → análisis) y `MovementDraft`. Las capturas bancarias delegan en `inbox/pipeline`. Entrada: `pipeline.ts` (`analyzeReceipt`). Sin React ni storage. |
| `ruleOccurrence.ts` | Construye el evento de una ocurrencia sin proyección; lo usa `payRuleOccurrence` para fechas pasadas. |
| `recurrence/` | Motor puro de recurrencia: normaliza series del ledger, infiere cadencia (semanal, quincenal, mensual, semestral), calcula confianza/evidencia y produce `MovementDraft` prellenados. Entrada: `detect.ts` y `suggest.ts`. Sin React ni storage. |
| `assistantBridge/` | Contratos puros del puente Nativo ↔ JS (`types.ts`, `snapshot.ts`, `commands.ts`): construye `AssistantSnapshotV1` (saldos, mes pagado vs comprometido, deudas activas, próximos pagos) y valida comandos `register_movement` y `register_debt_payment`. Sin React ni storage. |

El motor de chat se prueba en `src/domain/chat/__tests__/` (montos, fechas, léxico, intención,
parse, segmentación, resolución, adversarial y fuzz). Cualquier frase nueva que falle debe
convertirse en un caso de `parse.test.ts` o `adversarial.test.ts` antes de tocar el parser.

La lógica crítica está cubierta en `src/domain/__tests__/`: `projection.test.ts`,
`amortization.test.ts`, `paymentTransitions.test.ts` (deudas y ocurrencias),
`reconciliation.test.ts`, `rates.test.ts`, `format.test.ts`, `backup.test.ts` y
`ledger.test.ts` (pagos, reversos, transferencias, rendimiento y migración v1→v2). Si agregas una
regla sin prueba, créala ahí antes de tocar `projection.ts`, `amortization.ts` o `ledger.ts`.

### 2.3 Componentes

| Ruta | Rol |
| --- | --- |
| `src/components/MoneyInput.tsx` | Entrada de montos COP con caret y sanitización. |
| `src/components/ProjectionChart.tsx` | Gráfico TGFX + scrub nativo; usa `chartScrub.ts`. |
| `src/components/chartScrub.ts` | Índice del scrub, probado en `tests/chartScrub.test.ts`. |
| `src/components/backupError.ts` | Traduce errores de archivos a mensajes en español. |
| `src/components/ui/index.ts` | Barrel de primitivas; **toda pantalla importa desde aquí**. |
| `src/components/ui/*` | `Card`, `Button`, `Badge`, `SegmentedControl`, `ToggleSwitch`, `TextField`, `SelectField`, `AdvancedOptions`, `SheetHeader`, `SheetFormLayout` (incluye `remeasureKey` para contenido dinámico), `FloatingHeader` y hooks compartidos. |
| `src/components/ui/QuickAddFab.tsx` | FAB de las 4 tabs, menú flotante, `QUICK_ADD_ACTIONS` y `QuickAddRow` compartidos con el overlay. |
| `src/components/ui/FieldQuickSelect.tsx` | Acciones rápidas junto a un campo: `QuickActionTrigger` y `QuickActionMenu`. Dentro de un sheet el menú es un overlay anclado con scrim; fuera, panel inline. |
| `src/components/ui/FieldActionMenuHost.tsx` | Host del sheet que mide el ancla, espera al teclado y pinta los menús de campo con scrim; si no caben, limita el alto y scrollean. |
| `src/components/ui/KeyboardInsetContext.tsx` | Inset global del teclado medido contra la raíz. |
| `src/components/ui/PopupMenu.tsx` | Menú flotante anclado con la entrada/salida del menú del FAB: spring desde el ancla, filas escalonadas, scrim que se desvanece y desmontaje tras la salida. |
| `src/components/ui/EnteringView.tsx` | Fade + lift de contenido que entra una vez; lo usan el asistente y los disclosures. |
| `src/components/ui/useDisclosureChevron.ts` | Gira el chevron de un disclosure entre abajo y arriba con el spring/ease de los menús. |
| `src/components/ui/usePressFeedback.ts` | Feedback de presión compartido (escala 0.96 y spring). |
| `src/components/ui/useAccessibility.ts` | Rol, etiqueta y activación para VoiceOver/TalkBack. |

### 2.4 Navegación

| Archivo | Rol |
| --- | --- |
| `src/navigation/types.ts` | `RootStackParamList`, `RootTabParamList` y un param list por pila. |
| `src/navigation/RootNavigator.tsx` | Tabs, pilas, sheets, opciones de modal y shared elements. |
| `src/navigation/useScreenFocused.ts` | `focus`/`blur` reales de React Navigation. Las tabs quedan montadas tras la primera visita; úsalo para apagar trabajo de consumidores ocultos (p. ej. recurrencia). |
| `src/quickadd/QuickAddOverlayApp.tsx` | Stack del overlay: `QuickAddOverlayHome` + los 4 formularios como modales. |

### 2.5 Pantallas (`src/screens/<feature>`)

| Feature | Archivos y foco |
| --- | --- |
| `resumen/` | `ResumenScreen` (dashboard), `AjustarSaldoSheet` (reconciliar), `EditarPisoSheet` (piso), `WhatIfSheet` (hoja decision-first: compra, ingreso/gasto, ajuste de regla, deudas, financiación y quincena retrasada), `scenarios.ts` (intenciones, presets con datos reales, totales mensuales y descripción del patch), `scenarioAnalysis.ts` (veredicto, margen mínimo, causas y sostenibilidad), `scenarioSolve.ts` (goal seek por búsqueda binaria), `dayMovements.ts` (agregador puro: indexa los eventos por fecha y calcula filas con delta real, neto y omitidos), `scrubIndexStore.ts` (store externo mínimo del índice del scrub) y `DayMovementsPanel.tsx` (panel del día seleccionado bajo el gráfico, con entrada fade + lift, altura de layout animada y debounce del scrub). |
| `timeline/` | `LineaTemporalScreen` (lista por mes + filtros iniciales del asistente, incluido Rendimientos; el filtro se elige en el menú del título y el subtítulo muestra el activo), `timelineListItems.ts` (constructor puro de filas con caché incremental; el texto y las etiquetas a11y se calculan en la fila visible con `timelineRowText`), `timelineFilter.ts` (predicado puro con `all/income/expense/pending/yield`), `MovimientoDetalleScreen` (detalle + pago), `ExcepcionPuntualSheet` (override/skip). |
| `debts/` | `DeudasYPorCobrarScreen` (deudas + por cobrar), `DeudaDetalleScreen` (tabla de cuotas), `DeudaFormSheet` (alta/edición compacta, estimación y contextos de días y eliminación), `PorCobrarFormSheet` (calendario, atajos y contextos de cobro/reversión con protección del borrador), `SimularAbonoSheet`. |
| `movements/` | `MovimientosYBolsillosScreen` (carrusel horizontal de bolsillos, reglas y una sola card «Captura y detección»), `PocketCarousel` (tarjetas de bolsillos), `PendingTransfersCard` (solo transferencias programadas), `CaptureSection` (comprobantes, mensaje bancario y bandeja), `MovimientoFormSheet` con selector inicial de plantillas (`TemplatePicker`), `MovementTemplateForm` (mini-form propio por plantilla: monto + una pregunta contextual), campo de fecha y selectores en `MovementPickers.tsx`, y cálculo de calendario en `calendarDates.ts`. Los contextos del formulario genérico comparten el mismo sheet y Atrás conserva el borrador. `TransferirBolsillosSheet`, `ConfigurarBolsilloSheet`, `RespaldoJsonSheet`, `FormParts.tsx` (helpers locales). |
| `inbox/` | `AnalizarMensajeSheet` (pegar mensaje, previsualizar monto/comercio/fecha/categoría, elegir «Afectar saldo» y registrar/deshacer), `BandejaSheet` (modal de detectados con pendientes y registrados recientes) y `BandejaItemCard` (confirmar/ignorar/deshacer y toggle «Afectar saldo»). Consume `domain/inbox/pipeline`, `state/InboxStore` y `state/inboxActions`. |
| `receipts/` | `ComprobantesScreen` (feed de cola y registrados), `ComprobanteRow` (miniatura, estado y monto), `ComprobanteReviewScreen` (preview grande + hoja inferior con campos, OCR y afectar saldo) y `EscanearComprobanteScreen` (escáner nativo directo, sin decisiones previas, con fallback a galería). Consume `state/ReceiptStore` y `domain/receipt`. |
| `profile/` | `PerfilConfigScreen` (nombre, tema, horizonte, respaldo, reset y «Detección de transacciones»: acceso a notificaciones, captura y bancos). |
| `assistant/` | `AssistantScreen` (chat modal, `TurnRow` memoizado, etiqueta de referencia y «Actualizar respuesta» cuando la revisión del store cambió), `useChatSession` (historial de 5 consultas, respuestas congeladas con `stateRevision`, refresco tras pagar/cobrar, undo, transferencia directa desde handoff, chips contextuales y detección de mensajes bancarios con `looksLikeBankMessage`), composer, `HandoffCard` (con confirmación de transferencia), `BankMessageCard` (previsualiza, deduplica y confirma un mensaje bancario pegado con `useInboxActions`, con override explícito), `LiveAnswerPreview` (modelo compacto en `livePreview.ts` + botón Responder), `ReceiptStackCard` + `receiptStack.ts` (pila viva de comprobantes adjuntos: cola, OCR, revisión, registro y duplicados), `useReceiptAttachments` (escáner, portapapeles y galería → `ReceiptStore` → turno `receipts`), tarjetas de sugerencia/recibo/nota y tarjetas de respuesta (`components/answer/`) para métricas, desglose, tendencia, eventos con «Marcar pagado» y badge «Atrasado», comparación, proyección con minigráfica, deudas con «Pagar cuota», cobros con «Marcar cobrado» y aclaraciones. Incluye `assistantFilterLink.ts` para el deep link, también de rendimientos, y `AssistantGlow` (`components/AssistantGlow.tsx`) para el bloom del estado vacío, excepción documentada en `design-system.md`. El historial local vive en `useChatHistory` y `chatHistoryMapping.ts`: guarda la conversación activa, archiva al iniciar otra y, al hacer pull, `useChatSession` carga bloques de solo lectura de los mensajes anteriores como turnos normales. `ChatHistoryDivider` los separa con hairlines e icono temático (sin card ni header); el spinner nativo se oculta con el color de fondo. Las respuestas se reconstruyen con el estado actual y los recibos/respuestas históricos no ofrecen acciones. | Cualquier cambio del asistente conversacional, consultas, seguimientos, referencias, handoffs, mensajes bancarios desde el chat, comprobantes adjuntos desde el chat, pagos/cobros/transferencias desde el chat, respuestas vivas, vista previa, gráficas o composer. |

### 2.6 Nativos y pruebas

| Ruta | Rol |
| --- | --- |
| `Modules/AccessibilityControl/` | Módulo Nitro para activar controles con lector de pantalla y leer la escala tipográfica del sistema (`getFontScale`). |
| `Modules/BackupFiles/` | Módulo Nitro para elegir/guardar archivos JSON. |
| `Modules/QuickAddOverlay/` | Módulo Nitro + servicio + Activity translúcida de la burbuja (proceso `:quickadd`). |
| `Modules/MessageInbox/` | Módulo Nitro + `SanQuincenaNotificationListener` (proceso principal) + `MessageInboxBridge`: captura notificaciones de paquetes permitidos, dedupe y cola JSONL `files/message-inbox/pending.jsonl` (máx. 200/7 días); ajustes en SharedPreferences `sanquincena.message.inbox`. |
| `Modules/ReceiptScanner/` | Módulo Nitro de captura y OCR: `ML Kit Document Scanner` + photo picker/cámara + imagen del portapapeles en Android, `VisionKit`/`Vision`/`PHPicker`/`UIPasteboard` en iOS. Normaliza imágenes a 2400 px, guarda miniaturas y hash SHA-256, y devuelve líneas OCR con cajas. `pruneFilesKeeping` conserva las páginas y miniaturas indicadas por la cola. Solo nombres de archivo; nunca rutas absolutas. |
| `Modules/SystemAssistant/` | Módulo Nitro del puente Nativo ↔ JS (`SystemAssistantBridge` en Kotlin y Swift): persiste `AssistantSnapshotV1` en `SharedPreferences`/`UserDefaults` y encola comandos en `pending.jsonl` con ajuste optimista de saldos para Jetpack AppFunctions (`android/app/.../SanQuincenaAppFunctionService.kt`, `androidx.appfunctions:1.0.0-alpha08` + KSP) e iOS App Intents (`ios/NitroUI/Intents/`). |
| `patches/nitro-ui-navigation@0.3.0.patch` | Incluye `OverlayNavigationMode` para el fondo transparente del overlay y `onSheetDismissAttempt` para proteger borradores en sheets. |
| `patches/nitro-mmkv@0.3.0.patch` | MMKV multiproceso para compartir estado entre la app y `:quickadd`. |
| `android/`, `ios/` | Proyectos nativos permanentes; identidad `com.sanquincena`. |
| `.nitro/` | Metadatos y enlaces generados; **no editar**. |
| `tests/e2e/helpers.ts` | Helpers AST, estados de prueba y claves permitidas de `layout`/`style`. |
| `tests/characterization/` | Goldens de caja negra generados desde el baseline `fe2e4c7` (proyección, ledger, chat, inbox, receipt, storage, recurrencia). `generate-goldens.ts` solo debe correr contra el snapshot. | Tocas un motor o formato persistido; verifica que la salida sigue idéntica. |
| `benchmarks/` | Arnés reproducible: `fixtures.ts`, `lib.ts`, `run-all.ts`, `track-a|b|c.ts`, `baseline.json` y `after.json`. | Cambias una ruta caliente o quieres comparar antes/después. `bun run bench`. |
| `tests/e2e/tier*.test.ts` | Contratos estáticos, dominio, límites, pairwise y escenarios. |
| `tests/e2e/helpers.test.ts` | Regresión del tokenizador: `#` dentro de regex, `stripComments` y private identifiers. |
| `src/**/__tests__/*.test.ts` | Pruebas unitarias junto al código. |

## 3. Rutas por tarea

| Si la tarea es… | Abre en este orden | No olvides |
| --- | --- | --- |
| Alta/edición de un movimiento | `screens/movements/MovimientoFormSheet.tsx` → `state/FinancialStore.tsx` (`upsertRule`) → `domain/types.ts` (`MovementRule`) → `domain/projection.ts` | Frecuencia por defecto `once`; opciones avanzadas colapsadas; la proyección siempre incluye el movimiento. |
| Plantilla o formulario contextual | `domain/movementTemplates.ts` → `screens/movements/MovementPickers.tsx` (`TemplatePicker`) → `MovementTemplateForm.tsx` → `domain/movementMemory.ts` | Cada plantilla tiene su propio mini-form (monto primero + una pregunta: cuándo te pagan, día de cobro, proveedor o presupuesto), sin «Más detalles». El monto fijo se prellena con el último pago real; los variables muestran "Usar último". Guarda con `upsertRule`. Editar o abrir con `draft` usa el formulario genérico. |
| Detección de recurrencias | `.agents/recurrence-engine-plan.md` → `domain/recurrence/types.ts` → `domain/recurrence/detect.ts` → `domain/recurrence/suggest.ts` → `state/RecurrenceStore.tsx` | El motor solo sugiere y prellena; no crea reglas ni mueve dinero. La UI aparece al pausar/salir de un campo o en una fila colapsada. |
| Mensajes bancarios | `screens/inbox/BandejaSheet.tsx` → `screens/inbox/AnalizarMensajeSheet.tsx` → `screens/assistant/components/BankMessageCard.tsx` → `state/inboxActions.ts` → `domain/inbox/pipeline.ts` → `issuers/bancolombia.ts` → `useChatActions`; captura: `Modules/MessageInbox/` → `state/MessageInboxSync.tsx` → `state/InboxStore.tsx` | Fold propio: no uses `normalizeText` ni `parseChatMessage`. Enmascara fechas, teléfonos, cuentas, saldo y referencias antes de elegir el monto. Mensajes anteriores al ancla van con `affectBalance=false` y fecha efectiva del mensaje. La captura nativa solo filtra paquetes permitidos y nunca muta dinero. La confirmación de la bandeja consulta `movementRegistry` y pide override si ya se registró desde un comprobante. |
| Comprobantes OCR | `screens/receipts/ComprobantesScreen.tsx` → `screens/receipts/EscanearComprobanteScreen.tsx` → `screens/receipts/ComprobanteReviewScreen.tsx` → `state/ReceiptStore.tsx` → `domain/receipt/pipeline.ts` (`list.ts` detecta listas/resúmenes) → `Modules/ReceiptScanner/` → `state/inboxActions.ts`. Desde el chat: `screens/assistant/useReceiptAttachments.ts` → `components/ReceiptStackCard.tsx` → `ComprobanteReviewSheet`. | La cola es asíncrona y secuencial; el auto-registro exige confianza ≥ 0,85, fecha del documento y sin duplicado. Las capturas bancarias delegan en `inbox/pipeline`. Los pagos de tarjeta y las transferencias externas siempre van a revisión. Al registrar se anota el movimiento en `movementRegistry`; una notificación posterior se marca como posible duplicado. La poda conserva las imágenes de comprobantes abiertos. Un mes partido por el OCR («01 de ic / bre de 2026») se repara antes de analizar. Una lista o resumen con varios montos, aunque parezca una captura bancaria, se marca `multiple_transactions` y no adivina uno; las capturas bancarias sin fecha del documento van a revisión. |
| Asistente en lenguaje natural | `screens/assistant/AssistantScreen.tsx` → `useChatSession.ts` → `state/chatHistory.ts` → `storage/chatHistoryRepository.ts` → `domain/chat/interpret.ts` → `parse.ts` → `query/parseQuery.ts` → `query/engine.ts` | Registra gastos/ingresos, marca ocurrencias y responde consultas. Pasado → ledger pagado; compromiso → proyección registrada; nunca suma ambas fuentes. Los seguimientos pasan por `query/followUp.ts` y patchean la última consulta; una frase con monto o verbo de registro nunca es seguimiento. «Registrar y pagar» mueve caja solo al confirmar. El chat activo se persiste; las respuestas del historial se reconstruyen con el estado actual y los recibos archivados son de solo lectura. Agrega frases al corpus de `parse.test.ts`, `adversarial.test.ts` y `query/__tests__/`.
| Cambiar la proyección o el rendimiento | `domain/projection.ts` → `domain/rates.ts` → `domain/types.ts` → `src/domain/__tests__/projection.test.ts` | No metas React ni storage en `domain`; conserva el orden de eventos y el redondeo COP. |
| Cuotas, abonos o deuda | `domain/amortization.ts` → `domain/debtPayment.ts` → `screens/debts/*` → `state/FinancialStore.tsx` | `SimularAbonoSheet` solo simula; el registro real es `recordExtraDebtPayment`. Valida reversión bloqueada. |
| Cuentas por cobrar | `domain/receivable.ts` → `screens/debts/PorCobrarFormSheet.tsx` → `DeudasYPorCobrarScreen.tsx` | `collectionCredit` existe para no duplicar el crédito al reconciliar. |
| Bolsillos y tasa E.A. | `domain/rates.ts` → `domain/advanceDate.ts` → `domain/reconciliation.ts` → `screens/movements/*` | Operativo y remunerado son los únicos `PocketId`; transferencia y rendimiento son eventos distintos. |
| Resumen, piso o escenarios | `screens/resumen/ResumenScreen.tsx` → `screens/resumen/DayMovementsPanel.tsx` → `screens/resumen/dayMovements.ts` → `WhatIfSheet.tsx` → `scenarios.ts` → `scenarioAnalysis.ts` → `scenarioSolve.ts` → `domain/projection.ts` → `storage/scenarioRepository.ts` | El escenario activo y hasta 3 guardados persisten en MMKV, pero no entran al respaldo ni mutan `FinancialState`. El piso se guarda en `state.liquidityFloor`. El panel del día usa la proyección activa (base o escenario) y lista también los eventos `scenario`. El veredicto se calcula sobre el peor momento, no sobre el saldo final. |
| Línea temporal / ocurrencias | `screens/timeline/LineaTemporalScreen.tsx` → `MovimientoDetalleScreen.tsx` → `ExcepcionPuntualSheet.tsx` → `domain/occurrence*.ts` | Una ocurrencia pagada no se puede convertir en excepción; hay snapshot para deshacer. El filtro es `FloatingHeader.titleMenu`; no vuelvas a poner chips en `secondaryRow`. |
| Nueva pantalla, ruta o sheet | `navigation/types.ts` → `navigation/RootNavigator.tsx` → pantalla similar → `components/ui/SheetFormLayout.tsx` | Actualiza el param list y el contrato `F17-T1-04` si agregas/quitas un modal. |
| Nueva primitiva o cambio visual | `components/ui/index.ts` → primitiva existente → `theme/tokens.ts` → `.agents/design-system.md` | Usa tokens, separa `layout`/`style` y aplica `usePressFeedback` + `useAccessibility`. |
| Animación nueva o retoque de movimiento | `.agents/motion.md` → `components/ui/PopupMenu.tsx` → `QuickAddFab.tsx` → `usePressFeedback.ts` | Entrada spring desde el ancla, salida que espera el desmontaje, filas escalonadas, sin sombra sobre lo que escala. |
| Formulario o sheet | `SheetFormLayout` → `SheetHeader` → `TextField`/`MoneyInput`/`SelectField` → pantalla | Footer inline por defecto; el sheet se ajusta al contenido y sube a altura completa con el teclado. |
| Icono nuevo o cambiado | `src/assets/icons/index.ts` + SVG → rebuild nativo | Un reload de JS no actualiza recursos nativos: usa `bun run android` o `bun run ios`. |
| Respaldo, importación o reset | `storage/repository.ts` → `domain/backup.ts` → `screens/movements/RespaldoJsonSheet.tsx` → `App.tsx` | Conserva `SCHEMA_VERSION`; valida fechas futuras y guarda la recuperación antes de sobrescribir. |
| Perfil, tema u horizonte | `theme/tokens.ts` → `screens/profile/PerfilConfigScreen.tsx` → `App.tsx` → `components/ui/FloatingHeader.tsx` | `Appearance.setColorScheme` aplica el tema; el horizonte vive en preferencias. |
| Burbuja flotante / overlay | `src/quickadd/QuickAddOverlayApp.tsx` → `Modules/QuickAddOverlay/` → `src/App.tsx` (`QuickAddOverlaySync`) → `docs/patches.md` | Proceso `:quickadd`; una Activity por proceso; MMKV multiproceso; el menú se ancla a la burbuja; el service se inicia desde `MainActivity.onResume`. |
| Módulo nativo o build | `Modules/<Nombre>/` → `android/` o `ios/` → skill `nitro-ui-native-code` | `bun run nitro-ui prepare` después de cambiar specs; no editar `.nitro`. |
| Dependencias o parches | `docs/patches.md` → `package.json` → `patches/*` | Un upgrade puede saltarse los parches en silencio; revalida antes de subir 0.3.0. |
| Agregar/ajustar pruebas | `tests/e2e/helpers.ts` → tier correspondiente → `__tests__` del módulo | Los tiers 1–4 son contratos: cambiar una firma o archivo puede exigir actualizarlos. |

## 4. Mapa de navegación

### 4.1 Árbol

```text
NavigationContainer
└─ RootStack
   ├─ MainTabs
   │  ├─ ResumenTab    → ResumenStack
   │  ├─ TimelineTab   → TimelineStack
   │  ├─ DebtsTab      → DebtsStack
   │  └─ MovementsTab  → MovementsStack
   ├─ PerfilConfig
   ├─ RespaldoJsonSheet
   ├─ Asistente
   ├─ MovimientoFormSheet
   ├─ DeudaFormSheet
   ├─ PorCobrarFormSheet
   └─ TransferirBolsillosSheet
```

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

### 4.2 Rutas

| Pila | Ruta | Archivo | Params | Se abre desde |
| --- | --- | --- | --- | --- |
| Raíz | `MainTabs` | `RootNavigator.tsx` | — | Arranque. |
| Raíz | `PerfilConfig` | `screens/profile/PerfilConfigScreen.tsx` | — | Menú de perfil del `FloatingHeader`. |
| Raíz | `RespaldoJsonSheet` | `screens/movements/RespaldoJsonSheet.tsx` | — | Perfil y acciones de Movimientos. |
| Raíz | `Asistente` | `screens/assistant/AssistantScreen.tsx` | — | `QuickAddFab` → “Asistente”. Pantalla completa (`card`), no sheet: el sheet host del modal recorta el inset de la barra de navegación. |
| Raíz | `AnalizarMensajeSheet` | `screens/inbox/AnalizarMensajeSheet.tsx` | — | Tarjeta “Analizar mensaje bancario” en Movimientos. |
| Raíz | `BandejaSheet` | `screens/inbox/BandejaSheet.tsx` | — | Tarjeta “Bandeja de detectados” en Movimientos. |
| Raíz | `Comprobantes` | `screens/receipts/ComprobantesScreen.tsx` | `{ notice?: string; noticeKind?: 'info' \| 'error' }` | Tarjeta “Comprobantes” en Movimientos. Pantalla completa. |
| Raíz | `EscanearComprobante` | `screens/receipts/EscanearComprobanteScreen.tsx` | — | Tarjeta “Comprobantes”, FAB y `Comprobantes`. Pantalla completa; abre el escáner nativo directo. |
| Raíz | `ComprobanteReview` | `screens/receipts/ComprobanteReviewScreen.tsx` | `{ itemId: string }` | Fila de comprobante o `EscanearComprobante`. Pantalla completa con preview y hoja inferior. |
| Raíz | `ComprobanteReviewSheet` | `screens/receipts/ComprobanteReviewScreen.tsx` | `{ itemId: string }` | Fila de la pila de comprobantes del asistente. Modal a pantalla completa sobre el chat. |
| Raíz | `MovimientoFormSheet` | `screens/movements/MovimientoFormSheet.tsx` | `{ ruleId?: string; draft?: MovementDraft; templateId?: MovementTemplateId }` | `QuickAddFab`, Movimientos, “Editar” del asistente. Sin `ruleId`, `draft` ni `templateId` abre el selector de plantillas. |
| Raíz | `DeudaFormSheet` | `screens/debts/DeudaFormSheet.tsx` | `{ debtId?: string }` | `QuickAddFab`, Deudas, detalle. |
| Raíz | `PorCobrarFormSheet` | `screens/debts/PorCobrarFormSheet.tsx` | `{ receivableId?: string }` | `QuickAddFab`, Deudas. |
| Raíz | `TransferirBolsillosSheet` | `screens/movements/TransferirBolsillosSheet.tsx` | — | `QuickAddFab`, Movimientos. |
| Resumen | `ResumenHome` | `screens/resumen/ResumenScreen.tsx` | — | Tab Resumen. |
| Resumen | `AjustarSaldoSheet` | `screens/resumen/AjustarSaldoSheet.tsx` | — | `ResumenScreen` (ajustar saldo real). |
| Resumen | `EditarPisoSheet` | `screens/resumen/EditarPisoSheet.tsx` | — | `ResumenScreen` (piso/alerta). |
| Resumen | `WhatIfSheet` | `screens/resumen/WhatIfSheet.tsx` | — | `ResumenScreen` (simular). |
| Timeline | `LineaTemporalHome` | `screens/timeline/LineaTemporalScreen.tsx` | `TimelineFilterParams` opcional | Tab Línea temporal; el asistente pasa filtros iniciales. |
| Timeline | `MovimientoDetalle` | `screens/timeline/MovimientoDetalleScreen.tsx` | `{ occurrenceKey: string }` | `LineaTemporalScreen`; usa shared element. |
| Timeline | `ExcepcionPuntualSheet` | `screens/timeline/ExcepcionPuntualSheet.tsx` | `{ ruleId: string; originalDateISO: string }` | `MovimientoDetalleScreen`. |
| Deudas | `DeudasHome` | `screens/debts/DeudasYPorCobrarScreen.tsx` | — | Tab Deudas. |
| Deudas | `DeudaDetalle` | `screens/debts/DeudaDetalleScreen.tsx` | `{ debtId: string }` | `DeudasYPorCobrarScreen`; usa shared element. |
| Deudas | `SimularAbonoSheet` | `screens/debts/SimularAbonoSheet.tsx` | `{ debtId: string }` | Lista y detalle de deuda. |
| Movimientos | `MovimientosHome` | `screens/movements/MovimientosYBolsillosScreen.tsx` | — | Tab Movimientos. |
| Movimientos | `ConfigurarBolsilloSheet` | `screens/movements/ConfigurarBolsilloSheet.tsx` | — | `MovimientosYBolsillosScreen`. |

### 4.3 Convenciones de navegación

- `sheetOptions`: `presentation: 'modal'`, `sheetAllowedDetents: [0.9, 1]`, detent inicial completo,
  `sheetGrabberVisible: false` (la píldora la dibuja `SheetHeader`).
- El back de Android no se intercepta: `stackOptions` deja `onAndroidBackPress: undefined`.
- Los detalles usan `sharedElementId` (`event-<key>`, `debt-<id>`) para la transición.
- Para editar, los formularios reciben el id; sin id crean. No agregues un parámetro `mode`.
- `MovimientoFormSheet` abierto sin `ruleId`/`draft` empieza en el selector de plantillas. Desde ahí, Atrás o la flecha del header vuelven al selector; el selector sí cierra el sheet. Con `ruleId`, `draft` o `templateId` de ruta no hay selector y Atrás cierra.
- El asistente es una pantalla completa (`card`) de la pila raíz, no un sheet: el host del modal
  inserta la barra de navegación en la ventana del diálogo y recorta el fondo 20 dp. “Editar” abre `MovimientoFormSheet` con `draft` para
  reutilizar la validación del formulario; el chat no guarda su propio estado de movimientos.

## 5. Glosario de dominio

| Término | Qué significa | Dónde vive |
| --- | --- | --- |
| **Quincena** | Periodo de pago quincenal; nombre de la app. No hay un modelo de “quincena”: las fechas son ISO y las reglas definen su frecuencia. | `domain/types.ts` |
| **Movimiento / regla** | Plantilla de ingreso o gasto (`MovementRule`) con monto, frecuencia y bolsillo. | `MovementRule` |
| **Plantilla de movimiento** | Formulario contextual (salario, servicios públicos…) que fija tipo, categoría y frecuencia y oculta esas decisiones; produce una regla normal. | `domain/movementTemplates.ts` |
| **Ocurrencia** | Instancia concreta de una regla en una fecha; su clave es `ruleId:YYYY-MM-DD`. | `TimelineEvent.key`, `paidOccurrenceKeys` |
| **Excepción** | Override o `skipped` para una ocurrencia concreta; no cambia la regla. | `domain/occurrenceException.ts` |
| **Frecuencia** | `once` (única), `weekly`, `biweekly` (cada 14 días), `semimonthly` (dos pagos al mes, `semimonthlyDays`, default 15 y 30), `monthly`, `semiannual` o `monthly_buffer` (colchón mensual de gastos variables). | `MovementFrequency` |
| **Colchón** | Gasto mensual presupuestado para variables; no es un bolsillo. | `monthly_buffer` |
| **Bolsillo operativo** | Cuenta de liquidez del día a día (`operating`). | `PocketId` |
| **Bolsillo remunerado** | Cuenta que devenga tasa E.A. (`remunerated`). | `PocketId` |
| **Tasa E.A.** | Tasa efectiva anual; se convierte a diaria/mensual con `eaToDailyRate`/`eaToMonthlyRate`. | `domain/rates.ts` |
| **Transferencia** | Movimiento entre bolsillos; puede quedar pendiente hasta `confirmPocketTransfer`. | `PocketTransfer`, `transfers` |
| **Saldo real de hoy** | Saldo reconciliado por el usuario; reinicia el ancla temporal. | `reconcileRealBalanceToday` |
| **Ancla / `anchorDateISO`** | Fecha desde la que se proyecta y se devenga rendimiento. | `FinancialState` |
| **Reconciliación** | Ajuste manual de saldos; actualiza `anchorDateISO` y `cashAccruedThroughISO`. | `domain/reconciliation.ts` |
| **Rendimiento devengado** | Interés diario compuesto del bolsillo remunerado desde la última fecha contabilizada. | `accruePastPocketYield` |
| **Piso de liquidez** | Saldo mínimo deseado; si la proyección cae por debajo, hay brecha. | `liquidityFloor`, `FloorBreachAlert` |
| **Proyección** | Serie diaria de saldos y eventos para un horizonte. | `projectCashFlow` |
| **Punto diario** | Saldo operativo, remunerado y total de un día. | `DailyProjectionPoint` |
| **Evento de timeline** | Ingreso/gasto/transferencia/deuda/cobro/rendimiento en una fecha, con saldo posterior. | `TimelineEvent` |
| **Fuente de evento** | `rule`, `debt`, `receivable`, `transfer`, `yield`. | `TimelineEventSource` |
| **Horizonte** | 90 días o 365 días; se guarda en preferencias y se calcula también a 12 meses. | `horizonDays` |
| **Simulación / what-if** | Parche temporal (`SimulationPatch`) que no se persiste. | `DEFAULT_SIMULATION`, `WhatIfSheet` |
| **Deuda** | Obligación con saldo, cuota, corte, día de pago y tasa E.A. (`credit_card` o `loan`). | `Debt` |
| **Cuota** | Pago mensual calculado por la tabla de amortización. | `generateDebtSchedule` |
| **Abono extra** | Pago adicional que reduce capital y adelanta el plazo. | `SimularAbonoSheet` |
| **Amortización negativa** | La cuota no cubre los intereses y el saldo crece. | `negativeAmortization` |
| **Por cobrar** | Dinero que te deben; puede estar cobrado o pendiente. | `Receivable` |
| **Crédito de cobro** | Monto ya acreditado por la app para no duplicarlo al reconciliar. | `collectionCredit` |
| **Comprobante** | Tirilla, factura o captura de transferencia procesada con OCR. La cola vive en `sanquincena:receipts` y las imágenes en el directorio privado del módulo; el movimiento resultante es una regla única. Desde el asistente se adjuntan por cámara, portapapeles o galería, y `ReceiptStackCard` muestra la pila viva. |
| **Dedupe inverso** | Registro de movimientos recientes que impide que una notificación bancaria posterior duplique un comprobante ya registrado; se puede forzar con «Registrar de todos modos». | `state/movementRegistry.ts`, `state/InboxStore.tsx` | `domain/receipt/`, `state/ReceiptStore.tsx`, `Modules/ReceiptScanner/`, `screens/assistant/ReceiptStackCard.tsx` |
| **Respaldo** | JSON exportado con estado y preferencias; se valida al importar. | `domain/backup.ts` |
| **Recuperación** | Copia del documento ilegible guardada antes de reemplazarlo. | `RECOVERY_STATE_KEY` |

## 6. Glosario técnico

| Término | Qué significa |
| --- | --- |
| **NitroUI** | Framework nativo de esta app. No es React Native: no hay Metro, Babel ni APIs DOM. |
| **`nitro-ui-renderer`** | `View`, `Text`, `Image`, `ScrollView`, `List`, `Canvas`, `useSafeAreaInsets`, `useKeyboardInset`, `Appearance`. |
| **`nitro-ui-navigation`** | `NavigationContainer`, stacks, tabs, `useNavigation`, opciones de sheet. |
| **`nitro-ui-core`** | `Platform.select` y utilidades de plataforma. |
| **`nitro-ui-tgfx`** | Canvas y gráficos usados por `ProjectionChart`. |
| **`layout` vs `style`** | `layout` = geometría (flex, padding, width); `style` = pintura (background, cornerRadius, boxShadow). Las claves están listadas en `design-system.md` y validadas por los contratos. |
| **Sheet / detent** | Bottom sheet modal; el detent es la fracción de altura permitida (`[0.9, 1]` o ajustada al contenido). |
| **Grabber / píldora** | Indicador de arrastre. El nativo está desactivado; la app dibuja el suyo en `SheetHeader`. |
| **FAB** | Botón flotante de alta rápida (`QuickAddFab`, 56 dp) presente en las cuatro tabs. |
| **Floating header / pill** | Encabezado flotante con título, subtítulo y acciones; usa offsets de safe area. |
| **MMKV** | Almacenamiento local síncrono; se accede solo a través de `storage/kv.ts` y el repositorio. |
| **Módulo Nitro** | Módulo nativo local en `Modules/` con spec TypeScript y código Swift/Kotlin. |
| **SVG nativo** | Los SVG se convierten en recursos nativos al compilar; no se actualizan con un reload de JS. |
| **Biome** | Formatter/linter único. 2 espacios, comillas simples, sin punto y coma, ancho 100. |
| **Argent** | CLI + MCP + skills para controlar el dispositivo Android; no es dependencia del proyecto. |
| **Shared element** | Transición entre tarjeta y detalle; se configura en `RootNavigator`. |
| **Contrato AST** | Prueba que lee el código fuente y exige archivos, claves o patrones concretos. |
| **Patch** | Corrección local a `nitro-ui-renderer`/`nitro-ui-navigation` aplicada con `patchedDependencies`. |

## 7. Estado, datos y acciones

```text
Arranque
  loadFinancialState (repository → MMKV)
    → accruePastPocketYield (domain/advanceDate)
    → includeAllInProjection (domain/projectionInclusion)
    → si normalizó, guarda

Acción de pantalla
  store.action(...)
    → commitState: valida fecha futura, devenga rendimiento
    → función pura de domain
    → saveFinancialState (JSON a MMKV)
    → actualiza refs + estado React
```

| Grupo | Acciones del store | Dominio relacionado |
| --- | --- | --- |
| Reglas | `upsertRule`, `deleteRule` | `projection.ts`, `types.ts`, `ruleLifecycle.ts` |
| Deudas | `upsertDebt`, `deleteDebt`, `recordExtraDebtPayment`, `payDebtInstallment`, `undoDebtInstallment` | `amortization.ts`, `debtPayment.ts` |
| Por cobrar | `upsertReceivable`, `deleteReceivable`, `markReceivableCollected` | `receivable.ts` |
| Ocurrencias | `toggleOccurrencePaid`, `setOccurrenceException`, `removeOccurrenceException` | `occurrencePayment.ts`, `occurrenceException.ts` |
| Bolsillos | `reconcileBalanceToday`, `updatePocketBalances`, `transferBetweenPockets`, `confirmPocketTransfer`, `updateRemuneratedRateEA` | `reconciliation.ts`, `rates.ts`, `pocketTransfer.ts` |
| Simulación | `setSimulation`, `resetSimulation` | `projection.ts` |
| Preferencias | `setThemeMode`, `setProfileName`, `setHorizonDays`, `setQuickAddOverlayEnabled` | `types.ts`, `repository.ts` |
| Overlay / sincronización | `reloadFromStorage` | `repository.ts`, MMKV multiproceso |
| Respaldo | `exportBackup`, `importBackup`, `resetAllData`, `loadSampleData` | `backup.ts` (migración v1→v2) |
| Derivados | `projection`, `fullYearProjection`, `simulatedProjection`, `todayISO`, `numericError` | `projection.ts` |

**Nombres canónicos:** los alias duplicados se eliminaron. Usa `upsertDebt`, `upsertReceivable`,
`upsertRule`, `exportBackup`, `importBackup`, `reconcileBalanceToday`, `setHorizonDays` y
`updateRemuneratedRateEA`. No reintroduzcas alias.

**Claves de almacenamiento:** `sanquincena:financial_state`, `sanquincena:preferences`,
`sanquincena:profile_name`, `sanquincena:financial_state_recovery`. El documento principal guarda
`FinancialState` completo; el respaldo puede venir envuelto en `{ schemaVersion, state, preferences }`.

## 8. Invariantes que no se cambian sin pedido explícito

1. **Todo se incluye en la proyección.** Reglas, deudas y por cobrar se fuerzan a `true` al cargar;
   los formularios ya no tienen toggles. No los vuelvas a agregar.
2. **`src/domain` es puro.** Sin React, NitroUI, MMKV, storage, estado ni `fetch`.
3. **Las pantallas no tocan MMKV.** Si necesitas persistir, agrega una acción al store.
4. **Los formularios usan `SheetFormLayout`.** No reimplementes detents, teclado ni footer.
5. **El sheet dibuja su propia píldora.** No actives el grabber nativo.
6. **Tokens y primitivas.** Sin hex, tamaños, sombras ni duraciones hardcodeadas; sin
   `react-native`, `expo`, DOM, Tailwind ni `StyleSheet`.
7. **Montos:** `formatCOP` para mostrar, `MoneyInput` para editar, fuente tabular para cifras.
8. **Iconos:** siempre desde `src/assets/icons`; un icono nuevo exige rebuild nativo.
9. **Formularios de alta rápida en la pila raíz.** El FAB depende de eso.
10. **No editar `.nitro/`.** Ejecuta `bun run nitro-ui prepare`.
11. **Parches intactos.** No actualices NitroUI sin leer `docs/patches.md`.
12. **Pruebas y formato antes de entregar.** `bun run typecheck`, `bun test` y Biome.
13. **Una Activity por proceso.** La burbuja y `QuickAddActivity` viven en `:quickadd`; no las muevas al proceso principal. El estado compartido exige MMKV multiproceso y `reloadFromStorage` al reanudar.
14. **La burbuja se oculta dentro de SanQuincena.** El FAB in-app es el acceso rápido ahí; la burbuja aparece solo fuera de la app.
15. **El ledger es append-only.** Cada acción que mueve caja agrega un asiento; no borres ni edites asientos. Los reversos son asientos nuevos con `reversesId`.
16. **Borrar un plan no borra hechos.** `deleteRuleFromState` conserva `paidOccurrenceKeys`, ajustes, snapshots y ledger; la proyección muestra los pagos huérfanos con `signedAmount: 0`.
17. **Caja y economía son distintas.** `operatingDelta`/`remuneratedDelta` reflejan el saldo; `amount` refleja el hecho económico (una deuda pagada sin debitar caja tiene `amount` negativo y deltas 0).
18. **Pagado y registrado no se suman.** Las consultas usan un solo `scope` para la cifra principal; `all` devuelve pagado y registrado separados, nunca una suma única.
19. **El pasado se consulta por fecha efectiva.** Ledger por `effectiveDateISO`; proyección por `scheduledDateISO`. No uses `dateISO` para rangos: se recorta al inicio.
20. **El detalle del asistente cierra el modal y cambia de tab.** `navigate('MainTabs', …)` no funciona con el modal abierto en NitroUI: primero `goBack()` y luego el payload anidado en el siguiente tick. Cada link lleva `linkId` para reaplicar filtros idénticos.
21. **Sin Canvas dentro de listas.** `ProjectionSparkline` usa barras nativas; el único `<Canvas>` de la app sigue siendo `ProjectionChart`. No metas TGFX en filas de `List`.
22. **Un seguimiento solo patchea la última consulta.** `parseFollowUp` exige una consulta previa del mismo tipo, rechaza montos y verbos de registro, y exige vocabulario de seguimiento para no secuestrar «gasté 50 mil» ni «compra pan». Cambiar a lista o gráfica sale del modo comparación.
23. **Comparar usa la misma ventana del período anterior.** Un mes en curso (1–4 dic) compara 1–4 nov, no noviembre completo; el año pasado se desplaza con clamp de bisiesto. La comparación conserva alcance, tipo y categoría; nunca suma pagado y registrado.
24. **La fecha efectiva manda en lo pagado.** `AnswerEvent.dateISO` es la fecha real de pago/cobro; `scheduledDateISO` solo aparece cuando la programada difiere y la UI la muestra como «Programado …». Las fechas reconstruidas siguen marcadas como estimadas.
25. **Pagar desde el asistente mueve caja y refresca la respuesta.** El recibo y las filas registradas usan `toggleOccurrencePaid`; la ocurrencia puede ser pasada (fallback `ruleOccurrenceEventFor`). La tarjeta congelada se recalcula tras el cambio de estado y el recibo ofrece undo.
26. **Los pendientes atrasados se ven.** `buildUpcoming` proyecta desde el inicio del período cuando es anterior a hoy, y las filas pendientes con fecha programada pasada llevan `overdue: true` y badge «Atrasado». Se ordenan por fecha programada, no por la fecha efectiva recortada.
27. **Los chips usan la tarjeta que los contiene.** `respond(patch, sourceQuery)` recibe el `query` del turno; nunca parchea la última consulta si el chip pertenece a una tarjeta anterior. La vista previa sigue usando la interpretación actual.
28. **Las referencias se resuelven antes que los seguimientos.** «La anterior», «eso» y «compáralo con la anterior» usan el historial (más reciente primero) y nunca se leen como un patch de período. «Compáralo con el mes anterior» sigue siendo la comparación de períodos de `followUp`.
29. **Los handoffs no mueven dinero.** Deuda, por cobrar y transferencia abren el formulario existente con lo inferido; la mutación solo ocurre al confirmar el formulario. El parser no llama al store.
30. **Las acciones de tarjeta usan el store y dejan undo.** Cobrar y pagar cuota refrescan la respuesta congelada y agregan un recibo con `uncollect_receivable` o `undo_debt_installment`. «Editar» abre `MovimientoFormSheet` por `ruleId`; «Deshacer» sigue cubriendo eliminar.
31. **Las respuestas congeladas saben si están viejas.** Cada respuesta guarda `stateRevision`; si el store avanzó, `TurnRow` muestra «Actualizar respuesta» y recalcula con el query original. Los refrescos automáticos de pagos/cobros actualizan la revisión.
32. **Rendimientos se filtra como fuente, no como tipo.** El filtro `yield` de Línea temporal selecciona `event.source === 'yield'`; «Pendientes» los excluye y «Todos» los conserva. El deep link del asistente usa `initialFilter: 'yield'`. Los filtros son un dropdown anclado al título (`FloatingHeader.titleMenu`), no chips en una fila aparte: el subtítulo del título muestra el filtro activo.
33. **La vista previa es compacta, la respuesta enviada es completa.** `livePreviewModel` resume la respuesta en vivo; «Responder» la congela con el query vivo (`respond(undefined, liveQuery)`). Aclaraciones y comparaciones conservan la tarjeta completa porque sus chips son la interacción.
34. **El ejemplo incluye un rendimiento histórico sin mover caja.** El asiento `yield_accrual` del sample tiene `cashAffected: false` y deltas 0 para que el saldo inicial siga cuadrando; sirve para probar la consulta y el deep link.
35. **La tipografía honra el ajuste del sistema.** `getFontScale` nativo se lee una vez y `useTheme` escala `fontSize`/`lineHeight` con clamp [1, 1.3]; si el módulo falla, se usa 1. No se escala el espaciado ni los radios.
36. **La transferencia directa es un handoff confirmado, no automático.** «Transferir ahora» ejecuta `transferBetweenPockets`; el recibo ofrece `reverse_transfer`, que crea la transferencia inversa. «Abrir formulario» sigue disponible.
37. **El composer acepta composición en Android.** `ChatComposer` ignora `markedTextRange` solo en iOS; en Android actualiza el estado con el texto compuesto. Sin esto, Gboard y la inyección de teclado pierden caracteres.
38. **La vista previa se compacta con el teclado abierto.** `LiveAnswerPreview` oculta caption/secundario y reduce padding cuando `keyboardOpen`; así «Responder» sigue visible. La respuesta congelada mantiene la tarjeta completa.
39. **La previsualización y el recibo son la misma tarjeta.** `ChatMovementCard` renderiza monto, título y meta a partir de `movementCardModel`; el recibo guarda ese modelo al registrar (`turn.movement`) y solo cambia el overline, el punto/estado y las acciones. Al enviar, el recibo nace con la posición de la previsualización y recorre la lista con `motion.sharedElement` (`flightOffset`); las filas del chat llevan `spacing.pageMargin` para que el ancho coincida.
40. **Las plantillas no son un tipo nuevo de movimiento.** Cada una renderiza su propio mini-form (`MovementTemplateForm`) con monto y una sola pregunta contextual, sin «Más detalles», pero guarda con `upsertRule` una `MovementRule` normal. Editar o abrir con `draft` usa el formulario genérico; solo el alta sin contexto muestra el selector. Los pagos especiales (tarjeta, cobro, transferencia) siguen abriendo sus flujos y no crean reglas.
41. **Las sugerencias de monto salen del ledger.** `movementMemory` lee asientos `rule_payment` (nunca planes), prefiere coincidencia exacta de título/categoría y cae a palabra completa (`Arriendo vivienda` → `Arriendo`). Las plantillas de monto fijo lo prefillan; las variables (servicios, mercado) arrancan en 0 y ofrecen "Usar último" para no comprometer una factura que cambia.
42. **El composer se ancla al inset local, no al global.** En Android el modal de la conversación se redimensiona con el teclado (`adjustResize`), así que `useKeyboardInset` local vale 0 y `useAppKeyboardInset` devuelve el alto completo del teclado. El padding inferior usa solo el local; el global sirve únicamente como señal de «teclado abierto» para el modo compacto.
43. **El motor de mensajes es independiente del chat.** `src/domain/inbox` no reutiliza `normalizeText` ni `parseChatMessage`: su fold preserva `* / : -` y los offsets, y enmascara fechas, teléfonos, cuentas, saldo/cupo y referencias antes de elegir el monto. Un cambio de plantilla va al corpus de `src/domain/inbox/__tests__/`, no al parser del chat. Los pagos a tarjeta (`card_payment`) siempre van a revisión y la UI no ofrece confirmarlos como gasto.
44. **La bandeja no duplica caja ni historia.** `useInboxActions` usa `useChatActions` para mensajes del día y, para mensajes anteriores al ancla, registra con `affectBalance=false` y la fecha efectiva del mensaje. La confirmación siempre muestra el toggle «Afectar saldo»; el motor nunca muta solo.
45. **El asistente detecta mensajes bancarios sin tocar su parser.** `looksLikeBankMessage` es una guarda barata; si `analyzeMessage` devuelve una observación, `AssistantScreen` suprime la vista previa del chat, deshabilita el envío y muestra `BankMessageCard`. El parser normal sigue intacto para las frases del usuario; no alimentes mensajes bancarios a `parseChatMessage`.
46. **El chat activo se guarda solo.** `useChatHistory` persiste la conversación activa en `sanquincena:chat_history` (MMKV `sanquincena.chat`) en cada cambio de turnos; cerrar el asistente no la borra. «Nueva conversación» la archiva y el tope es 20 conversaciones × 30 turnos.
47. **El historial guarda entradas, no respuestas renderizadas.** Los turnos `answer` solo persisten `query`/`queryText`/`reference`; al cargar se reconstruyen con `buildAnswer` contra el estado actual y `stateRevision` actual. Un recibo archivado se marca `historical` y oculta Deshacer/Editar/Marcar pagado.
48. **El pull muestra mensajes anteriores sin tocar la conversación activa.** `useChatSession.loadPreviousHistory` toma la conversación archivada más reciente no mostrada, la reconstruye con `fromStoredTurns(..., { historical: true })` y la guarda en `historyBlocks`; esos turnos no se persisten ni entran en `turns`. `loadArchivedConversation` sigue existiendo como helper puro, pero la UI ya no cambia de conversación activa.
49. **El pull vive en la única `List` del chat.** La tarjeta inicial es un ítem `intro`, no un `ScrollView`, para que el `refreshControl` funcione con el chat vacío. Los mensajes anteriores se renderizan con el mismo `TurnRow` (`readOnly`) y `ChatHistoryDivider` los separa; el spinner nativo se tiñe con `colors.background` y el icono temático del divisor es el indicador visible. `anchorItem` apunta al primer bloque histórico al cargar y al último turno al enviar. Las filas que no son turnos desactivan el atajo `appendedTurnIndexes`.
50. **El panel del día explica la proyección, no la recalcula.** Se alimenta de la proyección activa (`simulatedProjection` si hay escenario, si no `projection`), agrupa por fecha una sola vez y deriva los deltas contra `balanceAfter` y el punto anterior; solo lista los eventos que mueven el total (transferencias, compras con tarjeta y ocurrencias ya pagadas se omiten y se cuentan aparte). Publica el índice del scrub por un store local (`scrubIndexStore`) con debounce de ~40 ms (primer toque inmediato y último índice al soltar) para que la lista no se re-renderice en cada frame del arrastre. La entrada es fade + lift y la altura de layout se anima con `requestAnimationFrame` hacia un objetivo calculado con los tokens (no se mide un hijo colapsado); el cierre usa el patrón mounted/open (`visible` + `onSettled`) antes de desmontar, y el gráfico y el panel comparten un hijo de la tarjeta para que el gap no salte.
51. **El escenario es una hipótesis, no datos.** `SimulationPatch` solo se aplica dentro de `projectCashFlow`; nunca muta `FinancialState` ni entra en el respaldo. Los cambios llevan fecha/ventana (`oneTimeDeltaDateISO`, `extraMonthlyStartISO/EndISO`), pueden ajustar una regla (`ruleAdjustments`), simular una deuda nueva (`newDebt`) o mover una ocurrencia (`incomeDelay`). La proyección emite eventos `source: 'scenario'` y `debtOutcomes`, para que el panel del día y el veredicto coincidan con la curva. El activo y hasta 3 escenarios con nombre viven en MMKV `sanquincena:scenarios` (`storage/scenarioRepository.ts`) y se limpian al importar, resetear o cargar ejemplo. Los goal seeks usan `includePoints:false`/`includeTimelineEvents:false`: `lowestPoint` y `floorBreaches` se calculan igual. El veredicto se basa en el peor momento del camino y en el piso, no en el saldo final.

## 9. Trampas conocidas (retrabajo ya pagado)

| Síntoma | Causa real | Qué hacer | Evidencia |
| --- | --- | --- | --- |
| Dos iconos nuevos se ven en JS pero en la app aparecen en blanco | El APK instalado no contiene los recursos SVG nuevos | `bun run android` (o `bun run ios`) y volver a instalar; verificar el APK | Sesión “Botón flotante…” |
| `TS2307: Cannot find module '../assets/icons'` desde `src/components/ui` | Profundidad de import equivocada | Desde `components/ui` sube dos niveles: `../../assets/...` | Sesión “Botón flotante…” |
| El teclado tapa los inputs del sheet | `useKeyboardInset` local mide el solapamiento y vale 0 si el sheet está por encima del teclado | Usar `AppKeyboardInsetProvider` y `Math.max(local, global)` en `SheetFormLayout` | Sesión “Simplificar formularios…” |
| Al cerrar el teclado el sheet se queda a altura completa | Se remide el contenido con el sheet aún expandido | Guardar el último detent de contenido y restaurarlo antes de medir | Sesión “Simplificar formularios…” |
| La píldora no llega bajo la status bar y desaparecen las esquinas redondeadas | El grabber nativo reserva 48 dp y el contenido tapa el redondeo | `sheetGrabberVisible: false`, píldora propia y clip del sheet | Sesión “Pill del sheet…” |
| Un sheet se ve cuadrado al desacoplarlo | El fondo del host nativo tapa la forma redondeada del sheet | `sheetCornerRadius` en `sheetOptions` y `clipToOutline` en `ModalSheet.kt` (parche de NitroUI) | Sesión “Esquinas del sheet” |
| Queda una sombra “fantasma” al cerrar el menú | La sombra se anima/desmonta por separado | El menú no lleva sombra; el FAB conserva la suya | Sesión “Botón flotante…” |
| El menú/FAB se desalinean al iterar | Números mágicos de posición | Usar `QUICK_ADD_FAB_SIZE`, `QUICK_ADD_CONTENT_INSET` y `getFloatingBottomContentOffset` | Sesión “Botón flotante…” |
| Warning `Binding row type "..."` | Aviso DEV del renderer, una vez por tipo y por `List`; mide el montaje completo de la celda (raíz React propia + vistas nativas), no el render de la fila | No muevas formateo (ya está cacheado); si sigue en Release, reduce vistas nativas por fila. Medido: ~1,3 ms por vista en dev (`eventRow` 19–24 ms, `monthHeader` 6–14 ms) | Sesión “Warnings de List…” |
| Una prueba falla por timeout de 5 s | `F1-T2-05` lanza `bun run typecheck` como subproceso y compite por CPU | Reejecutar `bun test`; no cambies código por ese timeout | Sesión “Limpieza de API…” |
| `DynamicIslandEventCoordinator ERROR` en logcat | Ruido de MIUI/HyperOS | Ignorar; filtrar por `com.sanquincena` | Sesiones de dispositivo |
| Borrar una regla hacía desaparecer sus pagos pero dejaba el saldo ajustado | `deleteRule` borraba snapshots y ajustes sin revertir caja | `deleteRuleFromState` conserva el historial; los pagos huérfanos se proyectan con `signedAmount: 0` | Fase 1.5 |
| Transferencia inmediata sin rastro | Se mutaban los saldos sin crear `PocketTransfer` | `createPocketTransfer` registra la transferencia completada y un asiento de ledger | Fase 1.5 |
| Consultas históricas con fechas programadas | No se guardaba la fecha real de pago/cobro | `paidAtISO` en snapshots, `collectedAtISO` en cobros y `LedgerEntry.effectiveDateISO` | Fase 1.5 |
| `ListDataSource has been released` tras Fast Refresh | La limpieza de la lista se ejecuta al recargar la pantalla; el estado viejo conserva el dataSource liberado | Reiniciar la app; no ocurre en arranque limpio. No es un bug del flujo de consulta | Fase 2.1 |
| “Ver detalle” no hace nada desde el asistente | NitroUI ignora `navigate('MainTabs', …)` mientras el modal está abierto | `goBack()` y, tras `DEEP_LINK_DELAY_MS`, navegar al payload anidado | Fase 2.2 |
| El deep link no reaplica el mismo filtro tras “Limpiar” | Los params no cambian y los efectos no se disparan | `linkId` único en cada link; los efectos lo incluyen como dependencia | Fase 2.2 |
| Una consulta muestra `$0` con “2 movimientos pagados” | Se contaban pago y reverso como dos movimientos | El motor cuenta solo pagos activos; un pago revertido en el mismo rango no se cuenta | Fase 2.1 |
| Un seguimiento muestra “Falta un dato” encima de su respuesta | `ClarifyCard` se disparaba con `intent: create_movement` aunque ya hubiera `answer` | La tarjeta de aclaración exige `interpretation.answer === undefined` | Fase 2.3 |
| “Muéstrame los movimientos” tras comparar vuelve a comparar | El patch conservaba `compare` al cambiar de vista | `parseFollowUp` limpia `compare` cuando cambia `kind` y no pide comparación | Fase 2.3 |
| El recibo seguía ofreciendo “Marcar pagado” tras pagar la misma ocurrencia desde una tarjeta | El recibo y la tarjeta mantenían estados separados | Al pagar desde la tarjeta, los recibos con la misma `occurrenceKey` pasan a `register_and_pay` | Fase 2.4 |
| Una ocurrencia pendiente anterior a `pendingSinceISO` no se podía pagar | `toggleOccurrencePaid` solo buscaba el evento en la proyección futura | Fallback `ruleOccurrenceEventFor` reconstruye la ocurrencia por su key | Fase 2.4 |
| Un pendiente de ayer no aparecía en «qué tengo que pagar este mes» | `buildUpcoming` usaba la proyección desde hoy y la saltaba por `pendingSinceISO` | Proyectar desde el inicio del período y marcar `overdue` | Fase 3.1 |
| Los chips de filtro se envolvían y tapaban el encabezado del mes | La fila secundaria del header crecía a dos líneas y el `contentTopOffset` asumía una sola | Filtro dentro de `titleMenu` y offset según `Boolean(secondaryRow)` real | Sesión “Filtro de Línea temporal” |
| El mes quedaba bajo la píldora «Limpiar» al aparecer un filtro del asistente | El remonte del `List` era un parche por un supuesto límite de `contentPadding`; el nativo sí lo reaplica al cambiarlo (`setContentPadding` en Android, `sectionInset` en iOS) | Mantén el `List` montado y pasa `contentPadding` recalculado con `hasSecondaryRow`; valida con un deep link del asistente (probado en Android) | Sesión “Warnings de List…” |
| El chip de una tarjeta vieja cambiaba la última consulta | `respond` leía solo `lastQueryRef` | `respond(patch, sourceQuery)` recibe el query del turno | Fase 3.1 |
| «Compáralo con la anterior» se leía como comparación de períodos | `followUp` corría antes que las referencias y «anterior» encajaba en su vocabulario | Resolver `reference.ts` antes de `followUp` | Fase 3.2 |
| Deudas, cobros y transferencias decían «todavía no puedo» | El parser clasificaba la intención pero no producía candidato ni handoff | `handoff.ts` + `HandoffCard` + prefill de formularios | Fase 3.3 |
| «saca 100 mil de la remunerada» se registraba como movimiento | Faltaban verbos de transferencia en `TRANSFER_MARKERS` | Agregar `pasa/saca/sacar/desde la remunerada` y probar el origen | Fase 3.3 |
| Una tarjeta quedaba con datos viejos tras guardar un formulario | La respuesta congelada no sabía que el store había cambiado | `stateRevision` + botón «Actualizar respuesta» | Fase 3.4 |
| Los rendimientos no se podían aislar en Línea temporal | El filtro solo tenía tipo y pendientes | Chip `yield` + deep link desde la tarjeta | Fase 3.4 |
| «debo 2 millones…» o «me debe Laura 350 mil» se registraban como movimientos | Faltaban marcadores de estado de deuda/cobro | Statement guards antes de la rama interrogativa | Fase 3.4 |
| La vista previa en vivo mostraba una tarjeta completa | Se reutilizaba `AnswerCard` antes de enviar | `LiveAnswerPreview` compacto + «Responder» | Fase 3.5 |
| El texto no cambiaba con el tamaño de fuente del sistema | NitroUI no expone fontScale y la tipografía era fija | `getFontScale` en el módulo de accesibilidad + `useTheme` escalado | Fase 3.6 |
| El handoff de transferencia solo abría el formulario | Faltaba una confirmación dentro del chat | Botón «Transferir ahora» + recibo con transferencia inversa | Fase 3.6 |
| En el POCO se perdían caracteres al escribir | El composer descartaba `markedTextRange` también en Android | Aceptar composición en Android y mantener la guarda en iOS | Fase 3.6 |
| «Responder» quedaba oculto con el teclado abierto en el POCO | La tarjeta compacta no cabía en el viewport reducido | Modo `compact` que oculta caption/secundario | Fase 3.6 |
| Con el teclado abierto el composer sube hasta el header y la conversación no se ve | Android redimensiona el modal (`adjustResize`) y además `useAppKeyboardInset` reporta el alto del teclado; sumarlo como padding lo duplica | Padding con `useKeyboardInset` local; el inset global solo marca «teclado abierto» | Sesión “Teclado del asistente” |
| El runner e2e no soporta `paste` en dispositivo físico | `paste` está limitado a emulador | QA física con `adb shell input text` carácter por carácter; suite completa en emulador | Fase 3.6 |
| Los chips de la vista previa parcheaban la última consulta congelada | `respond` sin `sourceQuery` priorizaba `lastQueryRef` | Pasar `interpretation.query` como fuente | Fase 3.5 |
| Tras reiniciar el emulador la app crashea con `registerRoot` | El proceso queda sin el bundle/registro nativo del dev server | Reinstalar/relanzar con `bun run android --device emulator-5554`; no es un bug de la consulta | Entorno |
| La app se queda en negro con splash en release o `debugBundled` | Mismo fallo que nitro-ui#1098: un descendiente con `isLayoutRequested` que nunca se mide retiene el splash de Android 12+ | Parche de `nitro-ui-renderer` con el fix de nitro-ui#1194: solo cuenta el flag del root y `NitroViewGroup.hasPendingLayout` | Fix release |
| Alias del store duplicados | Se mantenían dos nombres para la misma acción | Usar los nombres canónicos de la sección 7 | Sesión “Limpieza de API…” |
| Un upgrade “desactiva” accesibilidad, caret o tabs | `patchedDependencies` fija `@0.3.0`; al subir versión el parche no coincide y se omite sin error | Leer y revalidar `docs/patches.md` antes de actualizar | Sesión “Auditar parches…” |
| Renombrar/mover un archivo rompe pruebas | Los contratos AST leen rutas y nombres concretos | Actualizar el contrato en el mismo cambio, a conciencia | `tier1_ui_contracts` |
| El instalador de Argent configuró el proyecto en vez de global | `--yes` fuerza scope local | La config global vive en `~/.config/opencode/opencode.json` y `~/.codex/config.toml`; el proyecto solo lleva instrucciones en `AGENTS.md` | Sesión “Argent global…” |
| El design system describe Tailwind/Radix | Era una salida web antigua | La fuente es `design-system.md` actual + `tokens.ts`; no reintroduzcas patrones web | Sesión “Actualizar design system” |
| La burbuja no aparece al abrir la app | El service se intenta iniciar desde JS antes de que la Activity tenga foco; Android lo deniega como background FGS | Iniciar desde `MainActivity.onResume` y usar `startOverlay` solo para el flag/ajuste | Sesión “Burbuja flotante” |
| El overlay muestra “Dev Servers” en debug | `QuickAddActivity` no recibió `NitroUIDevServerURL` | Elegir “This computer” o lanzar con el extra del CLI; release usa el bundle | Sesión “Burbuja flotante” |
| El menú queda unos dp desplazado de la burbuja | Mezclar coordenadas de pantalla con insets del root | El root es edge-to-edge: usar `anchor.x/y` y `frame.height` sin restar `insets` | Sesión “Burbuja flotante” |
| La app principal muestra datos viejos tras el overlay | El overlay escribe en MMKV desde otro proceso | `reloadFromStorage` en resume + MMKV multiproceso | Sesión “Burbuja flotante” |
| `F1-T1-02` no termina y consume más de 20 GB | Un `#` literal dentro de un regex hace que el scanner devuelva un `PrivateIdentifier` vacío y `tokenizeTs` repita el token | `tokenizeTs` ahora avanza un carácter cuando el scanner no progresa; evita igualmente `#` en regex o usa `\x23`; el contrato debe volver a ~200 ms | Bandeja Bancolombia |
| El campo de mensaje pierde caracteres con teclado o `input text` rápido | Cada tecla re-renderiza el sheet y el input nativo descarta eventos | Escribe por tandas con pausas o usa `paste` en emulador; el motor se prueba con unit tests | Bandeja Bancolombia |
| El primer tap en una tarjeta del asistente tras `paste` no registra | El toque se consume cerrando el teclado nativo | Antes de pulsar la acción, envía `tool: button` con `back` para ocultar el teclado; luego toca el botón | Bandeja Bancolombia |
| La notificación de prueba llega truncada a «Bancolombia:» | `adb shell cmd notification post` reparsea el texto sin comillas y corta en el primer espacio | Pasa el comando completo entre comillas simples o usa `scripts/e2e/post-bank-notification.mjs` | Bandeja Bancolombia |
| `files/message-inbox/pending.jsonl` parece vacío tras publicar | El proceso JS en primer plano drena la cola al instante con `MessageInboxSync` | Verifica la tarjeta «Bandeja de detectados» o el estado de `InboxStore`, no solo el archivo | Bandeja Bancolombia |
| Un tap E2E al borde inferior sale a Home o abre el selector del sistema | `scroll-to` deja la fila «visible» con su centro bajo la barra de navegación | Haz `scroll-to` de la fila siguiente y toca la fila ya elevada; añade `idle` antes del tap | Bandeja Bancolombia |

## 10. Reparto seguro entre agentes en paralelo

| Grupo | Archivos | Puede correr junto a… |
| --- | --- | --- |
| Dominio | `src/domain/**`, `src/domain/__tests__/**`, `src/storage/**`, `src/storage/__tests__/**` | UI y nativo, si no cambia firmas que consumen las pantallas. |
| Primitivas UI | `src/components/ui/**`, `src/theme/tokens.ts` | Dominio y nativo; avisa antes de cambiar props. |
| Pantalla por feature | `src/screens/resumen/**`, `timeline/**`, `debts/**`, `movements/**`, `profile/**` | Otra feature distinta y dominio. |
| Navegación | `src/navigation/**` + puntos de entrada | Nadie más que agregue rutas o formularios. |
| Nativo | `android/**`, `ios/**`, `Modules/**` | TS, salvo cambios de API de módulo. |
| Documentación | `.agents/**`, `docs/**`, `README.md` | Casi todo. |

**Cuellos de botella que se serializan:** `src/state/FinancialStore.tsx`,
`src/state/financialSelectors.ts`, `src/screens/timeline/timelineListItems.ts`,
`src/theme/tokens.ts`, `src/navigation/types.ts`, `src/navigation/RootNavigator.tsx`,
`src/components/ui/index.ts`, `package.json`, `tests/e2e/helpers.ts`,
`src/domain/chat/query/engine.ts` y `src/screens/assistant/components/answer/answerLabels.ts`.
Asigna **un dueño por archivo caliente**; los demás esperan o trabajan en otra capa. Antes de
integrar, ejecuta `bun run typecheck` y `bun test` una sola vez en el árbol combinado.

## 11. Verificación por tipo de cambio

| Cambio | Comandos mínimos |
| --- | --- |
| Cualquiera | `bun run typecheck` · `bun test` · `bunx biome check <archivos>` |
| Solo formato | `bun run format:check` o `bun run check` |
| UI o navegación | Lo anterior + build/instalación + captura en claro/oscuro + probar teclado y back |
| Iconos o recursos | `bun run android` o `bun run ios` (no basta reload) |
| Módulo Nitro | `bun run nitro-ui prepare` + build Android/iOS |
| Antes de trabajar | `bun run nitro-ui upgrade --json` (debe decir `current` o mostrar migraciones) |
| Antes de actualizar SDK | Leer `docs/patches.md` y revalidar cada hunk |

Device Android: `bun run android --device HUQ8TK8DKZJBAQTW`. Paquete `com.sanquincena`. Para
inspeccionar: Argent `list-devices`, `describe`, `screenshot`, `launch-app`; logs con
`adb logcat`. No detengas el tool-server, el emulador ni un dev server del usuario.

Protocolo, encadenado progresivo y recetas: [`.agents/skills/sanquincena-device-qa/SKILL.md`](skills/sanquincena-device-qa/SKILL.md).
Guard barato de UI: `bun run argent:guard` (describe dobles, sleep, gestos crudos; `--all` para auditoría histórica).

## 12. Mapa de pruebas

Flujos E2E de Argent en `.argent/e2e/`: `seed-sample`, `smoke-tabs`, `timeline-filter-menu` (menú del título → filtro → restaurar), `quick-add-form`, `analyze-message` (pegar mensaje → previsualizar → registrar y deshacer), `assistant-query` (usa la vista previa compacta → Responder), `assistant-bank-message` (pegar en el chat → tarjeta → registrar y deshacer), `assistant-followups`, `assistant-contextual-chip`, `assistant-context-references`, `assistant-handoffs`, `assistant-live-refresh`, `assistant-actions`, `assistant-overdue`, `assistant-yields-link` (consulta → Ver detalle → filtro Rendimientos), `assistant-receipt-pay` y `assistant-event-pay`. Aparte de la suite: `notification-inbox` (publica una notificación con `scripts/e2e/post-bank-notification.mjs` → bandeja → ignorar) requiere build debug, acceso a notificaciones y captura activos, por eso no corre en cualquier dispositivo. Suite: `suite.config.yaml`; `seed-sample` va primero. Reprodúcelos con `argent e2e run .argent/e2e --device <serial>`. En dispositivo físico el runner no soporta `paste`; la QA manual usa `adb shell input text` por carácter. El POCO validó build, tipografía, vista previa compacta, handoff de transferencia y refresco de respuesta; el undo de transferencia quedó cubierto por e2e en emulador.

| Archivo | Qué cubre | Tócalo si… |
| --- | --- | --- |
| `tests/e2e/tier1_ui_contracts.test.ts` | Dependencias, imports prohibidos, claves `layout`/`style`, primitivas, navegación, pantallas. | Cambias arquitectura, rutas, archivos o primitivas. |
| `tier1_domain_cashflow.test.ts` | Proyección, bolsillos, reglas, reconciliación, piso y what-if. | Tocas `projection.ts`, `rates.ts`, `reconciliation.ts`. |
| `tier1_domain_debts_receivables.test.ts` | Amortización, abonos extra y por cobrar. | Tocas `amortization.ts`, `debtPayment.ts`, `receivable.ts`. |
| `tier1_formatting_storage_backup.test.ts` | COP, fechas, storage y respaldo. | Tocas `format.ts`, `repository.ts`, `backup.ts`. |
| `tier2_boundaries_corner_cases.test.ts` | Límites numéricos, fechas, diseño y casos borde. | Cambias validaciones o fórmulas. |
| `tier3_pairwise.test.ts` | Combinaciones entre features. | Cambias varias capas a la vez. |
| `tier4_scenarios.test.ts` | Escenarios reales a 12 meses. | Cambias comportamiento de producto. |
| `tests/chartScrub.test.ts` | Índice del scrub del gráfico. | Tocas `ProjectionChart` o `chartScrub`. |
| `src/domain/inbox/__tests__/*.test.ts` | Fold, montos COP, fechas, máscaras, clasificación, perfil Bancolombia, pipeline y adversariales. | Tocas el motor de mensajes o agregas un banco. |
| `src/domain/inbox/__tests__/inboxItem.test.ts` y `src/storage/__tests__/inboxRepository.test.ts` | Contratos del item (preview, dedupe, merge, prune) y persistencia/validación de la bandeja, incluidos settings independientes. | Tocas `inboxItem.ts` o `inboxRepository.ts`. |
| `src/domain/receipt/__tests__/*.test.ts` | OCR de comprobantes: totales, fechas, comercio, listas/resúmenes, confirmación manual y ledger revertido. | Tocas `domain/receipt` o el parser de capturas. |
| `src/state/__tests__/movementRegistry.test.ts` y `receiptPruning.test.ts` | Dedupe inverso (claves, fallback, retención, undo) y archivos protegidos por la poda. | Tocas el registry o la poda de imágenes. |
| `src/**/__tests__/*.test.ts` | Unidad por módulo. | Cambias ese módulo. |
| `tests/characterization/*.test.ts` | Caracterización caja negra contra goldens del baseline; detecta cualquier cambio de salida en motores, storage o recurrencia. | Tocas dominio, formatos o persistencia. |
| `benchmarks/track-*.ts` | Benchmarks autocontenidos por track con fixture congelado y comparación antes/después. | Optimizas una ruta caliente. |

Los helpers de `tests/e2e/helpers.ts` exponen `makeEmptyState`, `makeRule`, `makeDebt`,
`makeReceivable`, `createTestStore`, `expectValidProjection`, `listTsFiles`, `scanImports` y
`extractJsxObjectLiteralProps`. Reúsalos; no dupliques estados de prueba.

## 13. Recetas de búsqueda

```bash
# Dónde se abre una ruta
rg -n "navigate\('WhatIfSheet'" src

# Definición y llamadas de una acción del store
rg -n "upsertRule" src

# Funciones puras de dominio
rg -n "^export function" src/domain

# Uso de una primitiva
rg -n "<SheetFormLayout|from '../components/ui'|from '../../components/ui'" src

# Textos en español de una pantalla
rg -n "titulo|Título|Guardar|Cancelar" src/screens/<feature>

# Recursos nativos y módulos
rg -n "app-backupfiles|app-accessibilitycontrol" src
```

Historial de conversaciones de OpenCode (si necesitas contexto de decisiones): base SQLite en
`~/.local/share/opencode/opencode.db`, tablas `session_v2`, `session_message` y
`session_part`; filtra por `directory = '/home/alexander/Proyectos/SanQuincena'`. No es una
fuente de verdad del código: úsalo solo para entender el porqué de una decisión.

## 14. Sesiones revisadas (2026-12-04)

| Sesión | Lección que quedó en este mapa |
| --- | --- |
| Estado actual del proyecto | Capas, hotspots y reparto paralelo por archivos disjuntos. |
| Cambiar identidad nativa | `com.sanquincena` en Gradle, `MainActivity.kt` y bundle ID de iOS. |
| Auditar parches de dependencias | Los parches siguen siendo necesarios; un upgrade los omite en silencio. |
| Limpieza de API, iconos y README | Nombres canónicos del store e iconos huérfanos. |
| Actualizar design system | La guía es nativa; los tokens reales mandan. |
| Botón flotante para agregar gastos | Formularios en pila raíz, geometría del FAB, rebuild por SVG, sombra y accesibilidad. |
| Feedback sutil al pulsar botones | `usePressFeedback` compartido; no repetir lógica por control. |
| Simplificar formularios y acciones rápidas | Detents por contenido, teclado global, footer inline y opciones avanzadas. |
| Warnings de List en monthHeader | Es un aviso de desarrollo, no un bug. |
| Pill del sheet bajo la status bar | Grabber nativo fuera; píldora propia y esquinas visibles. |
| Argent global para Codex/OpenCode | Config global, dispositivo y límites de las skills RN. |
| Borde e icono de perfil | `FloatingPill surface={false}` y avatar a 44 para llenar el botón. |
| Burbuja flotante Android | Proceso `:quickadd`, Activity translúcida, menú anclado, MMKV multiproceso, arranque desde `onResume` y recarga del store. |
| Auditoría de uso de Argent | Protocolo de dispositivo, encadenado manual→grabado→replay y skill `sanquincena-device-qa`. |
| Bandeja Bancolombia | Fold con offsets, doble formato COP, máscaras de teléfonos/cuentas, `#` literal rompe el AST, `affectBalance=false` para históricos y límites de `paste` en físico. |

## 15. Mantenimiento de este documento

Actualiza `project-map.md` en el mismo cambio cuando:

- agregues, muevas o renombres una ruta, pantalla, primitiva o módulo;
- agregues o elimines una acción del store o una clave de almacenamiento;
- descubras una trampa nueva (síntoma → causa → solución);
- cambies la estrategia de pruebas, el build o el flujo de agentes.

Mantén el mapa como **índice**: los detalles de UI van en `design-system.md`, los de parches en
`docs/patches.md` y las reglas de convivencia en `AGENTS.md`. Si este documento y el código
difieren, corrige el documento en el mismo PR.
