# DS · 04 Patrones por feature
> Alcance: anatomía y excepciones de cada feature; lo genérico vive en 02/03.
> Fuentes: `.agents/design-system.md` en HEAD (§4 DebtCard, §5.10 burbuja, §5.11 asistente) verificado contra código: `src/screens/assistant/**`, `src/quickadd/QuickAddOverlayApp.tsx`, `src/components/ui/QuickAddFab.tsx`, `src/screens/debts/DebtCard.tsx`, `src/domain/debtCardPresets.ts`, `scripts/generate-debt-card-assets.ts`, `src/screens/vehicle/MiMotoScreen.tsx`, `src/screens/receipts/{ComprobantesScreen,EscanearComprobanteScreen,ComprobanteReviewScreen}.tsx`, `src/navigation/RootNavigator.tsx`, `src/screens/inbox/BandejaItemCard.tsx`, `src/screens/hoy/HoyScreen.tsx`, `src/screens/payroll/*.tsx`, `src/screens/movements/{PocketCarousel,PocketQrSection,MovementPickers}.tsx`, `src/components/{ProjectionChart,HeroChartBackground}.tsx`, `src/screens/profile/PerfilConfigScreen.tsx`, `src/components/ui/AppSidebar.tsx`, `src/screens/onboarding/OnboardingScreen.tsx`.
> Relacionados: [índice](../design-system.md) · [02 Primitivas](02-primitives.md) · [03 Patrones](03-patterns.md) · [motion](../motion.md)

Cómo leer: **DEUDA** = la feature diverge del sistema y queda registrada tal cual (no es norma); **EXCEPCIÓN** = único caso declarado y cerrado. Si este documento y el código discrepan, manda el código y se corrige aquí.

## 1. Asistente conversacional

> Migración íntegra y verificada de §5.11 (HEAD). Lo marcado «real» va más allá de lo que §5.11 decía.

### Anatomía

| Pieza | Forma verificada |
|---|---|
| Respuesta | Sin icono de destello: `AnswerFrame` sitúa el título (y el `ScopeBadge`/`MetaChip` cuando aplica) encima de la `Card` `surface` (borde `outlineVariant`, radio `lg`, sin sombra) sobre el lienzo `canvas`. Dentro de la card va el importe tabular en `onSurface` (o `primary`/`error` cuando indica signo/disponibilidad) sin partir dígitos, barras apiladas (`StackedShareBar`) o de comparación (`HorizontalBar`), cuadrículas KPI de 2 columnas (`MetricGridCell`), filas tipográficas con divisor hairline y acciones agrupadas en `AnswerFooter`. |
| Vista previa en vivo | Una fila temporal `preview` antes de «Limpiar» reúne el borrador y sus avisos. Registros individuales y por lote, mensajes bancarios, transferencias, cobros, pagos, cuotas, aclaraciones y respuestas se desplazan con la conversación a su altura natural. La lista muestra el inicio del borrador al abrirlo. Los selectores de bolsillo, alternativas y lotes conservan el desplazamiento horizontal. |
| Recibo | Tipo de operación, cifra tabular y acciones. Conserva la procedencia de los datos al confirmar. Los recibos antiguos sin detalles mantienen su descripción. |
| Handoffs (deuda, cobro, transferencia) | Tarjeta `low` con monto, contraparte o bolsillos y «Abrir formulario». Las transferencias permiten elegir destino y confirmar desde el asistente. |
| Historial | Turnos normales separados por `ChatHistoryDivider` (hairlines + icono temático); sin card ni header de historial. El intro del chat vacío sigue siendo una fila del `List` para que el gesto funcione sin mensajes |
| Inicio | `IntroCard` permite consultar o registrar con un control segmentado. Las preguntas contextuales y los ejemplos preparan el borrador. Las dos últimas conversaciones se pueden reanudar. |
| Herramientas | `MetricAnswer` presenta el cálculo y el desglose de `detail.kind === 'tool'`. Para metas y reparto de ingresos, el botón de revisión abre el formulario correspondiente con los valores propuestos. Solo el formulario confirma la operación. Ocultar la acción en respuestas archivadas o desactualizadas. |
| Ahorro | `MetricAnswer` usa el icono de la moto o de la meta y presenta el importe, el cálculo y las filas con fechas o cobros. «Ver Mi moto» y «Ver metas» abren la sección correspondiente, incluso si falta configurar datos. Las preguntas sobre adelantar una meta son simulaciones de solo lectura. |
| Zona de lectura | En teléfono, los turnos pasan por detrás de la cabecera transparente y el degradado aparece al desplazar la lista. El compositor conserva su espacio. Al enviar, la pregunta sube hasta quedar justo debajo de la cabecera o hasta que la lista llega al final si la respuesta es corta. En Android se anima solo el desplazamiento hacia la nueva pregunta. Arrastrar libera el ancla. Cargar el historial conserva el foco en el separador. |
| Compositor | Flota sobre la lista con fondo translúcido y desenfoque nativo. Un degradado atenúa los mensajes desde antes de la fila de sugerencias. Los chips translúcidos mantienen al menos 44 puntos de alto táctil y quedan a `spacing.xs` del campo. La lista reserva al final la altura medida del conjunto y el inset local del teclado. La vista previa conserva el formulario contextual. «Interpretando…» y la indicación de adjuntos aparecen solo cuando corresponden. El icono de imagen agrupa cámara, pegado y galería en un menú `MenuSurface`. El menú del título permite consultar el historial e iniciar otra conversación. |
| Limpiar conversación | Un separador interactivo «Limpiar» aparece al final de los turnos si hay conversación o borrador; no aparece en el intro vacío. Usa la acción de limpiar existente, que archiva la conversación, y conserva etiqueta y rol accesibles. No hay encabezado superior «Conversación / + Nueva» ni «Borrador / Descartar». |

### Reglas migradas de §5.11 (verificadas en código)

| Regla §5.11 | Estado |
|---|---|
| Una sección por respuesta con contexto, alcance Pagado o Registrado y cifra tabular | Vigente |
| **Pagado y registrado nunca se suman en la misma cifra**: si conviven, bloques o pestañas separadas | Vigente — invariante semántica del chat |
| Fecha efectiva = principal; si la programada difiere, línea secundaria `Programado …` en `labelSm`; estimadas conservan `est.` | Vigente |
| «Marcar pagado» solo en eventos pendientes de una regla: mueve caja al instante, actualiza la fila y el total en la misma card (sin crear recibo aparte) y permite desmarcar el check para deshacer | Vigente |
| Pendiente vencido → badge `Atrasado` en tono error; `Pendiente` se reserva para lo que aún no vence | Vigente |
| Cobrar / pagar cuota: iniciados desde `ReceivablesAnswer` o `DebtsAnswer`, al confirmar actualizan la misma card (sin crear recibo aparte) con `Deshacer` inline; iniciados por texto libre dejan recibo con `Deshacer`; «Editar» en un recibo abre el formulario del movimiento | Vigente |
| Si cambió el estado, la respuesta atenuada muestra «Desactualizada» y «Actualizar» en la tarjeta. Actualizar repite la consulta original. | Vigente (`AssistantScreen.tsx`) |
| Línea temporal incluye el chip `Rendimientos`; el deep link de su tarjeta abre ese filtro con su período | Vigente (`LineaTemporalScreen.tsx`) |
| Tipografía escala con el ajuste del sistema (1–1.3); espaciado y radios no cambian; botones/tarjetas toleran el crecimiento sin recortar | Vigente (la escala se aplica solo a la tipografía en `tokens.ts`) |
| Handoff de transferencia: «Transferir ahora» o abrir el formulario; la confirmación directa deja recibo con `Deshacer` (transferencia inversa) | Vigente |
| Compositor y vista previa ocupan su altura natural. Una fila horizontal reúne los siguientes pasos y sugerencias sin repetir preguntas. El menú del título permite iniciar una conversación y abrir el historial. | Vigente |
| La vista previa de movimiento alinea el monto con el tipo. Las alternativas cambian la propuesta y requieren confirmación. El recibo destaca la cifra en una línea propia. Ambos marcan con asterisco los campos asumidos. | Vigente |
| Al confirmar, el recibo vuela desde la posición de la preview hasta su lugar en la lista: `motion.sharedElement` = **0.36 s ease-in-out** (`ReceiptCard.tsx` + `chatLayout.ts: flightOffset`) | Vigente y medido en tokens |
| Comparación: dos períodos en filas iguales con montos a la derecha, `MetaChip` tabular con el delta (`$X más · +N %`) y nunca repite los montos en el resumen | Vigente |
| Densidad: **un solo héroe por card** (la cifra `headlineLg`); caption corto como `MetaChip` pasivo o meta de una línea, nunca bloque de varias líneas; secundarios en filas separadas por `AnswerDivider`, no en cajas `surfaceContainerLow` anidadas (la caja interna queda solo para el simulador abierto y estados `warning`/`error`); acciones de una card en una única fila de footer tras el divisor (chips `subtle` + ghost); acciones por fila (pagar, marcar pagado/cobrado) dentro de la columna derecha de su fila, sin línea propia | Vigente |
| `MetaChip` (`answerParts.tsx`): píldora **pasiva sin rol de botón** para hechos cortos (conteos, fechas, cuotas, totales de tendencia con dot); textos largos siguen como `bodySm` | Vigente |
| Previews de listas: máximo `EVENT_PREVIEW_COUNT` = **5** filas antes de «Ver todas (N)», también en deudas (`visibleDebtRows` en `DebtsAnswer.tsx`) | Vigente y testeado |
| Respuestas **congeladas** al enviar; filas memoizadas; **sin `<Canvas>` dentro de la `List`** (las barras del asistente son `View`, ver §10) | Vigente |

