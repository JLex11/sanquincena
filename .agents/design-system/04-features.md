# DS · 04 Patrones por feature
> Alcance: anatomía y excepciones de cada feature; lo genérico vive en 02/03.
> Fuentes: `.agents/design-system.md` en HEAD (§4 DebtCard, §5.10 burbuja, §5.11 asistente) verificado contra código: `src/screens/assistant/**`, `src/quickadd/QuickAddOverlayApp.tsx`, `src/components/ui/QuickAddFab.tsx`, `src/screens/debts/DebtCard.tsx`, `src/domain/debtCardPresets.ts`, `scripts/generate-debt-card-assets.ts`, `src/screens/vehicle/MiMotoScreen.tsx`, `src/screens/receipts/{ComprobantesScreen,EscanearComprobanteScreen,ComprobanteReviewScreen}.tsx`, `src/navigation/RootNavigator.tsx`, `src/screens/inbox/BandejaItemCard.tsx`, `src/screens/hoy/HoyScreen.tsx`, `src/screens/payroll/*.tsx`, `src/screens/movements/{PocketCarousel,PocketQrSection,MovementPickers}.tsx`, `src/components/{ProjectionChart,HeroChartBackground}.tsx`, `src/screens/profile/PerfilPager.tsx`, `src/components/ui/AppSidebar.tsx`, `src/screens/onboarding/OnboardingScreen.tsx`.
> Relacionados: [índice](../design-system.md) · [02 Primitivas](02-primitives.md) · [03 Patrones](03-patterns.md) · [motion](../motion.md)

Cómo leer: **DEUDA** = la feature diverge del sistema y queda registrada tal cual (no es norma); **EXCEPCIÓN** = único caso declarado y cerrado. Si este documento y el código discrepan, manda el código y se corrige aquí.

## 1. Asistente conversacional

> Migración íntegra y verificada de §5.11 (HEAD). Lo marcado «real» va más allá de lo que §5.11 decía.

### Anatomía

| Pieza | Forma verificada |
|---|---|
| Respuesta | Tarjeta `surface`: overline + badge de alcance (`Pagado`/`Registrado`) + cifra héroe tabular. Etiqueta de contexto sobre la tarjeta cuando aplica: `Consulta anterior` / `Detalle de la consulta` / `Comparación con la anterior` (`AssistantScreen.tsx`) |
| Preview en vivo | Tarjeta compacta `low` con cifra y contexto. Comparaciones y tendencias incluyen «Responder». Las aclaraciones muestran el primer dato pendiente y conservan los valores ya entendidos. |
| Recibo | Tipo de operación, cifra tabular y acciones. Conserva la procedencia de los datos al confirmar. Los recibos antiguos sin detalles mantienen su descripción. |
| Handoffs (deuda, cobro, transferencia) | Tarjeta `low` con monto, contraparte o bolsillos y «Abrir formulario». Las transferencias permiten elegir destino y confirmar desde el asistente. |
| Historial | Turnos normales separados por `ChatHistoryDivider` (hairlines + icono temático); sin card ni header de historial. El intro del chat vacío sigue siendo una fila del `List` para que el gesto funcione sin mensajes |
| Composer | Pegado al borde superior del teclado; padding inferior con el inset local de la pantalla (`bottomPadding` en `AssistantScreen.tsx`), nunca el inset global de la app (en Android se duplicaría) y al menos la última fila de la conversación queda visible sobre él |

### Reglas migradas de §5.11 (verificadas en código)

| Regla §5.11 | Estado |
|---|---|
| Una tarjeta `surface` por respuesta, overline + badge `Pagado`/`Registrado` + cifra tabular | Vigente |
| **Pagado y registrado nunca se suman en la misma cifra**: si conviven, bloques o pestañas separadas | Vigente — invariante semántica del chat |
| Fecha efectiva = principal; si la programada difiere, línea secundaria `Programado …` en `labelSm`; estimadas conservan `est.` | Vigente |
| «Marcar pagado» solo en eventos pendientes de una regla: mueve caja al instante, actualiza la respuesta congelada y deja recibo con `Deshacer` | Vigente |
| Pendiente vencido → badge `Atrasado` en tono error; `Pendiente` se reserva para lo que aún no vence | Vigente |
| Cobrar / pagar cuota: botones compactos dentro de su tarjeta; tras la acción la respuesta se refresca y aparece recibo con `Deshacer`; «Editar» en un recibo abre el formulario del movimiento | Vigente |
| Si cambió el estado, la respuesta atenuada muestra «Desactualizada» y «Actualizar» en la tarjeta. Actualizar repite la consulta original. | Vigente (`AssistantScreen.tsx`) |
| Línea temporal incluye el chip `Rendimientos`; el deep link de su tarjeta abre ese filtro con su período | Vigente (`LineaTemporalScreen.tsx`) |
| Tipografía escala con el ajuste del sistema (1–1.3); espaciado y radios no cambian; botones/tarjetas toleran el crecimiento sin recortar | Vigente (la escala se aplica solo a la tipografía en `tokens.ts`) |
| Handoff de transferencia: «Transferir ahora» o abrir el formulario; la confirmación directa deja recibo con `Deshacer` (transferencia inversa) | Vigente |
| La vista previa y el compositor ocupan su altura natural en el flujo mientras haya una tarjeta activa. El compositor en reposo flota sobre el historial. | Vigente (`AssistantScreen.tsx`) |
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
| Bloom `AssistantGlow` | Estado vacío, detrás del contenido | Dos gradientes lineales estáticos derivados de `primary` (62 % + 24 % inferior, sin blur ni bitmaps) — **EXCEPCIÓN declarada** (fondo decorativo del vacío del asistente; no es el único degradado del sistema —inventario exhaustivo en 03 §13.3—): desaparece en cuanto existe un turno (`glowVisible` en `AssistantScreen.tsx`). Precisión: el contenedor sí entra con fade (`animate(motion.surfaceEnter)` en `AssistantGlow.tsx`); lo estático son los gradientes |
| Velo inferior sobre el composer | Sobre la lista, bajo el composer, solo cuando hay conversación (`!glowVisible`) | Gradiente vertical `background 00 → CC → FA` en `AssistantScreen.tsx`, altura `bottomPadding + 96 + chips×48`, `isUserInteractionEnabled={false}`. No estaba en §5.11: es real y queda registrado aquí como degradado propio de la feature |
| Fundidos de borde `BatchSuggestionCard` | Bordes del carrusel horizontal de sugerencias | Gradientes `background E6 → 00` laterales que aparecen solo si queda scroll en ese lado; NitroUI `List` no expone evento de scroll, así que los bordes se miden por frames (`getFrameInWindow` + reintentos rAF de medición). Degradado funcional de scroll, no decorativo de fondo |

