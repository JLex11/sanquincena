# DS · 03 Patrones de pantalla
> Alcance: navegación, estructura de pantallas raíz y detalle, cabeceras, sheets, listas, tarjetas, chips, tiles de icono, barras de progreso, estados y formularios. Migra §5.1–5.9 y §6 del índice anterior corrigiendo la deriva frente al código.
> Fuentes: `git show HEAD:.agents/design-system.md` §5.1–5.9 y §6; verificado en `src/navigation/RootNavigator.tsx`, `src/navigation/sidebarDestinations.ts`, `src/components/ui/SheetFormLayout.tsx` y las rutas citadas por sección.
> Relacionados: [índice](../design-system.md) · [02 Primitivas](02-primitives.md) · [04 Features](04-features.md)

## 1. Navegación

Tres tabs nativos — **Hoy, Plan y Plata** — sin tab «Más» ni grilla. Cada tab tiene su propio stack; el stack raíz contiene Perfil, Prestaciones, los sheets de alta rápida y el asistente. Los headers nativos se ocultan en las pantallas raíz (`stackOptions.headerShown: false`, `src/navigation/RootNavigator.tsx:39`) y se muestran solo en detalles puntuales (ver §3).

### 1.1 Sidebar: destinos reales

`SIDEBAR_PAGE_DESTINATIONS` en `src/navigation/sidebarDestinations.ts` declara 3 tabs + 6 páginas. **Mi Moto no está en el sidebar**: `MiMotoHome` es una pantalla del stack de Plan (`RootNavigator.tsx:350`) a la que se llega desde una tarjeta de `PlanScreen` (`src/screens/plan/PlanScreen.tsx:760`); no aparece ni en `SIDEBAR_DESTINATIONS` ni en `SIDEBAR_GESTURE_ROUTES`.

| Destino (`id`) | Etiqueta | Tipo | Ruta real |
| --- | --- | --- | --- |
| `hoy` / `plan` / `plata` | Hoy / Plan / Plata | tab | `HoyTab` / `PlanTab` / `PlataTab` |
| `timeline` | Línea temporal | nested (PlanTab) | `LineaTemporalHome` |
| `debts` | Deudas y por cobrar | nested (PlanTab) | `DeudasHome` |
| `goals` | Metas | nested (PlanTab) | `MetasHome` |
| `payroll` | Prestaciones | root | `Prestaciones` |
| `receipts` | Comprobantes | root | `Comprobantes` |
| `assistant` | Asistente | root | `Asistente` |

El sidebar (`AppSidebar`, ancho completo y fondo translúcido) se abre desde el botón del `FloatingHeader` y por swipe a la derecha solo en `SIDEBAR_GESTURE_ROUTES` (`HoyHome`, `PlanHome`, `MovimientosHome`, `LineaTemporalHome`, `DeudasHome`, `MetasHome`).

### 1.2 Stacks por tab y raíz

| Stack | Pantallas |
| --- | --- |
| Hoy | `HoyHome`; `MovimientoDetalle` (`headerShown: true`, `sharedElementId: event-<occurrenceKey>`); sheets `ExcepcionPuntualSheet`, `PagoParcialSheet`, `CierreQuincenaSheet`, `AjustarSaldoSheet`, `EditarPisoSheet`, `WhatIfSheet` |
| Plan | `PlanHome`; `LineaTemporalHome`; `MovimientoDetalle` (header nativo + shared element); `DeudasHome`; `DeudaDetalle` (header nativo + `debt-<debtId>`); `MetasHome`; `MiMotoHome`; sheets `SimularAbonoSheet`, `WhatIfSheet`, `EditarPisoSheet`, `MotoFormSheet`, `MotoGastoSheet`, `DeudaPlanSheet`, `CreditSimulatorSheet` (+ los de excepción/pago parcial de Hoy) |
| Plata | `MovimientosHome`; `ReglaDetalle` (`headerShown: true`); sheets `ConfigurarBolsilloSheet`, `ControlSheet` |
| Raíz | `Onboarding`, `MainTabs`; `PerfilConfig` y `Prestaciones` con header nativo; alta rápida para cualquier tab: `MovimientoFormSheet`, `DeudaFormSheet`, `PorCobrarFormSheet`, `TransferirBolsillosSheet`; sheets de perfil/prestaciones/respaldo; `Asistente` (card, §1.3); `Comprobantes`, `EscanearComprobante`, `ComprobanteReview` con `stackOptions` (sin header); `ComprobanteReviewSheet` modal (§5) |

