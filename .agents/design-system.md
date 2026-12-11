# Sistema de diseño — SanQuincena

App nativa de finanzas personales construida con NitroUI para iOS y Android. Interfaz en español, modo claro/oscuro automático o manual, y montos en COP.

## 1. Principios

**Canvas limpio.** El fondo es `background`; las superficies existen para agrupar información, no para decorar. Sin texturas, ilustraciones de relleno ni contenedores innecesarios.

**Una jerarquía por pantalla.** Un solo número protagonista (saldo o total), secciones con `headlineMd`, filas con `titleMd` y metadatos con `bodySm`. Si todo resalta, nada resalta.

**Divulgación progresiva.** La pantalla muestra el resumen y la acción principal; el detalle vive en una pantalla del stack o en un sheet modal. Los formularios largos no se incrustan en la pantalla raíz.

**Superficies con propósito.** `surface` para contenido principal, `surfaceContainerLow` para paneles internos y campos, `surfaceContainer` para pistas y píldoras inactivas. `warning` y `error` solo cuando el estado es realmente de advertencia o error.

**Accesibilidad WCAG AA.** Todo control tiene etiqueta en español, rol y estado; los pares de color definidos abajo cumplen contraste AA. Las acciones miden al menos 44×44; los compactos existentes (segmento, cierre de sheet) no se reducen más. El color nunca es la única señal: se acompaña de texto, signo o ícono.

**Consistencia antes que novedad.** Se reutilizan tokens y primitivas antes de crear variantes. Una pantalla nueva no introduce colores, radios, sombras ni duraciones propias.

## 2. Tokens

Todos los valores viven en `src/theme/tokens.ts` y se consumen con `useTheme()`. No se duplican hex, tamaños ni duraciones en pantallas. `isDark` se usa solo para valores que dependen del esquema fuera de la paleta: sombras, glass, overlays y el fallback translúcido del header.

### 2.1 Color

| Token                    | Uso                                       | Claro       | Oscuro      |
| ------------------------ | ----------------------------------------- | ----------- | ----------- |
| `primary`                | CTA, ingresos, capital, acentos activos   | `#006950`   | `#19C37D`   |
| `onPrimary`              | Texto/ícono sobre `primary`               | `#FFFFFF`   | `#052E1E`   |
| `primaryContainer`       | Fondo de badges, avatares y énfasis tonal | `#E6F4EE`   | `#1E3A2F`   |
| `onPrimaryContainer`     | Texto sobre `primaryContainer`            | `#00382A`   | `#A7F3D0`   |
| `secondary`              | Acento secundario                         | `#3C6657`   | `#B4B4B4`   |
| `onSecondary`            | Texto sobre `secondary`                   | `#FFFFFF`   | `#171717`   |
| `secondaryContainer`     | Fondo secundario tonal                    | `#BEEDD9`   | `#2F2F2F`   |
| `onSecondaryContainer`   | Texto sobre `secondaryContainer`          | `#09372A`   | `#ECECEC`   |
| `tertiary`               | Deuda, intereses, serie alterna           | `#9A3F35`   | `#F87171`   |
| `onTertiary`             | Texto sobre `tertiary`                    | `#FFFFFF`   | `#450A0A`   |
| `tertiaryContainer`      | Fondo de íconos de deuda                  | `#FFDAD5`   | `#3B1D1D`   |
| `onTertiaryContainer`    | Texto sobre `tertiaryContainer`           | `#5F140F`   | `#FECACA`   |
| `error`                  | Saldo negativo, error, acción destructiva | `#BA1A1A`   | `#F87171`   |
| `onError`                | Texto sobre `error`                       | `#FFFFFF`   | `#450A0A`   |
| `errorContainer`         | Fondo de error/bloqueo                    | `#FFDAD6`   | `#3B1D1D`   |
| `onErrorContainer`       | Texto sobre `errorContainer`              | `#93000A`   | `#FECACA`   |
| `background`             | Fondo de pantalla y de sheet              | `#F9F9F9`   | `#212121`   |
| `onBackground`           | Texto sobre `background`                  | `#0D0D0D`   | `#ECECEC`   |
| `surface`                | Tarjetas, menús, píldoras                 | `#FFFFFF`   | `#2A2A2A`   |
| `surfaceContainerLowest` | Superficie más baja                       | `#FFFFFF`   | `#171717`   |
| `surfaceContainerLow`    | Campos de texto y paneles internos        | `#F4F4F4`   | `#262626`   |
| `surfaceContainer`       | Controles inactivos, track segmentado     | `#ECECEC`   | `#2F2F2F`   |
| `surfaceContainerHigh`   | Pista de switch apagado, énfasis          | `#E3E3E3`   | `#383838`   |
| `onSurface`              | Texto e íconos principales                | `#0D0D0D`   | `#ECECEC`   |
| `onSurfaceVariant`       | Metadatos, labels, texto de apoyo         | `#5D5D5D`   | `#B4B4B4`   |
| `outline`                | Líneas de gráfico y bordes de énfasis     | `#8E8E8E`   | `#8E8E8E`   |
| `outlineVariant`         | Bordes de 1 px y divisores                | `#E5E5E5`   | `#363636`   |
| `warning`                | Piso de liquidez, advertencia             | `#F59E0B`   | `#F59E0B`   |
| `warningContainer`       | Fondo de tarjeta de advertencia           | `#FEF3C7`   | `#3B2E14`   |
| `onWarningContainer`     | Texto sobre `warningContainer`            | `#92400E`   | `#FDE68A`   |
| `accent`                 | Acento alterno de datos                   | `#10A37F`   | `#10A37F`   |
| `scrim`                  | Velo de menús y overlays                  | `#00000066` | `#00000066` |

