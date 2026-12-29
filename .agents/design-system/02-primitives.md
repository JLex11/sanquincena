# DS · 02 Primitivas
> Alcance: contratos de las primitivas de `src/components/ui/` y `src/components/MoneyInput.tsx` — props reales, geometría y reglas verificables en la firma. Patrones de pantalla: [03](03-patterns.md); detalle de movimiento: [motion](../motion.md); deuda de accesibilidad: 05.
> Fuentes: `src/components/ui/index.ts`, firmas en `src/components/ui/*.tsx|ts`, `src/components/MoneyInput.tsx`, `src/theme/tokens.ts` (radios), `src/navigation/RootNavigator.tsx` (opciones de sheet); conteos de uso por `grep` sobre `src/` el 2026-12-11.
> Relacionados: [índice](../design-system.md) · [01 Fundamentos](01-foundations.md) · [03 Patrones](03-patterns.md) · [motion](../motion.md)

## Reglas transversales

- **Importar desde el barrel** `src/components/ui` (`index.ts`). Excepciones reales: `MoneyInput` vive fuera del barrel (`src/components/MoneyInput`, 23 imports); `useAccessibility` y `usePressFeedback` **no** se exportan desde el barrel (ruta directa obligada); `useDisclosureChevron`, `useValuePulse` y `useMenuRowEntrance` **sí** están en el barrel; `QuickAddRow`/`QUICK_ADD_ACTIONS`/`QuickAddMenuSurface`/`MenuSurface`/`GlassBackdrop`, `FieldActionMenuHost`, `floatingHeaderLayout.ts` y `sidebarGesture.ts` son internos, no públicos.
- **Si existe primitiva, se usa.** Prohibida la copia local con otro estilo (botón propio, campo propio, menú propio) cuando la primitiva cubre el caso.
- **Primitiva nueva = ficha aquí en el mismo cambio**, con props copiadas de la firma real y conteo de uso real; si el uso es escaso, se dice.
- **`layout`/`style` son de paso** en casi todas: la primitiva los mezcla sobre su geometría base; el llamante no debe redefinir radio, fondo semántico ni altura de la primitiva por esa vía.

### Deuda menor de imports (verificado 2026-12-11, sin prohibir de más)

| Ruta | Líneas de import en `src/` |
|---|---|
| Barrel `components/ui` | 97 |
| Directa `components/ui/X` | 64 |

- La mayoría de directas son los dos hooks **no exportados** por el barrel: `useAccessibility` ≈39 ocurrencias y `usePressFeedback` ≈21. Ahí la ruta directa no es deuda evitable: es la única vía hoy. (`useDisclosureChevron` sí está en el barrel —`index.ts:88`—; su único import directo, en `BandejaItemCard`, sí es deuda evitable.)
- Deuda menor real: `ProgressBar` (4), `Button` (1: `MoneyInput.tsx`) importado directo existiendo en el barrel, y `QuickAddFab` (1, el overlay de `src/quickadd/`).

---

## Superficies y acciones

### Elegir la pieza más sencilla

| Necesidad | Composición recomendada |
|---|---|
| Leer un resultado y entender qué lo cambia | Etiqueta breve, cifra dominante y contexto sobre el mismo fondo. Coloca la comparación junto al resultado y la acción principal en un `Button`. |
| Recorrer datos relacionados | Comparte el margen lateral. Alinea nombres al inicio e importes al final. Usa `SettingsRow` para ajustes compatibles y `ProgressBar` para avance. Añade un divisor tenue solo donde la separación resulte ambigua. |
| Reconocer una categoría o una acción | Usa `Icon` de `src/assets/icons`. El fondo tonal distingue categorías en el selector. En filas de edición basta el icono simple. Reserva el lápiz para editar, el signo más para añadir y el chevron para abrir o desplegar. Un botón de solo icono requiere nombre accesible y área táctil de 44×44 como mínimo. |
| Cambiar entre opciones visibles | Usa `SegmentedControl` con `fullWidth` y `tonal` para secciones, o `inset` para modalidades de un mismo cálculo. Si las etiquetas se truncan o cada opción necesita una explicación, usa `SelectField`. |
| Ajustar un parámetro | Muestra el valor actual en la fila. Ofrece edición exacta en `MoneyInput` para COP, incluso cuando haya deslizador. Agrupa los campos relacionados con `FormChapter`. |
| Separar una unidad independiente | Usa `Card` cuando el conjunto tenga sentido por sí solo, como una oferta que se compara con otra. Un título y sus filas suelen bastar para una sección. |

### Referencias locales y posibles extracciones

`ConnectedSurface` e `IconTile` están implementados en [TabSurface](../../src/components/ui/TabSurface.tsx) con importación directa. `ConnectedSurface` recibe `backdropColor`, prolonga el fondo superior y conecta el contenido con radio superior de 28 e inset de 20. `IconTile` recibe `icon` y `warning` opcional. Usa `movementIcon` para identificar el mismo movimiento en las tres pestañas. Los demás nombres de la última columna son propuestas.

### Importes y distribución

- `PlanAmount` ajusta la escala de un importe según su longitud y la escala del sistema. `PlanLine` alinea icono, texto, importe y acción. Ambos viven en `ui/PlanSummary`.
- `AllocationRow` muestra un aporte editable con `MoneyInput` en línea, lápiz para enfocar el campo y selector opcional en el nombre. En texto grande o con importes largos coloca el campo debajo del nombre. `AllocationTotal` cierra la distribución con una línea y el saldo.
- `SettingsRow tonal` y `SelectField icon` usan un icono tonal y una segunda línea para el valor. Los desplegables conservan el menú anclado.
- `KeyValueRow` (`src/components/ui/KeyValueRow.tsx`, exportada en `src/components/ui`) consolida las filas etiqueta–valor antes duplicadas en las 4 hojas de nómina (`LiquidacionSheet`, `PrestacionDetalleSheet`, `SalarioNetoSheet`, `VacacionesSheet`), respetando tokens de tipografía y cifras tabulares en montos.

| Referencia local | Qué se puede compartir | Posibles nombres |
|---|---|---|
| [Mi moto](../../src/screens/vehicle/MiMotoScreen.tsx), `MotoAporte` y [ScenarioResult](../../src/screens/resumen/ScenarioResult.tsx) | Jerarquía de la respuesta y transición entre cabecera y contenido cuando hay cambio de fondo | `HeroSection`, `ConnectedSurface` |
| [MotoSectionTitle, MotoDivider y MotoListRow](../../src/screens/vehicle/MotoListRow.tsx), [ScenarioRow](../../src/screens/resumen/ScenarioRows.tsx) | Título con acción, divisor, distribución de la fila e icono opcional sobre fondo tonal | `SectionHeader`, `SectionDivider`, `ListRow`, `IconTile` |
| [MotoAmount y SavingsDue](../../src/screens/vehicle/MotoSavingsCards.tsx), [MetricRows](../../src/screens/resumen/WhatIfSheet.tsx) | Pares de etiqueta y valor, progreso y texto de cobertura | `ValueRow`, `ProgressRow` |
| [ScenarioAmount](../../src/screens/resumen/ScenarioAmount.tsx) | Alternancia entre ajuste por gesto y edición exacta | `AmountControl` |

### Card