### Degradados reales de la feature (no son norma general)

| Degradado | Dónde | Realidad en código |
|---|---|---|
| Fundidos de borde `BatchSuggestionCard` | Bordes del carrusel horizontal de sugerencias | Los degradados laterales `backgroundFade E6 → 00` aparecen solo si queda contenido en esa dirección. El carrusel mide los bordes con `getFrameInWindow` y reintentos de medición en el siguiente fotograma. |

### Gráficas de respuesta con el lenguaje del resto de la app

Las gráficas del asistente comparten el lenguaje de las gráficas del resto de la app: las columnas de tendencia viven en `ChartColumns` (arrastre horizontal que cede al scroll del chat, toque por columna) y muestran la selección con el subrayado y la atenuación 0.38 de Historial y Pagos, con `hapticSelection` al cambiar de elemento. El color codifica concepto, no selección: ingreso `primary`, gasto `onSurfaceVariant`, y la minigráfica de proyección marca negativo en `error` y bajo el piso en `warning`. La tendencia de doble serie apila ingreso y gasto en una sola columna, como Historial, y los meses sin datos usan el stub neutro de Historial; la proyección actualiza la gráfica al soltar el slider. La distribución de bolsillos reusa `pocketColor` con el orden completo de `state.pockets`, así que cada bolsillo conserva su color entre Mi moto, el carrusel, los formularios y el asistente; las filas sin bolsillo caen a la paleta posicional. Los sliders de simulación no usan marca de referencia (`referenceAmount` de `AmountSlider` queda disponible para cuando se defina un monto semántico).

### Historial: pull y solo lectura

- Al tirar hacia abajo desde el inicio, la lista incorpora una conversación anterior y mantiene visible su `ChatHistoryDivider`. Si hay espacio, se ve el final de esa conversación encima del divisor y el inicio de la que se estaba leyendo debajo.
- La carga no añade una fila temporal. En Android, `refreshControl` desplaza el círculo de `SwipeRefreshLayout` fuera de la zona de lectura con `progressViewOffset: -160`.
- Turnos de historial **de solo lectura**: `TurnRow` recibe `readOnly`, deshabilita las acciones de respuestas y oculta las de recibos; los recibos muestran «Historial» (`ReceiptCard.tsx`). El aviso «No hay mensajes anteriores» también usa el divisor.

### Excepciones y deuda

- **Precisión rAF:** `ReceiptCard` y `BatchSuggestionCard` usan `requestAnimationFrame` solo para **medir** frames/reintentos antes de animar con métodos imperativos del `View` (el vuelo usa `motion.sharedElement`). No es el patrón de animación por rAF de §4/§10.

## 2. Alta rápida (FAB en raíz + burbuja Android)

En «Gasté», el menú de atajos del nombre muestra hasta tres gastos frecuentes. El monto siempre lo escribe la persona. La categoría y el bolsillo se sugieren en sus propios campos y se pueden corregir. Una cuenta identificada en el mensaje o comprobante tiene prioridad sobre el historial. Una edición manual tiene prioridad sobre ambos. El criterio compartido vive en `src/domain/captureHistory.ts`.

> La primitiva FAB vive en 02; aquí solo su anatomía por feature y la burbuja §5.10 migrada. El proceso nativo (actividad/proceso dedicados, MMKV multiproceso, parches) **no se duplica: ver `AGENTS.md` §«Quick-add overlay (Android)»**.

### Anatomía

| Superficie | Forma verificada |
|---|---|
| Registro rápido en la barra | `QuickAddFab docked` de 50 dp, centrado y sin fondo al cerrar. Al abrir, el panel envuelve el botón y el «+» se convierte en la «×» del pie del menú sin cambiar de posición. |
| Burbuja (fuera de la app) | Lado nativo en `Modules/QuickAddOverlay/` (56 dp, `primary`/`onPrimary`). En JS (`QuickAddOverlayApp.tsx`): al abrir, la burbuja se oculta y el botón de cierre ocupa su lugar exacto — círculo `surfaceContainer` con `onSurface` en la esquina anclada (`CORNER_SIZE = 56`, spacer reservado en el menú) |
| Menú de la burbuja | Se ancla al borde de la burbuja y abre arriba o abajo según el 45 % de pantalla. Comparte con la barra el radio concéntrico de `QuickAddMenuSurface` (`closeButtonSize / 2 + spacing.sm`, 36 dp) y el tinte `surface` al 12,5 %. Sobre otras apps conserva la base casi opaca `${colors.surface}F2`, borde fino `outlineVariant` y **sin sombra**. Dentro de la app se usa cristal en iOS 26, blur vivo en Android 12+ o fallback por esquema (`CC` claro / `E6` oscuro). Gasté, Recibí, transferencia y Programar son comunes a la barra y la burbuja. La barra añade escaneo y la burbuja conserva deuda y Me deben. |
| Scrim | **Literal y distinto por tema**: claro `#00000018`, oscuro `#00000040` — en el menú y también tras el sheet de formulario (`hidden` en `QuickAddOverlayApp.tsx`; el mismo literal en `QuickAddFab.tsx`). Es hex hardcodeado a propósito en esta feature |
| Formularios desde la burbuja | Sheets nativos con `sheetCornerRadius: radii['2xl']` y grabber visible (mismos `sheetOptions` locales del overlay) |
| Permiso | En Perfil, no en el overlay: `PreferenciasTab.tsx` («Botón flotante» con switch + botón «Dar permiso» si falta el permiso de mostrar sobre otras apps + nota de la notificación permanente), cableado en `PerfilConfigScreen.tsx`. Android-only (`showOverlay`), por defecto desactivado |

### Excepciones y deuda

- **EXCEPCIÓN:** el scrim es hex literal por tema, no token. Es el fondo que separa la burbuja de apps ajenas; no usar ese literal en scrims in-app.
- La burbuja conserva sus cuatro operaciones. Dentro de la app, «+» incluye además el escaneo de comprobantes.

## 3. Deudas / DebtCard wallet

«Debo» agrupa por persona o entidad explícita. El encabezado resume el saldo y las filas conservan la fecha y el valor de cada cuota. Cuando también hay cuentas por cobrar, «Me debe» abre el detalle de esa persona. Allí «Le debo» muestra saldos, sin compensarlos con el cobro. Ambos formularios permiten elegir nombres ya registrados.

> Migración verificada de §4 (HEAD) + `DebtCard.tsx`/`DebtCardPager.tsx` actuales.

### Anatomía

| Pieza | Forma |
|---|---|
| Frontal | Wallet de altura fija **204** (`DEBT_CARD_HEIGHT`), sin sombra, sobre fondo raster WebP por preset recortado al radio. Escala durante el swipe (ver motion.md) |
| Fondo | WebP horneado por preset: degradado diagonal + contornos topográficos, 1440×816 (4× sobre 360×204), calidad 88 con ruido gaussiano anti-banding, generado por `scripts/generate-debt-card-assets.ts` (fuente: `debtCardContourLines` + `DEBT_CARD_PRESETS`). Tamaños actuales medidos en `src/assets/debt-cards/`: **33–35 KiB por preset** (6 presets) |
| Texto | Todo en el `onColor` del preset (blanco en los 6), con alfa derivado: icono/título plenos, secundarios al 70 % (`B3`), hairlines al 35 %/25 % |
| Contenido mínimo | Estado (icono/tipo + píldora `Activa`/`Saldada`/`Cuota baja`), «Saldo actual» (en `displayLgMobile` tabular) y un dato de fecha (corte o pago). Cuota, split capital/interés y simulador viven en el detalle |
| Vecinas | Variante compacta `neighbor` (altura 176): saldo + chevron direccional en la fila superior, sin bloque central; la pila va anclada arriba (frontal a ras del contenedor, sin espacio superior reservado) |
| Pila | Al cambiar de tarjeta, la frontal baja al fondo y la entrante cruza por encima a su slot, con flip de z-order al cruzar el punto medio del arrastre (motion.md). El bitmap cacheado sobrevive al reordenamiento sin parpadeos en gama baja |

### Detalle y shared element

- La lista prioriza las próximas cuotas. «Vista de tarjetas» abre la vista de tarjetas. El detalle usa `SharedElement` con `debt-<id>` en el importe de la cuota y permite desplegar pago, tabla e historial. En Simple, `DeudaFormSheet` pide nombre, saldo, cuota y día de pago. La tarjeta requiere además el corte. La tasa es opcional y el resumen aclara cuándo se estima sin intereses. La estrategia de tarjeta, los últimos dígitos y el color quedan en opciones. El detalle conserva las advertencias y pliega el cálculo.
- En préstamos, «Actualizar mi crédito» permite revisar el saldo real y la fecha completa del próximo pago antes de confirmar. No descuenta bolsillos ni inventa pagos; conserva el historial y advierte que no se podrán deshacer pagos anteriores a la actualización. Una cuota parcial abierta requiere revisión previa.
- La primitiva expone además una variante `bleed` (a sangre, sin altura ni radio propios, para que el padre pinte el fondo), pero **el detalle actual no la usa**: monta la card estándar contenida.
- En Android, el vuelo del shared element se manifiesta como corte directo (igual que `event-<key>` en Línea temporal). Verificado en POCO: no es regresión del wallet.