### 1.3 Sheets: detents reales (corrección)

El doc anterior afirmaba detents `[0.9, 1]`. **El código no los declara.** `sheetOptions` (`RootNavigator.tsx:43`) es solo:

```ts
const sheetOptions = { headerShown: false, sheetGrabberVisible: true, sheetCornerRadius: radii['2xl'] }
```

Cada sheet añade `presentation: 'modal', ...sheetOptions`. En Android el parche de `ModalSheet` mide el contenido y permite expandir los formularios largos antes de desplazarlos. En iOS `SheetFormLayout` calcula la altura. `sheetAllowedDetents: [fraction]` con `fraction` acotado a `0.25…1` (`src/components/ui/SheetFormLayout.tsx:146`). Únicas excepciones declaradas en navegación: `ComprobanteReviewSheet` con `sheetAllowedDetents: [1]` y `sheetGrabberVisible: false` (`RootNavigator.tsx:590`), y cualquier sheet con `fitToContent={false}`, que fuerza `[1]` en `SheetFormLayout`.

### 1.4 Asistente y back de Android

- `Asistente` va como `presentation: 'card'` a pantalla completa, no como sheet: el host del sheet inserta la barra de navegación y cortaba el bloom del estado vacío 20 dp sobre el borde inferior (`RootNavigator.tsx:556`, comentario en código).
- El back de Android queda en el stack nativo: `stackOptions.onAndroidBackPress: undefined` con `defaultBackTransition` (incluye gesto predictivo cancelable). Con el sidebar abierto, el puente nativo `src/native/sidebarBack.ts` (`registerSidebarBackHandlers` / `setSidebarBackEnabled`, usados por `AppSidebar`) gana la arbitración para cerrar el panel antes de navegar.

## 2. Pantalla raíz canónica

