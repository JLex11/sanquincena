# DS · 01 Fundamentos (tokens)
> Alcance: tokens de color, spacing, radios, tipografía, fuentes y cifras, movimiento, bordes y elevación, iconografía y dark/light y glass. Valores y reglas; sin componentes ni patrones de pantalla.
> Fuentes: src/theme/tokens.ts, src/theme/fontScale.ts, src/assets/icons/catalog.ts e index.ts, src/assets/icons/Icon.tsx, src/components/ui/Card.tsx, src/components/ui/SegmentedControl.tsx, src/components/ui/PopupMenu.tsx, src/components/ui/QuickAddFab.tsx, src/quickadd/QuickAddOverlayApp.tsx
> Relacionados: [índice](../design-system.md) · [motion](../motion.md) · [02 Primitivas](02-primitives.md)

> Migración desde la versión anterior (`git show HEAD:.agents/design-system.md`, §2–§3) verificada contra el código. Si un valor de este doc no coincide con `src/theme/tokens.ts`, gana el código y se corrige el doc en el mismo cambio.

## 1. Color

32 tokens en `ThemePalette` (`src/theme/tokens.ts:21`), con paleta paralela `lightPalette` (:56) y `darkPalette` (:91). Se consumen vía `useTheme().colors`; no se duplican hex en pantallas.

| Token | Uso | Claro | Oscuro | Estado |
| --- | --- | --- | --- | --- |
| `primary` | CTA, ingresos, capital, acentos activos | `#006950` | `#19C37D` | — |
| `onPrimary` | Texto/ícono sobre `primary` | `#FFFFFF` | `#052E1E` | — |
| `primaryContainer` | Fondo de badges, avatares y énfasis tonal | `#E6F4EE` | `#1E3A2F` | — |
| `onPrimaryContainer` | Texto sobre `primaryContainer` | `#00382A` | `#A7F3D0` | — |
| `secondary` | Acento secundario | `#3C6657` | `#B4B4B4` | sin uso verificado |
| `onSecondary` | Texto sobre `secondary` | `#FFFFFF` | `#171717` | sin uso verificado |
| `secondaryContainer` | Fondo secundario tonal | `#BEEDD9` | `#2F2F2F` | sin uso verificado |
| `onSecondaryContainer` | Texto sobre `secondaryContainer` | `#09372A` | `#ECECEC` | sin uso verificado |
| `tertiary` | Deuda, intereses, serie alterna | `#9A3F35` | `#F87171` | — |
| `onTertiary` | Texto sobre `tertiary` | `#FFFFFF` | `#450A0A` | sin uso verificado |
| `tertiaryContainer` | Fondo de íconos de deuda | `#FFDAD5` | `#3B1D1D` | — |
| `onTertiaryContainer` | Texto sobre `tertiaryContainer` | `#5F140F` | `#FECACA` | sin uso verificado |
| `error` | Saldo negativo, error, acción destructiva | `#BA1A1A` | `#F87171` | — |
| `onError` | Texto sobre `error` | `#FFFFFF` | `#450A0A` | sin uso verificado |
| `errorContainer` | Fondo de error/bloqueo | `#FFDAD6` | `#3B1D1D` | — |
| `onErrorContainer` | Texto sobre `errorContainer` | `#93000A` | `#FECACA` | — |
| `background` | Fondo de pantalla y de sheet | `#F9F9F9` | `#212121` | — |
| `onBackground` | Texto sobre `background` | `#0D0D0D` | `#ECECEC` | sin uso verificado |
| `surface` | Tarjetas, menús, píldoras | `#FFFFFF` | `#2A2A2A` | — |
| `surfaceContainerLowest` | Superficie más baja | `#FFFFFF` | `#171717` | sin uso verificado |
| `surfaceContainerLow` | Campos de texto y paneles internos | `#F4F4F4` | `#262626` | — |
| `surfaceContainer` | Controles inactivos, track segmentado | `#ECECEC` | `#2F2F2F` | — |
| `surfaceContainerHigh` | Pista de switch apagado, énfasis | `#E3E3E3` | `#383838` | — |
| `onSurface` | Texto e íconos principales | `#0D0D0D` | `#ECECEC` | — |
| `onSurfaceVariant` | Metadatos, labels, texto de apoyo | `#5D5D5D` | `#B4B4B4` | — |
| `outline` | Líneas de gráfico y bordes de énfasis | `#8E8E8E` | `#8E8E8E` | — |
| `outlineVariant` | Bordes de 1 px y divisores | `#E5E5E5` | `#363636` | — |
| `accent` | Acento alterno de datos | `#10A37F` | `#10A37F` | sin uso verificado |
| `warning` | Piso de liquidez, advertencia (relleno/trazo) | `#F59E0B` | `#F59E0B` | — |
| `warningContainer` | Fondo de tarjeta de advertencia | `#FEF3C7` | `#3B2E14` | — |
| `onWarningContainer` | Texto sobre `warningContainer` | `#92400E` | `#FDE68A` | — |
| `scrim` | Velo de menús y overlays (definido; ver §7) | `#00000066` | `#00000066` | sin uso verificado |

