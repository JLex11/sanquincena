# DS · 01 Fundamentos (tokens)
> Alcance: tokens de color, spacing, radios, tipografía, fuentes y cifras, movimiento, bordes y elevación, iconografía y dark/light y glass. Valores y reglas; sin componentes ni patrones de pantalla.
> Fuentes: src/theme/tokens.ts, src/theme/fontScale.ts, src/assets/icons/catalog.ts e index.ts, src/assets/icons/Icon.tsx, src/components/ui/Card.tsx, src/components/ui/SegmentedControl.tsx, src/components/ui/PopupMenu.tsx, src/components/ui/QuickAddFab.tsx, src/quickadd/QuickAddOverlayApp.tsx
> Relacionados: [índice](../design-system.md) · [motion](../motion.md) · [02 Primitivas](02-primitives.md)

> Migración desde la versión anterior (`git show HEAD:.agents/design-system.md`, §2–§3) verificada contra el código. Si un valor de este doc no coincide con `src/theme/tokens.ts`, gana el código y se corrige el doc en el mismo cambio.

## 1. Color

35 tokens en `ThemePalette` (`src/theme/tokens.ts`), con paleta paralela `lightPalette` / `darkPalette` para `personal` y `businessLightPalette` / `businessDarkPalette` para `business` (acento terracota + `warning` amarillo diferenciado, heredando todos los neutros y errores). Se consumen vía `useTheme().colors` dentro de `ThemeProfileProvider`; no se duplican hex en pantallas.

| Token | Uso | Claro | Oscuro | Estado |
| --- | --- | --- | --- | --- |
| `positive` | Ingresos positivos, margen operativo >= 0, curva positiva y estado pagado (siempre verde en ambos perfiles) | `#006950` | `#19C37D` | — |
| `positiveContainer` | Fondo de `Badge` `tone="positive"` | `#E6F4EE` | `#1E3A2F` | — |
| `onPositiveContainer` | Texto sobre `positiveContainer` | `#00382A` | `#A7F3D0` | — |
| `primary` | CTA, ingresos, capital, acentos activos | `#006950` | `#19C37D` | — |
| `onPrimary` | Texto/ícono sobre `primary` | `#FFFFFF` | `#052E1E` | — |
| `primaryContainer` | Región protagonista, iconos y selección tonal | `#E6F4EE` | `#1E3A2F` | — |
| `onPrimaryContainer` | Texto sobre `primaryContainer` | `#00382A` | `#A7F3D0` | — |
| `secondary` | Acento secundario | `#3C6657` | `#B4B4B4` | — |
| `onSecondary` | Texto sobre `secondary` | `#FFFFFF` | `#000000` | sin uso verificado |
| `secondaryContainer` | Fondo secundario tonal | `#BEEDD9` | `#2F2F2F` | — |
| `onSecondaryContainer` | Texto sobre `secondaryContainer` | `#09372A` | `#ECECEC` | sin uso verificado |
| `tertiary` | Deuda, intereses, serie alterna | `#9A3F35` | `#F87171` | — |
| `onTertiary` | Texto sobre `tertiary` | `#FFFFFF` | `#450A0A` | sin uso verificado |
| `tertiaryContainer` | Fondo de íconos de deuda | `#FFDAD5` | `#3B1D1D` | — |
| `onTertiaryContainer` | Texto sobre `tertiaryContainer` | `#5F140F` | `#FECACA` | sin uso verificado |
| `error` | Saldo negativo, error, acción destructiva | `#BA1A1A` | `#F87171` | — |
| `onError` | Texto sobre `error` | `#FFFFFF` | `#450A0A` | — |
| `errorContainer` | Fondo de error/bloqueo | `#FFDAD6` | `#3B1D1D` | — |
| `onErrorContainer` | Texto sobre `errorContainer` | `#93000A` | `#FECACA` | — |
| `background` | Fondo general de pantalla | `#F9F9F9` | `#000000` | — |
| `onBackground` | Texto sobre `background` | `#0D0D0D` | `#ECECEC` | sin uso verificado |
| `canvas` | Lienzo continuo de pantalla (raíz de tab y `ConnectedSurface`); en claro equivale a `surface`, en oscuro a `background` | `#FFFFFF` | `#000000` | — |
| `surfaceFade` | Degradados de cabeceras con scroll, menús de campo y compositor | `#FFFFFF` | `#000000` | — |
| `backgroundFade` | Degradados de cabeceras sin scroll, menú lateral y carrusel de sugerencias | `#F9F9F9` | `#000000` | — |
| `surface` | Contenido continuo, tarjetas, menús y píldoras | `#FFFFFF` | `#2A2A2A` | — |
| `surfaceContainerLowest` | Fondo común de cabecera, cuerpo y pie de sheet | `#FFFFFF` | `#000000` | — |
| `surfaceContainerLow` | Campos de texto y paneles internos | `#F4F4F4` | `#262626` | — |
| `surfaceContainer` | Controles inactivos, track segmentado | `#ECECEC` | `#2F2F2F` | — |
| `surfaceContainerHigh` | Pista de switch apagado, énfasis | `#E3E3E3` | `#383838` | — |
| `onSurface` | Texto e íconos principales | `#0D0D0D` | `#ECECEC` | — |
| `onSurfaceVariant` | Metadatos, labels, texto de apoyo | `#5D5D5D` | `#B4B4B4` | — |
| `outline` | Líneas de gráfico y bordes de énfasis | `#8E8E8E` | `#8E8E8E` | — |
| `outlineVariant` | Bordes de 1 px y divisores | `#E5E5E5` | `#363636` | — |
| `accent` | Acento alterno de datos | `#10A37F` | `#10A37F` | — |
| `warning` | Piso de liquidez, advertencia (relleno/trazo) | `#F59E0B` | `#F59E0B` | — |
| `warningContainer` | Fondo de región de advertencia | `#FEF3C7` | `#3B2E14` | — |
| `onWarningContainer` | Texto sobre `warningContainer` | `#92400E` | `#FDE68A` | — |
| `scrim` | Velo de menús y overlays (ver §7) | `#00000066` | `#00000066` | En uso |