```tsx
return (
  <View layout={{ flex: 1 }} style={{ background: colors.background }}>
    <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
      <ScrollViewContent
        layout={{
          paddingHorizontal: spacing.pageMargin,
          paddingTop: getFloatingHeaderContentOffset(insets.top),
          paddingBottom: getFloatingBottomContentOffset(insets.bottom) + QUICK_ADD_CONTENT_INSET,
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

- El header va **al final del árbol**; sus elementos se posicionan en absoluto sobre el scroll. Nunca se agrega un título de página dentro del scroll: el título vive en el header flotante centrado, sin superficie.
- `getFloatingHeaderContentOffset(insetTop, hasSecondaryRow)` y `getFloatingBottomContentOffset(insetBottom)` (`src/components/ui/FloatingHeader.tsx:37`) son obligatorios; no se usan números mágicos de safe area. Con `hasSecondaryRow`, el offset suma la fila secundaria (40 + gap 8).
- `QUICK_ADD_CONTENT_INSET` se suma al `paddingBottom` solo cuando la pantalla monta `QuickAddFab`.
- El título queda centrado en pantalla: ambos lados reservan el inset del cluster más grande (`getFloatingHeaderTitleInsets`, `src/components/ui/floatingHeaderLayout.ts`); agregar un botón a un lado nunca desplaza el título.

## 3. Pantallas de detalle

| Regla | Detalle |
| --- | --- |
| Apertura | Dentro del stack de su tab (o raíz: Perfil, Prestaciones), con header nativo visible (`headerShown: true`) y back estándar |
| Transición | `SharedElement` conecta la tarjeta de origen con el detalle: `event-<key>` en Línea temporal (`LineaTemporalScreen.tsx:508`), `debt-<id>` en Deudas (`DeudaDetalleScreen.tsx:1065`) |
| Contenido | Mismo fondo, márgenes y tarjetas que la raíz; **sin** `FloatingHeader` |
| Acciones | Pago, abono o eliminación al final del contenido; lo irreversible lleva confirmación en dos pasos (§11) |

**Excepción real (taxonomía solamente; detalle en [04](04-features.md)):** el trío de comprobantes no usa header nativo: `ComprobantesScreen` abre con botón de cerrar (`Icon name="close"`) + titular `headlineLg` en su bloque superior, `EscanearComprobanteScreen` solo lleva el botón de cerrar, y `ComprobanteReviewScreen` lleva la X absoluta **sobre la foto** (`ComprobanteReviewScreen.tsx:692`).

## 4. Taxonomía de cabeceras

| Dialecto | Forma | Cuándo toca según el código |
| --- | --- | --- |
| Flotante centrada sin superficie | `FloatingHeader` + `FloatingPill surface={false} shadow={false}`; título centrado, acciones laterales con inset simétrico, velo superior sobre el scroll | Pantallas raíz de tab y subpáginas con `FloatingHeader` (Hoy, Plan, Plata, Línea temporal, Deudas, Metas, Mi Moto) y el asistente (`showSidebarButton={false}`, `showAvatarMenu={false}`) |
| Header nativo | `headerShown: true` del stack, back estándar; el título lo pone la navegación | Detalles con shared element (`MovimientoDetalle`, `DeudaDetalle`), `ReglaDetalle`, y raíz `PerfilConfig` / `Prestaciones` |
| Propia de comprobantes | Botón `icon` con `close` + titular en el bloque propio (sin header nativo) / X sobre la foto con el panel debajo | Solo el trío `Comprobantes` / `EscanearComprobante` / `ComprobanteReview` (§3; detalle en 04) |

## 5. Sheets modales

- `SheetFormLayout` (`src/components/ui/SheetFormLayout.tsx`) es el contenedor **obligatorio**: header, scroll con insets de teclado y footer. No se construyen sheets con `View` + `ScrollView` propios.
- Footer **inline por defecto** (`footerPlacement: 'inline'`): queda al final del contenido, tras un divisor, y el teclado nunca le roba su alto. `'fixed'` solo cuando el caso lo necesita (fijo sobre el teclado). Acciones en fila con `layout={{ flex: 1 }}` para repartir: secundaria a la izquierda, primaria a la derecha.
- Teclado: con `compactWhenKeyboardOpen` (default `true`) los gaps bajan de `lg` a `md` y el `paddingTop` a `md`; en iOS el contenido suma el `keyboardInset` al `paddingBottom` y la medición del detent lo incluye. En Android, el auto-fit delega en `ModalSheet` nativo (observa el layout y anima el IME sin re-renderizar por frame).
- El grabber ya lo muestra el sheet nativo (`sheetGrabberVisible` en `sheetOptions`); no se activa `showGrabber` salvo necesidad dentro del contenido. Radio superior `radii['2xl']` (24) vía `sheetCornerRadius`.
- Un sheet **no anida** otro sheet; para elegir entre flujos se vuelve a la pantalla anterior.
- **Excepción registrada:** la revisión de comprobante monta un pseudo-sheet manual (panel con `marginTop: -radii['2xl']`, radio superior y grabber dibujado a mano) sobre la foto, y su variante modal `ComprobanteReviewSheet` usa detent `[1]` sin grabber. Detalle en [04](04-features.md).

## 6. Listas y scroll

| Caso | Patrón |
| --- | --- |
| Lista larga/reciclable | `List` + `createListDataSource` + `isContentEqualByType`, con `estimatedItemSize` y `contentPadding` calculado desde los offsets flotantes |
| Lista corta / contenido heterogéneo | `ScrollView` + `ScrollViewContent` |
| Carrusel horizontal | `List` horizontal dentro de una celda de la `List` vertical (como en el asistente), nunca dentro de un `ScrollView` |

- Nunca se anida un `ScrollView` dentro de otro ni se pone una lista virtualizada dentro de un scroll.
- Fila canónica de lista: padding horizontal 16, vertical 12; separador de 1 px `outlineVariant` con margen horizontal 16.
- El asistente usa una sola `List` con filas `intro`, `historyDivider` y `turn`; el estado vacío no se separa en un `ScrollView` porque pierde el `refreshControl`.
- **Variante real:** las filas densas atenuadas de Línea temporal (radio `md`, opacidad 0.62 al pagarse/omitirse) son variante de feature — ver §7.

## 7. Tarjetas

Uso canónico: `Card` (`src/components/ui/Card.tsx`) — borde 1 px, radio `radii.lg`, padding `spacing.lg` por defecto; variantes `surface`, `low` (panel interno), `container`, `warning`, `error`. `padding={0}` para listas con filas separadas por divisores. `onPress` solo para navegación secundaria (una acción principal o destructiva va en `Button`). No anidar más de dos niveles de tarjeta.

Variantes reales observadas — **variantes de feature, no patrón nuevo libre** (detalle en [04](04-features.md)):

| Variante | Dónde | Forma |
| --- | --- | --- |
| Card `lg` | Toda la app | La primitiva: `cornerRadius: radii.lg` (20) en `Card.tsx` |
| Panel interior a sangre completa | Bolsillos, `PocketCarousel.tsx` (`PocketPanel`) | Panel `flex: 1` cuyos lados y fondo coinciden con los bordes de la tarjeta externa; comparte el radio `lg` y su contenido conserva inset propio |
| Tabla «cosida» de amortización | DeudaDetalle (`DeudaDetalleScreen.tsx`, `scheduleRow`) | Una sola superficie `surface`/`radii.lg` con `maskedCorners` en primera/última fila y divisores de 1 px entre filas |
| Filas `md` atenuadas | Línea temporal (`buildRowStyleSet` en `LineaTemporalScreen.tsx`) | `cornerRadius: radii.md`; activa `surface`/opacidad 1, pagada u omitida `surfaceContainerLow`/opacidad 0.62 |

## 8. Taxonomía de chips y píldoras

Regla para UI nueva: **interactivo → `Button` tonal/subtle; `Badge` solo si no interactúa.** Las filas locales de abajo están inventariadas aquí porque ya existen: no crear una píldora nueva sin registrarla en esta tabla en el mismo cambio.

| Pieza | Dónde | Interacción | Forma |
| --- | --- | --- | --- |
| `Badge` | `src/components/ui/Badge.tsx` (primitiva) | No interactivo | Radio `radii.sm` (6); tonos `neutral`/`primary`/`warning`/`error`; tamaños `sm`/`md`; `tabular` si lleva monto |
| `MetaChip` | `src/screens/assistant/components/answer/answerParts.tsx` | Pasiva, sin rol de botón | `full`, fondo `surfaceContainerLow`, texto `labelMd` en `onSurfaceVariant`; dot opcional de 8; tabular opcional |
| `ChoiceChip` | `src/screens/movements/MovementTemplateForm.tsx` | Wrapper local de `Button` | `Button size="sm"`, `tonal` si está seleccionado y `subtle` si no; anuncia «, seleccionado» |
| `AmountChip` | `src/screens/receipts/DetectedAmounts.tsx` | Presionable (`usePressFeedback` + `useAccessibility`, rol button, estado checked) | `full`, mínimo 44 de alto; seleccionado `primaryContainer`/`onPrimaryContainer`, no seleccionado `surfaceContainer`/`onSurface`; monto `tabularBold`; reemplaza la entrada manual |
| `ReviewChip` | `src/screens/inbox/BandejaItemCard.tsx` | Presionable: expande el detalle (chevron de disclosure) | `full`, fondo `warningContainer`, ícono `alert` 14, texto `labelSm` en `onWarningContainer`, mínimo 44 de alto |
| `WarningPill` | `src/screens/assistant/components/ChatMovementCard.tsx` | No interactiva | Fondo `warningContainer`, radio `radii.md`, ícono `alert` 14, texto `bodySm` en `onWarningContainer` (1 línea si `compact`, 2 si no) |
| `RatePill` | `src/screens/movements/PocketCarousel.tsx` | No interactiva | Transparente con borde hairline `outlineVariant`, radio `full`; texto `labelSm` en `onSurfaceVariant`, tabular si contiene `%` |
| Píldora placa Mi moto | `src/screens/vehicle/MiMotoScreen.tsx` (placa del vehículo) | No interactiva | `primaryContainer`/`full`, padding `md`×`xs`; placa en `monoMd` tabular bold sobre `onPrimaryContainer` |
| Botón subtle con punto de estado | `src/screens/receipts/ComprobantesScreen.tsx` (Auto/Manual) | `Button subtle sm` (no es chip propia) | Punto de 6 a la izquierda: `primary` si el registro automático está activo, `onSurfaceVariant` si no; la etiqueta accesible enuncia el estado |

## 9. Tiles de icono (inventario real)

No existe token ni escala de tile en las primitivas: **hueco declarado**. La tabla es el inventario real; no se inventa un tamaño nuevo sin registrarlo aquí.

| Tamaño | Forma | Sitio |
| --- | --- | --- |
| 28 | Círculo con borde hairline (`PanelCircle`, `CIRCLE_SIZE = 28`, ícono 14); affordance visual, no es target | Bolsillos (`PocketCarousel.tsx`) |
| 40 | Círculo `primaryContainer`, ícono 20 | Mi Moto (vencimientos y reglas de gasto) y check de comprobante registrado (`ComprobanteReviewScreen.tsx`) |
| 44 | Cuadrado `radii.lg`, ícono 22, fondo por tono | Bandeja (`BandejaItemCard.tsx`) |
| 48 | Círculo `primaryContainer`, ícono 22 | Vacíos de comprobantes (`ComprobantesScreen.tsx`); mismo tamaño que el ícono de `EmptyStateCard` |
| 72 | Círculo `primaryContainer`, ícono 36 (avatar/foto placeholder) | Mi Moto (`MiMotoScreen.tsx`) |

## 10. Barras de progreso

| Implementación | Dónde | Cuándo |
| --- | --- | --- |
| `ProgressBar` (primitiva) | `src/components/ui/ProgressBar.tsx`: valor 0…1 con clamp, alto por defecto 6, track `outlineVariant`/`full`, tonos `primary`/`warning`/`error` | Un solo porcentaje sobre su track a ancho completo. Usos reales: onboarding (paso, alto 4), Hoy, Plan, Metas, `MetaFormSheet`, `ControlSheet`, Perfil y `DeudaDetalleScreen` |
| Track manual de Mi Moto | `MiMotoScreen.tsx` (`KIND_TRACK_WIDTH = 96`): track fijo de 96×8 en `surfaceContainer` con relleno `primary` proporcional a su fila | Solo el caso ya registrado: barra estrecha de ancho fijo dentro de una fila etiqueta–track–monto. No es excusa para tracks nuevos |
| `RepaymentSplitBar` | `src/screens/debts/RepaymentSplitBar.tsx`: dos segmentos (capital `primary` / interés `tertiary`, `error` si la cuota no cubre el interés), alto 6 sobre `surfaceContainerHigh` | Split capital/interés de la próxima cuota en Deudas; se pinta directo, sin animación por frame |

## 11. Estados

| Estado | Patrón |
| --- | --- |
| Vacío de colección | `EmptyStateCard` canónico: título en positivo, descripción accionable, ícono en círculo de 48 `primaryContainer`; una acción primaria y como máximo una secundaria, de ancho completo y apiladas. No se usa para errores |
| Filtro sin resultados | **Corrección:** en Línea temporal es `EmptyStateCard` con acción «Ver todos» (`emptyFilterNode` en `LineaTemporalScreen.tsx`), no `Card low` como decía el doc anterior. `Card variant="low"` queda para mensajes inline secundarios |
| Vacío artesanal | Excepción remitida a [04](04-features.md): comprobantes (círculo 48 + textos centrados sin tarjeta) y asistente (`IntroCard`) no usan `EmptyStateCard` |
| Onboarding (wizard) | **Corrección vs doc anterior:** no es un estado vacío — es un formulario guiado con `Card surface`/`low` y placeholders «Ej. …», sin `EmptyStateCard` (detalle en [04 §12](04-features.md)). La regla vieja «EmptyStateCard con Cargar datos de ejemplo» queda reemplazada por esa realidad |
| Loading / busy | Sin spinner genérico de pantalla: `disabled={busy}` (p. ej. Escanear/Subir en `ComprobantesScreen`), layout estable, bandera `busy` restaurada en `finally`, resultado en `Card` baja o `Text` de estado. No se bloquea la pantalla con overlays |
| Skeleton | Patrón de feature, no de sistema: en `ComprobanteReviewScreen` (estados `queued`/`processing`) son 3 líneas `surfaceContainer`/`radii.sm` (46 %×36, 70 %×16, 52 %×12) + texto. Detalle en 04 |
| Error de campo | Mensaje inline bajo el campo, color `error`, sin mover el layout |
| Error de pantalla o simulación | `Card variant="warning"` con explicación y acción de recuperación («Quitar escenario», «Editar piso») |
| Error global de cálculo/fecha | Tarjeta de advertencia centrada, opciones de respaldo y ninguna acción que altere datos sin confirmación |
| Confirmación destructiva | Primera pulsación cambia el botón a «Confirmar …»; la segunda ejecuta. Siempre hay «Cancelar» y el texto explica la consecuencia |
| Éxito | `primary` o `onSurface`; sin colores de celebración ni animaciones |

## 12. Formularios

Movimiento y los demás formularios continuos agrupan campos con `FormChapter`. Los únicos flujos por pasos son Deuda (3), Prestaciones (4) y Onboarding (4). Se avanza con botones. El pie permanece fijo y Atrás conserva el borrador.

El error de cada campo se limpia al editarlo. Se confirma el descarte de borradores costosos y las acciones destructivas requieren una segunda pulsación. Las preferencias inmediatas y el QR ya guardado quedan fuera del descarte. En las revisiones del banco y del OCR, `ReviewFields` combina la lectura con las correcciones locales. La procedencia es interna. Solo se muestran avisos que ayudan a revisar o corregir un dato. Una relectura del mismo documento conserva cada valor editado, incluso un interruptor en falso.

| Dato | Campo |
| --- | --- |
| Texto libre | `TextField` |
| Fecha | **Corrección:** ya no es solo `TextField` — existe `MovementDateField` + `MovementCalendar` (`src/screens/movements/MovementPickers.tsx`), con acciones rápidas y estado de error propio (detalle en 04) |
| Opción de lista | `SelectField` (`src/components/ui/SelectField.tsx`) |
| Monto | `MoneyInput` (nunca `TextField`) |
| Opciones cortas excluyentes | `SegmentedControl` (opciones cortas y paralelas; sin límite de cardinalidad en código —no inventar un máximo—) **o** chips `ChoiceChip`; en la práctica conviven en el mismo formulario (`MovementTemplateForm` usa ambos). Las opciones excluyentes largas no entran en un segmented |

## 13. Reglas para agentes

### 13.1 Separación layout / style

`layout` acepta solo estas claves:

`position`, `top`, `right`, `bottom`, `left`, `flex`, `flexDirection`, `flexWrap`, `gap`, `rowGap`, `columnGap`, `flexShrink`, `flexGrow`, `justifyContent`, `alignItems`, `alignSelf`, `width`, `height`, `aspectRatio`, `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `margin`, `marginHorizontal`, `marginVertical`, `marginTop`, `marginBottom`, `marginLeft`, `marginRight`, `padding`, `paddingTop`, `paddingBottom`, `paddingLeft`, `paddingRight`, `paddingHorizontal`, `paddingVertical`, `overflow`, `borderWidth`.