Reglas:

- **Orden de superficies:** `background` → `surface` → `surfaceContainerLow` → `surfaceContainer` → `surfaceContainerHigh`. No se salta a `surfaceContainerHigh` para texto o contenido. `surfaceContainerLowest` queda fuera de este orden (ver abajo).
- **Pares `on*`:** el texto sobre un fondo `*Container` usa su par (`onPrimaryContainer`, `onErrorContainer`, `onWarningContainer`) o, para texto principal, `onSurface`; nunca un color de otra familia. Prohibido usar un color de texto sobre un fondo sin token de contraste pareado.
- **Familias no intercambiables:** `primary` es acción y dato positivo; `tertiary` es deuda/interés; `error` es negativo, inválido o destructivo.
- **`warning` nunca como texto:** es relleno, trazo o borde. Para texto de advertencia se usa `onWarningContainer` (o `onSurface` sobre `warningContainer`); `warning` como color de texto no cumple contraste AA en modo claro.
- `outlineVariant` es el borde por defecto; `outline` no se usa para divisores.

> **Tokens sin uso verificado:** familia `secondary*`, `accent`, `onBackground`, `surfaceContainerLowest`, `scrim` y `onTertiary*` están definidos en la paleta pero con 0 usos vía `colors.*` fuera de `tokens.ts` (verificado por grep en `src/`; las coincidencias de la palabra «secondary» en dominio/tests y el `scrim` del mock `src/screens/assistant/components/answer/__tests__/mockNitro.ts:60` no son uso en UI). Marca: «definido, sin uso verificado en src; no usar en UI nueva sin actualizar este doc». Detalle en §10. Nota: `tertiary` y `tertiaryContainer` sí tienen uso real; solo sus pares `onTertiary*` están sin uso.

## 2. Espaciado

`spacing` en `tokens.ts:126`. El margen horizontal de toda pantalla y sheet es `spacing.pageMargin`.

| Token | Valor | Uso |
| --- | --- | --- |
| `spacing.xxs` | 2 | Micro gap dentro de una pila label–valor o icono–texto |
| `spacing.xs` | 4 | Separación label–valor, gaps mínimos |
| `spacing.sm` | 8 | Gap entre metadatos y acciones |
| `spacing.md` | 12 | Padding de filas, campos y paneles |
| `spacing.lg` | 16 | Padding por defecto de tarjeta; separación entre secciones en pantallas raíz |
| `spacing.xl` | 24 | Bloques internos y vacíos |
| `spacing.section` | 24 | Reservado (ver nota) |
| `spacing.pageMargin` | 16 | Margen horizontal de pantalla |

Notas reales:

- `spacing.section` **no tiene usos** en `src/` fuera de `tokens.ts` (0 hits por grep). Queda reservado: no usar en UI nueva sin actualizar este registro (§10).
- `spacing.xl == spacing.section == 24`: mismo valor, dos nombres. Para 24 en código nuevo se usa `spacing.xl`, que es el que tiene uso real.
- El contenido de tarjeta no va de borde a borde: `spacing.lg` por defecto, `spacing.md` para tarjetas densas y `padding={0}` para listas con filas de padding interno.
- Los valores fuera de la escala (6, 10, 14) solo se toleran como **geometría interna de un control dentro de su primitiva**, nunca como separación entre elementos.

### Excepciones/deuda conocidas

Fuera de primitivas, hay dos usos literales que no siguen la escala anterior. Se documentan como deuda, no como permiso para copiarlos:

| Archivo | Literal | Contexto |
| --- | --- | --- |
| `src/screens/assistant/components/UserBubble.tsx` | `paddingHorizontal: 14`, `paddingVertical: 10` | Burbuja de mensaje del usuario en el asistente |
| `src/screens/assistant/components/ChatComposer.tsx:478` | `padding: 6` | Contenedor del composer (`minHeight: 56`) |