**Uso.** Delimita una unidad independiente, un control compuesto o una alerta que necesita atención propia. Conserva una superficie continua para los datos de una misma tarea. La acción principal va en `Button`.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `variant` | `surface` · `low` · `container` · `warning` · `error` (default `surface`) |
| `padding` | `number` (default `spacing.lg`) |
| `elevated` | `boolean` (default `false`) |
| `onPress` | `() => void` |
| `accessibilityLabel` | `string` — etiqueta cuando hay `onPress` |
| `viewRef` | `RefObject<ViewRef \| null>` (medir/a11y externa) |
| `layout`, `style`, `children` | paso directo |

**Reglas**

- Radio **`radii.lg` = 20** (`tokens.ts`), borde hairline 1. Corrección vs doc anterior, que decía radio 16.
- Fondos verificados: `surface`→`surface`, `low`→`surfaceContainerLow`, `container`→`surfaceContainer`, `warning`→`warningContainer` con borde `warning`, `error`→`errorContainer` con borde `error`.
- Si una lista completa necesita tarjeta, usa `padding={0}` cuando las filas ya tengan margen interno. Evita anidar tarjetas. El límite de dos niveles en composiciones existentes admite un panel interno `low` o `container`.
- `elevated` añade sombra `0/2/8` vía `safeBoxShadow`; sin `elevated` no hay sombra.
- **`onPress` sin `accessibilityLabel` deja la tarjeta sin nombre accesible** (trampa real): internamente llama `useAccessibility(ref, onPress ? accessibilityLabel : undefined, 'button', …)` y ese hook no configura nada sin etiqueta. Regla: `Card` presionable exige `accessibilityLabel`. Deuda registrada → 05.
- Sin `onPress` no se adjunta recognizer (uno deshabilitado robaría el gesto a botones hijos); escala de presión con `onPress`: `0.985`.

### Button

**Uso:** toda acción táctil. Una CTA `primary` por bloque.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `title` | `string` (opcional si hay ícono) |
| `onPress` | `() => void` — **requerida** |
| `variant` | `primary` · `secondary` · `subtle` · `tonal` · `destructive` · `destructiveGhost` · `ghost` · `icon` (default `primary`) — **8 variantes** |
| `size` | `sm` · `md` · `lg` (default `md`) |
| `disabled` | `boolean` (default `false`) |
| `accessibilityLabel`, `accessibilityIdentifier` | etiqueta / id de test |
| `leftIcon`, `rightIcon` | `ReactNode` |
| `fullWidth` | `boolean` (default `false`) |
| `layout`, `style` | paso directo |

**Reglas**

- Radio `full`. Alturas: `sm`/`md` = `minHeight` 44, `lg` = 48; variante `icon` = **44×44 fijo** (ignora `size`). Corrección vs doc anterior: faltaba `destructiveGhost` (sin fondo, texto `error`).
- `icon` (o cualquier botón sin `title`) exige `accessibilityLabel`: el fallback es `accessibilityLabel ?? title`; sin ninguno, `useAccessibility` no configura nombre. Ícono 18 en otros contextos no aplica aquí: el nodo lo aporta el llamante.
- `disabled` → opacidad `0.45` e interacción desactivada.
- **Sin estado `loading`**: no existe prop en la firma. Patrón busy externo: `disabled={busy}` + resultado en `Card`/`Text` (ver [03](03-patterns.md)).
- Tonos verificados: `destructive` = fondo `surfaceContainer` + texto `error` + borde; `destructiveGhost` = sin fondo ni borde, texto `error`; `ghost` = sin fondo, texto `primary`; `tonal` = `primaryContainer`/`onPrimaryContainer`.
- Escala de presión: `0.96`. Texto a 1 línea; `sm` usa `labelMd`, `md`/`lg` usan `labelLg`.

### Badge

**Uso:** etiqueta corta de estado/categoría/metadato, sin interacción. Nunca sustituye un botón, nunca más de una línea.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `label` | `string` — **requerida** |
| `tone` | `neutral` · `primary` · `warning` · `error` (default `neutral`) |
| `size` | `sm` · `md` (default `sm`) |
| `tabular` | `boolean` (default `false`) — solo si contiene un monto |
| `layout`, `style` | paso directo |
| `tokens` | `ThemeTokens` pre-resueltos (uso interno: filas recicladas sin suscribir al tema) |

**Reglas**

- Radio `radii.sm` (6), texto 1 línea. Fondos: `neutral`=`surfaceContainer`, `primary`=`primaryContainer`, `warning`=`warningContainer`, `error`=`errorContainer`, con su par `on*Container` (salvo `neutral`: `onSurfaceVariant`).
- `tabular` aplica `fonts.tabularBold`; sin monto, no tabular.
- El tono debe coincidir con el significado (`warning` advertencia, `error` vencido/negativo).

### AnimatedBadge

**Uso:** badge que aparece, desaparece o cambia de valor **en el lugar** (conteos, estados). Se renderiza siempre y se controla por props; alternar con un ternario pierde la salida.

**Props clave**

| Prop | Tipo / default |
|---|---|
| (todas las de `Badge`) | hereda `label`, `tone`, `size`, `tabular`, … |
| `visible` | `boolean` (default `true`) |
| `pulseValue` | `unknown` — pulso al cambiar estando visible |
| `enterOnMount` | `boolean` (default `false`) — anima también el primer montaje |

**Reglas**

- Entrada: escala `0.82` → spring `stateChange`/`0.85`. Salida: escala `0.8` + opacidad 0 (`surfaceExit`), desmonta tras `surfaceExit + 30 ms`.
- Pulso: `1.12` vía `useValuePulse`, solo si ya está montado, visible y con entrada terminada.
- Uso real escaso: **1 JSX** en `src/` (`CaptureSection.tsx`). No es el badge por defecto: es para aparición/pulso en sitio.

---

## Selección y switches

### SegmentedControl

**Uso:** selector exclusivo con opciones cortas visibles a la vez. Convive con los chips de campo (`compactQuickActions` en `TextField`/`MoneyInput`); ninguno está declarado ganador — elegir según contexto (segmentos paralelos de un vistazo vs. atajos dentro de un campo).

**Props clave** (genérico `<T extends string>`)

| Prop | Tipo / default |
|---|---|
| `options` | `ReadonlyArray<{ value: T; label: string; icon?: IconName }>` |
| `variant` | `pill` por defecto. En Simulaciones, `inset` usa una pista de 48, radio 14, selección interior de 40 con borde fino y texto `primary`. En Mi moto, `tonal` usa una pista sin borde y segmentos de al menos 44 con texto activo `primary`. |
| `value` | `T` |
| `onChange` | `(value: T) => void` |
| `fullWidth` | `boolean` (default `false`) |
| `layout`, `style` | paso directo |

**Reglas**

- **Sin `disabled`** en la firma: hoy no se puede deshabilitar un control ni una opción.
- La variante compacta `pill` usa pista `surfaceContainer`, radio `full`, padding 3, gap `xs` y segmento de altura mínima 38. Mantén esta excepción en sus usos existentes.
- Con `fullWidth` y varias opciones, un indicador se desliza entre segmentos. La primera colocación es inmediata. Sin `fullWidth`, el segmento seleccionado pinta su propio fondo. La variante `inset` delimita la selección con borde fino.
- Cada opción se anuncia con su estado (`«{label}, seleccionado»`, rol `button`); no añadir check manual. Cambio de valor emite `hapticSelection`. Si una opción lleva `icon`, se pinta con `filled={selected}` (con fallback outline en iOS cuando no hay SF Symbol relleno).
- Sin límite de cardinalidad en tipos ni en código (nada de “2–4” impuesto); no inventar un máximo en el llamante.
- **Realidad de uso (verificado 2026-12-11): 27 JSX** en `src/` (formularios, filtros, asistente, onboarding). Discrepa del encargo inicial de este documento (~3): manda la fuente.

