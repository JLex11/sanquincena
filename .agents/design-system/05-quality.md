# DS · 05 Calidad, accesibilidad y gobernanza

> Alcance: qué cumple hoy el sistema de diseño —accesibilidad, reduced motion, copy e identidad— y qué deuda está registrada. Este documento es un inventario honesto: registra lo que **hay** en el código, incluidos huecos y violaciones. Ninguna afirmación de este documento sustituye a la fuente; si contradice a `src/theme/tokens.ts`, `src/components/ui/` o a un test de contrato, gana la fuente y se corrige aquí en el mismo cambio.
> Fuentes: DS viejo (`git show HEAD:.agents/design-system.md`) §1 principios, §3 tipografía/`formatCOP`, §5.6–5.9 copy y estados, §6.1–6.4 reglas para agentes; `src/components/ui/*`, `src/components/ui/useAccessibility.ts`, `src/components/MoneyInput.tsx`, `src/theme/fontScale.ts`, `src/theme/tokens.ts`; verificaciones con grep/lectura fechadas **2026-12-11** (rutas y líneas en el registro §5).
> Relacionados: [índice](../design-system.md) · [01 Fundamentos](01-foundations.md) · [03 Patrones](03-patterns.md)

## 1. Accesibilidad — afirmado vs real

### Afirmado (DS viejo §1 + índice actual)

| Afirmación | Estado real |
| --- | --- |
| WCAG AA: etiqueta en español + rol + estado en todo control | **Parcial.** Depende de la primitiva y de que el llamante pase etiqueta (ver tabla y trampas). |
| Acciones ≥ 44×44 | **Parcial.** Excepciones existentes en el segmento compacto `pill` (38) y controles de desglose (Hoy 32, «Me deben» 36). |
| El color nunca es la única señal: texto, signo o ícono acompañan | **Afirmado en §1 viejo.** Sin auditoría de contraste por pantalla en este documento: los pares AA viven en los tokens de color (ver [01](01-foundations.md)); no se re-verifica aquí par a par. |
| `warning` como texto no cumple AA en claro | **Vigente como regla** (§2.1 viejo): texto de advertencia con `onWarningContainer`/`onSurface`, nunca `warning`. |

Mecanismo único: `useAccessibility(viewRef, label, role, enabled, checked, onActivate)` (`src/components/ui/useAccessibility.ts`) configura el control nativo (`AccessibilityControl`) en layout effect y lo limpia al desmontar. Roles disponibles en la API: `button`, `switch`, `text`. **Si `label` es falsy, no configura nada** (limpia si ya estaba configurado): de ahí varias trampas de abajo.

Los resultados de `RecordingNotice` e `InboxActionSheet` también usan `announceAccessibility`: `AccessibilityControl.announce` publica el mensaje a través de la vista adjunta en Android y de `UIAccessibility` en iOS. Es best-effort ante builds nativas anteriores. No mueve el foco ni reemplaza las etiquetas de controles; falta validarlo con TalkBack y VoiceOver en dispositivo.

### Tabla real por primitiva (verificada en fuente, 2026-12-11)