Reglas:

- Orden de superficie: `background` → `surface` → `surfaceContainerLow` → `surfaceContainer` → `surfaceContainerHigh`. No se salta a `surfaceContainerHigh` para texto o contenido.
- `primary` es acción y dato positivo; `tertiary` es deuda/interés; `error` es negativo, inválido o destructivo. No se intercambian.
- `warningContainer` y `errorContainer` son fondos completos: el texto encima usa el par `onWarningContainer` / `onErrorContainer` o, para texto principal, `onSurface`; nunca un color de otra familia.
- `warning` es relleno, trazo o borde. Para texto de advertencia se usa `onWarningContainer` (o `onSurface` sobre `warningContainer`); `warning` como color de texto no cumple contraste AA en modo claro.
- `outlineVariant` es el borde por defecto; `outline` no se usa para divisores.
- Prohibido usar un color de texto sobre un fondo sin token de contraste pareado.

### 2.2 Espaciado

| Token                | Valor | Uso                                                    |
| -------------------- | ----- | ------------------------------------------------------ |
| `spacing.xxs`        | 2     | Micro gap dentro de una pila label–valor o icono–texto |
| `spacing.xs`         | 4     | Separación label–valor, gaps mínimos                   |
| `spacing.sm`         | 8     | Gap entre metadatos y acciones                         |
| `spacing.md`         | 12    | Padding de filas, campos y paneles                     |
| `spacing.lg`         | 16    | Padding por defecto de tarjeta                         |
| `spacing.xl`         | 24    | Bloques internos y vacíos                              |
| `spacing.section`    | 24    | Bloques de configuración                               |
| `spacing.pageMargin` | 16    | Margen horizontal de pantalla                          |

El margen horizontal de toda pantalla y sheet es `spacing.pageMargin`. Las pantallas raíz usan `spacing.lg` entre secciones; `spacing.xl` y `spacing.section` quedan para bloques internos y vacíos. El contenido de tarjeta no va de borde a borde: `spacing.lg` por defecto, `spacing.md` para tarjetas densas y `padding={0}` para listas con filas de padding interno. Los valores fuera de la escala (6, 10, 14) solo se permiten como geometría de un control dentro de su primitiva, nunca como separación entre elementos.

### 2.3 Radios

| Token                        | Valor   | Uso                                            |
| ---------------------------- | ------- | ---------------------------------------------- |
| `radii.sm`                   | 6       | Badges                                         |
| `radii.default` / `radii.xl` | 10 / 20 | Reservados; no usar en UI nueva                |
| `radii.md`                   | 12      | Inputs, contenedores de campo y filas de lista |
| `radii.lg`                   | 16      | Tarjetas, sheets                               |
| `radii.2xl`                  | 24      | Menú flotante de alta rápida                   |
| `radii.full`                 | 9999    | Botones, píldoras, switch, avatares            |

No se inventan radios intermedios. Un contenedor nuevo se mapea a `md`, `lg`, `2xl` o `full`.

### 2.4 Escala tipográfica

| Token             | Tamaño / línea | Peso     | Uso                                  |
| ----------------- | -------------- | -------- | ------------------------------------ |
| `displayLg`       | 36 / 42        | bold     | Saldo héroe; máximo uno por pantalla |
| `displayLgMobile` | 30 / 36        | bold     | Monto principal en detalle           |
| `headlineLg`      | 22 / 28        | semibold | Título de vista excepcional          |
| `headlineMd`      | 18 / 24        | semibold | Título de sección y de sheet         |
| `titleLg`         | 16 / 22        | semibold | Título de tarjeta o estado vacío     |
| `titleMd`         | 14 / 20        | semibold | Filas y títulos densos               |
| `bodyMd`          | 14 / 20        | regular  | Texto principal                      |
| `bodyLg`          | 16 / 24        | regular  | Mensajes de chat y lectura continua  |
| `bodySm`          | 12 / 16        | regular  | Metadatos, hints y errores           |
| `labelLg`         | 14 / 20        | medium   | Botones md/lg                        |
| `labelMd`         | 12 / 16        | medium   | Labels de campo, botón sm, segmentos |
| `labelSm`         | 11 / 14        | medium   | Badges, captions y píldoras          |
| `monoMd`          | 13 / 18        | medium   | Referencia para cifras tabulares     |

Cada `Text` declara siempre `fontSize`, `lineHeight` y `fontWeight` (o `font` para cifras). No se usan tamaños sueltos, mayúsculas sostenidas ni negritas fuera de títulos y énfasis.

### 2.5 Movimiento

| Token                 | Valor   | Uso                                   |
| --------------------- | ------- | ------------------------------------- |
| `motion.stateChange`  | 0.12 s  | Cambio de estado y respuesta al toque |
| `motion.surfaceEnter` | 0.24 s  | Entrada de superficie                 |
| `motion.surfaceExit`  | 0.16 s  | Salida de superficie                  |
| `motion.curve`        | EaseOut | Curva base                            |

Guía completa, piezas y recetas: [motion.md](motion.md).