### Historial: pull y solo lectura

- El pull superior carga los mensajes anteriores como turnos normales. El **spinner nativo es el único del sistema y va oculto**: `tintColor: colors.background` y en Android además `progressViewOffset: -80` (fuera de pantalla, porque el círculo blanco de `SwipeRefreshLayout` no se recolorea desde JS) — `refreshControl` en `AssistantScreen.tsx`. El indicador visible real es el icono temático del `ChatHistoryDivider`.
- Turnos de historial **de solo lectura**: `TurnRow` recibe `readOnly`, deshabilita las acciones de respuestas y oculta las de recibos; los recibos muestran «Historial» (`ReceiptCard.tsx`). El aviso «No hay mensajes anteriores» también usa el divisor.

### Excepciones y deuda

- **EXCEPCIÓN (cerrada):** `AssistantGlow` es el fondo decorativo con degradado del vacío del asistente. No se replica en otras pantallas; el resto de degradados del sistema están inventariados en 03 §13.3.
- **DEUDA de alcance:** velo inferior y fundidos de `BatchSuggestionCard` son degradados adicionales a los tres que reconocía el DS anterior (FloatingHeader, AssistantGlow, menús de campo). Quedan como propios del chat; no autorizan degradados en tarjetas, botones ni fondos de otras features.
- **Precisión rAF:** `ReceiptCard` y `BatchSuggestionCard` usan `requestAnimationFrame` solo para **medir** frames/reintentos antes de animar con métodos imperativos del `View` (el vuelo usa `motion.sharedElement`). No es el patrón de animación por rAF de §4/§10.

## 2. Alta rápida (FAB en raíz + burbuja Android)

> La primitiva FAB vive en 02; aquí solo su anatomía por feature y la burbuja §5.10 migrada. El proceso nativo (actividad/proceso dedicados, MMKV multiproceso, parches) **no se duplica: ver `AGENTS.md` §«Quick-add overlay (Android)»**.

### Anatomía

| Superficie | Forma verificada |
|---|---|
| FAB en raíz (dentro de la app) | 56 dp (`QUICK_ADD_FAB_SIZE` en `QuickAddFab.tsx`), `primary`/`onPrimary` cerrado; abierto pasa a `surfaceContainer` con icono `onSurface`. Menú con las acciones in-app (3: movimiento, comprobante, asistente) en tarjeta `surface` `radii['2xl']` con hairline `outlineVariant`, **sin sombra**; el FAB ocupa su esquina y un spacer de 56 dp mantiene las filas libres |
| Burbuja (fuera de la app) | Lado nativo en `Modules/QuickAddOverlay/` (56 dp, `primary`/`onPrimary`). En JS (`QuickAddOverlayApp.tsx`): al abrir, la burbuja se oculta y el botón de cierre ocupa su lugar exacto — círculo `surfaceContainer` con `onSurface` en la esquina anclada (`CORNER_SIZE = 56`, spacer reservado en el menú) |
| Menú de la burbuja | Anclado a la burbuja (arriba/abajo según el 45 % de pantalla, izquierda/derecha según borde), `radii['2xl']` (24), fondo `surface`, hairline `outlineVariant`, **sin sombra**; filas `QUICK_ADD_ACTIONS` reusadas vía `QuickAddRow` (4 flujos de captura: movimiento, deuda, cuenta por cobrar, transferencia) |
| Scrim | **Literal y distinto por tema**: claro `#00000018`, oscuro `#00000040` — en el menú y también tras el sheet de formulario (`hidden` en `QuickAddOverlayApp.tsx`; el mismo literal en `QuickAddFab.tsx`). Es hex hardcodeado a propósito en esta feature |
| Formularios desde la burbuja | Sheets nativos con `sheetCornerRadius: radii['2xl']` y grabber visible (mismos `sheetOptions` locales del overlay) |
| Permiso | En Perfil, no en el overlay: `PreferenciasTab.tsx` («Botón flotante» con switch + botón «Dar permiso» si falta el permiso de mostrar sobre otras apps + nota de la notificación permanente), cableado en `PerfilConfigScreen.tsx`. Android-only (`showOverlay`), por defecto desactivado |

### Excepciones y deuda

- **EXCEPCIÓN:** el scrim es hex literal por tema, no token. Es el fondo que separa la burbuja de apps ajenas; no usar ese literal en scrims in-app.
- **Corrección de alcance §5.10:** «burbuja 56 dp `primary`» es el lado nativo; lo verificable en JS es la esquina de cierre de 56 dp y el spacer que reserva su hueco en el menú. Las acciones de la burbuja (4) y las del FAB in-app (3) son **conjuntos distintos** a propósito (captura vs decisión): no unificarlos por simetría.

## 3. Deudas / DebtCard wallet

> Migración verificada de §4 (HEAD) + `DebtCard.tsx`/`DebtCardPager.tsx` actuales.

### Anatomía

| Pieza | Forma |
|---|---|
| Frontal | Wallet de altura fija **204** (`DEBT_CARD_HEIGHT`), sin sombra, sobre fondo raster WebP por preset recortado al radio. Escala durante el swipe (ver motion.md) |
| Fondo | WebP horneado por preset: degradado diagonal + contornos topográficos, 1440×816 (4× sobre 360×204), calidad 88 con ruido gaussiano anti-banding, generado por `scripts/generate-debt-card-assets.ts` (fuente: `debtCardContourLines` + `DEBT_CARD_PRESETS`). Tamaños actuales medidos en `src/assets/debt-cards/`: **33–35 KiB por preset** (6 presets) |
| Texto | Todo en el `onColor` del preset (blanco en los 6), con alfa derivado: icono/título plenos, secundarios al 70 % (`B3`), hairlines al 35 %/25 % |
| Contenido mínimo | Estado (icono/tipo + píldora `Activa`/`Saldada`/`No amortiza`), «Saldo actual» (en `displayLgMobile` tabular) y un dato de fecha (corte o pago). Cuota, split capital/interés y simulador viven en el detalle |
| Vecinas | Variante compacta `neighbor` (altura 176): saldo + chevron direccional en la fila superior, sin bloque central; la pila va anclada arriba (frontal a ras del contenedor, sin espacio superior reservado) |
| Pila | Al cambiar de tarjeta, la frontal baja al fondo y la entrante cruza por encima a su slot, con flip de z-order al cruzar el punto medio del arrastre (motion.md). El bitmap cacheado sobrevive al reordenamiento sin parpadeos en gama baja |