### ToggleSwitch

**Uso:** interruptor de efecto inmediato (sin «Guardar» detrás). Si requiere guardar, es un campo de formulario.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `value` | `boolean` — requerida |
| `onValueChange` | `(next: boolean) => void` — requerida |
| `disabled` | `boolean` (default `false`) |
| `label` | `string` — texto visible a la izquierda |
| `accessibilityLabel` | `string` — nombre accesible (fallback: `label`) |
| `layout` | paso directo (no hay `style`) |

**Reglas**

- Track 48×28 con padding 3, radio `full`; thumb 20×20 que viaja 20 con spring `0.22`/`0.85`. Encendido: track/thumb `primary`/`onPrimary`; apagado: `surfaceContainerHigh`/`surface`.
- Fila mínima de 44 (con o sin `label`). `disabled` → opacidad `0.45`, sin interacción ni háptico.
- El nombre accesible es `accessibilityLabel ?? label`: **sin ambos, el switch queda sin nombre** (`useAccessibility` no configura sin etiqueta). En filas densas (p. ej. onboarding, lista de inclusiones) pasar `accessibilityLabel` con el efecto completo aunque no haya `label` visible.
- Si hay `label` visible, debe nombrar el efecto completo («Incluir arriendo en la proyección»), no solo el estado.

### SelectField (sin ficha previa — añadida 2026-12-11)

**Uso:** fila etiqueta + selector compacto para listas de opciones excluyentes que no deben ocupar ancho permanente (rangos, bolsillos, plazos). La lista solo ocupa altura mientras está abierta.

**Props clave** (genérico `<T extends string>`)

| Prop | Tipo / default |
|---|---|
| `label` | `string` — **requerida** |
| `options` | `ReadonlyArray<{ value: T; label: string; detail?: string }>` |
| `value` | `T` |
| `onChange` | `(value: T) => void` |
| `onOpen` | `() => void` opcional. Permite quitar el foco del campo activo antes de desplegar el menú. |
| `accessibilityLabel` | `string` (fallback: `label`) |
| `hint` | `string` |
| `layout` | paso directo |

**Reglas**

- Sin `error` ni `disabled` en la firma: solo `hint` en `bodySm`.
- Internamente reutiliza `QuickActionTrigger` (`highlightActive={false}`) + `QuickActionMenu`; el disparador anuncia «`{label}: {selección}. Abrir opciones`».
- Cuándo frente a `SegmentedControl`: si las opciones deben verse todas a la vez y son cortas → `SegmentedControl`; si la lista es larga, tiene `detail` por opción o vive en una fila etiqueta–valor → `SelectField`. Uso real: 14 JSX (WhatIf, bolsillos, nómina, prima).

---

## Campos de formulario

### TextField

**Uso:** texto, fechas y números no monetarios. Para dinero: `MoneyInput`, nunca `TextField`.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `value`, `onChangeText` | `string`, `(text: string) => void` — requeridas |
| `label`, `placeholder`, `hint`, `error`, `suffix` | `string` |
| `keyboardType` | `FieldKeyboardType` (default `'default'`) |
| `onBeforeTextChange` | `(edit: TextInputEdit) => string` — sanitizar al escribir |
| `multiline` | `boolean` (default `false`) |
| `minHeight` | `number` (default: 48; multilínea: 160) |
| `accessibilityLabel`, `accessibilityIdentifier` | a11y (fallback: `label`) |
| `syncFromProp` | `boolean` (default `true`) |
| `dimmed` | `boolean` (default `false`) — ver regla |
| `quickActions` | `ReadonlyArray<FieldQuickAction>` |
| `quickActionIcon` | `IconName` |
| `quickActionLabel` | `string`, texto del selector sin opción activa. Por defecto «Atajos». |
| `compactQuickActions` | `boolean` (default `false`) — chips en línea bajo el campo |
| `onQuickActionsOpenChange` | `(open: boolean) => void` |
| `inputRef` | ref al input nativo; `layout` |

**Reglas**

- Contenedor: fondo `surfaceContainerLow`, radio `radii.md` (12), borde `error` si hay error o `outlineVariant` si no. Altura de input: 44 (multilínea: `max(120, minHeight − 8)`).
- **El error reemplaza al hint** (nunca conviven): `bodySm` en `error`; el hint va en `onSurfaceVariant`.
- **`dimmed` ≠ `disabled`**: solo aplica opacidad `0.55` al raíz. No existe prop `disabled` en la firma; el campo sigue editable. No usar `dimmed` como sustituto de bloquear la entrada.
- `onBeforeTextChange` es el único punto de sanitización al escribir (ver `formSanitizers`); no validar solo al guardar.
- `quickActions`: sin compactar abre `QuickActionMenu` anclado al disparador; dentro de un sheet lo flota `FieldActionMenuHost` sin cambiar el alto del formulario, fuera cae al panel inline. Con `compactQuickActions`, los atajos son botones `sm` (`tonal` si activo, `subtle` si no) bajo el campo. Los atajos son opcionales: nunca la única vía de entrada.
- Rol accesible `text` con nombre `accessibilityLabel ?? label`.
- **Excepción intencional de `TextInput` directo:** `src/screens/assistant/components/ChatComposer.tsx` usa `TextInput` nativo directamente (en lugar de `TextField`) para el composer conversacional por su geometría integrada con adjuntos, envío y crecimiento multilínea. No extender esta excepción a formularios estándar.

### AmountSlider

Para compartir un campo de monto existente, pasa su ref en `externalInput`. El control oculta su editor interno y limita el arrastre a `suggestedMax`. El campo conserva la edición exacta y sus validaciones. Sin esa ref, el deslizador incluye su editor y amplía el rango según el importe.

### MoneyInput

**Uso:** montos COP. Importar desde `src/components/MoneyInput` (no está en el barrel `ui`).

**Props clave**

| Prop | Tipo / default |
|---|---|
| `value`, `onChangeValue` | `number` (entero COP), `(amount: number) => void` — requeridas |
| `label`, `hint`, `error`, `placeholder` | `string` (`placeholder` default `'0'`) |
| `maxDigits` | `number` (default **12**) |
| `initialEmptyIfZero` | `boolean` (default `true`) |
| `autoFocus`, `hideClear` | `boolean` (default `false`) |
| `inline` | `false` por defecto. Para filas que ya aportan superficie y etiqueta. Mantiene el prefijo y omite borde, fondo y sufijo COP. |
| `dimmed` | `boolean` (default `false`) |
| `quickActions`, `compactQuickActions`, `onQuickActionsOpenChange`, `quickActionsResetKey` | como `TextField` |
| `accessibilityIdentifier`, `layout` | a11y / paso directo |
| `ref` | `MoneyInputHandle`: `setAmount(n)`, `focus()`, `blur()`, `nativeInput` |

**Reglas**