### Elegir el fondo

- **Lienzo.** La superficie continua de una pantalla raíz o tab es `canvas`, no `surface`: en claro es blanca como una card, pero en oscuro es el negro puro (`#000000`) de `background`/`surfaceContainerLowest`, y las cards (`surface`) se separan sobre él. `surface` queda para elementos (cards, menús, píldoras, chips), nunca como fondo de pantalla.
- **Continuidad.** Mantén una base común para los datos que se leen juntos. En Mi moto, `surface` reúne selector y filas. En Simulaciones, `SheetHeader` y `SheetFormLayout` comparten `surfaceContainerLowest`. Usa espacio y alineación antes de añadir otra superficie.
- **Énfasis.** Conecta la ficha, la cifra y la acción con `primaryContainer` si forman una decisión. Si hay un faltante inmediato, cambia esa región a `warningContainer` y acompaña el aviso con texto e icono. Conserva la ubicación de las acciones.
- **Interacción.** Reserva `surfaceContainerLow` para campos y controles agrupados. La pista del selector tonal usa `surfaceContainer` y su selección usa `surface` en claro o `surfaceContainerHigh` en oscuro.
- **Datos.** Destaca la cifra principal con `onSurface`. Usa `primary` para la acción, la selección y las cuotas destacadas. Distingue series con `secondary`, `secondaryContainer` o `accent` y etiquetas legibles, como en `MotoGastos` y `ScenarioResult`.
- **Pares `on*`:** el texto sobre un fondo `*Container` usa su par (`onPrimaryContainer`, `onErrorContainer`, `onWarningContainer`) o, para texto principal, `onSurface`; nunca un color de otra familia. Prohibido usar un color de texto sobre un fondo sin token de contraste pareado.
- **Familias no intercambiables:** `primary` es acción y dato positivo; `tertiary` es deuda/interés; `error` es negativo, inválido o destructivo.
- **`warning` nunca como texto:** es relleno, trazo o borde. Para texto de advertencia se usa `onWarningContainer` (o `onSurface` sobre `warningContainer`); `warning` como color de texto no cumple contraste AA en modo claro.
- `outlineVariant` es el borde por defecto; `outline` no se usa para divisores.