El bloque de la gráfica del detalle integra un panel de abono extraordinario: la fila «Simular abono» (cerrada por defecto) abre un deslizador de rango fijo con la marca táctil en cero y la gráfica pasa a comparación — el plan original queda atenuado, las cuotas que el abono elimina llevan un tachado y las vigentes dibujan el nuevo reparto capital/intereses. Las métricas de cuotas desaparecidas, nueva fecha de fin y ahorro en intereses se actualizan en vivo, con un tick háptico al cruzar cada cuota que desaparece. El panel solo simula y enlaza al formulario: el registro real sigue siendo el sheet «Simular abono extra» (invariante 60), y con cuotas vencidas el panel no se ofrece.

Con la primera cuota vencida, el héroe y la gráfica leen «Cuota vencida · fecha» con fecha y monto en `error`, igual que la lista; el panel de abono no se ofrece. La exploración de la gráfica sobrevive a abrir y cerrar el panel de pago (índice y abono simulado viven en el detalle) y cualquier cambio de calendario vuelve al próximo vencimiento. Las columnas comparten el lenguaje de selección de Hoy y Metas: al explorar, las demás se atenúan a 0.38, y la píldora marca en `error` las cuotas con intereses sin cubrir, seleccionada o no; las etiquetas de rango del paginado usan `labelMd`. Las métricas usan la tabular solo para montos — la nueva fecha de fin va en la fuente del sistema — y el deslizador de abono usa el estándar de `AmountSlider` (`textTabular` 20·26 semibold). El punto `no_amortiza` de la tarjeta usa `colors.warning`. El paginador del wallet se indica con puntos (activo `primary`, táctil 44). Abrir el panel de pago no sustituye la gráfica en seco: se despide con la salida de superficie (`surfaceExit`, fade + deriva) y se desmonta al terminar; al cerrar el panel regresa con la entrada de superficie, conservando la exploración y el abono simulado (motion.md: la superficie sobrevive a su salida). El espacio refluja: el alto del panel aparece al entrar y el de la gráfica se libera tras la despedida.

### Excepciones y deuda

- **EXCEPCIÓN (cerrada):** `DebtCard` no usa `Card` ni sombra — es la wallet rasterizada. No copiar el patrón a otras tarjetas.
- **Sin colores libres:** los presets son siempre oscuros con texto blanco (6 en `domain/debtCardPresets.ts`: violeta, azul noche, pino, terracota, grafito, teal). El usuario solo elige preset (id persistido; si falta, rotación por índice y default violeta), nunca colores.
- **DEUDA menor:** el punto de estado `no_amortiza` pinta `#F59E0B` literal en `DebtCard.tsx` en vez de un token semántico. Queda registrado; no usar ese hex fuera de esta píldora.

### Cuentas por cobrar («Me deben»)

«Total por recibir» suma lo pendiente y lo vencido. La barra de reparto muestra lo recuperado, lo pendiente hasta la fecha de pago inclusive y lo vencido. Cada abono se cuenta una sola vez. Tocar una etiqueta o recorrer la barra filtra los importes de cada persona. Repetir el toque o pulsar «Ver todas» recupera el resumen. Barra y leyenda comparten los tres montos solo en reposo: con un bucket activo, la leyenda colapsa al segmento elegido y añade la acción «Ver todas las personas» (ghost ≥44) que devuelve el resumen; el héroe muestra el monto del bucket. El detalle de la persona conserva todas sus cuentas.

Al anotar una cuenta, «Ya me debía» mantiene el saldo y «Presté hoy» descuenta el importe. Una transferencia coincidente pide elegir entre cobro e ingreso aparte. Al revisar el cobro en Analizar mensaje, el pie conserva el saldo posterior y la confirmación. «Ocultar reparto» solo pliega los importes.

Hoy e Historial muestran el dinero prestado y recuperado. El resumen de ingresos, gastos, límites y cierre excluye el capital prestado o recuperado. Solo el excedente aceptado cuenta como ingreso. El cobro agrupado conserva una fila por transferencia y permite consultar las cuentas que saldó.

> La lista muestra una `Card` por deudor (`ReceivableGroupCard.tsx`) y un toque abre el detalle del deudor (`PorCobrarDeudorScreen.tsx`). El cobro y la edición viven en sheets de la raíz (`PorCobrarCuentaSheet`, `RegistrarCobroSheet`, `PorCobrarFormSheet`). La agrupación es pura en `domain/receivable.ts` (`groupReceivablesByDebtor`).

> Para varias cuentas de una persona, «Todas las cuentas» permite registrar un solo cobro. `CollectionSplitEditor` resume el reparto y permite revisarlo. Si hay ambigüedad se abre directamente. Los excedentes requieren aceptación. Deshacer revierte el cobro completo.

| Pieza | Forma |
|---|---|
| Lista por deudor | `ReceivableGroupCard`: `Card surface` tocable que abre `PorCobrarDeudor` con `debtorKey`; sin disclosure ni edición inline. `AvatarBadge` 40 + nombre en `titleMd` + subtítulo (`Cuentas agrupadas`, título de la única cuenta o `Cobrado`) + píldora `N cuenta(s)`; héroe `headlineMd` `tabularBold` (`heroTotal` pendiente o cobrado); meta `bodySm` semibold con icono `calendar` (`Cobro vencido · fecha` en `error`, `Próximo cobro · fecha`, `Último cobro · fecha`) |
| Detalle del deudor | `PorCobrarDeudorScreen` en `PlanStack` (también tipada en `DebtsStackParamList`): `FloatingHeader` «Me deben» con `FloatingBackButton` de volver y cabecera tonal `primaryContainer` continua, sin fila de contacto. Héroe centrado tipo Mi moto: label `{Deudor} te debe` / `Ya te pagó todo`, cifra `tabularBold` `onSurface` escalada por largo (`fontScale`), meta `N cuentas pendientes · Cobro vencido el dd mmm` (fecha en `error`) o `Próximo cobro el dd mmm`, caption `Ya abonó $X de $Y entre las cuentas abiertas`, ghost `Ver sus cuentas` (ancla la lista a la sección de cuentas) y CTA píldora full-width solo texto `Registrar cobro` (abre `RegistrarCobroSheet` con la cuenta vencida más antigua) o `+ Nueva cuenta para {Deudor}` si todo está cobrado |
| Superficie y secciones | Superficie `surface` curva 28 sobre el tono; fila asistente sparkle `¿Cuánto le puedo prestar a {Deudor} de manera segura?`; sección «Pendientes» con acción `+ Nueva` (abre `PorCobrarFormSheet` con `prefill.debtor`) y filas tipo Vencimientos de Mi moto; sección «Cobrado» atenuada; pie ghost `+ Nueva cuenta para {Deudor}`. El contenido usa `List` nativo con `anchorItem` para el scroll a cuentas y al banner, porque el `ScrollView` de NitroUI no expone `scrollTo` |
| Fila de cuenta | Tile circular 44 (`primaryContainer`/`primary`) con icono por concepto (`receivable`, `house`, `moto`; `check` en cobradas); título `titleLg` a 2 líneas; subtítulo fecha (`Vencida el dd mmm` en `error`, `Vence el dd mmm`, `Cobrado el dd mmm`); importe a la derecha `tabularBold` `primary` (cobrada `onSurfaceVariant`) con chevron y badges debajo (`Parcial` / `Vencida` / `Cobrado`); barra 6px y caption `Abonado $X de $Y` o `Sin abonos · $Y en total` solo en pendientes; cobradas a 0.65 de opacidad. Tocar abre `PorCobrarCuentaSheet` (nunca el formulario de edición) |
| Sheet de cuenta | `PorCobrarCuentaSheet` (`SheetFormLayout`, pie fijo): título del concepto, meta de fecha, label `Saldo por cobrar` / `Monto cobrado`, monto grande tabular, `ProgressBar` 8px; filas `Abonado` (`$X · nn %`), `Te faltan` (`primary`) y `Cobro estimado`; `Abonos registrados (n)` con monto, fecha · bolsillo o `Ya incluido en el saldo` y `Revertir` ghost sm (los cobros totales legados se muestran como abono sintético reversible). Pie: primaria `Cobrar saldo $X` (abre `RegistrarCobroSheet` con esa cuenta) + ghost `Editar cuenta` (`PorCobrarFormSheet { receivableId }`); en cobradas: sin primaria, `Editar cuenta` y `Cerrar` |
| Sheet de cobro | `RegistrarCobroSheet` (`SheetFormLayout`, pie fijo): un solo formulario, sin segmented completo/parcial. Contexto deudor · concepto, `Saldo por cobrar` + monto + meta, selector `Cuenta` (`SelectField`; desde cabecera preselecciona la vencida más antigua, desde fila/sheet esa cuenta), `MoneyInput` `Monto del cobro` preseleccionado con el saldo completo, ayuda `Hasta $X · Escribe otro monto para registrar un abono parcial.`, chips `Saldo completo`, `La mitad` (redondeada a miles) y `$100.000` (`receivableCollectionChipAmounts`), panel tonal de resultado en vivo (`La cuenta quedará cobrada` o `Quedará por cobrar $X` + detalle), error si supera el saldo con confirmar deshabilitado (`receivableCollectionError`), fila `Fecha del cobro · Hoy · fecha`, y destino `Aún no` (`Sumar $X a la cuenta operativa.`, por defecto) / `Sí, ya está incluido` (`Marcar cobrado sin volver a sumarlo.`). Pie: primaria `Registrar cobro de $X` + ghost `Cancelar`. Confirma con `recordReceivableCollection` (registra `collections[]`, asiento y bolsillo), publica el aviso `Cobro registrado · $X a la cuenta operativa` o `... sin sumar al saldo` en `receivableNotice.ts` y cierra ambos sheets si venía de la cuenta |
| Formulario de cuenta | `PorCobrarFormSheet` conserva alta/edición/eliminación/calendario y borradores; ya no incluye los contextos viejos de cobro/reversión, que viven en los sheets nuevos |
| Revertir | `reverseReceivableCollection` en vivo restaura saldo, héroe y fila (y devuelve la cuenta a pendientes si era el abono total); en cobros legados sin `collections` usa `markReceivableCollected(id, false, true)`. También reversible desde la bandeja y el asistente |
| Orden de tarjetas | Grupos con pendientes primero, por próximo cobro ascendente (las vencidas quedan primeras por fecha); grupos solo-cobrados al final, por cobro más reciente |