### Detalle y shared element

- En `DeudaDetalleScreen.tsx` la **misma card se muestra contenida** bajo el header nativo, con back estándar y `SharedElement id` = `debt-<id>` (mismo `sharedElementId` en `RootNavigator.tsx`). Abre el `ScrollViewContent` y se desplaza con el formulario y las cuotas. Así la pila puede buscarla al montar el detalle sin esperar a que una lista cree su primera celda. La tarjeta y la tabla usan `memo` para evitar redibujarlas al editar el pago.
- La primitiva expone además una variante `bleed` (a sangre, sin altura ni radio propios, para que el padre pinte el fondo), pero **el detalle actual no la usa**: monta la card estándar contenida.
- En Android, el vuelo del shared element se manifiesta como corte directo (igual que `event-<key>` en Línea temporal). Verificado en POCO: no es regresión del wallet.

### Excepciones y deuda

- **EXCEPCIÓN (cerrada):** `DebtCard` no usa `Card` ni sombra — es la wallet rasterizada. No copiar el patrón a otras tarjetas.
- **Sin colores libres:** los presets son siempre oscuros con texto blanco (6 en `domain/debtCardPresets.ts`: violeta, azul noche, pino, terracota, grafito, teal). El usuario solo elige preset (id persistido; si falta, rotación por índice y default violeta), nunca colores.
- **DEUDA menor:** el punto de estado `no_amortiza` pinta `#F59E0B` literal en `DebtCard.tsx` en vez de un token semántico. Queda registrado; no usar ese hex fuera de esta píldora.

### Cuentas por cobrar («Me deben»)

> Una `Card` por deudor en la lista de cuentas por cobrar: `src/screens/debts/ReceivableGroupCard.tsx`, sobre la agrupación pura `groupReceivablesByDebtor(receivables, todayISO)` de `src/domain/receivable.ts`.

| Pieza | Forma |
|---|---|
| Agrupación | `groupReceivablesByDebtor` (dominio puro). Clave normalizada con `normalizeDebtorKey`: NFC + trim + espacios colapsados + minúsculas, **sensible a acentos a propósito** («José» ≠ «Jose», para no fusionar personas distintas). Nombre visible = primera ocurrencia normalizada |
| Contenedor | Una `Card surface` por deudor con padding `md` y gaps `sm` (card compacta: ~3 visibles por pantalla), dentro de la **única sección** de la `List` de receivables (sin ítem por tarjeta → sin reciclaje; el estado expandido vive en cada card por `key` de grupo) |
| Cabecera | `AvatarBadge` 40 (iniciales, `primaryContainer` — primitiva reutilizada de `FloatingHeader`) + nombre en `titleMd` a 1 línea con el concepto como meta `bodySm` debajo (sin línea de subtítulo propia bajo el héroe) + píldora full-radius con hairline `outlineVariant` y texto `N cuenta(s)` en `labelMd` (conteo = cuentas del grupo) |
| Héroe | Una cifra por card en `headlineMd` `tabularBold` con `formatCOP(heroTotal)` — el monto protagonista de una card de lista (precedente Bandeja), no un héroe de pantalla: `displayLgMobile`/`headlineLg` quedaban grandes en lista densa. `heroTotal` = suma de pendientes; si el grupo no tiene pendientes, suma de cobradas |
| Meta de cabecera | `bodySm` bajo el nombre: título de la única cuenta si hay una sola; `Cuentas agrupadas` si hay varias con pendientes; `Cobrado` si `heroKind` es cobrado |
| Disclosure | Colapsado por defecto, patrón motion §4.2 (`useDisclosureChevron` + `EnteringView`; alto instantáneo): fila `minHeight` 36 con icono `calendar` (excepción al ≥44 registrada en 05 §calidad, como el toggle de Hoy en 32), texto `Próximo cobro · fecha` (fecha corta), `Cobro vencido · fecha` en `error` si el próximo cobro ya venció, o `Último cobro · fecha` en grupos solo-cobrados, y chevron `arrow` rotado. El alto del desglose se anima con `AnimatedHeight` (§4.7: alto determinista desde tokens —filas de una línea, divisor y gaps fijos—, `marginTop` negativo que cancela el `gap` `sm` de la card y desmontaje al asentar el cierre; patrón mounted/open como el desglose de Hoy). A11y: botón con estado expandido/contraído y resumen (deudor, monto por cobrar/cobrado, conteo, fecha) |
| Desglose | Pendientes por fecha ascendente primero, cobradas después: badge `Cobrado` `primary` y fila atenuada a 0.65 si está cobrada; badge `Vencida` en `error` + fecha en `error` si venció. Monto en `titleMd` `tabularBold` `primary` (`variant` si cobrado). Tap en una fila → `PorCobrarFormSheet` de edición (comportamiento previo conservado). Fecha de fila: recaudo estimado en pendientes, fecha de cobro registrada (`collectedAtISO`) en cobradas; montos de fila acotados a ≥0 para cuadrar con el héroe |
| Orden de tarjetas | Grupos con pendientes primero, por próximo cobro ascendente (las vencidas quedan primeras por fecha); grupos solo-cobrados al final, por cobro más reciente |

**Reglas y excepciones**

- **DEUDA menor:** la píldora outline full-radius del conteo es ad hoc y convive con `Badge` (`radii.sm`): es la única píldora outline full-radius del sistema. No usarla como píldora genérica sin revisar `Badge`.
- **Decisión (sin reciclaje):** la lista entera va en una única sección, sin ítem por tarjeta → sin reciclaje, a propósito; el estado expandido persiste por `key` de grupo en cada card.
- **Acentos sensibles a propósito:** `normalizeDebtorKey` no quita acentos («José» ≠ «Jose») para no fusionar personas distintas que solo difieren en la tilde.

## 4. Mi moto