## 2. Espaciado

Alinea el borde del título, las filas y los controles de cada sección. Aplica el margen una sola vez al grupo. Usa `spacing.pageMargin` como base. En Mi moto, la cabecera a todo el ancho y el cuerpo comparten un margen interior de 20 (`spacing.lg + spacing.xs`).

| Token | Valor | Uso |
| --- | --- | --- |
| `spacing.xxs` | 2 | Micro gap dentro de una pila label–valor o icono–texto |
| `spacing.xs` | 4 | Separación label–valor, gaps mínimos |
| `spacing.sm` | 8 | Gap entre metadatos y acciones |
| `spacing.md` | 12 | Entre icono y contenido, relleno interior de filas y campos |
| `spacing.lg` | 16 | Entre grupos relacionados y dentro de tarjetas |
| `spacing.xl` | 24 | Entre secciones independientes. Para una pausa mayor se puede sumar `spacing.sm` (32 en total) |
| `spacing.section` | 24 | Reservado (ver nota) |
| `spacing.pageMargin` | 16 | Margen horizontal de pantalla |

Notas reales:

- `spacing.section` **no tiene usos** en `src/` fuera de `tokens.ts` (0 hits por grep). Queda reservado: no usar en UI nueva sin actualizar este registro (§10).
- `spacing.xl == spacing.section == 24`: mismo valor, dos nombres. Para 24 en código nuevo se usa `spacing.xl`, que es el que tiene uso real.
- El contenido de tarjeta no va de borde a borde: `spacing.lg` por defecto, `spacing.md` para tarjetas densas y `padding={0}` para listas con filas de padding interno.
- Los valores fuera de la escala (6, 10, 14) solo se toleran como **geometría interna de un control dentro de su primitiva**, nunca como separación entre elementos.

### Excepciones/deuda conocidas

Sin excepciones literales vigentes fuera de primitivas: `src/screens/assistant/components/UserBubble.tsx:17-18` ya usa `paddingHorizontal: spacing.lg` y `paddingVertical: spacing.md` (D-05 resuelta en [05](05-quality.md)).

## 3. Radios

Elige el radio según la función. Las filas de una lista continua comparten la forma exterior del conjunto. Mantén rectas las uniones internas.

| Token disponible | Valor | Uso |
| --- | --- | --- |
| `radii.sm` | 6 | Barras del calendario y detalles pequeños |
| `radii.default` | 10 | Tirador de vista previa de transferencia (`src/screens/movements/TransferPreview.tsx:226`) |
| `radii.md` | 12 | Campos, iconos de selección y segmento interior de `inset` |
| `radii.lg` | 20 | Tarjetas independientes (`Card`) |
| `radii.xl` | 24 | Base de la transición en Mi moto, esquina de `DebtCard` |
| `radii['2xl']` | 24 | Esquinas superiores de sheet en `sheetCornerRadius`, menús y burbujas |
| `radii.full` | 9999 | Botones, controles en píldora, círculos y progreso |

**Valores locales.** `ScenarioAmount` usa 16 para el panel de edición. `MiMotoScreen` usa 28 (`radii.xl + spacing.xs`) en la unión superior del cuerpo y prolonga el color de la cabecera detrás de las curvas. Ambos valores carecen de token propio. Si otra vista requiere el mismo tratamiento, centraliza la geometría al compartir el patrón.

## 4. Tipografía

`typography` en `tokens.ts:154` (14 estilos). Cada `Text` declara siempre `fontSize`, `lineHeight` y `fontWeight` desde un token de esta tabla (o `font` para cifras, §5). No se usan tamaños sueltos.