**Reglas y excepciones**

- **DEUDA menor:** la píldora outline full-radius del conteo es ad hoc y convive con `Badge` (`radii.sm`): es la única píldora outline full-radius del sistema. No usarla como píldora genérica sin revisar `Badge`.
- **Acentos sensibles a propósito:** `normalizeDebtorKey` no quita acentos («José» ≠ «Jose») para no fusionar personas distintas que solo difieren en la tilde.
- **Aviso de cobro entre pantalla y sheets:** el detalle permanece montado bajo los sheets modales; `RegistrarCobroSheet` publica el banner en `receivableNotice.ts` y el detalle lo muestra al cerrarse, con `anchorItem` de su `List` para hacerlo visible.

## 4. Mi moto

### Referencia para componer una pantalla

La persona puede leer el importe, reconocer de dónde sale y actuar sin abandonar la pantalla. En el ejemplo, el aporte de cada fila suma el total de la cabecera. El valor completo de la obligación y su fecha objetivo se consultan en el detalle.

```text
Yamaha FZ 2.0                           Editar
             Tu aporte del 15 de diciembre
                       $162.393
                     Ver cálculo
                  [ Apartar dinero ]
╭────────────────────────────────────────────╮
  (  Ahorro       Gastos       Documentos  )

  Vencimientos                   + Añadir gasto
  Impuesto vehicular                    $28.393
  Vence el 30 mar                     el 15 dic
  ─────────────────────────────────────────────
  SOAT                                  $75.000
  Vence el 10 abr                     el 15 dic
  ─────────────────────────────────────────────
  Técnico-mecánica                      $59.000
  Vence el 12 abr                     el 15 dic
```

La curva superior marca un único cambio de región. Dentro de la lista, la alineación permite comparar y el progreso pertenece a cada obligación. Evita repetir el desglose en una tarjeta encima de las mismas filas. Si aparece un faltante, conserva el lugar de la cifra y cambia su etiqueta, tono y acción. Mantén visible el próximo aporte como dato secundario.

> Feature nueva en este DS. Ruta: `PlanTab → MiMotoHome` (`RootNavigator.tsx`, `Plan.Screen name="MiMotoHome"`).

### Anatomía (de arriba abajo)

| Bloque | Forma verificada (`MiMotoScreen.tsx`) |
|---|---|
| Cabecera | `FloatingHeader` con `useScrollingHeader`. La foto o el icono, el nombre y la placa con el año abren la edición de la ficha. |
| Aporte | `MotoAporte` prioriza el faltante de hoy sobre el próximo cobro. En Gastos y Documentos se compacta y permite volver a Ahorro. |
| Secciones | `SegmentedControl` tonal sobre una superficie de esquinas superiores redondeadas. La cabecera se prolonga detrás de las curvas. |
| Ahorro | `MotoSavingsCards` muestra filas con cuota, fecha y progreso. Cada fila abre `MotoDetalleSheet` con acciones de ahorro, edición y pago. Los mantenimientos pagados se pueden volver a programar. |
| Calendario | `MotoCalendarioSheet` incluye doce columnas sobre `ChartColumns` (toque por columna y barrido, con la exclusión del gesto lateral), selector accesible, cobertura mensual y acceso a cada vencimiento activo. |
| Gastos | `MotoGastos` alterna entre este mes y los últimos 12 meses. El importe central y el reparto preceden al presupuesto. Las filas mensuales comparan pagos habituales vinculados con el estimado de la categoría. El costo promedio aparece si difiere del total habitual y «Administrar gastos» reúne las reglas editables. El reparto de categorías usa tokens de serie (`primary`, `accent`, `secondary`, `tertiary`) y el neutro de gasto para «otro»; `warning`/`error` quedan reservados a la urgencia. Un saldo a favor se muestra como monto positivo con la etiqueta «A favor». |
| Documentos | `VehicleDocumentsCard` reúne cuatro documentos, datos de la moto y edición. Confirmación en dos toques para archivar durante 4 s. |
| Vacío | `EmptyStateCard` permite registrar la primera moto. |

### Primitivas y tokens

Usa `primaryContainer` o `warningContainer` para el fondo superior. El importe principal usa `tabularBold` y adapta el tamaño a la longitud y la escala de texto. El desplazamiento reserva `getFloatingBottomContentOffset` para la barra inferior.

### Widget de pantalla de inicio «Mi moto» (Android)

Gemelo visual del widget «Hoy»: reutiliza `sq_widget_bg`, `sq_widget_extra_bg`, los puntos de estado `sq_widget_dot_*` y los colores `sq_widget_*` día/noche. Anatomía de arriba abajo:

| Pieza | Forma verificada |
|---|---|
| Cabecera | Punto 7dp + estado 11sp bold en tono (`ok`/`tight` ≤30 días/`short` vencido) + «Actualizado hh:mm» 10sp muted a la derecha; en compacto la derecha compone «placa · vencimiento» |
| Héroe | Countdown 30sp `sans-serif-medium` (escala 24/22/18sp en angosto/compacto y ×0,72 si el texto es largo, como `perDaySize` de Hoy) sobre la onda Bitmap de los vencimientos de 12 meses (serie normalizada en JS, marcador en el mes del próximo vencimiento); caption 12sp «tipo · fecha · monto» (oculto en compacto) |
| Documentos | Panel `sq_widget_extra_bg` con 4 celdas de igual peso: icono Phosphor 18dp (vectores `sq_moto_doc_*` derivados de `src/assets/icons/generated/`) + punto `dot_ok/none` + etiqueta 9sp bold (SOAT/TECNO/TARJ./LIC.); guardado en primario, sin guardar en muted |
| Extra (expandido ≥200dp, más alto que el de Hoy porque la tira de documentos ya ocupa el alto de 2 filas) | Panel `sq_widget_extra_bg`: licencia y meta/km en 11sp secundarias, hairline y segundo vencimiento en 12sp bold con zona propia |
| Métricas | Hairline + 3 columnas (pesos .85/1.1/1.1): TU MOTO o PLACA, PRÓX. APORTE o FALTA HOY, ESTE MES (detalle `12m: $…` solo en expandido: en 4×2 la fila quedaría cortada); etiquetas 9sp bold muted, valores 13sp bold tabular |

Zonas: raíz → deep link `moto` (ficha) · héroe → `mark_paid` a `MarcarPagoSheet` si venció o `moto:due:<occurrenceKey>` a `MovimientoDetalle` · celda → `moto:doc:<tipo>` (visor) o `moto:add:<tipo>` (captura) · segundo vencimiento → su detalle. **Excepción de privacidad:** a diferencia de Hoy, este widget no respeta `hideAmounts` (decisión de producto: placa y montos siempre visibles).

### Excepciones y deuda
- **DEUDA de offsets:** el scroll usa `paddingBottom: spacing.xl` en vez de `getFloatingBottomContentOffset` (ese helper ni siquiera se importa aquí). La CTA fijada sí eleva su barra manualmente: `paddingBottom: insets.bottom + TAB_BAR_HEIGHT + spacing.sm` sobre fondo `background` (el comentario del código reconoce que replica la aritmética del offset flotante). Al tocar tab bar o FAB, revisar esta pantalla primero.
- **Sidebar:** `MiMotoHome` es un destino del menú; su pantalla muestra «Volver» en lugar del botón del sidebar. El menú no se abre mediante gestos.

## 5. Comprobantes / escaneo

> Trío: `ComprobantesScreen` (lista), `EscanearComprobanteScreen` (captura) y `ComprobanteReviewScreen` (revisión). Feature nueva en este DS.

### Anatomía

| Pieza | Forma verificada |
|---|---|
| Lista | Cabecera tonal con regreso, registro automático y búsqueda. La superficie inferior agrupa pendientes y meses de registro. |
| Escanear | X fija arriba a la izquierda (`insets.top + xl`); fases centradas: círculo 48 `primaryContainer` (`warningContainer` si es duplicado) + icono 22, título en `headlineMd` y cuerpo `bodyMd`. Ojo: aquí el título es `headlineMd`, no `headlineLg` |
| Revisión (pantalla completa) | Preview de imagen `contain` en `surfaceContainerLow` (`flex: 1, minHeight: 120`) con X absoluta sobre la preview y píldora de páginas `surface` full si hay >1; debajo, el pseudo-sheet (abajo). Cuando no está disponible: X + título `titleLg` + cuerpo `bodySm` centrados, sin círculo |
| Revisión (panel) | Título de estado `headlineMd`, razón `bodySm`, skeleton de líneas mientras `queued`/`processing` (barras 46 %/36, 70 %/16, 52 %/12 en `surfaceContainer` `radii.sm` + copy «Estamos detectando…»), y el formulario (montos con `MoneyInput`, `SegmentedControl`, `TextField`, `ToggleSwitch`, `AdvancedOptions`) con calendario `MovementCalendar` embebido al elegir fecha |
| Filas de lista | `ComprobanteRow` en `List` con cabeceras de sección `labelMd` |