`style` acepta solo estas claves:

`opacity`, `borderColor`, `cornerRadius`, `maskedCorners`, `cornerCurve`, `translateX`, `translateY`, `translateZ`, `scale`, `scaleX`, `scaleY`, `scaleZ`, `rotate`, `background`, `boxShadow`, `filter`, `tintColor`.

Errores frecuentes: `backgroundColor` no existe (es `background`), `borderRadius` no existe (es `cornerRadius`), `borderWidth` va en `layout` y `borderColor` en `style`. No se pasan props de texto a `View` ni estilos de layout a `style`.

### 13.2 Imports y APIs

- Permitidos: `nitro-ui-renderer`, `nitro-ui-navigation`, `nitro-ui-core`, `nitro-ui-glass`, `nitro-ui-tgfx`.
- Prohibidos: `react-native`, `react-native-*`, `expo`, `expo-*`, `react-dom`, Tailwind, CSS Modules, `StyleSheet`, `className` y cualquier API del DOM (`localStorage`, `sessionStorage`, `document.*`, `window.addEventListener/location`).
- Estado persistente: `FinancialStore` y `src/storage/kv`; no se accede a MMKV desde una pantalla.
- Animación de vistas: métodos imperativos del `View` (`view.animate` / `view.animateSpring`); no se usa `Animated` ni bucles `requestAnimationFrame`/temporizadores para animar UI nueva (el `rAF` existente queda acotado a medición y a las excepciones de animación registradas —conteo de Mi moto, zoom de `ProjectionChart`, rotación del sparkle busy en `ChatComposer`, `AnimatedHeight`, tween de la muerta `ResumenScreen`—; ver 04/05).