> Feature nueva en este DS. Ruta: `PlanTab → MiMotoHome` (`RootNavigator.tsx`, `Plan.Screen name="MiMotoHome"`).

### Anatomía (de arriba abajo)

| Bloque | Forma verificada (`MiMotoScreen.tsx`) |
|---|---|
| Cabecera | `FloatingHeader` «Mi moto»; contenido con `getFloatingHeaderContentOffset(insets.top)`, `paddingHorizontal: pageMargin`, `gap: lg` |
| Héroe foto | Card `surface` `padding={0}`: foto a sangre en **168 fija** (`radii.lg` solo esquinas superiores) con placeholder de la misma altura si carga/falta, o avatar **72** circular `primaryContainer` si no hay foto. Alias en `titleLg` centrado (1 línea), **píldora de placa** `primaryContainer` full con placa en `tabularBold` + `monoMd`, meta marca/modelo/año/cc/color/km en `bodyMd` y licencia + countdown en `bodySm`, «Editar ficha» ghost abajo a la derecha |
| Vencimientos | Card `surface`: filas icono 40 en círculo `primaryContainer` + título `titleMd` + fecha/countdown `bodySm` + monto `bodyMd` tabularBold; vencido se tiñe `errorContainer` (`radii.lg`, icono sobre `surface`/`onErrorContainer`, badge `Vencido` error sm) con CTA «Marcar como pagado» `primary` sm (no vencido: «Ver detalle» `secondary`) |
| Documentos | Card `surface` tras «Vencimientos»: 4 filas fijas (`VEHICLE_DOCUMENT_KINDS`) con el mismo patrón icono 40 + título `titleMd` + meta `bodySm` (SOAT `shield`, tecno `wrench`, tarjeta de propiedad `receipt`, licencia `user`). Estado por fila: «Sin guardar» + «Agregar», «Guardado · fecha» + «Ver», o «Guardado en otro teléfono · no disponible aquí» + «Agregar de nuevo» cuando el archivo no está en este teléfono. Agregar abre `VehicleDocumentCaptureSheet` (galería/escáner/cámara); «Ver» abre `VehicleDocumentViewerSheet` (imagen completa, reemplazar/borrar en dos toques). Un solo archivo actual por tipo, en el almacén privado `PocketQr`; los bytes no viajan en el respaldo JSON |
| Provisión («Aparta al mes») | Label `labelMd`, cifra en **`headlineLg` tabularBold** con count-up (abajo), explicación `bodySm`, strip anual y CTA «Crear meta de ahorro» |
| Strip anual | 12 barras `View` bespoke dentro de la card de provisión: alto máx **44**, mín 6 (2 si el mes es 0), `primary` pleno el mes actual y al 45 % de opacidad el resto con gasto, `surfaceContainerHigh` sin gasto, `radii.sm`, etiqueta `labelSm` (semibold si es el mes actual). Resumen accesible en texto sobre el strip («Suman $X en documentos · Próximo: …») |
| Gasto en tu moto | Card `surface`: «Este mes» / «Últimos 12 meses» etiqueta–valor con monto tabularBold, y **barra por tipo de gasto** (track 96 fijo `KIND_TRACK_WIDTH`, `surfaceContainer` full, relleno `primary` proporcional, monto tabularBold a la derecha) |
| Gastos de tu moto | Lista de cards `surface` presionables (icono 40 por tipo `VEHICLE_KIND_ICONS`: SOAT/seguro `shield`, tecno/mantenimiento `wrench`, impuesto/parqueadero `receipt`, gasolina `fuel`, otro `calendar`) → `MovimientoFormSheet` |
| Cierre | Confirmación en dos toques para archivar (texto `bodySm` + `destructiveGhost` «Toca otra vez para archivar», timeout 4 s) y CTA fijada abajo «Añadir gasto de la moto» |
| Vacío | Sí usa `EmptyStateCard` («Registra tu moto», icono `moto` 24) — contraste con comprobantes (§5) |

### Primitivas y tokens

`Card`, `Button`, `Badge`, `EmptyStateCard`, `FloatingHeader`, `EnteringView`; `primaryContainer`/`onPrimaryContainer` para avatar y píldora de placa; montos siempre `tabularBold` + `formatCOP`.

### Widget de pantalla de inicio «Mi moto» (Android)

Gemelo visual del widget «Hoy»: reutiliza `sq_widget_bg`, `sq_widget_extra_bg`, los puntos de estado `sq_widget_dot_*` y los colores `sq_widget_*` día/noche. Anatomía de arriba abajo:

| Pieza | Forma verificada |
|---|---|
| Cabecera | Punto 7dp + estado 11sp bold en tono (`ok`/`tight` ≤30 días/`short` vencido) + «Actualizado hh:mm» 10sp muted a la derecha; en compacto la derecha compone «placa · vencimiento» |
| Héroe | Countdown 30sp `sans-serif-medium` (escala 24/22/18sp en angosto/compacto y ×0,72 si el texto es largo, como `perDaySize` de Hoy) sobre la onda Bitmap de los vencimientos de 12 meses (serie normalizada en JS, marcador en el mes del próximo vencimiento); caption 12sp «tipo · fecha · monto» (oculto en compacto) |
| Documentos | Panel `sq_widget_extra_bg` con 4 celdas de igual peso: icono Phosphor 18dp (vectores `sq_moto_doc_*` derivados de `src/assets/icons/generated/`) + punto `dot_ok/none` + etiqueta 9sp bold (SOAT/TECNO/TARJ./LIC.); guardado en primario, sin guardar en muted |
| Extra (expandido ≥200dp, más alto que el de Hoy porque la tira de documentos ya ocupa el alto de 2 filas) | Panel `sq_widget_extra_bg`: licencia y meta/km en 11sp secundarias, hairline y segundo vencimiento en 12sp bold con zona propia |
| Métricas | Hairline + 3 columnas (pesos .85/1.1/1.1): TU MOTO o PLACA, APARTA AL MES, ESTE MES (detalle `12m: $…` solo en expandido: en 4×2 la fila quedaría cortada); etiquetas 9sp bold muted, valores 13sp bold tabular |

Zonas: raíz → deep link `moto` (ficha) · héroe → `mark_paid` a `MarcarPagoSheet` si venció o `moto:due:<occurrenceKey>` a `MovimientoDetalle` · celda → `moto:doc:<tipo>` (visor) o `moto:add:<tipo>` (captura) · segundo vencimiento → su detalle. **Excepción de privacidad:** a diferencia de Hoy, este widget no respeta `hideAmounts` (decisión de producto: placa y montos siempre visibles).