- Entero de COP sin centavos: tecleo siempre numérico, `onBeforeTextChange` recorta a `maxDigits` vía `applyCopTextEdit` y el valor se parsea con `parseCopDigits`. Formato y saneamiento viven en `domain/format`; no duplicarlos en pantallas.
- Prefijo `$` en `tabularBold`, sufijo `COP` en `labelMd`. Contenedor 48, radio `md`, input de 44.
- Botón de limpiar 44×44 (escala de presión `0.9`), visible solo con `value > 0`, sin `hideClear` y **sin `dimmed`**; su nombre accesible es «Limpiar {label}» o «Limpiar monto».
- `dimmed`: opacidad `0.55` y oculta limpiar; **no deshabilita** el campo (no hay prop `disabled`). Error reemplaza hint, igual que `TextField`.
- No pasar `font` ni tipos de teclado al input nativo: la firma no los acepta y el teclado se fuerza a numérico internamente.

### SettingsRow (sin ficha previa — añadida 2026-12-11)

**Uso:** fila de ajustes en Perfil y sheets de configuración: ícono + título (+ subtítulo) y, al final, valor con chevron, switch, o ambos.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `title` | `string` — **requerida** (2 líneas máx.) |
| `icon` | `IconName` (20×20) |
| `subtitle` | `string` (hasta 2 líneas para que se lea el efecto del ajuste) |
| `value` | `string` — valor actual antes del chevron/switch, p. ej. `3 activos` |
| `destructive` | `boolean` (default `false`) — ícono y título en `error` |
| `isLast` | `boolean` (default `false`) — omite el divisor inferior |
| `onPress` | `() => void` — hace presionable **solo el área del título** |
| `switchValue`, `onSwitchChange` | par del `ToggleSwitch` final (solo con ambos) |
| `switchAccessibilityLabel` | `string` (fallback: `title`) |

**Reglas**

- Sin `disabled`, sin `layout` ni `style` en la firma.
- El área de título mide `minHeight` 44 dentro de padding `lg`/`md`; con `onPress` aparece chevron y el nombre accesible es «`{title}. {value}. {subtitle}`» (rol `button`).
- Con switch y `onPress` conviven: el chevron y el toque viven en el título; el switch manda en su borde final. No ampliar el toque al switch entero.
- Divisor de 1 px `outlineVariant` con margen `lg` salvo `isLast`.
- Uso real masivo en Perfil: 15 JSX `<SettingsRow` en 5 archivos (20 líneas contando imports; ver 04 §11) (`PerfilTab`, `PreferenciasTab`, `CapturaTab`, `BancosSheet`, `MensajesSheet`).

### ProgressBar (sin ficha previa — añadida 2026-12-11)

**Uso:** progreso fino en metas, presupuestos y onboarding (ancho completo de su contenedor).

**Props clave**

| Prop | Tipo / default |
|---|---|
| `value` | `number` 0..1 — **requerida**; fuera de rango se recorta, no finito → 0 |
| `height` | `number` (default 6) |
| `tone` | `primary` · `warning` · `error` (default `primary`) |
| `animated` | `boolean` (default `true`); usar `false` para cambios continuos |
| `layout` | paso directo |

**Reglas**

- Track `outlineVariant`, relleno `primary`/`warning`/`error` según `tone`, radio `full`, `overflow` oculto.
- El primer valor se pinta directamente; cambios posteriores interpolan el ancho durante `motion.stateChange` con rAF, cancelando el frame anterior. No confundir con `RepaymentSplitBar`, estática a propósito.
- **Sin rol ni valor accesible propios**: el componente no llama `useAccessibility`. El llamante anuncia el porcentaje con texto (p. ej. una fila de label+valor en tabular), no se la atribuyas a la barra.
- Uso real: 8 JSX (metas, presupuestos, hoy, onboarding).

### Avisos de estado

- `InlineNotice`: mensaje requerido, tono `neutral`/`success`/`error`, acción y `layout` opcionales; el mensaje entra con `EnteringView`. Su propietario controla el tiempo y descarte.
- `TransientNotice`: aviso con `visible`, mensaje y acción opcional; conserva la superficie durante `surfaceExit` y cancela la salida al reabrir. El propietario controla expiración y conserva el mensaje durante la salida. No anuncia automáticamente cambios al lector de pantalla; `RecordingNotice` los anuncia desde su host.
- `SettingsRow` acepta `expanded` para identificar una sección desplegable y animar su chevron. La selección de tema en Preferencias difiere el repintado durante una ventana temporizada y aplica cualquier selección pendiente al cerrar o desmontar.

### AdvancedOptions (sin ficha previa — añadida 2026-12-11)

**Uso:** disclosure de campos opcionales dentro de sheets, para que lo esencial no compita con el detalle.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `children` | `ReactNode` — **requerido** (solo se monta expandido) |
| `title` | `string` (default `'Opciones avanzadas'`) |
| `summary` | `string` — línea secundaria del encabezado |
| `defaultOpen` | `boolean` (default `false`) |
| `openWhen` | `boolean` (default `false`) — fuerza abierto (p. ej. error en campo oculto) |
| `onExpandedChange` | `(open: boolean) => void` |

**Reglas**

- Encabezado `minHeight` 44, fondo `surfaceContainerLow`, radio `md`; título `labelMd`, resumen `labelSm` (1 línea).
- Chevron con `useDisclosureChevron`; nombre accesible «`{title}{, summary}, expandido|contraído`» con estado expandido en rol `button`.
- `openWhen` manda sobre el cierre manual mientras sea `true`. Escala de presión del encabezado: `0.99`.
- Colapsado, los hijos **no se renderizan** (no es un `display:none`).

### RecurrenceSuggestionRow (sin ficha previa — añadida 2026-12-11)

**Uso:** sugerencia inline de baja prioridad dentro de un formulario (nunca flota ni roba foco). Ficha corta: uso real escaso.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `title`, `detail` | `string` — requeridas |
| `onAction` | `() => void` — requerida |
| `actionLabel` | `string` (default `'Usar'`) |
| `onDismiss`, `dismissLabel` | descarte opcional |
| `compact` | `boolean` (default `false`) — padding y `detail` a 1 línea |

**Reglas**

- Se apoya en `Card variant="low"`: ícono `sparkle` en círculo de 28 `primaryContainer`.
- Acción: `Button ghost sm`; descarte: `Button icon` con nombre por defecto «Descartar sugerencia de {title}».
- Uso real: 2 JSX, ambos en movimientos (`MovimientoFormSheet`, `MovimientosYBolsillosScreen`). Está en el barrel, pero hoy es interna de ese flujo.

### QuickActionRow / QuickActionTrigger / QuickActionMenu (sin ficha previa — añadida 2026-12-11)

**Uso:** filas y disparadores de los menús de atajos rápidos de campo (`TextField`, `MoneyInput`, `SelectField`). Fichas cortas: son piezas internas de campo, no controles de pantalla.

**Props clave**

| Pieza | Props |
|---|---|
| `QuickActionRow` (no en barrel) | `action: FieldQuickAction`, `index: number`, `onSelect(action)` |
| `QuickActionTrigger` (barrel) | `actions`, `open`, `onToggle`, `accessibilityLabel?`, `highlightActive` (def. `true`), `icon?`, `inline` (def. `false`), `showActiveLabel` (def. `true`), `triggerRef?`, `layout?` |
| `QuickActionMenu` (barrel) | `actions`, `open`, `onSelect`, `onDismiss?`, `anchorRef?`, `layout?` |
| `FieldQuickAction` (tipo, barrel) | `{ label; detail?; active?; disabled?; onPress }` |

**Reglas**