### 13.3 Prohibiciones visuales

- **Sin gradientes nuevos: el que nazca se añade aquí en el mismo cambio.** Lista exhaustiva y verificada de los degradados existentes:

| Degradado | Dónde |
| --- | --- |
| Velo atmosférico superior | `src/components/ui/FloatingHeader.tsx` (`FloatingHeaderFade`, `linear-gradient`) |
| Bloom del vacío del asistente | `src/screens/assistant/components/AssistantGlow.tsx` (2 `linear-gradient` estáticos desde `primary`) |
| Fundido de borde de menús de campo con scroll | `src/components/ui/FieldActionMenuHost.tsx` (superior e inferior) |
| Degradado raster de la wallet de deuda | WebP horneado por `scripts/generate-debt-card-assets.ts`, consumido en `src/screens/debts/DebtCard.tsx` |
| `LinearGradient` del área bajo la curva | `src/components/ProjectionChart.tsx` (TGFX, `primary` con alfa → transparente) |
| Fundido inferior de la tarjeta de Línea temporal | `src/screens/plan/PlanScreen.tsx` (`TimelinePreviewCard`, `surface` → transparente sobre la card) |
| Velo inferior del composer | `src/screens/assistant/AssistantScreen.tsx` (`background` → transparente tras la última fila) |
| Fundidos laterales del carrusel | `src/screens/assistant/components/BatchSuggestionCard.tsx` (izquierdo y derecho) |