Patrones existentes: presión de botón a escala `0.96`, tarjeta a `0.985`, chip/píldora a `0.95`, con retorno por `animateSpring`; el thumb del switch viaja 20 px con spring de 0.22 s; el segmento activo viaja con una sola píldora cuando el control es `fullWidth`; los badges de estado entran y pulsan con `AnimatedBadge`; los menús anclados (`PopupMenu`: avatar/tema y filtro del título) reutilizan la entrada del menú de alta rápida: escala `0.88` desplazada 18/34 px desde el ancla con spring de 0.82, filas escalonadas 18 ms y salida a escala `0.94` (12/24 px) que se desmonta al terminar. Las animaciones son imperativas (`view.animate` / `view.animateSpring`) y usan los tokens; no se agregan animaciones decorativas ni bucles.

### 2.6 Bordes y elevación

- Borde estándar: `hairlineBorderLayout(1)` en `layout` + `hairlineBorderStyle(colors, colors.outlineVariant)` en `style`. Ambos helpers van juntos.
- Sombra: siempre con `safeBoxShadow([...])`; en plataformas sin soporte devuelve `undefined`.
- Sombras existentes: tarjeta elevada `0/2/8` al 7–25 %; píldora flotante `0/3/12`; segmento activo `0/1/3`.
- Los menús anclados (`PopupMenu`) y el FAB **no llevan sombra**: una sombra sobre una superficie que escala o cambia de variante se anima mal. El menú se separa con borde `outlineVariant` y el scrim; el FAB, con su color `primary`.
- No hay sombra en texto, campos, filas ni tarjetas planas. La elevación indica que algo flota sobre el contenido.

## 3. Tipografía y cifras

La app usa la fuente nativa del sistema en todo el texto: no se declara `fontFamily` y `Text` hereda la tipografía de iOS/Android. Esto garantiza legibilidad, métricas correctas y compatibilidad con las preferencias del sistema.

**Excepción justificada: NotoSansMono.** Los dígitos de NotoSansMono son tabulares: todos ocupan el mismo ancho, por lo que las columnas de importes no bailan al cambiar de valor. Se usa únicamente a través de `fonts.tabularRegular` y `fonts.tabularBold` del tema.

- Sí: saldos, totales, proyecciones, cuotas, abonos, deltas, montos de filas y cualquier columna que se compare verticalmente. El prefijo `$` de `MoneyInput` también lo usa.
- Sí: `Badge` con `tabular` cuando el badge contiene un monto.
- No: títulos, prosa, labels, fechas, porcentajes, botones, navegación ni badges de estado sin monto.
- No: importar los `.ttf` fuera de `tokens.ts` ni pasar `font` a `TextInput`; el input nativo conserva la fuente del sistema.
- Los montos se formatean con `formatCOP` (o `formatCOP(..., { signed, compact })`); nunca se concatenan símbolos ni separadores a mano.

## 4. Componentes

Importar desde `src/components/ui` (o `src/components/MoneyInput`). Si existe una primitiva para el caso, se usa; no se crea una copia local con otro estilo.

### Card

Superficie base con borde de 1 px, radio 16 y padding 16 por defecto. Variantes: `surface` (contenido), `low` (panel interno), `container` (más contraste), `warning` y `error` (estados semánticos). Props: `padding`, `elevated`, `onPress`, `layout`, `style`.

- `padding={0}` para listas con filas separadas por divisores.
- `onPress` solo para navegación secundaria; una acción principal o destructiva va en `Button`.
- No anidar más de dos niveles de tarjeta; para el nivel interno usar `low` o `container`.

### Tarjeta wallet de deuda (`DebtCard`)

Excepción documentada a `Card`: en Deudas, la tarjeta frontal es una wallet de altura fija (204) sin sombra (escala durante el swipe; ver motion.md), con fondo raster WebP por preset (~40 KiB, degradado diagonal + contornos horneados por `scripts/generate-debt-card-assets.ts`; un bitmap cacheado sobrevive el reordenamiento de la pila sin parpadeos en gama baja) recortado al radio — y todo el texto en el `onColor` del preset. Contenido mínimo: estado (ícono/tipo, píldora Activa/Saldada/No amortiza), «Saldo actual» y un dato de fecha (corte o pago); cuota, split capital/interés y simulador viven en el detalle. Las vecinas usan la variante compacta `neighbor` (saldo + chevron en la fila superior, sin bloque central) y la pila va anclada arriba (frontal a ras del contenedor, sin espacio superior reservado) y las vecinas se apilan debajo; al cambiar de tarjeta la frontal baja al fondo de la pila y la entrante cruza por encima a su slot, con flip de z-order al cruzar el punto medio del arrastre. Los presets son siempre oscuros con texto blanco (6, en `domain/debtCardPresets.ts`); el usuario solo elige preset, nunca colores libres. En el detalle, el mismo fondo sube a sangre completa bajo la status bar (hero fijo, header nativo oculto solo en esa pantalla, back en `FloatingPill`) y todo el hero es el shared element `debt-<id>` (en Android el vuelo se manifiesta como corte directo, igual que `event-<key>` en Línea temporal; verificado en POCO, no es regresión del wallet).

### Button

Acción táctil con radio full, altura mínima 44 (`lg` 48) y presión animada. Variantes: `primary`, `secondary`, `subtle`, `tonal`, `destructive`, `ghost`, `icon`. Tamaños: `sm`, `md`, `lg`. Props: `title`, `accessibilityLabel`, `disabled`, `leftIcon`, `rightIcon`, `fullWidth`, `layout`, `style`.