Corrección a la premisa «cabecera en scroll»: la cabecera de la lista es **hermana fija** del `List`/`ScrollView` (no está dentro del contenido scrolleable y no se desplaza al hacer scroll).

### Primitivas y tokens

Casi ninguna primitiva de superficie: las tres pantallas importan `Button` (y en revisión `MoneyInput`/`TextField`/`SegmentedControl`/`ToggleSwitch`/`AdvancedOptions`), **0 `Card`** en las tres (verificado por imports). Todo el fondo es `background` plano con X propias.

### Excepciones y deuda

- **DEUDA:** los vacíos son artesanales — círculo 48 `primaryContainer` full + icono 22 + título centrado replican `EmptyStateCard` sin usarla (lista: «Escanea tu primer comprobante» en `titleLg`; escáner: círculo + `headlineMd`). Si se unifica, hacerlo en las tres a la vez.
- La ruta modal `ComprobanteReviewSheet` usa `SheetHeader` encima de la vista previa, incluso si el comprobante ya no está disponible. La ruta independiente conserva la X superpuesta. Ambas mantienen el panel inferior con esquinas superiores redondeadas y tirador propio de 36×4. Mantener `sheetGrabberVisible: false` en la ruta modal para evitar duplicarlo.
- **DEUDA de cabeceras:** tres dialectos conviven (lista `headlineLg` fija, escáner `headlineMd` centrado, revisión X absoluta sobre preview). La taxonomía de cabeceras vive en 03; esta es la excepción registrada.

## 6. Bandeja / inbox

**Ver reparto** abre la misma hoja desde el comprobante, Historial o una deuda. Muestra el total y los importes vigentes, con versiones anteriores plegadas. Solo al corregir aparecen los campos y la diferencia por repartir. Los pagos vinculados por separado son de consulta.

En transferencias reconocidas por una asociación local, `useTransferAssociation` muestra la terminación de la cuenta y el nombre en un único selector. Ahí se cambia u olvida la asociación. Una propuesta nunca confirma un pago automáticamente.

Una transferencia saliente con destinatario reconocido propone las deudas de esa persona. Cuando varias personas encajan con el mismo monto, se elige a quién se pagó antes de repartir. La confirmación queda en manos del usuario.

Cuando el aviso coincide con un pago, una compra, una transferencia propia o una devolución, `BankMatchChoice` permite confirmar la relación o elegir «Es otro movimiento». Con varias coincidencias se elige primero el movimiento. El formulario habitual aparece al descartar la propuesta.

Cuando una transferencia coincide con abonos ya registrados, muestra el desglose con la acción «Vincular sin cambiar el saldo». Ante varias opciones, pide elegir antes de confirmar. Si el mensaje ya está vinculado, indica la coincidencia antes de mostrar un formulario de gasto. «Desvincular» conserva los pagos manuales.

En «Ajustar saldo actual», `balanceTargets` limita la conciliación a los bolsillos modificados. Desde un bolsillo se muestra únicamente su saldo. El cierre permite revisar el saldo de hoy sin cerrar el período. Si la diferencia coincide con un pendiente, un mensaje del buzón o un posible duplicado, el selector permite confirmar el pendiente, revisar el mensaje o eliminar una copia explícitamente. «Solo ajustar saldo» conserva todos los movimientos. Desde Hoy, una obligación vencida permite pagar, aplazar u omitir esa fecha.

> Sin patrón previo en el DS: inventario real de `BandejaItemCard.tsx` y de la tarjeta «sin leer» en `hoy/HoyScreen.tsx` (`BandejaCard`).

> Bandeja y Analizar mensaje comparten `useCollectionLink` y `ReceivableLinkPicker`. Si el monto ya figura en cobros del día, `ExistingCollectionChoices` prioriza vincular sin afectar saldo. «Es otro ingreso» muestra el formulario habitual. Los avisos rápidos dejan estos casos para revisión.

> En transferencias enviadas, `BankMatchChoice` prioriza pagos ya registrados. Si hay una cuota por el mismo monto, permite confirmarla. «Pagar deuda» abre la selección manual. Un abono muestra cuánto queda para el mismo vencimiento. «Repartir entre deudas» usa un solo bolsillo y exige distribuir el monto completo. Deshacer revierte todo el reparto.

### Anatomía

| Pieza | Forma verificada |
|---|---|
| `TypeTile` | 44×44, `radii.lg`: `income` → `primaryContainer` con `primary` (`arrowUp`), `debt` → `tertiaryContainer` con `tertiary` (`debts`), `neutral` → `surfaceContainer` con `onSurfaceVariant`. El glifo lleva el tipo; la cabecera no necesita etiqueta de tipo |
| Cabecera de tarjeta | Tile + caption de una línea `bodySm` («emisor · fecha», `flexShrink: 1`) a la izquierda y monto protagonista a la derecha en `headlineMd` `tabularBold` (`primary` si es ingreso) |
| Tarjeta pendiente | `Card surface` con cabecera, título, datos del movimiento, avisos y acciones. En duplicados, «Ignorar» es tonal. «Registrar de todos modos» abre una confirmación cancelable que muestra el importe y el efecto sobre la cuenta. Tanto Bandeja como Analizar mensaje usan `DuplicateConfirmation`. |
| Tarjeta registrada | `Card low` padding `md`: misma cabecera, título, meta y fila de resultado con `Deshacer` ghost sm |
| `ReviewChip` | Píldora `warningContainer`/`radii.full`, minHeight 44, icono `alert` 14 + `labelSm` en `onWarningContainer` + chevron de disclosure. **Presionable**: actúa como acción (a11y rol botón «Ver detalle/Contraer detalle», escala 0.96); al expandir, caja `warningContainer` `radii.md` padding `md` con el detalle en `bodySm`. El aviso de duplicado usa la misma caja `warningContainer` pero no es píldora ni presionable |
| Tarjeta «sin leer» (Hoy) | `BandejaCard` en `HoyScreen.tsx`: `Card surface` padding `lg` con `onPress` de la propia Card → `BandejaSheet`; tile 44 `radii.lg` `primaryContainer` con `mail` 22 `primary`, título `titleMd` «Bandeja», punto 7 dp `primary` full + `bodySm` «N mensaje(s) sin leer», y círculo 36 con hairline `outlineVariant` + `arrow` 18 a la derecha. Si `unseenCount <= 0` no renderiza nada (`return null`) |

### Excepciones y deuda

- **DEUDA leve:** el tile de `BandejaCard` (Hoy) replica a mano la geometría de `TypeTile` (44, `radii.lg`, glifo 22) sin compartir componente. Al cambiar un tile, cambiar ambos.
- `ReviewChip` es un chip con fondo semántico que **es** un botón (expande detalle en sitio, patrón `AdvancedOptions`). No usar píldoras `warningContainer` como botón en otras features sin ese rol de disclosure.

## 7. Prestaciones / payroll

La cabecera de `PrestacionesScreen` usa `PayrollTimelineHero` para explorar el acumulado del año. El deslizador marca hoy y permite tocar el inicio y los cierres de trimestre. Las flechas avanzan un día y «Hoy» recupera la fecha actual.

### Anatomía y mapa concepto→tono (`statusTone`/`statusLabel`, `PrestacionesScreen.tsx`)

| Estado | Etiqueta | Tono del Badge |
|---|---|---|
| Cesantías pagada | «Consignada» | `primary` |
| Cesantías pendiente | «Pendiente de consignar» | `neutral` (excepción: nunca `warning`, porque consignar no toca liquidez) |
| Pagado (otros conceptos) | «Recibido» | `primary` |
| Pagado parcial | «Recibido parcial» | `warning` |
| Sin regla al agendar / descartado | «Falta agendar» | `warning` |
| Agendado | «Agendado» | `primary` |
| Sin agendar | «Sin agendar» | `neutral` |

Las filas de `AccrualRow` muestran lo causado al corte elegido y el total estimado del periodo. Las barras responden directamente al arrastre. La barra del acumulado toma el tono de su fila: `warning` cuando el detalle avisa, `primary` en el resto. Tocar la fila abre el detalle real. El estado y la fecha corresponden a la agenda, incluso cuando el pago ocurre el año siguiente. El próximo ingreso y «Actualizar agenda» quedan debajo del desglose y los avisos. Las calculadoras usan `PayrollRow`.

### Excepciones y deuda

- **DEUDA (duplicación verificada):** 4 sheets reimplementan su propio `Row` etiqueta–valor en vez de compartir uno: `LiquidacionSheet` (con variante `strong`: `tabularBold titleLg`), `SalarioNetoSheet` (`strong` + `negative` en `error`), `PrestacionDetalleSheet` y `VacacionesSheet` (mínimos, `paddingVertical: xs`). **No hay `SummaryRow` dentro de payroll**: ese patrón vive fuera (`timeline/PagoParcialSheet.tsx`, `hoy/PlanPrimaSheet.tsx`); la deuda es de `Row`×4, no de SummaryRow.
- **DEUDA vs la regla tabular (DS anterior §3; hoy 01 §5):** en `PrestacionDetalleSheet` y `VacacionesSheet`, y en la rama no-`strong` de `LiquidacionSheet`/`SalarioNetoSheet`, el valor se pinta en `bodySm` sin fuente tabular aunque sea un monto. Las filas `strong` sí usan `tabularBold`. Unificar el Row compartido debe corregir esto.