### Excepciones y deuda

- **DEUDA vs regla tabular:** la placa usa `tabularBold` + `monoMd` en un texto que **no es un monto** (la regla del sistema reserva tabular a cifras comparables). Se mantiene porque la placa se compara carácter a carácter; no extender a otros identificadores.
- **DEUDA vs «un héroe por pantalla» (03):** la provisión mensual usa `headlineLg` tabularBold (no `displayLg`) en su propia card, pero convive con el héroe de foto de 168 arriba. Hay dos focos. Se documenta tal cual; no es patrón para otras pantallas.
- **DEUDA:** la barra de gasto-por-tipo reimplementa un track+relleno existiendo `ProgressBar` (`ui/ProgressBar.tsx`: `outlineVariant` + tonos primary/warning/error, ancho completo). La de aquí es de ancho fijo 96 junto a etiqueta y monto; `ProgressBar` no cubre ese hueco sin cambiar su contrato.
- **EXCEPCIÓN/deuda vs motion (§6.2 del DS anterior: prohibido rAF para animar):** el count-up de provisión (`AnimatedMonthlyProvision`) anima con `requestAnimationFrame` + `setState` por frame, duración `motion.surfaceEnter`, easing cúbico `1-(1-p)³`, y continúa desde el valor actual si cambia el monto (no reinicia en $0). Es el único conteo animado en una pantalla viva (la muerta `ResumenScreen.tsx` tiene un tween rAF similar, `:429`); no copiar el mecanismo.
- **DEUDA de offsets:** el scroll usa `paddingBottom: spacing.xl` en vez de `getFloatingBottomContentOffset` (ese helper ni siquiera se importa aquí). La CTA fijada sí eleva su barra manualmente: `paddingBottom: insets.bottom + TAB_BAR_HEIGHT + spacing.sm` sobre fondo `background` (el comentario del código reconoce que replica la aritmética del offset flotante). Al tocar tab bar o FAB, revisar esta pantalla primero.
- **Sidebar:** `MiMotoHome` **no está** en `SIDEBAR_DESTINATIONS` ni en `SIDEBAR_GESTURE_ROUTES` (`sidebarDestinations.ts`): solo 6 rutas arman el gesto y MiMoto no es una. Se entra desde Plan. No añadirla a la lista sin revisar el gesto.

## 5. Comprobantes / escaneo

> Trío: `ComprobantesScreen` (lista), `EscanearComprobanteScreen` (captura) y `ComprobanteReviewScreen` (revisión). Feature nueva en este DS.

### Anatomía

| Pieza | Forma verificada |
|---|---|
| Cabecera propia (tercer dialecto) | **Fija, fuera del scroll**: `paddingTop: insets.top + spacing.xl` sobre fondo `background` — fila con X (`Button icon` «Cerrar comprobantes») y píldora `Auto`/`Manual` `subtle` sm con punto de estado 6 dp, luego título **`headlineLg`** y subtítulo `bodySm`. No es `FloatingHeader` (sin blur ni encogimiento) ni `SheetHeader` |
| Escanear | X fija arriba a la izquierda (`insets.top + xl`); fases centradas: círculo 48 `primaryContainer` (`warningContainer` si es duplicado) + icono 22, título en `headlineMd` y cuerpo `bodyMd`. Ojo: aquí el título es `headlineMd`, no `headlineLg` |
| Revisión (pantalla completa) | Preview de imagen `contain` en `surfaceContainerLow` (`flex: 1, minHeight: 120`) con X absoluta sobre la preview y píldora de páginas `surface` full si hay >1; debajo, el pseudo-sheet (abajo). Cuando no está disponible: X + título `titleLg` + cuerpo `bodySm` centrados, sin círculo |
| Revisión (panel) | Título de estado `headlineMd`, razón `bodySm`, skeleton de líneas mientras `queued`/`processing` (barras 46 %/36, 70 %/16, 52 %/12 en `surfaceContainer` `radii.sm` + copy «Estamos detectando…»), y el formulario (montos con `MoneyInput`, `SegmentedControl`, `TextField`, `ToggleSwitch`, `AdvancedOptions`) con calendario `MovementCalendar` embebido al elegir fecha |
| Filas de lista | `ComprobanteRow` en `List` con cabeceras de sección `labelMd` |

Corrección a la premisa «cabecera en scroll»: la cabecera de la lista es **hermana fija** del `List`/`ScrollView` (no está dentro del contenido scrolleable y no se desplaza al hacer scroll).

### Primitivas y tokens

Casi ninguna primitiva de superficie: las tres pantallas importan `Button` (y en revisión `MoneyInput`/`TextField`/`SegmentedControl`/`ToggleSwitch`/`AdvancedOptions`), **0 `Card`** en las tres (verificado por imports). Todo el fondo es `background` plano con X propias.

### Excepciones y deuda

- **DEUDA:** los vacíos son artesanales — círculo 48 `primaryContainer` full + icono 22 + título centrado replican `EmptyStateCard` sin usarla (lista: «Escanea tu primer comprobante» en `titleLg`; escáner: círculo + `headlineMd`). Si se unifica, hacerlo en las tres a la vez.
- **Anomalía pseudo-sheet (documentada tal cual):** el panel de revisión se dibuja a mano como sheet falso — `marginTop: -radii['2xl']`, `surface`, `radii['2xl']` solo en esquinas superiores enmascaradas, y **grabber dibujado** 36×4 `outlineVariant` full centrado. Pero además se presenta como **sheet nativo** en una segunda ruta: `ComprobanteReviewSheet` en `RootNavigator.tsx` es modal con `sheetAllowedDetents: [1]` y `sheetGrabberVisible: false` (lo invoca el asistente). Resultado: dentro del sheet nativo sin grabber, se ve el grabber dibujado del pseudo-sheet. En modo `embedded` solo se oculta la X del estado «no disponible»; el pseudo-sheet se renderiza igual en ambas rutas. No «arreglar» el grabber nativo sin quitar primero el dibujado.
- **DEUDA de cabeceras:** tres dialectos conviven (lista `headlineLg` fija, escáner `headlineMd` centrado, revisión X absoluta sobre preview). La taxonomía de cabeceras vive en 03; esta es la excepción registrada.