| Primitiva | `disabled` | `loading` | Etiqueta / rol / estado real | Altura / hit target |
| --- | --- | --- | --- | --- |
| `Button` | Sí (`disabled`, opacidad 0.45, interacción off) | No | `useAccessibility(label ?? title, 'button', !disabled, …)`: **cae a `title` si falta `accessibilityLabel`** | `minHeight` 44 (44×44 en `icon`, 48 en `lg`) |
| `ToggleSwitch` | Sí (`disabled`, opacidad 0.45) | No | `accessibilityLabel ?? label`, rol `switch`, `checked=value`. **Sin ambos → sin nombre** (ver trampas) | Envoltorio `minHeight: 44`; track 48×28, thumb 20 |
| `FloatingPill` (en `FloatingHeader.tsx`) | Sí (`disabled`, opacidad 0.45; interactivo solo con `onPress`) | No | Solo si hay `accessibilityLabel`; rol `button` | Alto de barra `FLOATING_HEADER_BAR_HEIGHT = 44` |
| `FloatingIconButton` | Sí (delega en `FloatingPill`) | No | `accessibilityLabel` es **obligatorio** (`string` requerido) | 44 (barra de header) |
| `FloatingBackButton` | No | No | `label` requerida (`string`); rol `button` | 44×44 (barra de header) |
| `SegmentedControl` | Sin prop de desactivación | No | Cada segmento anuncia su etiqueta y si está seleccionado, con rol de botón | Altura mínima de 38 en `pill`, 44 en `tonal` y 48 en `inset` |
| `SelectField` | **No** | No | Delega en `QuickActionTrigger`: `` `${label}: ${seleccionado}. Abrir opciones` ``, rol `button`, `checked=open` | Fila label–trigger; sin mínimo propio declarado |
| `SettingsRow` | **No** (la fila no se deshabilita; el switch interno sí vía `ToggleSwitch` si el llamante lo pasa) | No | Si hay `onPress`: `` `${title}. ${value}. ${subtitle}` `` (partes opcionales), rol `button`, `enabled=true`. El switch anuncia `switchAccessibilityLabel ?? title` | Área pulsable `minHeight: 44` |
| `Card` con `onPress` | **No** | No | Solo configura a11y si hay `onPress` **y** `accessibilityLabel`; rol `button`, `enabled=Boolean(onPress)` | La que dé el contenido; sin mínimo propio |
| `PopupMenu` / `PopupScrim` | **No** | No | **Sin a11y propia**: no importa `useAccessibility`; sin props de etiqueta/rol/estado. Cada fila hija es responsable de anunciarse | Superficie según `layout` del llamante |
| `ProgressBar` | No aplica | No aplica | **Sin rol ni valor accesibles propios** (solo `value` 0..1 para pintar; sin `useAccessibility`). El llamante anuncia el avance con texto cercano si aplica | Alto por defecto 6 (visual, no táctil) |
| `TextField` | **No**: tiene `dimmed` (opacidad 0.55), no `disabled` | No | `accessibilityLabel ?? label`, rol `text`, `enabled=true` siempre: con `dimmed` el `TextInput` **sigue editable** (sin prop que lo bloquee) | Campo 48 (multilínea 160); input 44/multilínea ≥120 |
| `MoneyInput` | **No**: tiene `dimmed` (opacidad 0.55), no `disabled` | No | Campo: `label`, rol `text`, `enabled=true` siempre. `dimmed` solo oculta el botón limpiar; **no bloquea la edición** | Campo 48 (hereda la geometría de campo) |

Notas de la tabla:

- **`loading` no existe en ninguna primitiva** (`grep loading src/components/ui/ src/components/MoneyInput.tsx` → 0 coincidencias). El patrón real es externo y del llamante (DS viejo §5.7): bandera `busy`, `disabled={busy}` en las acciones (p. ej. `src/screens/movements/RespaldoJsonSheet.tsx`, `src/screens/movements/PocketQrSection.tsx`), layout estable y resultado en `Card`/texto de estado. No se inventan spinners dentro del botón.
- El cierre y la flecha de `SheetHeader` tienen un área táctil de 44×44. Conserva esa superficie aunque el glifo sea pequeño.
- `Badge` no es interactivo: sin rol; el texto es el contenido. Si lleva un monto, `tabular` (ver §5 de [01](01-foundations.md) / registro D-02/D-03 para usos indebidos de tabular).

### Trampas (fallos silenciosos de la API, verificar antes de usar)