## 8. Bolsillos

En Plata, el límite se elige por categoría con el gasto del mes en el mismo selector. «Comida» y «Alimentación» comparten el límite de Alimentación. Los gastos sin clasificar aparecen como «Sin categoría». La fila Categoría del detalle permite corregir un gasto pagado sin modificar el saldo ni las demás fechas de una serie.

> `src/screens/movements/PocketCarousel.tsx` + `PocketQrSection.tsx`.

### Anatomía

| Pieza | Forma verificada |
|---|---|
| Tarjeta carrusel | Dos bolsillos visibles cuando el ancho lo permite. Altura calculada por `pocketCardHeight` en `sidebarGesture.ts` para compartir el área de gestos. |
| Cabecera | Icono, nombre de hasta dos líneas y flecha. «Operativa» y «Remunerado» abrevian los nombres predeterminados salvo coincidencia con otro bolsillo. El editor y la etiqueta accesible conservan el nombre completo. |
| Tonos | El operativo usa `primary` y `onPrimary`, el personal `surface` y `onSurface`. Los negativos usan `errorContainer` y `onErrorContainer`. |
| Saldo y pie | Saldo tabular adaptado al importe. Tasa en modo avanzado y referencia enmascarada cuando corresponde. |
| Carrusel | `List` horizontal solo con bolsillos activos. «Nuevo bolsillo» permanece visible en la cabecera y «Transferencia» aparece desde dos bolsillos activos. |
| QR | `PocketQrSection.tsx`: thumb 160 y ampliado 260, fondo literal **`#fff`** con `radii.lg` y padding `md`/`lg`, en ambos temas |

### Excepciones y deuda

- **EXCEPCIÓN necesaria (declarada):** el fondo `#fff` del QR es hex hardcodeado en claro y oscuro. Un QR sobre fondo de tema se lavaría y las apps bancarias no lo leerían; por eso el blanco va literal. No extender el literal a otras superficies.
- En Simple, crear un bolsillo solo requiere nombre. Cuenta, QR y tasa aparecen al pedirlos o al editar datos existentes. La cuenta operativa no ofrece intereses.

### Plan y Plata

En Suscripciones, el promedio mensual y el costo anual estimado comparten cabecera. El calendario indica el importe pendiente del mes y resalta los días con cobros. Tocar un día filtra el detalle y repetir el toque recupera el mes. Las posibles suscripciones del historial se consultan por separado y quedan fuera del total confirmado.

En Plata, la cabecera parte del saldo neto. La barra reparte solo los saldos positivos de bolsillos activos. Tocar o recorrer un segmento muestra su nombre, saldo y porcentaje, y centra la tarjeta correspondiente cuando hay espacio. Desplazar el carrusel actualiza la selección y tocar una tarjeta abre su detalle. Tocar de nuevo el segmento o la cabecera seleccionada recupera el total. Transferir toma como origen el bolsillo seleccionado. Cada bolsillo conserva su color entre la barra, el carrusel y el formulario.

Transferir muestra «Desde» y «Hacia» en dos tarjetas seleccionables de igual ancho. Con un monto válido, cada tarjeta destaca el saldo proyectado y conserva el saldo actual bajo «Antes». Sin monto o con un importe inválido muestra «Saldo actual». Las tarjetas y la barra comparten el mismo cálculo. El botón circular de intercambio se superpone a los bordes interiores y conserva la etiqueta accesible «Invertir origen y destino». Si falta el destino, se muestra la indicación para crear otro bolsillo y se oculta el intercambio.

Debajo de las tarjetas, `TransferPreview` muestra el reparto y luego el campo de monto. La franja bajo el origen identifica los fondos reservados y señala en rojo cuánto se usaría. El aviso aparece encima de las tarjetas. Arrastrar la división hacia la izquierda aumenta el monto. Cada toque sobre origen o destino suma o resta un 10 % del saldo inicial del origen, limitado a los pesos disponibles. Tocar la marca fija o «Reparto inicial» vuelve a cero. La franja y el divisor sobreviven a un monto mayor que el saldo: la barra se congela en el último reparto válido y el campo explica el faltante. Recorrer un bolsillo en cero no despacha el total: se conserva el último bolsillo positivo del gesto.

Si el origen representa menos del 15 % del total, un deslizador adicional da recorrido para ajustar el monto sin distorsionar la proporción real. Con destino negativo se conservan las cifras y un deslizador simple, sin dibujar proporciones. Solo confirmar mueve dinero.

Plan destaca el saldo estimado con fecha y periodo, y ofrece «Simular un cambio» junto a la proyección en ambas experiencias. Los dos próximos movimientos omiten rendimientos diarios, vencidos, pagos hechos y omitidos. Deudas y metas conservan su acceso inicial. Colchón, Mi moto y Prestaciones salen de «Más herramientas» al configurarse; el control cerrado anticipa hasta tres nombres disponibles. Si solo queda una herramienta u opción pendiente, se muestra directamente sin botón «Más herramientas».

La línea de Plan comparte la cabecera del saldo. Un círculo identifica el mínimo y la parte de la línea por debajo del colchón se dibuja en rojo. Tocar la fila del mínimo o un punto de la línea fija el día. Arrastrar permite consultar fechas y saldos temporalmente. Al soltar o cancelar se recupera el día fijado o el cierre del periodo. Bajo el eje, la misma fila muestra el cambio neto diario con flechas para recorrer días contiguos. Tocar el centro de la fila o la cifra de la cabecera devuelve el cierre del periodo.

Plata muestra los pendientes y los accesos a límites de gasto y suscripciones antes de la lista de ingresos y gastos. Sin pendientes, agrupa la captura al final. Los filtros requieren ambos tipos de movimiento. Los límites del mes muestran el gasto y priorizan cualquier categoría excedida. Sin límites, queda una entrada para crearlos.

En Límites de gasto, cada categoría combina el monto editable y una sola barra. El color intenso representa el gasto real, el círculo ajusta el límite y la marca vertical indica la parte proporcional del límite hasta hoy. El tramo claro llega hasta el límite y el gris deja espacio para aumentarlo. La escala se mantiene al arrastrar. Sin límite definido, el gasto real se dibuja en el neutro de gasto (`onSurfaceVariant`) sobre la pista y no hay marca de ritmo. El ámbar indica un ritmo adelantado o un límite alcanzado y el rojo señala un exceso. El texto distingue cada estado y el disponible diario incluye hoy. Solo «Guardar límites» aplica los cambios.

## 9. Calendario y pickers de movimiento

> `src/screens/movements/MovementPickers.tsx` exporta `MovementDateField`, `BackToMovement`, `MovementContextRow`, `MovementContextCard`, `FrequencyPicker`, `TemplatePicker` y `MovementCalendar`. Las fechas especiales se calculan en `src/domain/calendarEvents.ts` y el rail las combina con los días 1/15 en `src/screens/movements/calendarSuggestions.ts`.

### Anatomía

| Pieza | Forma verificada |
|---|---|
| `MovementDateField` | Espejo del `TextField` (03 §formularios): label `labelMd`, caja `minHeight: 48` `surfaceContainerLow` `radii.md` hairline (`error` si hay error, si no `outlineVariant`), valor `bodyMd` con fecha en español a minúsculas, `QuickActionTrigger` inline para acciones rápidas y estado `dimmed` al 55 % de opacidad. La zona de texto abre el calendario (target ≥44) |
| `MovementContextCard` | Variante en columna de `MovementContextRow`: `Card` `low` pulsable con `flex: 1` y `gap: spacing.xxs` entre filas — fila superior icono (18, `onSurfaceVariant`) + label `labelMd` semibold, fila inferior valor `labelMd` `onSurfaceVariant` (1 línea, `flexShrink`) + chevron `arrow` 14. Accesibilidad: `${label}, ${value}. Abrir opciones` (rol botón vía `Card`). Se usa en pareja lado a lado (fila `gap: spacing.sm`, cada card `flex: 1`) para «Medio de pago» y «Repetición» en `MovimientoFormSheet`; si solo aparece una, ocupa todo el ancho |
| `MovementCalendar` | Banner de fecha seleccionada `primaryContainer` `radii.md` padding `md`: `labelSm` semibold «FECHA SELECCIONADA» (literal en mayúsculas) + `titleMd` semibold con la fecha y, si el día tiene evento, hasta dos líneas `bodySm` con los nombres; navegación de mes con botones icono (flecha 16, anterior rotada 180°) y título `titleMd` semibold; fila de días `L Ma X J V S D` en `labelSm` `onSurfaceVariant` |
| `CalendarSuggestionRail` (en el mismo archivo) | `List horizontal` de chips `Button size="sm"`: primero «Día 1» y «Día 15» (siempre visibles), luego los eventos del mes («7 · Día de las Velitas») en orden cronológico; si un evento cae el 1 o el 15 la etiqueta se fusiona («Día 1 · Año Nuevo») y si dos eventos comparten día se unen con «y» («30 · Sagrado Corazón y San Pedro y San Pablo»); los chips de pago resumen el primero con «(+N)» para no empujar el Día 15 y dejan todos los nombres en accesibilidad. Chip seleccionado `tonal`, resto `secondary`; alto fijo 44 (no escala, para no empujar el sheet), sin indicador y con `estimatedItemSize` 140. Rail, puntos y nombre(es) del evento en el banner quedan gateados por `showQuickDays` |
| Día con evento (en `CalendarDay`) | Punto de 5 dp absoluto al pie del círculo de 38: `primary` en el mes visible, `onPrimary` si está seleccionado y `outline` en días vecinos. Los nombres de los eventos viajan en la etiqueta de accesibilidad; el punto es decorativo |
| `TemplatePicker` (en el mismo archivo) | Grupos con título `labelSm` semibold `onSurfaceVariant` en `group.label.toUpperCase()` |