| Token | Tamaño / línea | Peso | Uso |
| --- | --- | --- | --- |
| `displayXl` | 46 / 52 | bold | Aporte principal de Mi moto cuando el importe es corto |
| `displayLg` | 36 / 42 | bold | Saldo héroe; máximo uno por pantalla |
| `displayLgMobile` | 30 / 36 | bold | Monto principal en detalle |
| `headlineLg` | 22 / 28 | semibold | Título de vista excepcional |
| `headlineMd` | 18 / 24 | semibold | Título de sección y de sheet |
| `titleLg` | 16 / 22 | semibold | Título de tarjeta o estado vacío |
| `titleMd` | 14 / 20 | semibold | Filas y títulos densos |
| `bodyMd` | 14 / 20 | regular | Texto principal |
| `bodyLg` | 16 / 24 | regular | Mensajes de chat y lectura continua |
| `bodySm` | 12 / 16 | regular | Metadatos, hints y errores |
| `labelLg` | 14 / 20 | medium | Botones md/lg |
| `labelMd` | 12 / 16 | medium | Labels de campo, botón sm, segmentos |
| `labelSm` | 11 / 14 | medium | Badges, captions y píldoras |
| `monoMd` | 13 / 18 | medium | Referencia de estilo para cifras tabulares |

Reglas:

- **Una cifra protagonista por vista.** Elige `displayXl` para aportes cortos, `displayLg` para resultados y `displayLgMobile` para un detalle o una cantidad larga. Ajusta la escala según la longitud formateada y `fontScale`, como en `MotoAporte`. Conserva todos los dígitos. Alinea los importes secundarios a la derecha y usa `titleMd` o `titleLg`.
- **Sin tamaños sueltos:** nada de `fontSize`/`lineHeight` literales en pantallas; se toma el par del token. Los pesos literales (`'semibold'`, `'bold'`) solo como énfasis sobre el token correspondiente, no como escala paralela.
- **Sin mayúsculas sostenidas como norma.** Deuda conocida: `src/screens/movements/MovementPickers.tsx:465` pinta el título de grupo con `group.label.toUpperCase()` en `labelSm` semibold; queda registrado aquí solo como mención y su detalle vive en 05.
- **`fontScale` del sistema, solo tipografía:** `src/theme/fontScale.ts` clamp a **[1, 1.3]** (`MIN_FONT_SCALE`/`MAX_FONT_SCALE`); valores no finitos o fallo de lectura caen a 1. `scaleTypography` redondea `fontSize` y `lineHeight` y **no toca pesos ni el mapa base**. En `tokens.ts`, `getScaledThemeTokens` sustituye únicamente `typography` (y expone `fontScale`): spacing, radios, color y movimiento no escalan.

## 5. Fuentes y cifras

La app usa la **fuente nativa del sistema** en todo el texto: no se declara `fontFamily` (0 hits en `src/` fuera de tests) y `Text` hereda la tipografía de iOS/Android. Legibilidad y métricas del sistema, sin excepciones declaradas salvo la de abajo.

| Fuente del tema | Archivo | Uso |
| --- | --- | --- |
| `fonts.tabularRegular` | `src/assets/fonts/NotoSansMono-Regular.ttf` (`tokens.ts:11,186`) | Cifras tabulares en peso regular |
| `fonts.tabularBold` | `src/assets/fonts/NotoSansMono-Bold.ttf` (`tokens.ts:10,187`) | Cifras tabulares en peso bold |
| `fonts.textTabular` | `src/assets/fonts/OpenSans-Regular.ttf` | Montos integrados en Simulaciones |

**Excepción justificada: NotoSansMono vía `fonts.tabular*`.** Sus dígitos son tabulares (mismo ancho), así que las columnas de importes no bailan al cambiar de valor. Se usa únicamente a través de `fonts.tabularRegular` / `fonts.tabularBold` del tema.