- `primary`: una sola CTA principal por bloque; `secondary`: acción neutral (Cancelar, Transferir, filtros).
- `subtle`: énfasis bajo sobre fondo claro; `tonal`: estado activo/seleccionado; `ghost`: acción terciaria sin fondo.
- `destructive`: texto rojo y fondo neutro, siempre con confirmación si es irreversible; `icon`: 44×44, requiere `accessibilityLabel` e ícono.
- Deshabilitado aplica opacidad 0.45. No se inventan estados de carga dentro del botón.

### Badge

Etiqueta corta de una línea, radio 6, sin interacción. Tonos: `neutral`, `primary`, `warning`, `error`; tamaños `sm` y `md`; `tabular` para montos.

- Solo estado, categoría o metadato: nunca sustituye un botón ni envuelve más de una línea. El tono debe coincidir con el significado (`warning` para advertencias, `error` para vencido/negativo).
- Para un badge que aparece, desaparece o cambia de valor en el lugar se usa `AnimatedBadge`: se renderiza siempre y se controla con `visible` (y `pulseValue` para el contador). Alternar el elemento con un ternario pierde la animación de salida.

### SegmentedControl

Selector exclusivo de 2–4 opciones. Genérico sobre el valor string; props `options`, `value`, `onChange`, `fullWidth`. Track en `surfaceContainer`, radio full, segmento activo en `surface` con sombra y texto semibold.

- Opciones cortas (1–2 palabras) y paralelas gramaticalmente. `fullWidth` cuando deben repartir el ancho; si no, se alinea al inicio.
- Con `fullWidth`, el estado activo es una sola píldora que viaja entre segmentos; con anchos variables se mantiene el fondo por segmento.
- Cada opción anuncia su estado seleccionado; no se agrega un check manual.

### ToggleSwitch

Interruptor inmediato con track 48×28, thumb de 20 y fila mínima de 44. Props: `value`, `onValueChange`, `disabled`, `label`, `accessibilityLabel`, `layout`.

- Se usa para activar/desactivar algo que surte efecto al instante (incluir en proyección, pausar una regla); si el cambio requiere “Guardar”, es un campo del formulario.
- La etiqueta debe nombrar el efecto completo: “Incluir arriendo en la proyección”, no solo “Activo”.

### TextField

Campo de texto con label, contenedor de 48 (multilínea 160), radio 12 y fondo `surfaceContainerLow`. Props: `label`, `value`, `onChangeText`, `onBeforeTextChange`, `placeholder`, `error`, `hint`, `suffix`, `multiline`, `minHeight`, `accessibilityLabel`, `quickActions`, `dimmed`, `layout`.

- `onBeforeTextChange` aplica sanitización mientras se escribe; no se valida solo al guardar. El error reemplaza al hint, va en `bodySm` y color `error`; el hint explica formato o consecuencia.
- Los chips de `quickActions` son atajos opcionales, no la única forma de entrar un valor. Para dinero se usa `MoneyInput`, nunca `TextField`.
- `quickActions` abre un `QuickActionMenu` anclado al disparador. Dentro de un sheet flota con scrim (`FieldActionMenuHost`) sin cambiar el alto del formulario; fuera de un sheet cae en el panel inline. El host espera a que el teclado cierre antes de medir y conserva el panel hasta terminar la salida. Si el menú no cabe, elige el lado con más espacio, limita su alto y las filas hacen scroll con un fundido de borde arriba y abajo.

### MoneyInput

Campo especializado en COP: prefijo `$`, sufijo `COP`, solo dígitos, formateo con separadores y botón de limpiar. Props: `value`, `onChangeValue`, `label`, `hint`, `error`, `placeholder`, `maxDigits` (12), `initialEmptyIfZero`, `autoFocus`, `hideClear`, `quickActions`, `dimmed`, `ref`.

- El valor es un entero de pesos; no se manejan centavos. El formateo y el saneamiento viven en `domain/format`; no se duplican en pantallas.
- No se le pasa `font`, `keyboardType` ni estilos internos al `TextInput`.

### EmptyStateCard

Tarjeta centrada para colecciones vacías y onboarding. Props: `title`, `description`, `primaryAction`, `secondaryAction`, `icon`, `layout`. Ícono de 20–22 dentro de un círculo de 48 en `primaryContainer`.

- Una acción primaria y, como máximo, una secundaria; ambas de ancho completo y apiladas. El texto explica qué falta y qué hacer, sin culpar al usuario.
- No se usa para errores: para eso existe `Card` con variante `warning` o `error`.

### SheetHeader y SheetFormLayout

`SheetFormLayout` es el contenedor obligatorio de todo sheet modal: header, scroll con insets de teclado y footer inline por defecto. Props: `title`, `subtitle`, `onClose`, `footer`, `footerPlacement` (`'inline'` por defecto), `fitToContent`, `compactWhenKeyboardOpen`, `bottomInset`, `keyboardInset`. `SheetHeader` admite `closeLabel`, `rightAction` y `showGrabber`.