## 6. Bandeja / inbox

> Sin patrón previo en el DS: inventario real de `BandejaItemCard.tsx` y de la tarjeta «sin leer» en `hoy/HoyScreen.tsx` (`BandejaCard`).

### Anatomía

| Pieza | Forma verificada |
|---|---|
| `TypeTile` | 44×44, `radii.lg`: `income` → `primaryContainer` con `primary` (`arrowUp`), `debt` → `tertiaryContainer` con `tertiary` (`debts`), `neutral` → `surfaceContainer` con `onSurfaceVariant`. El glifo lleva el tipo; la cabecera no necesita etiqueta de tipo |
| Cabecera de tarjeta | Tile + caption de una línea `bodySm` («emisor · fecha», `flexShrink: 1`) a la izquierda y monto protagonista a la derecha en `headlineMd` `tabularBold` (`primary` si es ingreso) |
| Tarjeta pendiente | `Card surface` padding `md`: cabecera, título `titleMd` (2 líneas), meta `bodySm` (tarjeta/cuenta · cuotas · contraparte · categoría), avisos y acciones (confirmar con efecto de caja explicado, ignorar; duplicado con «Confirmar de todos modos») |
| Tarjeta registrada | `Card low` padding `md`: misma cabecera, título, meta y fila de resultado con `Deshacer` ghost sm |
| `ReviewChip` | Píldora `warningContainer`/`radii.full`, minHeight 44, icono `alert` 14 + `labelSm` en `onWarningContainer` + chevron de disclosure. **Presionable**: actúa como acción (a11y rol botón «Ver detalle/Contraer detalle», escala 0.96); al expandir, caja `warningContainer` `radii.md` padding `md` con el detalle en `bodySm`. El aviso de duplicado usa la misma caja `warningContainer` pero no es píldora ni presionable |
| Tarjeta «sin leer» (Hoy) | `BandejaCard` en `HoyScreen.tsx`: `Card surface` padding `lg` con `onPress` de la propia Card → `BandejaSheet`; tile 44 `radii.lg` `primaryContainer` con `mail` 22 `primary`, título `titleMd` «Bandeja», punto 7 dp `primary` full + `bodySm` «N mensaje(s) sin leer», y círculo 36 con hairline `outlineVariant` + `arrow` 18 a la derecha. Si `unseenCount <= 0` no renderiza nada (`return null`) |

### Excepciones y deuda

- **DEUDA leve:** el tile de `BandejaCard` (Hoy) replica a mano la geometría de `TypeTile` (44, `radii.lg`, glifo 22) sin compartir componente. Al cambiar un tile, cambiar ambos.
- `ReviewChip` es un chip con fondo semántico que **es** un botón (expande detalle en sitio, patrón `AdvancedOptions`). No usar píldoras `warningContainer` como botón en otras features sin ese rol de disclosure.

## 7. Prestaciones / payroll

> 9 archivos en `src/screens/payroll/*.tsx`: `PrestacionesScreen` + `PayrollSummaryCard` + 7 sheets (`PayrollConfigSheet`, `PrestacionDetalleSheet`, `SalarioNetoSheet`, `HorasExtraSheet`, `VacacionesSheet`, `LiquidacionSheet`, `HistorialSalarialSheet`). Consumen tokens del tema sin hex propios; lo propio es el mapa concepto→tono y las filas locales.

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

El tipo admite `error` pero `statusTone` **nunca lo devuelve**. La card «Próximo pago» (`variant="container"`) re-deriva la misma lógica inline en vez de llamar a `statusTone`.

Filas locales de la pantalla principal:

- `ConceptRow`: `titleMd` período + fila `Badge` sm + `labelSm` «Pago:/Consignación: fecha»; derecha: monto `titleMd` `tabularBold`, «Monto editado» `labelSm` si aplica y «Ver» `subtle` sm. Divider hairline `outlineVariant` con margen `lg`, local a la pantalla.
- `OtherCalculationRow`: `titleMd` + detalle `bodySm` (2 líneas) + «Abrir» `subtle` sm (Salario neto, Horas extra, Vacaciones, Liquidación final, Historial de salario).
- Resumen superior: saldos en `labelMd`/`titleLg` `primary` (días de vacaciones, sin tabular por no ser monto) y avisos en `Card warning`.

### Excepciones y deuda

- **DEUDA (duplicación verificada):** 4 sheets reimplementan su propio `Row` etiqueta–valor en vez de compartir uno: `LiquidacionSheet` (con variante `strong`: `tabularBold titleLg`), `SalarioNetoSheet` (`strong` + `negative` en `error`), `PrestacionDetalleSheet` y `VacacionesSheet` (mínimos, `paddingVertical: xs`). **No hay `SummaryRow` dentro de payroll**: ese patrón vive fuera (`timeline/PagoParcialSheet.tsx`, `hoy/PlanPrimaSheet.tsx`); la deuda es de `Row`×4, no de SummaryRow.
- **DEUDA vs la regla tabular (DS anterior §3; hoy 01 §5):** en `PrestacionDetalleSheet` y `VacacionesSheet`, y en la rama no-`strong` de `LiquidacionSheet`/`SalarioNetoSheet`, el valor se pinta en `bodySm` sin fuente tabular aunque sea un monto. Las filas `strong` sí usan `tabularBold`. Unificar el Row compartido debe corregir esto.

## 8. Bolsillos

> `src/screens/movements/PocketCarousel.tsx` + `PocketQrSection.tsx`.

### Anatomía