| Sí | No |
| --- | --- |
| Saldos, totales, proyecciones, cuotas, abonos, deltas, montos de filas y cualquier columna que se compare verticalmente | Títulos, prosa, labels, fechas, porcentajes, botones, navegación |
| El prefijo `$` de `MoneyInput` (`src/components/MoneyInput.tsx`) | Badges de estado sin monto |
| `Badge` con `tabular` (`src/components/ui/Badge.tsx`) cuando el badge contiene un monto | Pasar `font` a `TextInput`: el input nativo conserva la fuente del sistema |

- No importar los `.ttf` fuera de `tokens.ts`.
- La excepción anterior en `PocketCarousel.tsx` (tabular condicional si `label.includes('%')`) quedó resuelta: `src/screens/movements/PocketCarousel.tsx:107` aplica `fonts.tabularBold` únicamente al saldo (`amount`).

**Simulaciones.** `ScenarioResult` y `ScenarioAmount` usan `fonts.textTabular`, una fuente proporcional con cifras tabulares. Conserva esa elección dentro del flujo. Para columnas de importes nuevas utiliza `fonts.tabularRegular` o `fonts.tabularBold` de forma consistente.

**Montos siempre con `formatCOP`** (`src/domain/format.ts:103`, `formatCOP(amount, { signed, compact })`): nunca se concatenan símbolo, separadores ni decimales a mano. El separador es `.` de miles y el `$` va pegado al número, según devuelve la propia función.

## 6. Movimiento (resumen)

Tokens en `tokens.ts:170`. Este doc no duplica recetas: **canónico, [motion.md](../motion.md)**.

| Token | Valor | Uso |
| --- | --- | --- |
| `motion.stateChange` | 0.12 s | Cambio de estado y respuesta al toque |
| `motion.selectionSlide` | 0.3 s | Píldora de selección que viaja entre pestañas o segmentos |
| `motion.surfaceEnter` | 0.24 s | Entrada de superficie |
| `motion.surfaceExit` | 0.16 s | Salida de superficie |
| `motion.sharedElement` | 0.36 s | Viaje de una tarjeta que cambia de superficie (preview de chat → comprobante, en `src/screens/assistant/components/ReceiptCard.tsx:91`) |
| `motion.sharedElementCurve` | EaseInOut | Curva del viaje anterior |
| `motion.curve` | EaseOut | Curva base de entradas/salidas |

Corrección respecto al doc viejo: omitía `motion.sharedElement` (0.36 s) y `motion.sharedElementCurve` (EaseInOut). Son los otros dos tokens reales del objeto `motion` (7 en total). Duraciones y curvas de cada pieza, trampas y verificación: [motion.md](../motion.md).

## 7. Bordes y elevación

Helpers en `tokens.ts` (con caché de referencias para diffs estables):

| Helper | Devuelve | Uso |
| --- | --- | --- |
| `hairlineBorderLayout(width = 1)` (:273) | `{ borderWidth: width }` para `layout` | Borde estándar de 1 px |
| `hairlineBorderStyle(colors, color = colors.outlineVariant)` (:283) | `{ borderColor: color }` para `style` | Color del borde; por defecto `outlineVariant` |
| `safeBoxShadow(shadows)` (:259) | El preset cacheado, o `undefined` si `!Application.supportsShadows` | Toda sombra vía `boxShadow` |

El borde estándar junta ambos helpers: `hairlineBorderLayout(1)` en layout + `hairlineBorderStyle(colors, colors.outlineVariant)` en style.

**Realidad de las sombras: no hay escala tokenizada.** Cada primitiva define su preset como literal en el call site (el color codifica claro/oscuro vía `isDark`). Formato abajo: `offsetX/offsetY/blurRadius`.

| Preset (literal) | offsetX/offsetY/blur | Claro | Oscuro | Dónde |
| --- | --- | --- | --- | --- |
| Tarjeta elevada | 0/2/8 | `#00000012` | `#00000040` | `src/components/ui/Card.tsx:92-97` (solo con `elevated`) |
| Segmento activo / indicador | 0/1/3 | `#00000010` | `#00000038` | `src/components/ui/SegmentedControl.tsx:70-75,151-156` |