### Uso verificado

`MovementCalendar`/`MovementDateField` aparecen en **13 archivos** (incluido el propio `MovementPickers.tsx`): `PorCobrarFormSheet`, `MetaFormSheet`, `MovimientoFormSheet`, `HistorialSalarialSheet`, `LiquidacionSheet`, `PayrollConfigSheet`, `ComprobanteReviewScreen`, `WhatIfSheet`, `ExcepcionPuntualSheet`, `PagoParcialSheet`, `MotoFormSheet`, `MotoGastoSheet` + el definidor. Es decir, 12 consumidores.

### Excepciones y deuda

- **DEUDA registrada (no norma):** las mayúsculas sostenidas del calendario — «FECHA SELECCIONADA» literal y `group.label.toUpperCase()` en plantillas — son un dialecto local de este archivo. La norma del sistema escribe etiquetas en sentence case; no extender el recurso a otros pickers.
- El estado seleccionado del calendario es estado local sincronizado desde el valor inicial; cambiar de mes no confirma nada (confirma `onSelect`).
- Los eventos son un catálogo determinista (fijos + Ley Emiliani + Pascua + celebraciones móviles), no datos del usuario: no hay store ni persistencia. Un evento propio (cumpleaños) sería otra feature.
- Dos festivos pueden compartir día (p. ej. 30 jun 2025, Sagrado Corazón y San Pedro); el catálogo los devuelve ambos y la UI los une con «y» en chip, banner y accesibilidad.
- Al cambiar de mes, el `key={month}` del rail reinicia su scroll; el grid sigue en 6 semanas para que el alto del sheet no salte.

## 10. Gráficos / data-viz

En Metas, las flechas cambian la meta sin perder el aporte simulado durante la consulta. El saldo y el porcentaje ahorrado permanecen fijos. El slider ajusta la proyección sobre un eje estable. La barra intensa señala la llegada dentro del periodo visible y la línea discontinua marca el límite tras el último cobro disponible hasta la fecha objetivo. Los plazos largos se resumen en hasta 24 columnas futuras. Tocar o arrastrar muestra el acumulado en cada columna. Volver a tocar la seleccionada recupera la fecha de llegada. La barra «Hoy» y la discontinua de fecha objetivo usan color de dato (`primary`) y marcador neutro (`outline`), no tokens de texto.

La marca opcional de `AmountSlider` permite volver al aporte de referencia con un toque. El slider da respuesta háptica al alcanzar o cruzar la marca. Sin fecha objetivo, la referencia es de seis aportes. Si el calendario no alcanza, se muestra el número de aportes sin inventar una fecha.

«Restablecer» recupera la simulación inicial. «Apartar dinero» abre `MetaFormSheet` con el aporte editable. Solo «Confirmar aporte» mueve dinero y lo hace una vez. «Ver detalle» conserva la edición completa.

En el detalle de Deudas, el saldo actual permanece fijo sobre las cuotas de `generateDebtSchedule`. Cada barra apila capital e intereses cubiertos. La altura compara el pago con el mayor del tramo visible de hasta 24 cuotas. Una cuota única usa la barra horizontal. Al explorar cambian fecha, importe, reparto y saldo restante. Registrar pago siempre vuelve al próximo vencimiento.

Hoy, Deudas y Metas usan `ChartColumns` y `ChartColumn` para compartir el arrastre horizontal, la exclusión del menú lateral y el toque accesible en toda la columna.

En Hoy, «Próximos pagos» muestra el total de salidas pendientes desde hoy hasta el día de pago inclusive, con un máximo de 35 días. Sin fecha confirmada usa siete días y omite la marca de pago. Si no hay salidas o el periodo es de un solo día, se conserva la agenda sin gráfico. Los vencidos siguen en la alerta. Con histograma, el título de la agenda muestra el conteo («N pagos pendientes») y deja el rango y el total al pie del gráfico; sin gráfico conserva «Próximos movimientos», «Pendiente hoy» o «Hasta el …».

Las barras comparten el fondo de la cabecera del disponible. La fecha de pago editable cierra el eje cuando coincide con el último día visible. Los días sin pagos son marcas bajas. Un punto rojo indica riesgo de quedar por debajo del saldo mínimo o el primer pago sin cobertura en un bolsillo.

Arrastrar sobre las columnas de Hoy previsualiza la fecha y los pagos sin alterar el disponible ni filtrar la agenda. Al soltar se recupera el estado anterior. Tocar una columna fija la fecha y filtra la agenda. Las flechas permiten avanzar un día a la vez y «Ver todos» o tocar de nuevo la fecha restaura el resumen. La actividad registrada queda aparte. Los días pendientes usan el neutro de gastos y `error` queda para los días con saldo insuficiente. El marcador del día elegido usa `onSurface`.

En Plan, «Con gastos habituales» abre el cálculo por categoría y permite comparar con «Solo movimientos registrados». El monto, el gráfico, la lectura al tocar y el mínimo usan la misma serie. Sin historial suficiente o con una simulación activa se conserva la proyección registrada. La estimación no crea movimientos en la línea temporal ni cambia el disponible de Hoy. Con el forecast activo, el hint de scrub se muestra bajo el chevron mientras no haya día seleccionado.

### Simulaciones de Plan

#### Referencia para diseñar un sheet interactivo

En el selector, cada opción se reconoce por su icono y título. En el editor, el resultado ocupa el primer nivel. La persona puede ajustar el importe, comprobar el efecto y consultar la comparación sin perder la relación entre el dato y su resultado.

```text
  Resultado de la simulación          Comparar
  $1.250.000
  Saldo previsto después de la compra

  Monto de la compra          $300.000   Editar
  ━━━━━━━━━━━━━●───────────────────────────────
  Fecha de compra                      15 dic ›
  Bolsillo                   Cuenta operativa ›

            [ Ver en mi proyección ]
```

Los esquemas ilustran jerarquía y alineación. Al adaptar este patrón, reserva el panel tonal para el importe y su deslizador. Las filas de fecha y bolsillo se leen sobre el fondo del sheet. Si el resultado depende de una fecha explorada en la gráfica, actualiza el encabezado en el mismo lugar. Un bloque independiente por cada control separaría visualmente la causa de su efecto.

En `WhatIfSheet`, `ScenarioResult` muestra primero una cifra que responde a la decisión. El icono de barras junto al resultado abre la comparación y la conversión a plan cuando corresponde. El marcador abre los guardados desde el selector y permite guardar desde el editor. «Ver en mi proyección» activa el escenario temporal.

`ScenarioRow` usa filas planas con icono tonal de 38 en el selector y valores alineados al final en el editor. `ScenarioSelect` abre las opciones con `QuickActionMenu`. Cada opción aporta una identidad estable para distinguir fechas con el mismo título. Los segmentos usan `variant="inset"`. `ScenarioAmount` combina un deslizador horizontal y un `MoneyInput` en línea al pulsar el monto o el lápiz. `ScenarioFootnote` permite explorar pagos o saldo bajo los controles de retraso y financiación.

Con `scenarioOverlay`, `ProjectionChart` destaca la simulación con trazo continuo y deja la base discontinua. `chartAnnotations` ubica hasta tres etiquetas, prioriza el riesgo y reserva espacio para el piso y el cero. Tocar o arrastrar muestra la fecha y la diferencia en el encabezado. Al soltar el arrastre vuelve el resultado. Los retrasos resaltan el intervalo sin ingreso. Para deudas las curvas representan capital pendiente hasta 36 meses y la alerta de liquidez sigue usando el horizonte de Plan. Gasto mensual y financiación incorporan barras de distribución.

> **Hueco histórico del DS:** no existe guía de ejes, leyenda ni scrub. Este inventario dice qué existe hoy, pieza a pieza, sin inventar la guía.

### Inventario real

En `ProjectionChart`, cada día se anuncia una sola vez aunque varias zonas táctiles lo seleccionen. Si una zona tiene anotación, conserva su descripción. Plan calcula la próxima cuota de cada deuda activa con el calendario del detalle y muestra la suma en pesos. En el desglose de Hoy, «Reservado para tu colchón» se resta del disponible.