- `footer` con acciones en fila y `layout={{ flex: 1 }}` para repartir; secundaria a la izquierda, primaria a la derecha.
- El sheet nativo ya muestra grabber (`sheetGrabberVisible`); no se activa `showGrabber` salvo que se necesite uno dentro del contenido.
- El botón de cierre por defecto mide 38×38 dentro del header; es la excepción compacta permitida.
- Los sheets modales usan `sheetCornerRadius` de 24 en las esquinas superiores. El parche de `ModalSheet` recorta el contenido a esa forma, así el redondeo sigue visible cuando el sheet se desacopla al arrastrarlo.
- No se construyen sheets con `View` + `ScrollView` propios.

### FloatingHeader, FloatingPill, FloatingIconButton y AvatarBadge

Header flotante de las pantallas raíz de tab. `FloatingHeader` recibe `title`, `leftContent`, `rightContent`, `secondaryRow`, `showSidebarButton`, `showAvatarMenu` y `titleMenu`. Incluye el degradado atmosférico superior, el botón de sidebar a la izquierda, el título centrado sin superficie, las acciones laterales y el menú de perfil/tema. Ya no se pinta un subtítulo junto al título en ninguna pantalla. El título queda centrado en la pantalla: ambos lados reservan el inset del cluster de botones más grande (`getFloatingHeaderTitleInsets` en `floatingHeaderLayout.ts`, con conteo automático de acciones vía `countFloatingHeaderActions`), así que agregar un botón a cualquier lado nunca desplaza el título.

- A la izquierda va un botón circular (`FloatingIconButton` con el ícono `menu`, `accessibilityLabel` «Abrir menú de páginas») que abre el sidebar global (`AppSidebar` vía `useAppSidebar`). La prop `showSidebarButton` (default `true`) lo oculta; el asistente la pasa en `false`.
- `titleMenu` convierte el título centrado en un dropdown anclado (`accessibilityLabel`, `sectionLabel`, `items` con `icon`/`selected`, `onSelect`), anclado bajo el título con `left` igual al inset de la zona izquierda. Se usa cuando una pantalla tiene varias vistas de la misma lista: en Línea temporal el filtro activo va en la `accessibilityLabel` del disparador y visible en la `secondaryRow` existente; no se agregan chips nuevos. El fondo es `surface` con `radii.lg`, borde `outlineVariant` y la entrada de `PopupMenu` (spring desde el ancla con filas escalonadas); no lleva sombra y el chevron rota 90°/–90°.
- Con el botón visible, el header reporta al sidebar su foco (`reportFocusedRoute`/`reportBlurredRoute`) para armar el gesto de apertura solo en pantallas raíz con `FloatingHeader`; en los detalles queda intacto el gesto nativo de back.

- Alturas: barra 44, gap superior 6, fila secundaria 40 con gap 8. No se modifican a mano.
- El título usa `FloatingPill` sin superficie ni sombra (`surface={false}`, `shadow={false}`): se ve solo el texto. `FloatingPill` con superficie sigue para otros usos flotantes y conserva liquid glass con fallback translúcido, borde y sombra.
- `FloatingIconButton` requiere `accessibilityLabel`; `AvatarBadge` muestra iniciales o el ícono de usuario.
- Elegir un modo de color cierra el menú y aplica el tema cuando termina la salida (`onClosed` de `PopupMenu`): el repintado de todas las pantallas es pesado y, si ocurre antes, tapa la animación de cierre.
- El título se limita a una línea; el header no reemplaza al header nativo de un detalle.
- El asistente reutiliza `FloatingHeader` con `showSidebarButton={false}` y `showAvatarMenu={false}`: título centrado en la pantalla, nueva conversación e historial a la izquierda y cerrar a la derecha, para que el cluster del historial (condicional) no desplace el título. La conversación pasa por detrás del header y reserva espacio con `getFloatingHeaderContentOffset`.
- `QuickAddFab` es la entrada de alta de las pantallas raíz: FAB primario de 56, sin sombra, y menú flotante de acciones (borde, sin sombra). Las pantallas que lo usan suman `QUICK_ADD_CONTENT_INSET` al `paddingBottom` de su scroll.

### Accesibilidad compartida

`Button`, `SegmentedControl` y `ToggleSwitch` ya configuran rol, etiqueta y estado con `useAccessibility`. Cualquier `View` presionable nuevo debe llamar a `useAccessibility(viewRef, label, role, enabled, checked, onActivate)` y limpiar el recognizer al desmontar.

- Roles disponibles: `button`, `switch`, `text`. Las etiquetas van en español, sin la palabra “botón” y con el contexto: “Limpiar monto”, “Abrir configuración del bolsillo”.
- Los íconos decorativos no reciben etiqueta; el control que los contiene sí.

## 5. Patrones de pantalla

### 5.1 Navegación

Tres tabs nativos: Hoy, Plan y Plata. No hay tab «Más» ni pantalla de grilla: el resto de páginas (Línea temporal, Deudas y por cobrar, Metas, Prestaciones, Comprobantes y Asistente) vive en el sidebar global (`AppSidebar`, de ancho completo y fondo translúcido) accesible desde el botón del `FloatingHeader` y por swipe a la derecha en las pantallas raíz con header. Cada tab tiene su propio stack; el stack raíz contiene Perfil, el sheet de respaldo y los formularios de alta rápida (movimiento, deuda, por cobrar y transferencia), para que el `QuickAddFab` los abra desde cualquier tab. Los headers nativos se ocultan en las pantallas raíz y se muestran en los detalles. Los sheets usan `presentation: 'modal'`, detents `[0.9, 1]`, detent inicial completo y grabber nativo. La única pantalla de la pila raíz que no es sheet es el asistente: va como `card` a pantalla completa para que su fondo llegue al borde inferior (el host del sheet inserta la barra de navegación). El back de Android queda en manos del stack nativo, salvo con el sidebar abierto, que lo intercepta para cerrar el panel antes de navegar.