- `QuickActionRow`: fila `minHeight` 44, radio `md`, entrada escalonada (`useMenuRowEntrance`), check de 14 si `active`. Ojo: la fila **ignora `action.disabled`** (sin atenuar ni bloquear) — el tipo lo permite, la fila no lo aplica.
- `QuickActionTrigger`: alto 44 (32 si `inline`, dentro de un campo de 48); texto del activo o «Atajos»; escala `0.95`; chevron de disclosure; nombre por defecto «Abrir opciones».
- `QuickActionMenu`: con host presente (todo sheet, vía `SheetFormLayout`→`FieldActionMenuHost`) delega y no pinta nada inline; sin host, panel `PopupMenu` opaco (`surface`, radio `lg`, origen `top-right`). El host espera a que el teclado cierre (`keyboardInset === 0`) antes de medir, ancho 248 acotado, y si no cabe limita el alto con scroll y fundidos superior/inferior. El panel del host usa `MenuSurface` (cristal iOS 26, blur vivo Android 12+ con el formulario como fuente, fallback translúcido) y conserva el `PopupMenu` exterior como animador.
- `FieldActionMenuHost` no está en el barrel: lo monta `SheetFormLayout`; no montar hosts propios en pantallas.

---

## Estados vacíos y sheets

### EmptyStateCard

**Uso:** tarjeta centrada para colecciones vacías. No es para errores (eso es `Card` `warning`/`error`). El onboarding actual no la usa: es un wizard con Cards (ver 04 §12).

**Props clave**

| Prop | Tipo / default |
|---|---|
| `title`, `description` | `string` — requeridas |
| `primaryAction` | `{ label: string; onPress: () => void }` |
| `secondaryAction` | `{ label: string; onPress: () => void }` |
| `icon` | `ReactNode` aportado por el llamante |
| `layout` | paso directo |

**Reglas**

- `Card surface` con padding `xl`; ícono dentro de círculo de 48 en `primaryContainer` (la primitiva no impone el tamaño del ícono: lo aporta el llamante).
- Como máximo **una primaria + una secundaria** (la firma solo admite esos dos huecos), ambas `fullWidth` y apiladas (`primary`, luego `secondary`).
- El texto explica qué falta y qué hacer, sin culpar al usuario.

### Formularios y pasos

- `FormChapter` recibe solo `title`, sin numeración. Agrupa campos consecutivos sin crear una pantalla por sección.
- En sheets, `useSheetDraft(key, values, restore)` conserva los campos editados al desmontar, solo en memoria del proceso. Usa una clave estable por formulario y entidad. Pasa `recovery` al layout para ofrecer «Recuperar borrador» y «Descartar» al volver. Llama a `clearDraft()` tras guardar o eliminar. La recuperación solo actualiza campos locales. Reserva `useSheetBack` para navegación interna u operaciones en curso. El aviso de `useDiscardGuard` queda en el onboarding de pantalla completa.
- `DangerAction` recibe `title`, `onConfirm` y `disabled?`. Sitúalo al final de la zona afectada. Solo el segundo toque confirma.
- `SheetStepper` recibe `pages` con título y contenido, `recovery` opcional, `validate(index)`, `onClose`, `saveLabel`, `onSave` y una `subview` opcional. Usa índices desde cero. Al guardar vuelve a validar en orden. Si falla el guardado, devuelve el índice que debe revisarse. `StepPage` anima la entrada vertical y conserva los campos montados. Con `fitToContent`, Prestaciones comparte un solo `ScrollView` y mide únicamente el paso activo. En altura fija, cada paso conserva su desplazamiento.
- `MoneyInput.onEmptyChange` distingue un campo vacío de un cero escrito aunque ambos representen el mismo importe.
- `MoneyInput.accessibilityLabel` permite aclarar el propósito del monto en el lector de pantalla. Si se omite, usa la etiqueta visible.

### SheetHeader + SheetFormLayout

**Uso:** contenedor obligatorio de todo sheet modal (título, scroll, teclado, footer). Prohibido construir sheets con `View` + `ScrollView` propios.

**Props clave — `SheetFormLayout`**

| Prop | Tipo / default |
|---|---|
| `title` | `string` — requerida |
| `subtitle`, `closeLabel`, `rightAction`, `leftAction` | como `SheetHeader`. Título y subtítulo centrados entre dos espacios de 44 dp, sin separador inferior. |
| `showFooterDivider` | `boolean` (def. `true`). Independiente de las acciones de cabecera. |
| `onClose` | `() => void` — **requerida** |
| `showGrabber` | `boolean` (def. `false`) |
| `respectSafeAreaTop` | `boolean` (def. `false` vía layout; `true` en `SheetHeader` suelto) |
| `footer` | `ReactNode` |
| `footerPlacement` | `'inline'` · `'fixed'` (default `'inline'`) |
| `compactWhenKeyboardOpen` | `boolean` (default `true`) |
| `bottomInset`, `keyboardInset` | `number` (insets medidos si se omiten) |
| `fitToContent` | `boolean` (default `true`: el sheet nativo se ajusta al contenido) |
| `remeasureKey` | `string` — disparador explícito de re-medida del detent |
| `stepPages` | `SheetStepper` mide la página activa cuando `fitToContent` está habilitado (Prestaciones). Una vista de desplazamiento por página. En las inactivas, `flex: 0` anula el 1 que trae el SDK. |
| `recovery` | Acciones opcionales de recuperación al inicio del contenido desplazable. Ocultarlas en las subvistas. |
| `children` | `ReactNode` — **requerido** |

**Props clave — `SheetHeader`**: `title` (requerida), `subtitle?`, `onClose?`, `closeLabel` (def. `'Cerrar'`), `showGrabber` (def. `false`), `respectSafeAreaTop` (def. **`true`**), `leftAction?`, `rightAction?`, `layout?`, `ref?`.

**Reglas**

- El sheet nativo ya muestra grabber (`sheetGrabberVisible` en opciones de navegación): **no activar `showGrabber`** salvo grabber dentro del contenido (36×4, `outlineVariant`).
- El cierre usa una X sin fondo a la izquierda (`ghost`, 44×44). En pasos internos `leftAction` puede sustituirla por `SheetBackButton` con `label` y `onPress`. Una acción adicional ocupa `rightAction` sin desplazar el título.
- En sheets de simulación, sitúa el resultado antes de los parámetros. Mantén la gráfica junto al dato que explica. Reserva las acciones locales, como comparar o editar, junto a su objeto.
- `footerPlacement='inline'` deja el pie al final del desplazamiento. `'fixed'` mantiene la acción sobre el teclado. Destaca una acción principal. Si hay dos botones en una fila, coloca el secundario a la izquierda. Usa `showFooterDivider={false}` cuando el espacio ya separe las acciones del contenido.
- Con teclado abierto y `compactWhenKeyboardOpen`, gaps y padding top bajan a `md`.
- **Dónde vive el radio 24:** las primitivas no lo fijan. Vive en las opciones de navegación: `sheetCornerRadius: radii['2xl']` (= 24, `tokens.ts`) en `RootNavigator.tsx` (y en el overlay de alta rápida); excepciones puntuales apagan el grabber ahí (p. ej. `ComprobanteReviewSheet`), no en la primitiva.
- Todos los sheets usan `surfaceContainerLowest` en cabecera, cuerpo y pie. En Android, mantener `colorSurfaceContainerLowest` sincronizado en ambos temas para que coincida el fondo del tirador nativo.
- `SheetFormLayout` monta internamente `FieldActionMenuHost` (menús de campo flotantes sobre el sheet).

---

## Flotantes de raíz y menú anclado