| Viz | Dónde | Técnica | Qué hay / qué falta |
|---|---|---|---|
| `ProjectionChart` | Plan, Resumen, WhatIf | `Canvas` (TGFX): línea real `primary` 2.5 round, línea simulada `outline` punteada [5,4], área con **`LinearGradient` vertical** `primary29 → primary00`, grid 25/50/75 % `outlineVariant` 0.7, línea cero `error` punteada [2,4] rotulada «$0» (10 px), línea de piso `warning` 1.5 punteada [4,4] rotulada «Colchón $X» compacto. Altura default 196 | **Ejes:** etiquetas X de fechas (4 si la ventana <180 días, 5 si no) y anotaciones $0/Colchón; **sin etiquetas Y numéricas**. **Leyenda:** ninguna formal (real vs simulada se distingue por trazo discontinuo y color). **Scrub:** sí existe y es completo — pan para arrastrar + 16 tiras táctiles, guía vertical y puntos (vistas overlay, no Canvas), readout por callback `onScrubChange` que pinta el caller (fecha/total/simulated). **Zoom de horizonte:** interpola ventana de días y rango Y con rAF (duración `motion.surfaceEnter`, frame 0 aplicado en layout antes del paint, etiquetas X en bloques de 10 días durante el zoom) |
| Saldo proyectado | Plan | La curva representa cierres previstos. El monto diario de Hoy se presenta sin una curva de saldo futuro. |
| Calendario de Mi moto | §4 | Doce meses, altura proporcional hasta 128 | Selección por barra o por campo de mes y resumen en texto |
| Gastos de Mi moto | §4 | `ShareBar` reparte los importes netos positivos. Cada icono comparte color con su segmento. | Arrastrar cambia el monto y resalta la fila sin abrirla. Tocar una fila o un segmento sin seleccionar despliega los pagos. La etiqueta con la cruz devuelve el total. Los saldos a favor se muestran aparte. |
| Split bar de deuda | Detalle/lista de deudas (`RepaymentSplitBar.tsx`) | Fila `View` h6 full: capital `primary`, interés `tertiary` (`error` si la cuota no cubre interés), track `surfaceContainerHigh` `radii.full` | **Estática a propósito**: el comentario registra que antes cada barra corría su propio bucle rAF+setState y se quitó. Precedente anti-rAF a seguir |
| `ChatBarChart` (asistente) | Tendencia en chat | Barras `View` (sin Canvas dentro del `List`, §1), alto default 132, mín 3 / cero 2, gap 2, `radii.sm`, etiqueta de mes abajo y label accesible por mes | Sin ejes |
| `ProjectionSparkline` (asistente) | Proyección en chat | Barras `View` nativas sin gestos ni Canvas, alto ≥48 | Resumen accesible en texto (primero/último/mínimo con montos y fechas) |
| `ProgressBar` | Metas, presupuestos, Hoy, Plan, detalle de deuda, onboarding | Primitiva fina en 02 (default alto 6, tonos primary/warning/error, track `outlineVariant`) | El inicio guiado usa el alto predeterminado (§12). |

### Excepciones y deuda

- **Hueco explícito:** no hay norma de ejes (cuándo etiquetar Y, formato), leyenda (real vs simulado vs piso) ni contrato de scrub (el readout lo formatea cada caller). Lo que hay son decisiones de implementación en `ProjectionChart.tsx` + `chartGeometry.ts` + `chartScrub.ts`.
- **DEUDA vs §6.2 (HEAD):** el zoom de horizonte de `ProjectionChart` anima con rAF + `setState` por frame. Es una excepción de animación por rAF (inventario: este zoom, la rotación del sparkle busy en `ChatComposer.tsx:219-228` y `AnimatedHeight` —sancionada en motion.md—; en pantalla muerta, el tween de `ResumenScreen`). Los reintentos rAF de medición (Hero, Batch, Receipt) **no** cuentan como animación.
- **Degradado de área:** el único `LinearGradient` de datos del sistema es el relleno bajo la línea de `ProjectionChart` (`primary29→00`). No es fondo decorativo reutilizable.

## 11. Perfil con pestañas + sidebar glass

### Perfil con pestañas (`src/screens/profile/PerfilConfigScreen.tsx`)

| Pieza | Forma verificada |
|---|---|
| Tabs | General, Captura y Datos. `SegmentedControl` y la pestaña activa viven dentro del mismo `ScrollView` que la cabecera de perfil (scroll completo, como el resto de pantallas); sin pager ni swipe horizontal. En split adaptativo el menú de tabs queda a la izquierda y el panel derecho scrollea. |
| Asistente local | En Captura, después de las opciones de OCR. Eliminar el modelo o limpiar los casos de revisión requiere confirmación en la tarjeta. |

### SettingsRow y sidebar

- `SettingsRow` es la fila de ajustes de Perfil: 15 JSX `<SettingsRow` en 5 archivos (20 líneas contando los imports) (`PerfilTab`, `PreferenciasTab`, `CapturaTab`, `BancosSheet`, `MensajesSheet`). Es la primitiva de facto de las listas de configuración; los sheets con filas locales de payroll (§7) son la excepción.
- `AppSidebar` (corrección al DS anterior, que solo decía «translúcido»): el fondo difuminado es un **backdrop a pantalla completa** tras el contenido y el panel, con dos caminos — (a) si `isLiquidGlassSupported`, un `LiquidGlassView` a pantalla completa tintado `surface99`, sobredimensionado 24 dp por lado para cubrir el zoom 0.96 del contenido al abrir; (b) **en Android, un snapshot difuminado de la pantalla actual**: `captureBlurredBackdrop(22)` (módulo nativo `app-backdropblur`, devuelve JPEG con boost de saturación/brillo) capturado **antes** de mostrar el panel (para que el panel no salga en su propia foto), montado como `Image cover` sobre fondo `backgroundF2` como fallback si la captura falla. Panel y backdrop abren con el mismo spring (`surfaceEnter`, damping 0.82 literal en ambos + host). El panel es un `ScrollView` sin fondo propio: se lee el blur a través de él.

### Excepciones y deuda

- **DEUDA menor:** dampings de spring dispersos (0.82/0.85/0.9) sin token. Documentados en motion.md; unificarlos es trabajo de motion, no de esta feature.

## 12. Inicio guiado y llegada a Hoy

`src/screens/onboarding/OnboardingScreen.tsx` conserva el borrador durante los dos pasos. El editor mensual es una subvista del segundo paso.

| Pieza | Comportamiento |
|---|---|
| Cabecera | Progreso, paso y pregunta principal. «Saltar por ahora» en el primer paso respeta la confirmación de descarte. |
| Paso 1 · Saldo e ingresos | El saldo admite cero explícito. Frecuencia quincenal o mensual con días editables y salario opcional. Variable omite salario y calendario. |
| Paso 2 · Pagos mensuales | Lista editable con importe y día. Las sugerencias solo aparecen al principio. El editor permite elegir nombre, monto y día, modificar o quitar el pago. |
| Cierre | «Ver Hoy» llama a `completeOnboarding`. Se puede terminar sin pagos. Deudas y metas se configuran desde Plan. |

Una `StepPage` por vista. La pantalla conserva los campos al volver, reinicia el desplazamiento al cambiar de paso y coloca el pie dentro del scroll en pantallas bajas.

En Hoy, `SpendingHero` presenta saldo si falta la fecha, disponible si el ciclo es conocido o faltante si hay déficit. Solo las deducciones con importe se muestran en el desglose. El saldo y la fecha llevan a sus editores.

El desglose acompaña sus filas con una barra de reparto del saldo (`colchonDisponibleSegments`): un segmento por cada deducción listada —metas, reserva del colchón y pagos pendientes— más el disponible libre, con color por concepto: el colchón en `warning` como la línea de Plan, el libre en `primary`, los pagos en el neutro de gastos y las metas en `tertiary`. Cada fila lleva el punto de su color y tocar o arrastrar sobre un segmento resalta su fila con `hapticSelection` mientras el resto se atenúa; tocar de nuevo, o cerrar y reabrir el desglose, recupera el total. Con faltante o sin deducciones no hay barra: solo se reparte un saldo que cubre.

El ingreso previsto hoy se confirma desde la agenda. La actividad sigue la fecha efectiva y la agenda la fecha prevista. Las metas aparecen cuando están activas. Si hay mensajes bancarios o comprobantes pendientes, Hoy muestra sus contadores y abre cada colección desde su propia fila.

El cierre de quincena resume el ciclo que terminó. «Cómo te fue» acompaña los importes con un `ShareBar` del ingreso repartido entre gastos y diferencia (`closingIncomeSplit`); si el gasto superó el ingreso, la barra invierte el reparto en ingresos y déficit (`error`). «En qué se fue» reparte el gasto en un `ShareBar` por categoría con los mismos colores estables de Historial (`historyCategoryColor`) más «Resto de categorías» cuando el top 3 no cubre el total; cada fila lleva el punto de su color y, salvo el resto, abre el Historial filtrado por esa categoría en la quincena anterior.

Historial se abre desde Hoy en el último mes con movimientos. El período y la búsqueda filtran filas y totales juntos. En la cabecera, `HistoryChart` reparte cada día del período en una columna apilada (ingresos en `primary` abajo, gastos neutros arriba, días sin movimientos atenuados) sobre los mismos totales que la lista; arrastrar recorre los días con `hapticSelection` y el día elegido filtra las filas, muestra su reparto en el monto principal y se suelta con «Ver todo el período». En «Categorías», el mismo héroe se convierte en un `ShareBar` del gasto por categoría con color estable por nombre (`historyCategoryColor`) sincronizado con la lista; los reembolsos no cuentan en la gráfica y la comparación «Gastos ±N % vs anterior» solo aparece cuando el período y su anterior tienen gastos. La búsqueda vive en una lupa del `FloatingHeader` (`search`) con superficie de cristal/blur: aparece si hay historial y, al abrir, superpone sobre la fila del header un `MenuSurface` con flecha para cerrar, `TextField` y `×` solo si hay texto (sin espacio reservado vacío). Enfoca al abrir, cierra con la flecha, el velo, el gesto de volver o al perder foco la pantalla y conserva el filtro (lupa en `primary`) al cerrarse. En pagos únicos, Editar conserva la fecha y Repetir abre un borrador de hoy. La barra ofrece Deshacer por ocho segundos tras el alta o la corrección, mientras el estado financiero siga intacto.

«Saldo actual» suma los bolsillos activos. El disponible descuenta metas, reserva y pagos pendientes del ciclo. El importe por día se redondea hacia abajo. En la línea temporal y el detalle, los pagos registrados muestran el saldo al registrarlos solo cuando existe un asiento fiable. Los pendientes muestran la proyección.