### 5.2 Pantalla raíz de tab

Estructura canónica:

```tsx
return (
  <View layout={{ flex: 1 }} style={{ background: colors.background }}>
    <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
      <ScrollViewContent
        layout={{
          paddingHorizontal: spacing.pageMargin,
          paddingTop: getFloatingHeaderContentOffset(insets.top),
          paddingBottom: getFloatingBottomContentOffset(insets.bottom),
          gap: spacing.lg,
        }}
      >
        {/* secciones */}
      </ScrollViewContent>
    </ScrollView>
    <FloatingHeader title="Hoy" />
  </View>
);
```

- El header va al final del árbol; sus elementos se posicionan en absoluto para quedar sobre el scroll.
- Nunca se agrega un título de página dentro del scroll: el título vive en el header flotante centrado, sin superficie.
- `getFloatingHeaderContentOffset` y `getFloatingBottomContentOffset` son obligatorios; no se usan números mágicos para el safe area.

### 5.3 Pantallas de detalle

Se abren dentro del stack de su tab, con header nativo visible y `SharedElement` que conecta la tarjeta de origen con el detalle. El contenido usa el mismo fondo, márgenes y tarjetas; no llevan `FloatingHeader`. Las acciones de pago, abono o eliminación se agrupan al final, con confirmación en dos pasos para lo irreversible.

### 5.4 Sheets modales

Todo formulario o flujo de decisión vive en un sheet con `SheetFormLayout`. Contenido en una columna, gaps de 16 y footer **inline al final del contenido** (`footerPlacement: 'inline'`, el valor por defecto); `'fixed'` queda solo para casos que lo necesiten. El sheet se abre ajustado al contenido, puede arrastrarse a altura completa y sube a pantalla completa cuando aparece el teclado; al cerrarlo vuelve al último detent de contenido. El sheet no anida otro sheet; para elegir entre flujos se vuelve a la pantalla anterior. Si el teclado está abierto, el layout compacta gaps y padding automáticamente.

### 5.5 Listas y scroll

- Listas largas y reciclables: `List` + `createListDataSource` + `isContentEqualByType`, con `estimatedItemSize` y `contentPadding` calculado desde los offsets flotantes.
- Listas cortas y contenido heterogéneo: `ScrollView` + `ScrollViewContent`.
- Nunca se anida un `ScrollView` dentro de otro ni se pone una lista virtualizada dentro de un scroll. Un carrusel horizontal de tarjetas es una `List` horizontal dentro de una celda de la `List` vertical de la pantalla (como en el asistente), nunca dentro de un `ScrollView`.
- Filas de lista: padding horizontal 16, vertical 12, separador de 1 px `outlineVariant` con margen horizontal 16.
- El asistente usa una sola `List` con filas `intro`, `historyDivider` y `turn`; no separes el estado vacío en un `ScrollView` porque pierde el `refreshControl`.

### 5.6 Estados vacíos

- Colección vacía: `EmptyStateCard` con título en positivo, descripción accionable e ícono.
- Filtro sin resultados: `Card variant="low"` con texto centrado y, si aplica, acción “Ver todos”.
- Onboarding: `EmptyStateCard` con “Cargar datos de ejemplo” entre las acciones; el orden depende de cuál sea la acción principal de la pantalla.
- Con una alerta de recuperación activa, el estado vacío de onboarding se oculta aunque los datos no estén inicializados.

### 5.7 Loading y busy

No existe un spinner genérico en el sistema. El patrón es deshabilitar la acción (`disabled={busy}`), mantener el layout estable y mostrar el resultado en una `Card` baja o en un `Text` de estado. Las operaciones asíncronas deben evitar doble envío con una bandera `busy` y restaurarla en `finally`. No se bloquea la pantalla con overlays.

### 5.8 Errores y confirmaciones

- Error de campo: mensaje inline bajo el campo, color `error`, sin mover el layout.
- Error de pantalla o simulación: `Card variant="warning"` con explicación y acción de recuperación (“Quitar escenario”, “Editar piso”).
- Error global de cálculo/fecha: tarjeta de advertencia centrada, opciones de respaldo y ninguna acción que altere datos sin confirmación.
- Confirmación destructiva: primera pulsación cambia el botón a “Confirmar …”; la segunda ejecuta. Siempre hay “Cancelar” y el texto explica la consecuencia.
- Los mensajes de éxito usan `primary` o `onSurface`; no se agregan colores de celebración ni animaciones.

### 5.9 Formularios

Estado local en el sheet, validación al escribir y al guardar, error junto al campo, footer con Cancelar/Guardar. Los valores se guardan solo al confirmar; `MoneyInput` para montos y `TextField` para texto/fechas. Las listas de opciones cortas usan `SegmentedControl` o chips; las opciones excluyentes largas no se meten en un segmented.

### 5.10 Burbuja flotante (Android)