- No hay sombra en texto, campos, filas ni tarjetas planas. La elevación indica que algo flota sobre el contenido.
- **Menús, FAB y píldoras de header sin sombra:** `PopupMenu`, el menú/FAB de `QuickAddFab` y los botones del `FloatingHeader` no llevan `boxShadow`. Una sombra sobre una superficie que escala o cambia de variante se anima mal; se separan con borde `outlineVariant` (o cristal) y scrim/velo, y el FAB con su color `primary`.

**Scrims:** el velo de menús y overlays usa `colors.scrim` (`#00000066`, `tokens.ts`) en `PopupMenu`, `QuickAddFab` e `InboxActionSheet` (D-15 resuelta en [05](05-quality.md)).

## 8. Iconografía

Catálogo cerrado en `src/assets/icons/`: `catalog.ts` define los nombres como `as const satisfies Record<string, IconDefinition>` y exporta `IconName = keyof typeof iconCatalog`. `index.ts` reexporta `Icon`, `getTabIcon`, `IconProps` e `IconName`. `Icon.tsx` resuelve la plataforma:

- **iOS:** SF Symbol (`image` desde `ImageFactory.loadFromSymbol(sfSymbol)`), con fallback: si la carga falla, `questionmark.circle` (`Icon.tsx:17-18`). Con `filled` usa `filledSfSymbol` si existe para iOS 16; si no, conserva el glifo normal.
- **Android:** imagen Phosphor desde `phosphorImages[name]` o `phosphorFilledImages[name]` (`src/assets/icons/generated/index.ts`, generado por `bun run icons:sync`; su cabecera dice «Edit ../catalog.ts instead»). Ambos mapas se generan para todo el catálogo: Phosphor tiene variante `fill` de cada icono.

Cada entrada empareja `sfSymbol` ↔ `filledSfSymbol` opcional ↔ nombre Phosphor ↔ `weight`. Ejemplos (la lista completa vive en `catalog.ts`, no se duplica aquí):

| Nombre | SF Symbols (iOS) | Relleno iOS | Phosphor (Android) | Nota |
| --- | --- | --- | --- | --- |
| `alert` | `exclamationmark.triangle` | `exclamationmark.triangle.fill` | `warning` | — |
| `menu` | `line.3.horizontal` | — | `list` | Acción: sin relleno SF en iOS 16 |
| `movements` | `arrow.left.arrow.right` | — | `swap` | Acción: sin relleno SF en iOS 16 |
| `check` | `checkmark` | — | `check` | Acción: sin relleno SF en iOS 16 |
| `wallet` / `plataTab` | `wallet.pass` | `wallet.pass.fill` | `wallet` | Mismo par, dos nombres de dominio |
| `hoyTab` / `sun` | `sun.max` | `sun.max.fill` | `sun` | Pestaña Hoy |
| `planTab` / `calendar` | `calendar` | — | `calendar` | Sin relleno SF en iOS 16; Android sí rellena |
| `sparkle` | `sparkles` | — | `sparkle` | Sin relleno SF en iOS 16; Android sí rellena |
| `moto` | `bicycle` | — | `motorcycle` | `motorcycle` de Phosphor exige iOS 17 en SF; con target iOS 16 el glifo SF disponible es `bicycle` (comentario en `catalog.ts`) |

### Elegir el tratamiento

| Función | Glifo | Contenedor y uso |
| --- | --- | --- |
| Parámetro o dato | 18–22 | Simple, junto al texto. Tono secundario en parámetros, `primary` en documentos |
| Elegir una simulación | 20 | Cuadrado tonal de 38, `radii.md`, como `ScenarioRow` en el selector |
| Identificar una obligación | 20 | Círculo tonal de 40, como los vencimientos de Mi moto |
| Ejecutar una acción | 20–24 | Área táctil mínima de 44 × 44 con etiqueta accesible en español |
| Indicar navegación | 16–18 | Chevron al final. La fila completa recibe el toque |