### FloatingPill

**Uso:** píldora flotante de la barra superior de raíz (superficie, acción o solo texto).

**Props clave**

| Prop | Tipo / default |
|---|---|
| `children` | `ReactNode` — requerido |
| `onPress`, `accessibilityLabel`, `accessibilityIdentifier` | opcionales |
| `surface` | `boolean` (default `true`) |
| `blurSourceRef` | `RefObject<ViewRef \| null>` opcional — origen del blur vivo Android; por defecto toma el del `FloatingHeader` por contexto |
| `disabled` | `boolean` (default `false`) — opacidad 0.45 |
| `layout` | paso directo |

**Reglas**

- Alto fijo 44 (`FLOATING_HEADER_BAR_HEIGHT`), radio `full`. Escala de presión `0.95`.
- Con superficie usa el material compartido `GlassBackdrop`: `LiquidGlassView` en iOS 26 (tinte `4D` claro / `80` oscuro), blur vivo en Android 12+ si hay `blurSourceRef` (velo `52` claro / `99` oscuro) con boost de saturación/brillo, o respaldo `${colors.surface}CC` claro / `E6` oscuro con hairline `outlineVariant`. Sin sombra.
- `surface={false}`: sin fondo, sin cristal y sin blur — así va el título del `FloatingHeader` (solo texto).

### FloatingIconButton

**Uso:** botón circular de acción en los clusters del header flotante.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `icon` | `IconName` — requerida (se pinta a 18) |
| `accessibilityLabel` | `string` — **requerida en tipos** |
| `onPress` | `() => void` — requerida |
| `accessibilityIdentifier`, `tintColor`, `disabled` | opcionales |

**Reglas**

- 44×44 vía `FloatingPill` (hereda escala `0.95`, cristal/blur y opacidad de `disabled`).
- Sin `accessibilityLabel` no compila: es `string` requerido, no opcional como en `FloatingPill` suelto.
- Dentro de `FloatingHeader` hereda el `blurSourceRef` del header por contexto; la lupa y las acciones del header muestran siempre el material.

### FloatingBackButton

**Uso:** botón circular de regreso en pantallas de detalle con `FloatingHeader`.

**Props clave:** `label` (requerida), `onPress` (requerida), `accessibilityIdentifier`, `tintColor` opcionales.

**Reglas:** 44×44 vía `FloatingPill` con superficie de cristal/blur; flecha `arrow` girada 180° a 22. Sustituye a `SheetBackButton` únicamente en `leftContent` de `FloatingHeader`; los sheets y el overlay de búsqueda siguen usando `SheetBackButton`.


**Uso:** avatar de iniciales (o ícono de usuario sin nombre) en el menú de perfil del header.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `name` | `string` — requerida |
| `size` | `number` (default 30) |
| `background` | `'container' \| 'none'` (default `'container'`) |

**Reglas**

- `background='container'` pinta el círculo `primaryContainer`; `'none'` deja el fondo a la superficie que envuelve (el avatar del `FloatingHeader` va así sobre el cristal). Iniciales/ícono `primary` en negrita: 1 palabra → 1 letra; ≥2 → iniciales de las dos primeras palabras (`getAvatarInitials`, exportada).
- Sin nombre útil: ícono `user` a `size × 0.56`. Tipografía por tamaño: ≥48 `headlineMd`, ≥34 `labelLg`, resto `labelMd`.
- **No es interactiva**: sin `onPress` ni a11y propios. La interacción la aporta quien la envuelve (el menú de perfil vive en `FloatingHeader`).

### FloatingHeader

La cabecera permanece fija sin fondo sólido. El contenido pasa por debajo de los botones, el título y los filtros hasta el borde superior de la pantalla. El degradado protege la lectura desde la barra de estado hasta los controles y se desvanece por completo `spacing.sm` después de la cabecera. Para que aparezca gradualmente al desplazarse, pasa el resultado de `useScrollingHeader()` como `scroll` al `FloatingHeader` y su método `onScroll` al `ScrollView` o `List` vertical.

**Uso:** header flotante de las pantallas raíz de tab y del asistente (vía `ChatHeader`). Va al final del árbol, sobre el scroll; nunca dentro de él.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `title` | `string` — requerida (1 línea) |
| `leftContent`, `rightContent` | `ReactNode` — acciones tras los botones propios |
| `secondaryRow` | `ReactNode` |
| `showAvatarMenu` | `boolean` (default `true`) |
| `showSidebarButton` | `boolean` (default `true`) |
| `titleMenu` | `{ accessibilityLabel; sectionLabel?; items: { id; label; icon?; selected? }[]; onSelect(id) }` |
| `search` | `{ value; onChangeText; accessibilityLabel?; placeholder?; clearAccessibilityLabel?; closeAccessibilityLabel? }` — lupa en la acción derecha y campo superpuesto en la fila del header |
| `blurSourceRef` | `RefObject<ViewRef \| null>` opcional — vista del contenido scrollable detrás del header para el blur vivo Android |

**Reglas**

- Todos los botones de acción del header usan `FloatingPill` con superficie compartida (`GlassBackdrop`): sidebar, lupa, avatar (cristal con iniciales `primary` vía `AvatarBadge background="none"`), acciones de `leftContent`/`rightContent` y `FloatingBackButton` en detalles. El título sigue sin superficie. El botón del sidebar muestra su superficie y borde siempre, independientemente del scroll.
- `blurSourceRef` debe apuntar a un `View` que envuelva **solo** el contenido scrollable de la pantalla (o `AdaptiveScrollColumns contentRef`) y nunca contener al header: `LiveBlur` no dibuja si el origen es ancestro del botón. El header la distribuye por contexto a sus botones; en Android sin fuente se cae al respaldo por esquema (`CC`/`E6`) con hairline.
- Alturas fijas, no tocar a mano: barra 44, gap superior 6, fila secundaria 40 con gap 8. Insets de contenido con `getFloatingHeaderContentOffset(insetTop, hasSecondaryRow?)` y `getFloatingBottomContentOffset(insetBottom)` (exportadas; constantes `FLOATING_HEADER_*`, `TAB_BAR_HEIGHT`=72 también en el barrel).
- Título centrado en pantalla: ambos lados reservan el inset del cluster mayor (`sideInset = max(left, right)`) vía `getFloatingHeaderTitleInsets` + `countFloatingHeaderActions` en `floatingHeaderLayout.ts` — **helpers internos, no están en el barrel**. Añadir un botón a un lado no desplaza el título; contar acciones directas (un wrapper cuenta 1).
- El botón de sidebar (izquierda, «Abrir menú de páginas») solo aparece con `showSidebarButton` **y** con provider montado (`useAppSidebar() !== null`); sin provider se oculta entero.
- Con el botón visible, el header reporta foco/pérdida de foco de ruta al sidebar para la navegación. El menú se abre con el botón; los detalles conservan el back nativo.
- `titleMenu` convierte el título en dropdown anclado (radio `radii.lg`, `MenuSurface` con `snapshotBackdrop`: cristal en iOS 26 y captura desenfocada con boost tonal de la pantalla bajo velo `${colors.surface}99` claro / `B8` oscuro en Android, fallback por esquema si la captura falla, sin sombra; `PopupMenu` exterior para la entrada y chevron ±90°). El menú de avatar (perfil + modo de color) usa el mismo tratamiento. Usar cuando hay varias vistas de la misma lista; el filtro activo va en la etiqueta del disparador y visible en la `secondaryRow`, sin chips nuevos.
- `search` añade una lupa en la acción derecha (cuenta en el inset del título) que, al abrir, oculta el título y las acciones del header y superpone en la misma fila un `MenuSurface` a ancho completo entre `pageMargin` con el mismo `PopupMenu`/`PopupScrim` y snapshot de blur; se muestra solo cuando el llamante pasa la prop. La fila lleva `SheetBackButton` (cierra), `TextField` y `×` solo cuando hay texto (sin hueco reservado), abre con foco automático, cierra con la flecha, el velo, `blur` de navegación o Back de Android (si está abierto), conserva el valor al cerrar y tiñe la lupa de `primary` con filtro activo. No se abre a la vez que `titleMenu` ni el menú de avatar.
- El asistente lo reutiliza con `showSidebarButton={false}` + `showAvatarMenu={false}` (verificado en `ChatHeader.tsx`).