## 3. Radios

`radii` en `tokens.ts:138`. No se inventan radios intermedios: un contenedor nuevo se mapea a `md`, `lg`, `2xl` o `full`.

| Token | Valor | Uso | Uso real verificado |
| --- | --- | --- | --- |
| `radii.sm` | 6 | Badges | En uso |
| `radii.default` | 10 | — | 0 usos fuera de `tokens.ts` |
| `radii.md` | 12 | Inputs, contenedores de campo y filas de lista | En uso |
| `radii.lg` | 20 | Tarjetas | En uso (`Card`) |
| `radii.xl` | 24 | — | 1 solo uso (abajo) |
| `radii.2xl` | 24 | Menú flotante de alta rápida, burbujas, esquinas de sheet | En uso (abajo) |
| `radii.full` | 9999 | Botones, píldoras, switch, avatares | En uso |

Aclaraciones (correcciones a la deriva histórica):

- **Tarjeta = `radii.lg` = 20.** `Card` (`src/components/ui/Card.tsx`) pinta `cornerRadius: radii.lg`. El «16» antiguo para tarjetas era falso; no existe ningún radio 16 en `radii`.
- **Sheet = `radii['2xl']` = 24**, no `lg` ni `xl`. Vive en la opción de navegación `sheetCornerRadius`, definida en dos sitios: `src/navigation/RootNavigator.tsx:46` (stack principal) y `src/quickadd/QuickAddOverlayApp.tsx:30` (overlay de alta rápida), ambas con `sheetCornerRadius: radii['2xl']`. Es decir: esquinas superiores de sheet 24 vía `2xl`; tarjetas 20 vía `lg`. Sin ambigüedad.
- `radii.default` (10) está **reservado, sin uso**: 0 hits fuera de `tokens.ts`.
- `radii.xl` (24) está casi sin uso: 1 hit fuera de `tokens.ts`, en `src/screens/debts/DebtCard.tsx:117` (`cornerRadius: bleed ? 0 : radii.xl`). Como `xl` y `2xl` valen ambos 24, en UI nueva se prefiere `radii['2xl']` para sheets y menús, que es el nombre con uso real (p. ej. menú de `QuickAddFab`, `UserBubble`, composer de `ChatComposer`, `QuickAddOverlayApp`) y se deja `xl` como reservado.

## 4. Tipografía

`typography` en `tokens.ts:154` (13 estilos). Cada `Text` declara siempre `fontSize`, `lineHeight` y `fontWeight` desde un token de esta tabla (o `font` para cifras, §5). No se usan tamaños sueltos.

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

- **Un solo `displayLg` máximo por pantalla** (el número protagonista); el resto baja por la escala.
- **Sin tamaños sueltos:** nada de `fontSize`/`lineHeight` literales en pantallas; se toma el par del token. Los pesos literales (`'semibold'`, `'bold'`) solo como énfasis sobre el token correspondiente, no como escala paralela.
- **Sin mayúsculas sostenidas como norma.** Deuda conocida: `src/screens/movements/MovementPickers.tsx:465` pinta el título de grupo con `group.label.toUpperCase()` en `labelSm` semibold; queda registrado aquí solo como mención y su detalle vive en 05.
- **`fontScale` del sistema, solo tipografía:** `src/theme/fontScale.ts` clamp a **[1, 1.3]** (`MIN_FONT_SCALE`/`MAX_FONT_SCALE`); valores no finitos o fallo de lectura caen a 1. `scaleTypography` redondea `fontSize` y `lineHeight` y **no toca pesos ni el mapa base**. En `tokens.ts`, `getScaledThemeTokens` sustituye únicamente `typography` (y expone `fontScale`): spacing, radios, color y movimiento no escalan.

## 5. Fuentes y cifras

La app usa la **fuente nativa del sistema** en todo el texto: no se declara `fontFamily` (0 hits en `src/` fuera de tests) y `Text` hereda la tipografía de iOS/Android. Legibilidad y métricas del sistema, sin excepciones declaradas salvo la de abajo.

| Fuente del tema | Archivo | Uso |
| --- | --- | --- |
| `fonts.tabularRegular` | `src/assets/fonts/NotoSansMono-Regular.ttf` (`tokens.ts:11,186`) | Cifras tabulares en peso regular |
| `fonts.tabularBold` | `src/assets/fonts/NotoSansMono-Bold.ttf` (`tokens.ts:10,187`) | Cifras tabulares en peso bold |
| `fonts.textTabular` | `src/assets/fonts/OpenSans-Regular.ttf` (`tokens.ts:12,184,188`) | **Legacy, no usar en UI nueva** (abajo) |