| Trampa | Qué pasa | Defensa actual |
| --- | --- | --- |
| `Card onPress` sin `accessibilityLabel` | `useAccessibility` recibe `undefined` y no configura nada: la tarjeta se ve pulsable pero **es invisible para el lector de pantalla**. Contraste: `Button` cae a `title`; `Card` no tiene fallback porque no tiene `title` | Ninguna en la primitiva: obligación del llamante (ver D-24) |
| `ToggleSwitch` sin `label` ni `accessibilityLabel` | Ambos opcionales → `useAccessibility(..., undefined, 'switch', …)` no configura: **sin nombre accesible** | Ninguna: el tipo permite omitirlos |
| `PopupMenu` y `ProgressBar` | Sin rol/valor propio: el menú no se anuncia como menú ni el progreso como progreso | El llamante anuncia (trigger con estado «menú abierto/cerrado», texto con el avance). Si el llamante no lo hace, no hay señal |
| `TextField`/`MoneyInput` con `dimmed` | Opacidad 0.55 sugiere inactivo, pero el campo sigue editable y anunciado como habilitado (`enabled=true`) | No usar `dimmed` como «deshabilitado» |
| `SegmentedControl` seleccionado | El estado va solo en el sufijo «, seleccionado» del label; `checked` siempre `false` | No leer el estado desde `checked` al testear |
| Íconos decorativos | No reciben etiqueta por diseño; la etiqueta vive en el control contenedor (DS viejo §4 «Accesibilidad compartida») | Todo `View` presionable nuevo debe llamar a `useAccessibility(...)` |

### Escalado tipográfico del sistema

- `src/theme/fontScale.ts`: `MIN_FONT_SCALE = 1`, `MAX_FONT_SCALE = 1.3`, fallback 1 ante valores no finitos. `clampFontScale()` clampea la escala del dispositivo a **[1, 1.3]** y `getDeviceFontScale()` la lee una vez (`AccessibilityControl.getFontScale()`, cacheada; 1 si el módulo no está).
- **Solo escala la tipografía**: `scaleTypography()` redondea `fontSize`/`lineHeight` y no toca pesos; `getScaledThemeTokens()` en `src/theme/tokens.ts` sustituye únicamente el mapa `typography`. Espaciado, radios y movimiento **no cambian** con la escala del sistema (DS viejo §5.11).
- Hueco asociado: que botones y tarjetas toleren el crecimiento a 1.3 sin recortar texto en español es responsabilidad de cada pantalla (probar), no una garantía de la primitiva.

### Orden de foco / lector de pantalla

**Hueco declarado.** No hay documento ni regla hoy sobre orden de foco, recorrido del lector, agrupación de anuncios ni gestión del foco al abrir/cerrar sheets y menús (más allá de la configuración por control de `useAccessibility` y de limpiar al desmontar). No se inventa una especificación aquí: queda registrado como hueco pendiente de definir y probar en dispositivo.

## 2. Reduced motion

| Comprobación (2026-12-11) | Resultado |
| --- | --- |
| `grep -RInE 'reducedMotion\|prefersReducedMotion\|ReducedMotion\|reduceMotion\|AccessibilityInfo\|isReduceMotion' src/` | **Sin coincidencias** |
| Token de movimiento reducido en `src/theme/tokens.ts` (`motion`) | **No existe**: solo `stateChange`, `selectionSlide`, `surfaceEnter`, `surfaceExit`, `sharedElement`, `curve`, `sharedElementCurve` |
| Mención en `.agents/motion.md` o DS viejo | Sin implementación ni token (la guía de movimiento describe primitivas y recetas sin reducción) |

**Estado honesto: no hay implementación de reduced motion hoy.** El movimiento del sistema (tokens `motion`, springs imperativos y recetas de `motion.md`) **no se reduce** ante el ajuste del sistema. Es un hueco prioritario declarado.

Intención (sin especificación): cuando se implemente, debería ser un guardián central —un token o flag leído una vez— que acorte/suprima desplazamientos y bucles y deje los cambios de estado directos. No diseñar ese detalle en este documento ni darlo por hecho en código nuevo.

## 3. Copy y voz

Recopilado de donde vive hoy (DS viejo), no inventado. La app es **solo español**; no hay i18n.