### QuickAddFab

**Uso:** FAB de alta rápida de las pantallas raíz de tab. El patrón de la burbuja overlay de Android va en [03](03-patterns.md) / [04](04-features.md); aquí solo su contrato como primitiva.

**Props clave**: `docked` integra el botón de 50 en `MainTabBar`. Constantes del barrel: `QUICK_ADD_FAB_SIZE` = 56, `QUICK_ADD_CONTENT_INSET` = 68 (56 + 12). `QUICK_ADD_ACTIONS` (4, burbuja), `QuickAddRow` y `QuickAddMenuSurface` viven en el archivo pero **no** en el barrel — el overlay los importa por ruta directa.

**Reglas**

- Botón central de 50×50 con variante `ghost` e icono `onSurfaceVariant` sin fondo. La versión flotante independiente mantiene 56×56. El signo «+» rota 45° al abrir.
- El menú agrupa movimiento, comprobante y transferencia. Un divisor separa deuda y cuenta por cobrar. El panel usa `QuickAddMenuSurface` (compartido con la burbuja): radio `radii['2xl']`; en iOS 26 `LiquidGlassView` regular no interactivo con tinte `surface` al `4D` claro / `80` oscuro y sin borde visible; en Android 12+ el FAB in-app le pasa `blurSourceRef` (contenido de `AdaptiveScaffold`) y pinta blur vivo con `attachBlur` y velo `surface52` claro / `surface99` oscuro; sin blur o sin fuente, fondo `${colors.surface}` `CC` claro / `E6` oscuro con borde `outlineVariant` (la burbuja pasa `F2`, más opaco, porque flota sobre otras apps); sin sombra. El `View` exterior conserva la animación de entrada/salida. Reserva al pie el espacio del botón que rota a «×» sobre `surfaceContainer` y conserva su posición.
- La barra compartida reserva su espacio con `getFloatingBottomContentOffset`. Solo la variante flotante independiente requiere sumar `QUICK_ADD_CONTENT_INSET`.

### PopupMenu + PopupScrim (sin ficha previa — añadida 2026-12-11)

**Uso:** superficie flotante anclada a un disparador (avatar/tema, filtro del título, panel inline de campos) y su velo de cierre. Sustituye a construir menús a mano con vistas absolutas.

**Props clave**

| Pieza | Props |
|---|---|
| `PopupMenu` | `open: boolean` (req.), `layout: LayoutProps` (req.), `origin` (def. `'top-right'`), `translateZ` (def. 0), `style?`, `onClosed?`, `children` |
| `PopupScrim` | `active: boolean` (req.), `onDismiss: () => void` (req.) |
| `useMenuRowEntrance` | `(viewRef, index)` — ver §Hooks |
| `POPUP_MENU_ROW_STAGGER` | `0.018` (constante del barrel) |

**Reglas**

- Entrada desde la esquina del disparador (`origin`): escala `0.88` desplazada 18 px, spring `surfaceEnter`/`0.82`; salida a escala `0.94` y 12 px (`surfaceExit`), desmonta al terminar (+30 ms de gracia) y **recién entonces** corre `onClosed` — las acciones pesadas (p. ej. cambiar tema) esperan a `onClosed` para no tapar el cierre.
- La primitiva **no añade fondo ni sombra**: el llamante pasa `layout`/`style` (los menús actuales van sin sombra, separados por borde y scrim).
- Filas escalonadas con `useMenuRowEntrance`: `index × 0.018 s`, opacidad 0 y +6 px → `surfaceEnter`.
- `PopupScrim`: absoluto a pantalla completa, `translateZ` 10, toque = descartar, fundido con la misma entrada/salida; se desmonta al acabar la salida. Fondo **literal por esquema** (`#00000018` / `#00000040`), no el token `scrim` (`#00000066`).
- **Sin rol ni etiqueta accesible propios** en ninguna de las dos: la a11y vive en el disparador y en cada fila (cada fila usa `useAccessibility` + `useMenuRowEntrance`).

### AppSidebarProvider + useAppSidebar (sin ficha previa — añadida 2026-12-11)

**Uso:** sidebar global de páginas (ancho completo) abierto desde el `FloatingHeader` o por gesto en raíces. Aquí solo el contrato; el detalle visual/gesto vive en [03](03-patterns.md).

**Props clave**

| Pieza | Contrato |
|---|---|
| `AppSidebarProvider` | `{ children }` — único componente público del archivo |
| `useAppSidebar()` | `AppSidebarContextValue \| null`: `{ open, openSidebar(), closeSidebar(), reportFocusedRoute(routeName), reportBlurredRoute(routeName) }` |

**Reglas**

- El barrel exporta **solo** `AppSidebarProvider` y `useAppSidebar`. No existe un componente `AppSidebar` público: el panel lo renderiza el provider (montado una vez en `RootNavigator`).
- Fuera del provider, `useAppSidebar()` devuelve `null` (no lanza): `FloatingHeader` oculta su botón en ese caso.
- Panel a ancho completo (absoluto `left/right 0`; el ancho 400 es solo respaldo pre-medida). Tras la primera apertura queda montado estacionado fuera de pantalla (íconos cargados).
- Fondo translúcido: `LiquidGlassView` con tinte `surface` al 60 % si hay soporte; si no, `background` al ~95 % con respaldo rasterizado (snapshot con boost de saturación/brillo). Zoom de contenido `0.96` abierto. El botón abre el menú y el gesto lateral permite cerrarlo.
- Filas y rótulos de sección comparten el inset izquierdo `SIDEBAR_ROW_INSET` (`spacing.xl + spacing.md` = 36 dp, más los 4 dp del `ScrollViewContent`): el panel ocupa el ancho completo y el inset deja la columna de íconos dentro del alcance del pulgar derecho. Las filas se estiran hasta los bordes del panel con el mismo inset a la derecha, así toda la línea es clicable; la píldora de Perfil conserva su ancho intrínseco. El tap para cerrar queda solo en las zonas vacías del panel (franja superior y espacio bajo la lista), más el swipe a la izquierda y el back. No bajar el inset sin revisar esa ergonomía.

---

## Movimiento y entrada (piezas cortas)

### AnimatedHeight (sin ficha previa — añadida 2026-12-11)

**Uso:** colapsable por **altura real** (el contenido inferior refluye), no por transform: panel de movimientos del día y desglose del héroe en Hoy.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `targetHeight` | `number` — **requerida**; la calcula el llamante desde tokens (no se mide: algún renderer no mide hijos en contenedores colapsados) |
| `closing` | `boolean` — **requerida** |
| `onSettled` | `() => void` — al llegar a 0 cerrando o al terminar |
| `children` | `ReactNode` — **requerido** |