**Excepción justificada: NotoSansMono vía `fonts.tabular*`.** Sus dígitos son tabulares (mismo ancho), así que las columnas de importes no bailan al cambiar de valor. Se usa únicamente a través de `fonts.tabularRegular` / `fonts.tabularBold` del tema.

| Sí | No |
| --- | --- |
| Saldos, totales, proyecciones, cuotas, abonos, deltas, montos de filas y cualquier columna que se compare verticalmente | Títulos, prosa, labels, fechas, porcentajes, botones, navegación |
| El prefijo `$` de `MoneyInput` (`src/components/MoneyInput.tsx`) | Badges de estado sin monto |
| `Badge` con `tabular` (`src/components/ui/Badge.tsx`) cuando el badge contiene un monto | Pasar `font` a `TextInput`: el input nativo conserva la fuente del sistema |

- No importar los `.ttf` fuera de `tokens.ts`.
- Excepción observada (no norma): `src/screens/movements/PocketCarousel.tsx:88` aplica `fonts.tabularBold` a una píldora si `label.includes('%')`. Queda registrada como excepción puntual; la regla para UI nueva sigue siendo «sin tabular en porcentajes».

**`fonts.textTabular` — corrección y estado legacy.** El token existe: importa `OpenSans-Regular.ttf` (`tokens.ts:12`) y se declara/asigna en `tokens.ts:180-188` como «cara proporcional con cifras tabulares». Su **único uso real en `src/` está en `src/screens/resumen/ResumenScreen.tsx:194,677`** (`font={... ? fonts.textTabular : undefined}`). Esa pantalla está **muerta**: no aparece en `RootNavigator` (su único vínculo es el barrel `src/screens/resumen/index.ts:3`, y el propio `RootNavigator.tsx:52` advierte «never the dead ResumenScreen barrel», importando las sheets de resumen por archivo directo). Marca: **«legacy, no usar en UI nueva»**. Cómo verificarlo: `grep -rn "textTabular" src` debe dar solo `tokens.ts` y `ResumenScreen.tsx`; `grep -rn "ResumenScreen" src/navigation` debe dar solo el comentario de `RootNavigator.tsx:52`.

**Montos siempre con `formatCOP`** (`src/domain/format.ts:103`, `formatCOP(amount, { signed, compact })`): nunca se concatenan símbolo, separadores ni decimales a mano. El separador es `.` de miles y el `$` va pegado al número, según devuelve la propia función.

## 6. Movimiento (resumen)

Tokens en `tokens.ts:170`. Este doc no duplica recetas: **canónico, [motion.md](../motion.md)**.

| Token | Valor | Uso |
| --- | --- | --- |
| `motion.stateChange` | 0.12 s | Cambio de estado y respuesta al toque |
| `motion.surfaceEnter` | 0.24 s | Entrada de superficie |
| `motion.surfaceExit` | 0.16 s | Salida de superficie |
| `motion.sharedElement` | 0.36 s | Viaje de una tarjeta que cambia de superficie (preview de chat → comprobante, en `src/screens/assistant/components/ReceiptCard.tsx:91`) |
| `motion.sharedElementCurve` | EaseInOut | Curva del viaje anterior |
| `motion.curve` | EaseOut | Curva base de entradas/salidas |

Corrección respecto al doc viejo: omitía `motion.sharedElement` (0.36 s) y `motion.sharedElementCurve` (EaseInOut). Son los otros dos tokens reales del objeto `motion` (6 en total). Duraciones y curvas de cada pieza, trampas y verificación: [motion.md](../motion.md).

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
| Píldora flotante | 0/3/12 | `#00000014` | `#00000050` | `src/components/ui/FloatingHeader.tsx:91-96` (solo sin glass, §9) |
| Composer del asistente | 0/4/16 | `#00000014` | `#00000050` | `src/screens/assistant/components/ChatComposer.tsx:364-369` |

- No hay sombra en texto, campos, filas ni tarjetas planas. La elevación indica que algo flota sobre el contenido.
- **Menús y FAB sin sombra:** `PopupMenu` y el menú/FAB de `QuickAddFab` no llevan `boxShadow`. Una sombra sobre una superficie que escala o cambia de variante se anima mal; el menú se separa con borde `outlineVariant` y scrim, y el FAB con su color `primary`.