| Pieza | Forma verificada |
|---|---|
| Tarjeta carrusel | `Card surface` con `padding: 1` (`PANEL_EDGE_INSET`), ancho 272, altura computada como presupuesto de la tarjeta más alta (la línea de cuenta enmascarada siempre se reserva en modo avanzado). Cabecera fuera del panel: icono 16 + `labelMd` («Uso diario»/«Personal») y `RatePill` a la derecha |
| Panel «folder» | A sangre completa dentro de la Card: lados y fondo pegan a los bordes exteriores y **comparte el radio de tarjeta** (`radii.lg`); solo el contenido lleva su inset (`spacing.lg` horizontal). Comentario del código: full-bleed a propósito para que el panel se lea como carpeta |
| Tonos | Solo dos + override: operativo → `primaryContainer`/`onPrimaryContainer`; personal → `surfaceContainerLow`/`onSurface`; **saldo negativo manda**: `errorContainer`/`onErrorContainer` sobre cualquier tono. No hay paleta por tipo de bolsillo más allá de operativo/personal |
| Saldo y pie | Saldo `headlineLg` `tabularBold` dentro del panel; pie `bodySm` («Gastos del día a día»/«Saldo disponible») + círculo 28 hairline decorativo (nunca es target de prensa; toda la card lo es) |
| `RatePill` | Transparente con hairline `outlineVariant`, `radii.full`, padding vertical 3, texto `labelSm` `onSurfaceVariant`. En avanzado lleva la tasa (`12% E.A.`, `0% E.A.`, «Sin rendimiento»); en simple lleva la cuenta enmascarada y la línea de cuenta del panel desaparece |
| Carrusel | `List` horizontal: la siguiente tarjeta asoma a propósito (única affordance de scroll; el código dice explícitamente que no se añaden gradientes de borde). Tarjeta final «Nuevo bolsillo» con `+` en `headlineLg` `tabularBold` `primary` |
| QR | `PocketQrSection.tsx`: thumb 160 y ampliado 260, fondo literal **`#fff`** con `radii.lg` y padding `md`/`lg`, en ambos temas |

### Excepciones y deuda

- **EXCEPCIÓN necesaria (declarada):** el fondo `#fff` del QR es hex hardcodeado en claro y oscuro. Un QR sobre fondo de tema se lavaría y las apps bancarias no lo leerían; por eso el blanco va literal. No extender el literal a otras superficies.
- **DEUDA vs regla tabular (DS anterior §3 —hoy 01 §5—: porcentajes sin tabular):** `RatePill` aplica `tabularBold` si `label.includes('%')` — la tasa se tabula por contener aquí un porcentaje, contra la norma. El síntoma se repite en la tarjeta «Nuevo bolsillo» (el `+` va en `headlineLg` tabularBold). Registrar, no imitar.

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

> **Hueco histórico del DS:** no existe guía de ejes, leyenda ni scrub. Este inventario dice qué existe hoy, pieza a pieza, sin inventar la guía.

### Inventario real

| Viz | Dónde | Técnica | Qué hay / qué falta |
|---|---|---|---|
| `ProjectionChart` | Plan, Resumen, WhatIf | `Canvas` (TGFX): línea real `primary` 2.5 round, línea simulada `outline` punteada [5,4], área con **`LinearGradient` vertical** `primary29 → primary00`, grid 25/50/75 % `outlineVariant` 0.7, línea cero `error` punteada [2,4] rotulada «$0» (10 px), línea de piso `warning` 1.5 punteada [4,4] rotulada «Piso $X» compacto. Altura default 196 | **Ejes:** etiquetas X de fechas (4 si la ventana <180 días, 5 si no) y anotaciones $0/Piso; **sin etiquetas Y numéricas**. **Leyenda:** ninguna formal (real vs simulada se distingue por trazo discontinuo y color). **Scrub:** sí existe y es completo — pan para arrastrar + 16 tiras táctiles, guía vertical y puntos (vistas overlay, no Canvas), readout por callback `onScrubChange` que pinta el caller (fecha/total/simulated). **Zoom de horizonte:** interpola ventana de días y rango Y con rAF (duración `motion.surfaceEnter`, frame 0 aplicado en layout antes del paint, etiquetas X en bloques de 10 días durante el zoom) |
| `HeroChartBackground` | Héroe de Hoy | `Canvas` decorativo absoluto a sangre de la card (sangra `spacing.xl`): onda con grid vertical al 0.1, relleno `tone1A`, línea `tone` 0.45 grosor 2, punto final 0.65 y marcador sólido; tono elegido por el caller según estado de gasto seguro | Estático por diseño: sin gestos, sin scrub ni a11y propios («los montos alrededor llevan el significado»). Tensión con la superficie limpia: es un Canvas **detrás de texto** en el héroe principal — excepción decorativa de Hoy, no patrón de fondos. Su medición reintenta con rAF y re-mide con debounce 120 ms (solo medición, no animación de la onda) |
| Barras Mi moto | §4 | `View`s apiladas por mes (máx 44), sin Canvas | Ver §4: bespoke, con resumen accesible en texto |
| Split bar de deuda | Detalle/lista de deudas (`RepaymentSplitBar.tsx`) | Fila `View` h6 full: capital `primary`, interés `tertiary` (`error` si la cuota no cubre interés), track `surfaceContainerHigh` `radii.full` | **Estática a propósito**: el comentario registra que antes cada barra corría su propio bucle rAF+setState y se quitó. Precedente anti-rAF a seguir |
| `ChatBarChart` (asistente) | Tendencia en chat | Barras `View` (sin Canvas dentro del `List`, §1), alto default 132, mín 3 / cero 2, gap 2, `radii.sm`, etiqueta de mes abajo y label accesible por mes | Sin ejes |
| `ProjectionSparkline` (asistente) | Proyección en chat | Barras `View` nativas sin gestos ni Canvas, alto ≥48 | Resumen accesible en texto (primero/último/mínimo con montos y fechas) |
| `ProgressBar` | Metas, presupuestos, Hoy, Plan, detalle de deuda, onboarding | Primitiva fina en 02 (default alto 6, tonos primary/warning/error, track `outlineVariant`) | Es una barra de progreso, no un gráfico de datos; en onboarding se usa con alto 4 (§12) |

### Excepciones y deuda

- **Hueco explícito:** no hay norma de ejes (cuándo etiquetar Y, formato), leyenda (real vs simulado vs piso) ni contrato de scrub (el readout lo formatea cada caller). Lo que hay son decisiones de implementación en `ProjectionChart.tsx` + `chartGeometry.ts` + `chartScrub.ts`.
- **DEUDA vs §6.2 (HEAD):** el zoom de horizonte de `ProjectionChart` anima con rAF + `setState` por frame (igual que el count-up de Mi moto). Es una excepción de animación por rAF (inventario: este zoom, el count-up de Mi moto, la rotación del sparkle busy en `ChatComposer.tsx:219-228` y `AnimatedHeight` —sancionada en motion.md—; en pantalla muerta, el tween de `ResumenScreen`). Los reintentos rAF de medición (Hero, Batch, Receipt, PerfilPager) **no** cuentan como animación.
- **Degradado de área:** el único `LinearGradient` de datos del sistema es el relleno bajo la línea de `ProjectionChart` (`primary29→00`). No es fondo decorativo reutilizable.