- La burbuja mide 56 dp y usa `primary` con `onPrimary`. Al abrir el menú se oculta y el botón de cierre ocupa su lugar exacto: círculo neutro `surfaceContainer` con `onSurface`.
- El menú se ancla a la burbuja (arriba/abajo y a izquierda/derecha), usa `radii['2xl']` (24), las mismas filas de `QUICK_ADD_ACTIONS` y **no lleva sombra**; el borde `outlineVariant` lo separa.
- El scrim es `#00000018` en claro y `#00000040` en oscuro. La pantalla base de un formulario conserva el mismo scrim detrás del sheet.
- La burbuja solo vive fuera de SanQuincena; dentro de la app el acceso rápido es el FAB de las pantallas raíz de tab.
- El permiso “Mostrar sobre otras apps” y la notificación permanente se activan desde Perfil; el overlay no muestra onboarding propio.

### 5.11 Asistente conversacional

- Cada respuesta usa una tarjeta `surface` con overline, badge de alcance (`Pagado` / `Registrado`) y cifra principal en fuente tabular.
- Pagado y registrado nunca se suman en la misma cifra: si conviven, van en bloques o pestañas separadas.
- En eventos, la fecha efectiva es la principal. Cuando la fecha programada difiere, se muestra una línea secundaria `Programado …` en `labelSm`; las fechas estimadas conservan el marcador `est.`.
- «Marcar pagado» solo aparece en eventos pendientes de una regla. La acción mueve caja de inmediato, actualiza la respuesta congelada y deja un recibo con `Deshacer`.
- Un pendiente con fecha programada anterior a hoy se marca con badge `Atrasado` en tono de error; «Pendiente» se reserva para lo que aún no vence.
- Las respuestas que recuperan una consulta o comparan con otra muestran una etiqueta pequeña sobre la tarjeta (`Consulta anterior`, `Detalle de la consulta`, `Comparación con la anterior`), no un subtítulo dentro de la cifra.
- Los handoffs de deuda, cobro y transferencia usan una tarjeta `low` con la etiqueta inferida y un único botón «Abrir formulario»; el formulario existente es la confirmación y no se ejecuta dinero desde el chat.
- Cobrar y pagar cuota son botones compactos dentro de su tarjeta de respuesta; tras la acción la respuesta se refresca y aparece un recibo con `Deshacer`. «Editar» en un recibo abre el formulario del movimiento.
- Si el estado cambió fuera de la conversación, la tarjeta antigua muestra «Actualizar respuesta» debajo; el botón recalcula con el query original y desaparece al quedar al día.
- Línea temporal incluye el chip `Rendimientos`; el deep link de una tarjeta de rendimientos abre ese filtro con su período.
- La vista previa en vivo usa una tarjeta compacta (`--low`) con overline, título, cifra, caption y un único botón «Responder». Las aclaraciones y comparaciones conservan la tarjeta completa porque sus chips son la interacción.
- La tipografía escala con el ajuste del sistema entre 1 y 1.3; el espaciado y los radios no cambian. Los botones y tarjetas deben tolerar ese crecimiento sin recortar texto.
- El handoff de transferencia puede confirmarse con «Transferir ahora» o abrirse en el formulario; la confirmación directa deja un recibo con Deshacer (transferencia inversa).
- Con el teclado abierto, la vista previa compacta oculta caption y línea secundaria para que «Responder» quede visible; la tarjeta congelada no se compacta.
- El composer del asistente se pega al borde superior del teclado y sobre él queda al menos la última fila de la conversación: el padding inferior usa el inset local de la pantalla, nunca el inset global de la app (en Android se duplicaría).
- La tarjeta de movimiento usa la misma anatomía en la previsualización y en el recibo: punto/estado + overline, monto en `headlineLg` tabular, título en `titleLg` y meta en `bodySm`; el recibo añade sus acciones y conserva el ancho de página. Al confirmar, el recibo vuela desde la posición de la previsualización hasta su lugar en la lista (0.36 s, ease-in-out).
- La tarjeta de comparación muestra los dos períodos en filas iguales con sus montos a la derecha, un `MetaChip` tabular con el delta (`$X más · +N %`) y nunca repite los montos en el resumen.
- Densidad de las tarjetas de respuesta: un solo héroe por card (la cifra `headlineLg`); el caption corto va como `MetaChip` pasivo junto al título o como meta de una línea, nunca como bloque de varias líneas. Los datos secundarios (segundo monto, punto más bajo, próximo pago) van en filas separadas por `AnswerDivider`, no en cajas `surfaceContainerLow` anidadas; la caja interna queda solo para el simulador abierto y los estados semánticos (`warning`/`error`). Las acciones de una card comparten una única fila de footer tras el divisor (chips `subtle` + ghost), y las acciones por fila (pagar, marcar pagado/cobrado) viven dentro de la columna derecha de su fila, sin línea propia. `MetaChip` (`answerParts.tsx`) es una píldora pasiva sin rol de botón para hechos cortos (conteos, fechas, cuotas, totales de tendencia con dot); los textos largos siguen como texto `bodySm`.
- Previews de listas en tarjetas de respuesta: máximo `EVENT_PREVIEW_COUNT` (5) filas antes de «Ver todas (N)», también en deudas (`visibleDebtRows`).
- El estado vacío lleva un bloom verde detrás del contenido (`AssistantGlow`): dos gradientes lineales estáticos derivados de `primary`, sin blur ni bitmaps. Es la única excepción de fondo decorativo del sistema y desaparece en cuanto existe un turno.
- Las respuestas se congelan al enviar; las filas se memoizan y no se usa `<Canvas>` dentro de la `List`.
- El pull en la parte superior carga los mensajes anteriores como turnos normales, separados por `ChatHistoryDivider` (hairlines + icono temático). No hay card ni header de historial. El spinner nativo se oculta con el color de fondo y el icono del divisor es el indicador visible; el intro sigue siendo una fila del `List` para que el gesto funcione con el chat vacío.
- Los mensajes anteriores son de solo lectura: `TurnRow` recibe `readOnly`, deshabilita las acciones de respuestas y oculta las de recibos; los recibos muestran «Historial». El aviso «No hay mensajes anteriores» también usa el divisor.