**Scrims reales (literales, no el token):** hoy el velo de menús/overlays se pinta como `isDark ? '#00000040' : '#00000018'` en `src/components/ui/PopupMenu.tsx:229` (`PopupScrim`), `src/components/ui/QuickAddFab.tsx:286` y `src/quickadd/QuickAddOverlayApp.tsx:140,150`. El token `colors.scrim` (`#00000066` en ambos esquemas, `tokens.ts:88,123`) tiene 0 usos vía `colors.scrim` en UI: **no es el scrim que se usa ahí**. Se documenta tal cual; no se inventa un token nuevo para esto sin actualizar primitivas y este doc.

## 8. Iconografía

Catálogo cerrado en `src/assets/icons/`: `catalog.ts` define los 43 nombres como `as const satisfies Record<string, IconDefinition>` y exporta `IconName = keyof typeof iconCatalog`. `index.ts` reexporta `Icon`, `getTabIcon`, `IconProps` e `IconName`. `Icon.tsx` resuelve la plataforma:

- **iOS:** SF Symbol (`image` desde `ImageFactory.loadFromSymbol(sfSymbol)`), con fallback: si la carga falla, `questionmark.circle` (`Icon.tsx:17-18`).
- **Android:** imagen Phosphor desde `phosphorImages[name]` (`src/assets/icons/generated/index.ts`, generado por `bun run icons:sync`; su cabecera dice «Edit ../catalog.ts instead»).

Cada entrada empareja `sfSymbol` ↔ nombre Phosphor ↔ `weight`. Ejemplos (la lista completa vive en `catalog.ts`, no se duplica aquí):

| Nombre | SF Symbols (iOS) | Phosphor (Android) | Nota |
| --- | --- | --- | --- |
| `alert` | `exclamationmark.triangle` | `warning` | — |
| `menu` | `line.3.horizontal` | `list` | — |
| `movements` | `arrow.left.arrow.right` | `swap` | — |
| `check` | `checkmark` | `check` | — |
| `wallet` / `plataTab` | `wallet.pass` | `wallet` | Mismo par, dos nombres de dominio |
| `moto` | `bicycle` | `motorcycle` | `motorcycle` de Phosphor exige iOS 17 en SF; con target iOS 16 el glifo SF disponible es `bicycle` (comentario en `catalog.ts`) |

| Tema | Regla / estado |
| --- | --- |
| Peso | El tipo admite `thin/light/regular/bold/fill/duotone`, pero **las 43 entradas actuales usan `regular`** |
| Tamaños | Sin token de tamaño: en el call site se declara `layout={{ width, height }}`. Observados con layout numérico en `<Icon>`: núcleo frecuente **14, 16, 18, 20, 22 px** (mayoría de usos) y puntuales 12, 17, 24, 26, 30, 36 y 44 px. Para UI nueva, quedarse en el núcleo 14–22 salvo justificación del componente |
| Color | En UI visible, `tintColor` sale del tema (`colors.*` o variable derivada de `colors.*`, p. ej. `tint` en `BandejaItemCard`/`PocketCarousel`); nunca hex suelto |
| Emojis | Prohibidos como iconos: todo icono pasa por el catálogo |

Uso: `<Icon name={...} />` en pantallas y primitivas; `getTabIcon(name)` para la tab bar (en iOS devuelve `{ sfSymbol }`, en Android la imagen Phosphor, `Icon.tsx:38-43`). Nunca importar un SVG/SF Symbol/Phosphor suelto en una pantalla.

Proceso mínimo para un icono nuevo:

1. Añadir la entrada `{ sfSymbol, phosphor, weight }` a `src/assets/icons/catalog.ts`, con un SF Symbol disponible desde iOS 16 (target del proyecto).
2. Ejecutar `bun run icons:sync` y versionar los archivos generados en `src/assets/icons/generated/`.
3. Consumirlo solo vía `Icon` o `getTabIcon`. Si cambia un SVG empaquetado, reconstruir la app nativa (recargar solo JS deja el recurso viejo).

Huecos honestos (no definidos hoy): **sin grid ni escala de tamaños de icono** (cada call site declara su `width/height` literal), **sin escala de peso por uso** (el peso vive fijo en el catálogo) y **sin token de color por icono** (el `tintColor` se decide en el call site desde el tema).

## 9. Dark/light y glass