- Sin fuentes personalizadas salvo NotoSansMono tabular (`fonts.tabularRegular` / `fonts.tabularBold`); no se pasa `font` a un `TextInput`.
- Sin hex, radios, sombras ni duraciones hardcodeadas fuera de las primitivas y de las excepciones listadas: fondo de QR `#fff` en bolsillos (`PocketQrSection.tsx`) y presets wallet de deuda (`src/domain/debtCardPresets.ts`).
- Sin emojis como íconos: se usa el set de `src/assets/icons` con `tintColor`.
- Sin tarjetas dentro de tarjetas dentro de tarjetas; sin bordes decorativos dobles; sin fondos de color para bloques de texto.
- Contrastes texto/fondo: sobre `primary` solo `onPrimary`; sobre `warningContainer`, `onWarningContainer` u `onSurface`; sobre `errorContainer`, `onErrorContainer` u `onSurface`.

### 13.4 Checklist previo a entregar UI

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

## 14. Referencias externas

`@openai/apps-sdk-ui` se consulta solo como inspiración visual de tono, densidad y jerarquía: no se instala, no se importa y no se usa en esta app.
Su texto completo vive en el índice ([../design-system.md](../design-system.md), sección «Referencias externas»); si una guía externa contradice los tokens o primitivas del proyecto, prevalece el código.