**Reglas**

- Contenido siempre en flujo (`flexShrink` 0) recortado con `overflow` oculto; caída ease-out cúbica por frames con duraciones `surfaceEnter` (apertura), `stateChange` (ajuste) y `surfaceExit` (cierre); epsilon 0.5.
- Sin `layout`/`style` de paso: el alto lo manda la primitiva.
- Detalle y recetas en [motion](../motion.md).

### EnteringView (sin ficha previa — añadida 2026-12-11)

**Uso:** entrada única al montar (fundido + subida), p. ej. el contenido expandido de `AdvancedOptions`.

**Props clave**

| Prop | Tipo / default |
|---|---|
| `children` | `ReactNode` — **requerido** |
| `offsetY` | `number` (default 6) |
| `layout` | paso directo |

**Reglas**

- Al montar: opacidad 0 y `translateY` a `offsetY` → `surfaceEnter`/`curve` hasta visibles en reposo. Sin animación de salida: al desmontar, desaparece.
- No usar como stagger de listas (para eso: `useMenuRowEntrance` o continua en motion).

---

## Hooks y utilidades compartidas

### useAccessibility (sin ficha previa — añadida 2026-12-11)

**Uso:** rol/etiqueta/estado accesible en cualquier `View` presionable nueva. No está en el barrel: importar de `components/ui/useAccessibility` (ruta directa obligada hoy).

**Firma:** `useAccessibility(viewRef, label, role, enabled, checked, onActivate, identifier?)` con `role: 'button' | 'switch' | 'text'`.

**Reglas**

- Sin `label` no configura nada (y limpia lo configurado si lo había): un control sin etiqueta en español queda invisible al lector de pantalla. Es la causa raíz de la trampa de `Card` con `onPress` (§Card).
- Limpia el control al desmontar (`control.clear(view)` si estaba configurado).
- Etiquetas sin la palabra «botón» y con contexto («Limpiar monto», «Descartar sugerencia de {title}»); los íconos decorativos no reciben etiqueta, la recibe el control que los contiene.
- `checked` solo tiene sentido en `switch` (y en `button` expandido de `AdvancedOptions`); en el resto se pasa `false`.

### usePressFeedback (sin ficha previa — añadida 2026-12-11)

**Uso:** retroalimentación de presión en vistas tocables (un `LongPress` de duración 0: se siente al bajar el dedo y activa al soltar). No está en el barrel (ruta directa, ≈21 imports).

**Firma:** `usePressFeedback({ onPress, enabled = true, pressedScale = 0.97, allowableMovement = 10, viewRef? })` → `{ viewRef, gestureRecognizers }`.

**Reglas**

- Escalas canónicas por primitiva (verificadas): `Button` **0.96**, `Card` **0.985**, píldoras flotantes y `QuickActionTrigger` **0.95**, `SegmentedControl` 0.97, `SettingsRow`/`QuickActionRow` 0.985.
- Dispersión real en `src/` (grep 2026-12-11): literales `.9` (×1, limpiar de `MoneyInput`), `.95` (×4), `.96` (×4), `.97` (×1), `.985` (×20), `.99` (×4, `AdvancedOptions`). **Deuda**: usos locales fuera de las primitivas que inventan su escala; al componer una fila nueva, reutilizar la escala de su primitiva análoga en vez de una nueva.
- Deshabilitado: sin recognizer y con la vista restaurada a escala 1 (incluso a mitad de presión). No combinar con `useValuePulse` sobre la misma vista (ambos escriben escala).

### useValuePulse (sin ficha previa — añadida 2026-12-11)

**Uso:** pulso único al cambiar un valor mostrado en sitio (contadores, cifras). En el barrel con su tipo `ValuePulseOptions`.

**Firma:** `useValuePulse(viewRef, { value, peakScale = 1.06, enabled = true })`.

**Reglas**

- Nunca pulsa en el primer render (filas recicladas en silencio); pulsa solo si el valor cambia después y `enabled`.
- Pulso: sube en `stateChange × 0.5` al `peakScale` y vuelve con spring (p. ej. 1.12 en `AnimatedBadge`).
- No combinar con `usePressFeedback` en la misma vista.

### useDisclosureChevron (sin ficha previa — añadida 2026-12-11)

**Uso:** rotación del chevron de disclosures (campos, opciones avanzadas). Exportado desde el barrel (`index.ts:88`); su único import directo en pantallas es deuda evitable (1, `BandejaItemCard`).

**Firma:** `useDisclosureChevron(viewRef, expanded)`.

**Reglas**

- Cerrado 90°, abierto −90°; primer render sin animación (salta al ángulo), después anima con `surfaceEnter` al abrir y `surfaceExit` al cerrar.

### useMenuRowEntrance (sin ficha previa — añadida 2026-12-11)

**Uso:** entrada escalonada de filas dentro de `PopupMenu` y menús análogos. Exportado desde el barrel (vía `PopupMenu.tsx`).

**Firma:** `useMenuRowEntrance(viewRef, index)`; stagger `POPUP_MENU_ROW_STAGGER` = 0.018 s por fila.

**Reglas**

- Cada fila entra desde opacidad 0 y +6 px en `surfaceEnter`, retrasada `index × 0.018`. El `index` es la posición en el menú, no un contador global.

### KeyboardInsetContext (sin ficha previa — añadida 2026-12-11)

**Uso:** inset de teclado medido contra la raíz a pantalla completa de la app, no contra un sheet situado encima (un sheet ajustado al contenido puede reportar 0 con el teclado abierto).

**Contrato:** `AppKeyboardInsetProvider({ children })` publica el inset; `useAppKeyboardInset(): number` lo lee (0 fuera del provider). Ambos en el barrel.

**Reglas**

- `SheetFormLayout` compone el efectivo como `max(keyboardInset ?? medido local, useAppKeyboardInset())`; en Android con `fitToContent` lo fuerza a 0 (el `ModalSheet` anima el IME nativamente).
- El composer del asistente usa su inset **local** de pantalla, nunca el de app (en Android se duplicaría) — patrón en [03](03-patterns.md).

### formSanitizers (sin ficha previa — añadida 2026-12-11)

**Uso:** saneamiento al teclear para `TextField` (vía `onBeforeTextChange`) y validación de fechas. Exporta cuatro funciones; los llamantes adaptan el objeto de edición (`TextInputEdit`) a `(previous, proposed)`.

| Función | Firma | Comportamiento |
|---|---|---|
| `sanitizeDecimalInput` | `(previous, proposed, maxDecimals = 2, maxLength = 7)` | coma→punto, un solo punto, tope de decimales; si supera `maxLength` devuelve `previous` |
| `sanitizeDayInput` | `(proposed)` | solo dígitos, máx. 2 |
| `formatIsoDateBeforeChange` | `(previous, proposed)` | construye `YYYY-MM-DD` progresivo (8 dígitos), tolera el guion al teclear/borrar |
| `isValidISODateInput` | `(value)` | formato `^\d{4}-\d{2}-\d{2}$` + fecha real (`daysBetweenISO` sin lanzar) |

**Reglas**

- No inventar sanitizadores locales en pantallas: si falta un caso, se extiende este módulo.
- `sanitizeDecimalInput` rechaza (devuelve `previous`) en vez de truncar al superar `maxLength`: el llamante no debe truncar por su cuenta.