## 6. Reglas para agentes

### 6.1 Separación layout / style

NitroUI separa geometría y pintura. `layout` acepta solo estas claves:

`position`, `top`, `right`, `bottom`, `left`, `flex`, `flexDirection`, `flexWrap`, `gap`, `rowGap`, `columnGap`, `flexShrink`, `flexGrow`, `justifyContent`, `alignItems`, `alignSelf`, `width`, `height`, `aspectRatio`, `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `margin`, `marginHorizontal`, `marginVertical`, `marginTop`, `marginBottom`, `marginLeft`, `marginRight`, `padding`, `paddingTop`, `paddingBottom`, `paddingLeft`, `paddingRight`, `paddingHorizontal`, `paddingVertical`, `overflow`, `borderWidth`.

`style` acepta solo estas claves:

`opacity`, `borderColor`, `cornerRadius`, `maskedCorners`, `cornerCurve`, `translateX`, `translateY`, `translateZ`, `scale`, `scaleX`, `scaleY`, `scaleZ`, `rotate`, `background`, `boxShadow`, `filter`, `tintColor`.

Errores frecuentes: `backgroundColor` no existe (es `background`), `borderRadius` no existe (es `cornerRadius`), `borderWidth` va en `layout` y `borderColor` en `style`. No se pasan props de texto a `View` ni estilos de layout a `style`.

### 6.2 Imports y APIs

- Renderer y componentes: `nitro-ui-renderer`. Navegación: `nitro-ui-navigation`. Plataforma: `nitro-ui-core`. Glass: `nitro-ui-glass`. Gráficos: `nitro-ui-tgfx`.
- Prohibidos: `react-native`, `react-native-*`, `expo`, `expo-*`, `react-dom`, Tailwind, CSS Modules, `StyleSheet`, `className` y cualquier API del DOM.
- Prohibidos `localStorage`, `sessionStorage`, `document.*` y `window.addEventListener/location`.
- Estado persistente: `FinancialStore` y `src/storage/kv`; no se accede a MMKV desde una pantalla.
- Animación: métodos imperativos del `View`; no se usa `Animated`, `requestAnimationFrame` ni temporizadores para animar.

### 6.3 Prohibiciones visuales

- Sin gradientes nuevos. Los únicos degradados existentes son el velo atmosférico de `FloatingHeader`, el bloom del estado vacío del asistente (`AssistantGlow`) y el fundido de borde de los menús de campo con scroll (`FieldActionMenuHost`); no se replican en tarjetas, botones ni fondos ni se usan en otras pantallas.
- Sin fuentes personalizadas salvo NotoSansMono para cifras tabulares, según la sección 3.
- Sin colores, sombras, radios ni duraciones hardcodeadas. Las excepciones de glass y las sombras viven en las primitivas.
- Sin emojis como íconos: se usa el set de `src/assets/icons` con `tintColor`.
- Sin tarjetas dentro de tarjetas dentro de tarjetas; sin bordes decorativos dobles; sin fondos de color para bloques de texto.
- Sin texto sobre `primary` que no sea `onPrimary`; sobre `warningContainer`, `onWarningContainer` u `onSurface`; sobre `errorContainer`, `onErrorContainer` u `onSurface`.

### 6.4 Checklist previo a entregar UI

- [ ] Solo se usan tokens de `useTheme`; no hay hex, tamaños ni sombras sueltas.
- [ ] `layout` y `style` contienen únicamente las claves permitidas.
- [ ] La pantalla funciona en claro y oscuro; los pares de contraste son los del tema.
- [ ] Las acciones miden al menos 44×44 (los compactos existentes no se reducen) y tienen etiqueta/rol/estado.
- [ ] Se usan `getFloatingHeaderContentOffset` / `getFloatingBottomContentOffset`, safe area y keyboard inset.
- [ ] Existen estados vacío, busy, error y confirmación cuando el flujo lo requiere.
- [ ] Los montos usan `formatCOP`, `MoneyInput` y fuente tabular; no se pasó `font` a un `TextInput`.
- [ ] Los textos largos tienen `numberOfLines` o `flexShrink` y no se recortan en español.
- [ ] No se agregaron dependencias, imports prohibidos ni APIs del DOM.
- [ ] `bun test` y `bun run typecheck` pasan.

## 7. Referencias externas

`@openai/apps-sdk-ui` se consulta solo como inspiración visual de tono, densidad y jerarquía. Es una librería web (React + Tailwind + Radix) y **no se instala, no se importa y no se usa** en esta app. Sus tokens CSS, componentes, modos de visualización y utilidades de layout no aplican a NitroUI; la fuente de verdad es `src/theme/tokens.ts`, `src/components/ui` y los contratos de `tests/e2e/tier1_ui_contracts.test.ts`. Si una guía externa los contradice, prevalece el código del proyecto.