Mantén el vocabulario del catálogo. `edit` edita, `plus` añade, `compare` compara, `bookmark` guarda o abre guardados, `calendar` consulta fechas y `arrow` abre el detalle o gira al desplegar opciones. `shield` identifica seguros y `wrench` mantenimiento. Usa `alert` junto a una explicación del riesgo. Evita emojis e iconos sin función.

Uso: `<Icon name={...} />` en pantallas y primitivas; `getTabIcon(name, filled?)` para la tab bar nativa (en iOS devuelve `{ sfSymbol }`, en Android la imagen Phosphor). Nunca importar un SVG/SF Symbol/Phosphor suelto en una pantalla.

**Estados activos con `filled`:** pasa `filled={selected}` (o el booleano equivalente) solo en controles de selección —pestaña activa de la barra inferior/rail, opción activa de `SegmentedControl`, fila seleccionada del sidebar o de menús, atajo activo de campo y asignación incluida—. Los iconos de acción (flechas, cerrar, editar, menú, más) permanecen outline: no tienen `filledSfSymbol` y no deben recibir `filled`. En Android el glifo relleno siempre existe; en iOS 16 solo para las entradas con `filledSfSymbol`. El estado activo nunca depende solo del relleno: mantén además el fondo, el tinte y el estado accesible del control.

Proceso mínimo para un icono nuevo:

1. Añadir la entrada `{ sfSymbol, phosphor, weight }` a `src/assets/icons/catalog.ts`, con un SF Symbol disponible desde iOS 16 (target del proyecto). Si el icono puede representar un estado activo y existe un SF Symbol relleno en iOS 16, añade también `filledSfSymbol`.
2. Ejecutar `bun run icons:sync` y versionar los archivos generados en `src/assets/icons/generated/` (incluye las variantes `fill`).
3. Consumirlo solo vía `Icon` o `getTabIcon`. Si cambia un SVG empaquetado, reconstruir la app nativa (recargar solo JS deja el recurso viejo).

Los tamaños de la tabla son pautas de composición. Declara las dimensiones del glifo en `layout`, toma el peso de `catalog.ts` y deriva `tintColor` del tema.

## 9. Dark/light y glass