## 11. Perfil con pestañas + sidebar glass

### PerfilPager (`src/screens/profile/PerfilPager.tsx`)

| Pieza | Forma verificada |
|---|---|
| Tabs | 3 páginas (`perfil`, `preferencias`, `captura` en `perfilTabs.ts`), selector `SegmentedControl` sobre el pager en `PerfilConfigScreen.tsx`; cada página lleva su propio scroll vertical |
| Asistente local | En Captura, después de las opciones de OCR. Eliminar el modelo o limpiar los casos de revisión requiere confirmación en la tarjeta. |
| Mecanismo | Pager manual por necesidad: el `ScrollView` de NitroUI no tiene eje horizontal y el `List` no tiene snap. Pan que sigue el dedo (solo se reclama si el gesto es claramente horizontal y nace lejos de los bordes: ≥4 dp y dominante ×1.25, o por velocidad), rubber-band y settle con spring |
| Spring | `animateSpring(motion.surfaceEnter, 0.9)`: la **duración sí es token** (`surfaceEnter`), el **damping 0.9 es un literal sin token**. El sistema no define token de damping en `motion` (solo duraciones y curvas); otros componentes usan 0.82 (sidebar, PopupMenu, QuickAdd) u 0.85 (AnimatedBadge, FloatingHeader, SegmentedControl) también literales. Registrar la dispersión en motion.md, no crear un token aquí |
| Medición | rAF solo para re-medir el ancho (≤2 reintentos tras commit, patrón SegmentedControl): medición, no animación |
| Truco de layout | Al aterrizar el spring, el offset se «hornea» al `marginLeft` de la fila y la translation vuelve a 0 (timer `surfaceEnter×1000 + 80` ms): en este renderer el hit-testing y la accesibilidad usan frames de layout e ignoran la translation de ancestros (verificado en dispositivo). Sin el horneado, la página asentada no recibiría toques |

### SettingsRow y sidebar

- `SettingsRow` es la fila de ajustes de Perfil: 15 JSX `<SettingsRow` en 5 archivos (20 líneas contando los imports) (`PerfilTab`, `PreferenciasTab`, `CapturaTab`, `BancosSheet`, `MensajesSheet`). Es la primitiva de facto de las listas de configuración; los sheets con filas locales de payroll (§7) son la excepción.
- `AppSidebar` (corrección al DS anterior, que solo decía «translúcido»): el fondo difuminado es un **backdrop a pantalla completa** tras el contenido y el panel, con dos caminos — (a) si `isLiquidGlassSupported`, un `LiquidGlassView` a pantalla completa tintado `surface99`, sobredimensionado 24 dp por lado para cubrir el zoom 0.96 del contenido al abrir; (b) **en Android, un snapshot difuminado de la pantalla actual**: `captureBlurredBackdrop(22)` (módulo nativo `app-backdropblur`, devuelve JPEG) capturado **antes** de mostrar el panel (para que el panel no salga en su propia foto), montado como `Image cover` sobre fondo `backgroundF2` como fallback si la captura falla. Panel y backdrop abren con el mismo spring (`surfaceEnter`, damping 0.82 literal en ambos + host). El panel es un `ScrollView` sin fondo propio: se lee el blur a través de él.

### Excepciones y deuda

- **DEUDA de mecanismo:** el pager manual (pan + horneado de offset) existe solo porque NitroUI carece de scroll horizontal con snap. No es un patrón a copiar para otros carruseles (bolsillos usa `List` horizontal nativo, §8).
- **DEUDA menor:** dampings de spring dispersos (0.82/0.85/0.9) sin token. Documentados en motion.md; unificarlos es trabajo de motion, no de esta feature.

## 12. Onboarding wizard

> Patrón no contemplado antes. `src/screens/onboarding/OnboardingScreen.tsx`, 4 pasos.

### Anatomía

| Pieza | Forma verificada |
|---|---|
| Cabecera del wizard | Fila «N de 4» (`labelMd` `onSurfaceVariant`) + «Saltar por ahora» ghost sm (siempre visible, también en el último paso); debajo `ProgressBar` con `height={4}` (uso propio dentro de la primitiva, cuyo default es 6) y valor `(step+1)/4`; título del paso en `headlineLg` y subtítulo `bodyMd` |
| Paso 0 · Tus ingresos | `SegmentedControl` de frecuencia (Mensual/Quincenal) y de día de pago, `TextField` numéricos si el día es personalizado, dos `MoneyInput` (saldo actual y salario) con hints |
| Paso 1 · Tus pagos fijos | Una `Card surface` por gasto fijo predefinido (Arriendo, Servicios, Celular, Internet, Mercado) con `titleMd` + «Día N» `bodySm` + `ToggleSwitch`; al activar, `MoneyInput` de monto |
| Paso 2 · Tus deudas | Card con toggle «¿Tienes una deuda?»; si sí: `TextField` de nombre y dos `MoneyInput` (deuda y cuota). Placeholder con ejemplo: «Ej. Tarjeta, moto, un amigo» |
| Paso 3 · Tu primera meta | Card con toggle «¿Quieres crear una meta?» + `TextField`/ `MoneyInput` (placeholder «Ej. Moto, viaje, fondo de emergencia») y card resumen `low` «Vas a crear / tu salario · N pagos fijos · …» |
| Cierre | Errores junto al campo. «Siguiente» valida el paso y «Empezar» revisa el conjunto antes de `completeOnboarding`. «Saltar por ahora» llama a `dismissOnboarding` tras confirmar el descarte si corresponde. |

### Excepciones y deuda

- **Corrección vs encargo previo:** onboarding **no usa `EmptyStateCard`** — usa Cards `surface`/`low` con placeholders de ejemplo («Ej. …»). La regla «datos de ejemplo en vacío» no se cumple aquí porque no hay vacío: hay formulario guiado. Si en el futuro se quiere `EmptyStateCard` con ejemplo, es cambio nuevo, no deuda existente.
- El pie fijo ofrece «Atrás» a partir del segundo paso. Las cuatro páginas se mantienen montadas. Onboarding, Deuda y Prestaciones comparten `StepPage` y barra de progreso de alto 4.