| Regla | Dónde vive hoy | Texto/verificación |
| --- | --- | --- |
| Etiquetas accesibles en español, **sin la palabra «botón»**, con contexto («Limpiar monto», «Abrir configuración del bolsillo») | DS viejo §4 «Accesibilidad compartida»; compartida por `Button`/`SegmentedControl`/`ToggleSwitch` vía `useAccessibility` | Ejemplos en §1 de este documento |
| Vacíos sin culpar y accionables | DS viejo §5.6 + `EmptyStateCard`: título en positivo, descripción de qué hacer, máximo primaria + secundaria | Recopilada del DS viejo (§5.6); el onboarding actual es un wizard sin `EmptyStateCard` — verificado en 04 §12 |
| Errores junto al campo, con formato o consecuencia | DS viejo §5.8/§5.9: error inline bajo el campo, color `error`, `bodySm`, sin mover el layout; el error reemplaza al hint (`TextField`) | Validación al escribir (`onBeforeTextChange`) y al guardar |
| Error de pantalla/simulación en `Card warning` con acción de recuperación | DS viejo §5.8 («Quitar escenario», «Editar piso») | Sin acción que altere datos sin confirmación |
| Confirmación destructiva en dos pasos | DS viejo §5.8: la primera pulsación cambia el botón a «Confirmar …», la segunda ejecuta; siempre «Cancelar» y el texto explica la consecuencia | — |
| Éxito sin celebración | DS viejo §5.8: mensajes de éxito con `primary`/`onSurface`; **sin colores de celebración ni animaciones** | — |
| Montos con `formatCOP(amount, { signed, compact })` | DS viejo §3; fuente real: `src/domain/format.ts:103` (`signed` añade `+` solo en positivo; `compact` → `K`/`M`/`MM`, una decimal con coma). Nunca concatenar `$`/separadores a mano | `MoneyInput` emite entero de COP |
| Fechas estimadas con marcador `est.` | DS viejo §5.11; implementado en `src/screens/assistant/components/answer/answerLabels.ts:67` (`` `${label} · est.` `` si `estimatedDate`) y detalle en [04](04-features.md) | La fecha efectiva manda; «Programado …» es la línea secundaria |
| Formularios: Cancelar/Guardar, valores solo al confirmar | DS viejo §5.9 | Estado local en el sheet |

**Huecos declarados (no existen hoy):** guía de tono, terminología de dominio (qué se escribe: «bolsillo» vs. «cuenta», «abono» vs. «pago»), capitalización de títulos y botones, plurales y concordancia, abreviaturas, ni i18n (fechas en español vía `formatSpanishDate` en `src/domain/format.ts`). Hasta que existan, la regla práctica es copiar el patrón del flujo vecino y no inventar un tono nuevo por pantalla.

## 4. Identidad visual