- **Paleta paralela:** `lightPalette` y `darkPalette` exponen las mismas 32 claves (`tokens.ts:56,91`); `useTheme()` devuelve una u otra según el esquema resuelto. En pantallas no se ramifica por esquema para colores de paleta: se usa `colors.*` y listo.
- **`isDark` solo fuera de la paleta:** valores que dependen del esquema más allá de los tokens de color — sombras literales (§7), scrims literales (§7), fondos glass/translúcidos (abajo) y sufijos alfa de velos. Si un valor ya existe como token de paleta, no se duplica con un ternario `isDark`.
- **Glass/translúcido compartido (`GlassBackdrop`, `src/components/ui/GlassBackdrop.tsx`)**: material único para `MenuSurface` y para las píldoras/botones del `FloatingHeader` (`FloatingPill`, `FloatingIconButton`, `FloatingBackButton`). Con `isLiquidGlassSupported`, pinta `LiquidGlassView` `effect="regular"`, `colorScheme = scheme` y tinte `${colors.surface}` con alfa por esquema (`4D` claro / `80` oscuro; interactivo solo en píldoras pulsables); sin soporte, respaldo `${colors.surface}` con alfa `CC` claro / `E6` oscuro y hairline `outlineVariant` (sin sombra). En Android 12+, si recibe `blurSourceRef`, `attachBlur` de `app-backdropblur` aplica blur vivo con radio 18 (14 en adjuntos del asistente) bajo un velo `${colors.surface}` con alfa `52` claro / `99` oscuro, con el respaldo debajo. El blur vivo y las instantáneas capturadas (Android e iOS) suben saturación (1.4) y brillo (×1.08) del contenido detrás mediante `BackdropTone` / `CIColorControls`. Los botones del header reciben `blurSourceRef` de `FloatingHeader` (el contenido scrollable de la pantalla, nunca un ancestro del header); el botón del menú lateral en raíces conserva su fade por scroll y el resto de botones muestra el material siempre. Los `MenuSurface` con snapshot mantienen su borde hairline transparente en iOS 26 para no mover la geometría; las píldoras no llevan sombra.
- **Glass de sidebar** (`src/components/ui/AppSidebar.tsx`): si hay soporte, backdrop `LiquidGlassView` con `tintColor: ${colors.surface}99`; sin glass, fondo `${colors.background}F2` (más imagen de backdrop si existe, capturada con el mismo boost tonal).
- **Glass/translúcido de menús** (`src/components/ui/MenuSurface.tsx`, interno; `QuickAddMenuSurface` le fija la geometría del FAB): usa `GlassBackdrop`. En Android 12+, si el menú recibe `blurSourceRef`, el blur vivo se aplica sobre el respaldo: lo usan el FAB in-app (fuente `AdaptiveScaffold`), el menú de adjuntos del asistente (fuente `AssistantTurnList`), los menús de campos dentro de sheets (fuente envolviendo el formulario en `FieldActionMenuHost`) y los botones de `FloatingHeader` (fuente `blurSourceRef` del header). La burbuja (otra ventana) usa el fallback más opaco `${colors.surface}F2` y el modo rail no tiene fuente y usa el respaldo por esquema. El `View` exterior sigue siendo el nodo animado (escala/traslación/opacidad). El dropdown de acciones del header (`⋮`, cuando `actions.items.length > 1`) y la barra de búsqueda usan `MenuSurface` sin `blurSourceRef`, pero con `snapshotBackdrop`: antes de abrir capturan una instantánea desenfocada y con boost tonal de la pantalla con `captureBlurredBackdrop` (radio 18), la alinean y recortan al frame del menú bajo el velo por esquema, y caen al respaldo si la captura falla; en iOS 26 usan cristal. Los menús de campo inline fuera de sheets siguen opacos.

El detalle de primitivas y features (qué superficies son glass, cuándo se desactivan) vive en [02 Primitivas](02-primitives.md) y 04 Features; aquí solo quedan los valores.

## 10. Registro de tokens muertos/reservados

Consolida las notas de §1–§9. «Sin uso verificado» = definido en `tokens.ts` pero con 0 usos vía `colors.*` (o el consumo indicado) en `src/` fuera de `tokens.ts`, comprobado por grep. No usar en UI nueva sin actualizar este doc y el código.

| Token | Valor | Estado | Evidencia / sustituto real |
| --- | --- | --- | --- |
| `onSecondary`, `onSecondaryContainer` | Ver §1 | Sin uso verificado | Los gráficos utilizan sus fondos asociados |
| `onBackground` | `#0D0D0D` / `#ECECEC` | Definido, sin uso verificado en src | 0 hits `colors.onBackground`; el texto principal va con `onSurface` |
| `scrim` | `#00000066` (ambos esquemas) | En uso | `PopupMenu`, `QuickAddFab` e `InboxActionSheet` (§7) |
| `onTertiary`, `onTertiaryContainer` | Ver §1 | Definido, sin uso verificado en src | 0 hits `colors.onTertiary*`; `tertiary` y `tertiaryContainer` sí están en uso |
| `spacing.section` | 24 | Reservado, sin uso | 0 hits fuera de `tokens.ts`; usar `spacing.xl` (= 24, con uso real) |
| `radii.default` | 10 | En uso puntual (1 hit) | `src/screens/movements/TransferPreview.tsx:226` (`cornerRadius: radii.default` en el tirador de la vista previa) |

Cómo reverificar este registro:

- Muertos de color: `grep -rn "colors.<token>" src` excluyendo `src/theme/tokens.ts` debe dar 0 (en UI; el mock de test citado en §1 no cuenta como uso).
- Hex de la tabla §1: deben coincidir con `lightPalette`/`darkPalette` en `src/theme/tokens.ts`.