- **Paleta paralela:** `lightPalette` y `darkPalette` exponen las mismas 32 claves (`tokens.ts:56,91`); `useTheme()` devuelve una u otra según el esquema resuelto. En pantallas no se ramifica por esquema para colores de paleta: se usa `colors.*` y listo.
- **`isDark` solo fuera de la paleta:** valores que dependen del esquema más allá de los tokens de color — sombras literales (§7), scrims literales (§7), fondos glass/translúcidos (abajo) y sufijos alfa de brillos (p. ej. `AssistantGlow`). Si un valor ya existe como token de paleta, no se duplica con un ternario `isDark`.
- **Glass de `FloatingPill`** (`src/components/ui/FloatingHeader.tsx`): si hay superficie y `isLiquidGlassSupported`, pinta `LiquidGlassView` con `colorScheme = scheme` y `cornerRadius: radii.full` (sin la sombra de píldora en esa rama). Sin glass, fallback translúcido `isDark ? '#2A2A2AE8' : '#FFFFFFEB'`, con la sombra literal de §7 cuando aplica.
- **Glass de sidebar** (`src/components/ui/AppSidebar.tsx:919-938`): si hay soporte, backdrop `LiquidGlassView` con `tintColor: ${colors.surface}99`; sin glass, fondo `${colors.background}F2` (más imagen de backdrop si existe).

El detalle de primitivas y features (qué superficies son glass, cuándo se desactivan) vive en [02 Primitivas](02-primitives.md) y 04 Features; aquí solo quedan los valores.

## 10. Registro de tokens muertos/reservados

Consolida las notas de §1–§9. «Sin uso verificado» = definido en `tokens.ts` pero con 0 usos vía `colors.*` (o el consumo indicado) en `src/` fuera de `tokens.ts`, comprobado por grep. No usar en UI nueva sin actualizar este doc y el código.

| Token | Valor | Estado | Evidencia / sustituto real |
| --- | --- | --- | --- |
| `secondary`, `onSecondary`, `secondaryContainer`, `onSecondaryContainer` | Ver §1 | Definido, sin uso verificado en src | 0 hits `colors.secondary*` fuera de `tokens.ts`; no usar sin actualizar este doc |
| `accent` | `#10A37F` (ambos esquemas) | Definido, sin uso verificado en src | 0 hits `colors.accent` fuera de `tokens.ts` |
| `onBackground` | `#0D0D0D` / `#ECECEC` | Definido, sin uso verificado en src | 0 hits `colors.onBackground`; el texto principal va con `onSurface` |
| `surfaceContainerLowest` | `#FFFFFF` / `#171717` | Definido, sin uso verificado en src | 0 hits `colors.surfaceContainerLowest`; fuera del orden de superficies (§1) |
| `scrim` | `#00000066` (ambos esquemas) | Definido, sin uso verificado en src | 0 hits `colors.scrim` en UI; los scrims reales son literales `#00000018`/`#00000040` (§7) |
| `onTertiary`, `onTertiaryContainer` | Ver §1 | Definido, sin uso verificado en src | 0 hits `colors.onTertiary*`; `tertiary` y `tertiaryContainer` sí están en uso |
| `onError` | Ver §1 | Definido, sin uso verificado en src | 0 hits exactos `colors.onError` fuera de `tokens.ts` (los hits por substring son `onErrorContainer`) |
| `spacing.section` | 24 | Reservado, sin uso | 0 hits fuera de `tokens.ts`; usar `spacing.xl` (= 24, con uso real) |
| `radii.default` | 10 | Reservado, sin uso | 0 hits `radii.default` fuera de `tokens.ts` |
| `radii.xl` | 24 | Reservado, casi sin uso | 1 hit: `src/screens/debts/DebtCard.tsx:117`; para sheets/menús preferir `radii['2xl']` (también 24) |
| `fonts.textTabular` | OpenSans-Regular | Legacy, no usar en UI nueva | Solo `ResumenScreen.tsx:194,677` (pantalla muerta, no en `RootNavigator`); ver §5 |

Cómo reverificar este registro:

- Muertos de color: `grep -rn "colors.<token>" src` excluyendo `src/theme/tokens.ts` debe dar 0 (en UI; el mock de test citado en §1 no cuenta como uso).
- `fonts.textTabular`: `grep -rn "textTabular" src` (solo definición y `ResumenScreen.tsx`) y `grep -rn "ResumenScreen" src/navigation` (solo el comentario «dead ResumenScreen barrel»).
- Hex de la tabla §1: deben coincidir con `lightPalette`/`darkPalette` en `src/theme/tokens.ts`.