La identidad de SanQuincena se reconoce por la lectura continua, el uso contenido del verde y una respuesta financiera que ocupa el primer nivel. Las referencias de [Mi moto](04-features.md#4-mi-moto) y [Simulaciones](04-features.md#simulaciones-de-plan) muestran cómo aplicarla en una pantalla y en un sheet.

| Rasgo observable hoy | Evidencia |
| --- | --- |
| Continuidad de superficie | La ficha y la acción comparten fondo en Mi moto. Simulaciones integra el resultado y sus parámetros. |
| Verde `primary` = acción e ingreso; `tertiary` = deuda/interés; `error` = negativo/inválido/destructivo | DS viejo §2.1; paleta en `src/theme/tokens.ts` (no se intercambian) |
| Sobriedad financiera: un número protagonista por pantalla, sin celebración | DS viejo §1 «Una jerarquía por pantalla», §5.8 éxito sin celebración |
| Excepción expresiva: tarjeta wallet de deuda con raster de fondo por preset | `src/screens/debts/DebtCard.tsx` (bitmap WebP horneado, texto en `onColor` del preset; detalle en [04](04-features.md)) |
| Excepción expresiva: onda/héroe en Hoy | `src/components/HeroChartBackground.tsx` (Canvas decorativo tras el monto principal; sin a11y propia, el significado lo llevan los montos vecinos) |
| Excepción expresiva: glass del sidebar y translucidez de menús | `src/components/ui/AppSidebar.tsx` (`LiquidGlassView`/`captureBlurredBackdrop` de `nitro-ui-glass`) y `src/components/ui/MenuSurface.tsx` (`QuickAddMenuSurface`, adjuntos del asistente, `FieldActionMenuHost` y dropdowns del header: cristal/blur vivo/captura desenfocada/fallback) |

El alcance de esta guía es la interfaz del producto. Las excepciones expresivas de una funcionalidad se documentan junto a ella.

## 5. Registro de deuda y violaciones conocidas

Verificado con grep/lectura el **2026-12-11**. Severidad: `visible` = se nota en pantalla; `interna` = código, consistencia o accesibilidad no evidente. Estado: `excepción aceptada (feature)` = existe a propósito en una feature y su inventario canónico vive en [03](03-patterns.md)/[04](04-features.md) (aquí solo se registra); `violación a corregir` = contradice una regla vigente del DS/código.

| ID | Descripción | Ruta | Severidad | Estado |
| --- | --- | --- | --- | --- |
| D-01 | Mayúsculas sostenidas: `group.label.toUpperCase()`, `FECHA SELECCIONADA` y overlines de tarjetas de chat | `src/screens/movements/MovementPickers.tsx`, `src/screens/assistant/components/{ChatStatusCard,ChatMovementCard}.tsx` | Visible | Resuelta — eliminadas las mayúsculas sostenidas |
| D-02 | Tabular en porcentaje: `font={label.includes('%') ? fonts.tabularBold : undefined}` (tabular es solo para montos/cifras comparables, DS viejo §3) | `src/screens/movements/PocketCarousel.tsx:107` | Visible | Resuelta — `fonts.tabularBold` ya solo aplica a `amountText` (saldo), sin rama por `%` |
| D-03 | Placa del vehículo en texto secundario junto al año | `src/screens/vehicle/MiMotoScreen.tsx` | Visible | Resuelta en el rediseño de Mi moto |
| D-04 | `fontWeight="semibold"` literal ×2 en vez del peso del token tipográfico (el peso sale de `typography.*.fontWeight`) | `src/screens/plan/PlanScreen.tsx` | Interna | Resuelta — 0 literales `fontWeight="semibold"` en el archivo |
| D-05 | Spacing fuera de escala como padding de burbuja: `paddingHorizontal: 14`, `paddingVertical: 10` (la escala no tiene 10 ni 14; DS viejo §2.2 solo los permite como geometría interna de una primitiva) | `src/screens/assistant/components/UserBubble.tsx:17-18` | Visible | Resuelta — usa `spacing.lg` y `spacing.md` |
| D-07 | Gradiente lineal no listado en el DS viejo §6.3: fundido inferior de la tarjeta «Línea temporal» (`surface` → transparente) | `src/screens/plan/PlanScreen.tsx:204` | Visible | Excepción aceptada (feature) — inventario canónico en 03/04 |
| D-08 | Gradiente lineal no listado: velo inferior sobre el composer del asistente (`background` con alfas `00/CC/FA`) | `src/screens/assistant/AssistantScreen.tsx:1040` | Visible | Excepción aceptada (feature) — inventario canónico en 03/04 |
| D-09 | Gradientes no listados: fundidos laterales al hacer scroll en sugerencias por lote (`background` `E6`→`00` en ambos bordes) | `src/screens/assistant/components/BatchSuggestionCard.tsx:299,320` | Visible | Excepción aceptada (feature) — inventario canónico en 03/04 |
| D-10 | `LinearGradient` de `nitro-ui-tgfx` no listado en §6.3 viejo: relleno bajo la serie real del gráfico de proyección, con sufijos alfa sobre `colors.primary` (`29`/`00`) | `src/components/ProjectionChart.tsx:744` | Visible | Excepción aceptada (feature) — inventario canónico en 03/04 |
| D-11 | Se retiró el contador animado local al rediseñar la cabecera | `src/screens/vehicle/MiMotoScreen.tsx` y `src/screens/vehicle/MotoAporte.tsx` | Interna | Resuelta |
| D-12 | `requestAnimationFrame` como animación: tween de zoom del horizonte del gráfico con easing por `Date.now()` | `src/components/ProjectionChart.tsx:513,516` | Interna | Violación a corregir |
| D-13 | Hex fuera de tokens: `'#F59E0B'` duplicando el valor de `warning` en ambos esquemas en el dot de estado `no_amortiza` | `src/screens/debts/DebtCard.tsx:227` | Interna | Resuelta — usa `colors.warning` |
| D-14 | Hex fuera de tokens: `background: '#fff'` en el fondo del QR (×2). El blanco puede ser requisito del escáner: si se mantiene, declararlo excepción QR en 04 | `src/screens/movements/PocketQrSection.tsx:63,102` | Visible (fondo QR) | Excepción aceptada (feature) —el blanco literal es requisito de legibilidad del QR; declarada en 04 §8. No extender a otras superficies |
| D-15 | Scrims/sombras literales por esquema (el token `colors.scrim` `#00000066` no es el velo usado): `isDark ? '#00000040' : '#00000018'` | `src/components/ui/PopupMenu.tsx`, `src/components/ui/QuickAddFab.tsx`, `src/screens/inbox/InboxActionSheet.tsx` | Interna | Resuelta — scrims unificados a `colors.scrim` |
| D-17 | Imports directos a fichero en vez del barrel `components/ui` (regla DS viejo §4): `ProgressBar` directo ×4 y `QuickAddFab` directo ×1, frente a ~97 imports desde el barrel | `src/screens/hoy/HoyScreen.tsx:27`, `src/screens/plan/PlanScreen.tsx:18`, `src/screens/plan/MetasScreen.tsx:12`, `src/screens/goals/MetaFormSheet.tsx:6`, `src/quickadd/QuickAddOverlayApp.tsx:13` | Interna | Violación a corregir |
| D-18 | Duplicación de filas label–valor: `DetailRow` ×2, `SummaryRow` ×2, `Row` de nómina ×4, cada uno con su estructura propia | `src/screens/timeline/MovimientoDetalleScreen.tsx:77`, `src/screens/movements/ReglaDetalleScreen.tsx:34`; `src/screens/timeline/PagoParcialSheet.tsx:37`, `src/screens/hoy/PlanPrimaSheet.tsx:15`; `src/screens/payroll/PrestacionDetalleSheet.tsx:41`, `SalarioNetoSheet.tsx:9`, `VacacionesSheet.tsx:11`, `LiquidacionSheet.tsx:21` | Interna | Violación a corregir |
| D-19 | Chips locales solapando a `Badge`: píldoras pasivas/expansibles/seleccionables que reinventan la etiqueta corta (la taxonomía canónica vive en 03) | `MetaChip` en `src/screens/assistant/components/answer/answerParts.tsx:37` (pasivo, documentado en su código como «sin rol»); `ReviewChip` en `src/screens/inbox/BandejaItemCard.tsx:123`; `AmountChip` en `src/screens/receipts/DetectedAmounts.tsx:23` | Interna | Violación a corregir (unificar taxonomía en 03) |
| D-20 | Tres mecanismos de elección exclusiva conviviendo: `SegmentedControl`, chips `Button tonal/subtle` (p. ej. `ChoiceChip`) y `SelectField` (dropdown) | `src/components/ui/SegmentedControl.tsx`; `src/screens/movements/MovementTemplateForm.tsx:35` (`ChoiceChip`); `src/components/ui/SelectField.tsx` | Interna | Violación a corregir (deuda de consistencia) |
| D-21 | `ResumenScreen` zombie: exportada por el barrel de la carpeta pero **fuera de `RootNavigator`** (solo se importan sus sheets sueltas; el propio `RootNavigator` lo dice: «never the dead ResumenScreen barrel»). Consume `fonts.textTabular` (`:194,677`) y un tween con RAF (`:429,437`) | `src/screens/resumen/ResumenScreen.tsx`; `src/screens/resumen/index.ts:3`; `src/navigation/RootNavigator.tsx:52` | Interna | Violación a corregir (eliminar o reincorporar) |
| D-22 | Consulta los tokens reservados y su uso en [01 §10](01-foundations.md#10-registro-de-tokens-muertosreservados). Los sheets usan `surfaceContainerLowest` y Simulaciones usa `fonts.textTabular`. | `src/theme/tokens.ts` | Interna | Revisar los consumidores antes de deprecar |
| D-23 | Referencias de versión caducadas: `AGENTS.md` decía «NitroUI 0.3.0» y citaba parches `@0.3.0` (`AGENTS.md` en HEAD:35,40,41; líneas ya sustituidas) — **resuelto 2026-12-11**: AGENTS ya no fija versión ni parches; la verdad vive en `docs/patches.md`, mientras la cabecera de `docs/patches.md` —fuente de verdad de versión— dice «revisión 2026-12-10; NitroUI 0.5.0 instalado» y los ficheros reales son `@0.5.0.patch`. Esta fila solo registra la nota; no afirma más que la cabecera citada | `AGENTS.md`; `docs/patches.md:3` | Interna | Resuelta 2026-12-11 |
| D-24 | Trampas de API sin red de seguridad: `Card onPress` sin `accessibilityLabel` y `ToggleSwitch` sin `label`/`accessibilityLabel` quedan invisibles/sin nombre para el lector (ver §1) | `src/components/ui/Card.tsx:48-55`; `src/components/ui/ToggleSwitch.tsx:48`; `src/components/ui/useAccessibility.ts` (retorno temprano sin label) | Interna | Violación a corregir (API) |

Las cifras financieras tabulares de `PocketCarousel` y `MotoAporte` siguen la guía de [01 §5](01-foundations.md#5-fuentes-y-cifras). El relleno vertical de `SegmentedControl` pertenece a la geometría interna del control.

## 6. Gobernanza

| Regla | Detalle |
| --- | --- |
| Fuente de verdad: **código > docs** | `src/theme/tokens.ts`, `src/components/ui/` (+ `MoneyInput`) y `tests/e2e/tier1_ui_contracts.test.ts` mandan. Si un doc contradice al código, gana el código y el doc se corrige **en el mismo cambio** |
| Actualizar el subdoc en el mismo cambio | Toda primitiva, patrón, token o feature nueva/alterada actualiza su subdocumento (`01`–`04`, `motion.md` para movimiento) en el mismo PR/cambio en que aterriza el código. Sin doc en el mismo cambio, el cambio de UI no está terminado |
| Revisión del índice | Última revisión el **2026-12-23**. Cada cambio del índice o de `05` renueva la fecha y añade una fila al registro de cambios. |
| Responsable | **Sin owner nominal inventado**: responsable = autor del cambio UI + reviewer que lo aprueba. La revisión de este índice la firma quien toca accesibilidad/copy/deuda |
| Deprecación de tokens | Antes de borrar un token de `tokens.ts`, marcarlo «reservado/deprecado» en [01](01-foundations.md) con su sustituto y fecha (hoy hay candidatos en D-22). Borrar sin depreciación previa rompe a los llamantes silenciosamente |
| Versión de NitroUI | La verdad de versión y parches vive en `docs/patches.md` (ver D-23); ningún subdoc del DS afirma otra versión |

### Changelog

| Fecha | Cambio |
| --- | --- |
| 2026-12-23 | Pulido del DS: D-01 y D-15 marcadas como resueltas en `05-quality.md`, `colors.scrim` actualizado en `01-foundations.md` (uso real en `PopupMenu`, `QuickAddFab` e `InboxActionSheet`), y documentadas `KeyValueRow` y la excepción `ChatComposer` (`TextInput` directo) en `02-primitives.md`. |
| 2026-12-23 | Actualización de drift confirmado en D-02, D-04, D-05 y D-13 (marcadas como resueltas en §5) y en `01-foundations.md` (`radii.default` en `TransferPreview.tsx:226`, D-02/D-05). Sin cambios en código desde esta tarea. |
| 2026-12-13 | Dirección visual de Mi moto y Simulaciones en el índice, las guías 01–05 y `AGENTS.md`. Criterios de composición, ejemplos y revisión visual. Sin cambios en la app. |
| 2026-12-11 | Split del DS monolítico (`.agents/design-system.md` en `HEAD`) en índice + `01`–`05`, sincronizado con primitivas y features reales. Nacen como huecos declarados: reduced motion (§2), orden de foco (§1), tono/terminología/i18n (§3), marca/logo/splash (§4). Se crea este registro de deuda (D-01…D-24) verificado con grep/lectura |
| _AAAA-MM-DD_ | _Formato para futuras filas: fecha, qué cambió en código/docs y qué subdocumento se tocó_ |

## 7. Verificación de cambios UI

### Revisión visual por tarea

| Comprueba | Criterio de aceptación |
| --- | --- |
| Primera lectura | Se puede decir qué ocurre, qué importe o estado importa y cuál es la siguiente acción. En un selector se reconocen las opciones sin abrirlas. |
| Continuidad | Los datos relacionados comparten fondo y ejes. Las curvas superiores conservan detrás el color de la cabecera, incluso al desplazar la vista. Cada borde o panel delimita algo que se entiende mejor separado. |
| Iconos y controles | Se distingue qué se puede abrir, editar o seleccionar. Los iconos sin texto tienen nombre accesible. El estado seleccionado se reconoce sin depender del color. |
| Contenido extremo | Prueba un nombre de dos líneas, un importe como `$1.234.567.890` y escala de fuente 1,3. Se leen todos los dígitos y las acciones siguen disponibles. |
| Cambios de estado | Compara claro y oscuro. Cuando aplique, contrasta vacío, normal, urgente y resuelto. Cambian mensaje y acción sin perder el contexto. En Mi moto, «Dinero listo» debe seguir distinguiéndose de «Pagado». |
| Interacción | En un sheet, prueba editar con teclado, cerrar, volver y abrir el detalle. El importe exacto y el resultado concuerdan, el teclado deja accesible la acción y ninguna hoja anterior tapa el destino. |

### Verificación técnica

| Comprobación | Comando / dónde |
| --- | --- |
| Tests (incluye el contrato de UI: `tests/e2e/tier1_ui_contracts.test.ts` verifica tokens, imports prohibidos y claves `layout`/`style` permitidas contra las fuentes) | `bun test` |
| Tipos | `bun run typecheck` |
| QA en dispositivo para movimiento, sheets y sidebar | Protocolo local en `AGENTS.md` (sección Argent): lock por serial (`bun run device:lock acquire`) y `bun run argent:guard` antes de cada bloque de UI; flujos base en `.argent/e2e/` y skill `sanquincena-device-qa`. Sin lock propio no se toca el dispositivo |
| Checklist de entrega | La lista completa vive en [03 Patrones](03-patterns.md) §«Reglas para agentes» (checklist previo a entregar UI, heredera de §6.4 del DS viejo); aquí no se repite |

Antes de dar por bueno un cambio que toque este documento: cada fila nueva del registro §5 debe llevar ruta real comprobada ese día, y cada hueco nuevo debe declararse como hueco —nunca como guía que el código aún no cumple—.
