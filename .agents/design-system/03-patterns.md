# DS · 03 Patrones de pantalla
> Alcance: navegación, estructura de pantallas raíz y detalle, cabeceras, sheets, listas, tarjetas, chips, tiles de icono, barras de progreso, estados y formularios. Migra §5.1–5.9 y §6 del índice anterior corrigiendo la deriva frente al código.
> Fuentes: `git show HEAD:.agents/design-system.md` §5.1–5.9 y §6; verificado en `src/navigation/RootNavigator.tsx`, `src/navigation/sidebarDestinations.ts`, `src/components/ui/SheetFormLayout.tsx` y las rutas citadas por sección.
> Relacionados: [índice](../design-system.md) · [02 Primitivas](02-primitives.md) · [04 Features](04-features.md)

## 1. Navegación

### Composición adaptativa de Android

La composición compacta documentada abajo se conserva en iOS y celulares verticales de menos de 600 puntos. En Android horizontal o desde 600 puntos se usa `useAdaptiveLayout()` y `useAdaptiveContentInsets()` de `src/components/ui/Adaptive.tsx`. El proveedor de ventana envuelve la app y cada proceso de registro recibe el suyo. El proveedor de pestañas descuenta 72 puntos de navegación o 256 desde 1200 cuando el lateral está expandido. `AdaptiveScaffold` reserva el borde izquierdo de la barra lateral (`safeArea.left + navigationWidth`) y mantiene el borde derecho *edge-to-edge* (`marginRight: 0`); las cabeceras flotantes, columnas, listas y rutas raíz consumen `useAdaptiveContentInsets()` (o `insets.left`/`insets.right` con padding interno) para respetar recortes y barras del sistema sin cortar fondos. En Android 9–14 (`values-v28/styles.xml`), `windowLayoutInDisplayCutoutMode="shortEdges"` evita bandas negras en el recorte.

Usar `getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact')` y `getFloatingBottomContentOffset(insets.bottom, layout.adaptive)`. Las ventanas de altura útil menor de 480 usan margen superior `spacing.xs`, barra de `44` y respiro inferior `spacing.sm` (`insetTop + 56`). El rail vertical (`navigationMode === 'rail'`) reproduce la cápsula flotante translúcida `MenuSurface` (`TAB_BAR_DOCK_HEIGHT`), el botón de menú circular con `GlassBackdrop` y el botón «+» separado con `blurSourceRef` para mantener el blur vivo de Android; el panel permanente (`width >= 1200`) conserva la franja `surfaceContainerLow` con divisor derecho de `1`, destinos, pendientes y perfil.

`AdaptiveContent` limita la lectura. `AdaptiveColumns` conserva los bloques al redistribuirlos desde 640 puntos interiores. `AdaptiveScrollColumns` permite recorrer por separado el resumen y la agenda en Hoy y Plan, con `paddingTop` dentro de cada `ScrollViewContent` para que el contenido pase bajo el `FloatingHeader` y alimente el velo y el blur desde cualquiera de las dos columnas. `ConnectedSurface detached` elimina la unión tonal y el margen adicional entre paneles. Plata, Línea temporal y Asistente también desplazan su contenido bajo la cabecera flotante en modo adaptativo.

`AdaptiveListDetail` requiere 720 puntos interiores para conservar la colección junto al detalle y mantiene el detalle con `focusDetail` cuando se estrecha la ruta seleccionada. Deudas muestra el saldo y las condiciones junto a las acciones desde 640 puntos y añade la colección desde 720 si se llegó desde ella. Antes de seleccionar, Deudas y por cobrar, Metas y Mi moto distribuyen resumen y contenido en `AdaptiveScrollColumns`. Línea temporal muestra el resumen de los meses filtrados hasta que se elige un movimiento.

Los gráficos usan medidas de panel. En `SegmentedControl` el indicador y las opciones comparten la distribución nativa de la fila, incluso en celdas recicladas. El llamante solo debe definir el espacio del control.

Los formularios usan `SheetFormLayout`, con `wide` para comparaciones, resultados simultáneos o campos relacionados en `FormRow`. El ancho interior y el tamaño de letra determinan si los dos campos caben en una fila. En ventanas amplias la superficie interior se centra a 560 o 880 puntos y en altura reducida usa el espacio del modal completo. En movimientos, deudas y cuentas por cobrar, `footerPlacement="adaptive"` fija Guardar desde 320 puntos de altura útil si el teclado está cerrado. Ver el [inventario de aceptación](../../docs/adaptive.md).

Cuatro pilas nativas comparten `MainTabBar`. Hoy y Plan quedan a la izquierda del botón central, Plata y Asistente a la derecha. La pila raíz contiene Perfil, Prestaciones y los formularios compartidos.

### 1.1 Navegación y descubrimiento

La barra inferior compacta da acceso a Hoy, Plan, Plata y Asistente mediante iconos sin texto visible; conserva etiquetas accesibles y una píldora tonal para la selección. Su fondo `canvas` coincide con la superficie base de las vistas, sin separador superior. Su altura es `TAB_BAR_HEIGHT` más el área segura, con `TAB_BAR_BOTTOM_PADDING` de respiro inferior. Los botones se reparten en columnas flexibles iguales con padding horizontal `spacing.sm` y un hueco central para el botón «+». La píldora activa es una sola capa no interactiva detrás de los iconos y se desliza con spring (`motion.selectionSlide`) al cambiar de pestaña, conservando el hueco central en el cálculo. El botón «+» inicia operaciones. El lateral separa las filas con `spacing.sm` y deja dos filas de espacio al inicio. «Perfil» flota abajo a la derecha sobre un degradado suave. El scroll ocupa toda la pantalla y pasa por debajo del botón. Solo el contenido lleva padding final para poder desplazar la última fila por encima de «Perfil».

- Una fila individual abre su detalle. «Ver todos» abre la colección. Conserva la vista vacía al entrar por el nombre de la sección y usa verbos para abrir formularios.
- Una alerta abre el elemento afectado o una lista con el filtro visible y fácil de quitar. Usa el mismo contador de pendientes que en el destino.
- Para enlazar al Asistente, muestra la pregunta que se va a preparar junto al dato relacionado. Usa `AssistantLink`, permite editar antes de enviar y conserva el borrador previo salvo confirmación.

| Destino (`id`) | Etiqueta | Tipo | Ruta real |
| --- | --- | --- | --- |
| `profile` | Perfil | root | `PerfilConfig` |
| `timeline` | Línea temporal | nested (PlanTab) | `LineaTemporalHome` |
| `debts` | Deudas y por cobrar | nested (PlanTab) | `DeudasHome` |
| `goals` | Metas | nested (PlanTab) | `MetasHome` |
| `payroll` | Prestaciones | root | `Prestaciones` |
| `receipts` | Comprobantes | root | `Comprobantes` |
| `inbox` | Bandeja | root | `BandejaSheet` |
| `moto` | Mi moto | nested (PlanTab) | `MiMotoHome` |

Solo las cuatro raíces muestran el botón del menú. El panel se abre con ese botón y conserva el gesto lateral para cerrarse; no se abre deslizando sobre la pantalla. Las pantallas secundarias muestran «Volver» y los formularios permiten cancelar o cerrar.

### 1.2 Stacks por tab y raíz

| Stack | Pantallas |
| --- | --- |
| Hoy | `HoyHome`; `MovimientoDetalle` (`headerShown: false`, `sharedElementId: event-<occurrenceKey>`); sheets `ExcepcionPuntualSheet`, `PagoParcialSheet`, `CierreQuincenaSheet`, `AjustarSaldoSheet`, `EditarPisoSheet`, `WhatIfSheet` |
| Plan | `PlanHome`; `LineaTemporalHome`; `MovimientoDetalle` (cabecera propia + shared element); `DeudasHome`; `DeudaDetalle` (cabecera propia + `debt-<debtId>`); `MetasHome`; `MiMotoHome`; sheets `SimularAbonoSheet`, `WhatIfSheet`, `EditarPisoSheet`, `MotoFormSheet`, `MotoGastoSheet`, `MotoAhorroSheet`, `MotoDetalleSheet`, `MotoCalendarioSheet`, `DeudaPlanSheet`, `CreditSimulatorSheet` (+ los de excepción/pago parcial de Hoy) |
| Plata | `MovimientosHome`; `ReglaDetalle` (`headerShown: false`); sheets `ConfigurarBolsilloSheet`, `ControlSheet` |
| Asistente | `Asistente` en `AssistantStack` |
| Raíz | `Onboarding`, `MainTabs`; `PerfilConfig` y `Prestaciones` con cabecera propia; alta rápida para cualquier tab: `MovimientoFormSheet`, `DeudaFormSheet`, `PorCobrarFormSheet`, `TransferirBolsillosSheet`; sheets de perfil/prestaciones/respaldo; `Comprobantes`, `EscanearComprobante`, `ComprobanteReview` con `stackOptions` (sin header); `ComprobanteReviewSheet` modal (§5) |

### 1.3 Sheets: detents reales (corrección)

El doc anterior afirmaba detents `[0.9, 1]`. **El código no los declara.** `sheetOptions` (`RootNavigator.tsx:43`) es solo:

```ts
const sheetOptions = { headerShown: false, sheetGrabberVisible: true, sheetCornerRadius: radii['2xl'] }
```

Cada sheet añade `presentation: 'modal', ...sheetOptions`. En Android el parche de `ModalSheet` mide el contenido y permite expandir los formularios largos antes de desplazarlos. En iOS `SheetFormLayout` calcula la altura. `sheetAllowedDetents: [fraction]` con `fraction` acotado a `0.25…1` (`src/components/ui/SheetFormLayout.tsx:146`). Únicas excepciones declaradas en navegación: `ComprobanteReviewSheet` con `sheetAllowedDetents: [1]` y `sheetGrabberVisible: false` (`RootNavigator.tsx:590`), y cualquier sheet con `fitToContent={false}`, que fuerza `[1]` en `SheetFormLayout`.

### 1.4 Asistente y back de Android

- `AsistenteTab` conserva la conversación al cambiar de pestaña. La barra inferior se oculta cuando el teclado ocupa espacio y el compositor usa el inset local.
- El back de Android queda en el stack nativo: `stackOptions.onAndroidBackPress: undefined` con `defaultBackTransition` (incluye gesto predictivo cancelable). Con el sidebar abierto, el puente nativo `src/native/sidebarBack.ts` (`registerSidebarBackHandlers` / `setSidebarBackEnabled`, usados por `AppSidebar`) gana la arbitración para cerrar el panel antes de navegar.

## 2. Pantalla raíz canónica

### Componer antes de elegir contenedores

1. Expresa la decisión en una pregunta. En Mi moto es «¿Cuánto necesito apartar y para cuándo?». La fecha, la cifra y la acción se leen juntas.
2. Ordena las razones debajo de la respuesta. Alinea las etiquetas a la izquierda y los valores comparables a la derecha. Deja que el grupo comparta márgenes. Si el padre ya aporta margen, evita sumarlo de nuevo en cada fila.
3. Lleva el desglose extenso al detalle. Una fila puede mostrar nombre, dato principal, contexto breve y progreso. Al abrirla se explican el cálculo y las acciones secundarias.
4. Cambia de sección con `SegmentedControl` tonal si las vistas comparten contexto y se consultan por separado. Si se necesitan dos datos a la vez para decidir, mantenlos juntos.

**Cabecera conectada.** Cuando el estado define toda la lectura, extiende su color a lo ancho y detrás de las dos esquinas superiores de la superficie de contenido. El fondo visible en las curvas coincide con la cabecera. Desde el selector hasta la última fila el fondo es continuo. En `MiMotoScreen` la transición usa radio 28 derivado de `radii.xl + spacing.xs`. El fondo tonal se desplaza con el contenido bajo el `FloatingHeader` fijo y transparente. Una vista sin estado destacado puede conservar un solo fondo de arriba abajo.

### Base de desplazamiento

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

- El header va **al final del árbol**; sus elementos se posicionan en absoluto sobre el scroll. Nunca se agrega un título de página dentro del scroll: el título vive en el header flotante centrado, sin superficie.
- `getFloatingHeaderContentOffset(insetTop, hasSecondaryRow)` y `getFloatingBottomContentOffset(insetBottom)` (`src/components/ui/FloatingHeader.tsx:37`) son obligatorios; no se usan números mágicos de safe area. Con `hasSecondaryRow`, el offset suma la fila secundaria (40 + gap 8).
- `MainTabBar` monta `QuickAddFab docked` en el centro. Hoy y Plan quedan a la izquierda, Plata y Asistente a la derecha. Las pantallas usan el offset inferior común.
- El título queda centrado en pantalla: ambos lados reservan el inset del cluster más grande (`getFloatingHeaderTitleInsets`, `src/components/ui/floatingHeaderLayout.ts`); agregar un botón a un lado nunca desplaza el título.
- El botón del sidebar es circular y transparente al inicio; al desplazar, su fondo de cristal/blur (`GlassBackdrop`) aparece gradualmente junto al velo de la cabecera. Sin señal de scroll permanece transparente.
- El resto de botones del `FloatingHeader` (lupa, acciones elevadas y `FloatingBackButton` de detalle) muestran siempre el mismo material de cristal/blur. El título sigue sin superficie, no es interactivo y se desvanece continuamente (`opacity: 1 → 0`) al desplazar usando `useScrollingHeader`. El perfil vive solo en el sidebar. Las acciones propias de cada vista se pasan por `actions` (`FloatingHeaderActions`): `0` = vacío, `1` = botón directo a la derecha, `>1` = botón `⋮` (`moreVertical`; `ellipsis` rotado 90° en iOS) que despliega un `PopupMenu` anclado en `top-right`, con `AnimatedUnseenDot` cuando `menuActive` está activo. Cada pantalla pasa `blurSourceRef` a un `View` que envuelva solo su contenido scrollable (o `contentRef` de `AdaptiveScrollColumns`), nunca un árbol que contenga el header.

## 3. Pantallas de detalle

| Regla | Detalle |
| --- | --- |
| Apertura | Cada detalle hereda `headerShown: false` y ofrece regreso con `FloatingBackButton` en su cabecera `FloatingHeader` (en sheets, `SheetBackButton`). |
| Transición | `SharedElement` conecta la tarjeta de origen con el detalle: `event-<key>` en Línea temporal (`LineaTemporalScreen.tsx:508`), `debt-<id>` en Deudas (`DeudaDetalleScreen.tsx:1065`) |
| Contenido | La cifra principal se integra en la cabecera tonal y el detalle continúa en `ConnectedSurface`. |
| Acciones | Pago, abono o eliminación al final del contenido; lo irreversible lleva confirmación en dos pasos (§11) |


## 4. Taxonomía de cabeceras

| Dialecto | Forma | Cuándo toca según el código |
| --- | --- | --- |
| Flotante centrada sin superficie | `FloatingHeader` con título no interactivo que se oculta al hacer scroll; botones laterales con `GlassBackdrop` (cristal/blur), inset simétrico, velo superior sobre el scroll, acciones `0 / 1 / ⋮` a la derecha y `blurSourceRef` del contenido | Pantallas raíz de tab y subpáginas con `FloatingHeader` (Hoy, Plan, Plata, Línea temporal, Deudas, Metas, Mi Moto y Asistente) |
| Detalle | `FloatingHeader` con `FloatingBackButton` de regreso | Movimiento, regla, deuda y prestaciones |
| Comprobantes | Título, regreso y buscador en la lista. Cierre sobre la foto en la revisión. | Comprobantes, escaneo y revisión |

## 5. Sheets modales

En un sheet de decisión, sigue el orden de [Simulaciones](04-features.md#simulaciones-de-plan). Presenta el resultado y una explicación breve, después los parámetros que lo modifican y finalmente la acción principal. Al ajustar un parámetro, conserva el contexto y actualiza el mismo resultado. Si la tarea consiste en elegir, empieza directamente por las opciones.

Usa filas para valores que se consultan o eligen, campos para texto libre y un panel tonal cuando varios controles manipulan un mismo dato. El lápiz habilita edición precisa y el deslizador permite explorar. Ambos modifican el mismo importe. Conserva una vía de entrada exacta y accesible. La cabecera, el cuerpo y el pie comparten el fondo de `SheetFormLayout`.

- `SheetFormLayout` (`src/components/ui/SheetFormLayout.tsx`) es el contenedor **obligatorio**: header, scroll con insets de teclado y footer. No se construyen sheets con `View` + `ScrollView` propios.
- Footer **inline por defecto** (`footerPlacement: 'inline'`): queda al final del contenido, tras un divisor, y el teclado nunca le roba su alto. `'fixed'` solo cuando el caso lo necesita (fijo sobre el teclado). Acciones en fila con `layout={{ flex: 1 }}` para repartir: secundaria a la izquierda, primaria a la derecha.
- Teclado: con `compactWhenKeyboardOpen` (default `true`) los gaps bajan de `lg` a `md` y el `paddingTop` a `md`; en iOS el contenido suma el `keyboardInset` al `paddingBottom` y la medición del detent lo incluye. En Android, el auto-fit delega en `ModalSheet` nativo (observa el layout y anima el IME sin re-renderizar por frame).
- El grabber ya lo muestra el sheet nativo (`sheetGrabberVisible` en `sheetOptions`); no se activa `showGrabber` salvo necesidad dentro del contenido. Radio superior `radii['2xl']` (24) vía `sheetCornerRadius`.
- Para una elección breve usa un menú anclado. Si un detalle sustituye al sheet, comprueba que la vista destino quede visible y que volver recupere el contexto. Mi moto usa `replace` en el recorrido calendario → obligación → movimiento.
- **Excepción registrada:** la revisión de comprobante monta un pseudo-sheet manual (panel con `marginTop: -radii['2xl']`, radio superior y grabber dibujado a mano) sobre la foto, y su variante modal `ComprobanteReviewSheet` usa detent `[1]` sin grabber. Detalle en [04](04-features.md).

## 6. Listas y scroll

| Caso | Patrón |
| --- | --- |
| Lista larga/reciclable | `List` + `createListDataSource` + `isContentEqualByType`, con `estimatedItemSize` y `contentPadding` calculado desde los offsets flotantes |
| Lista corta / contenido heterogéneo | `ScrollView` + `ScrollViewContent` |
| Carrusel horizontal | `List` horizontal dentro de una celda de la `List` vertical (como en el asistente), nunca dentro de un `ScrollView` |

- Nunca se anida un `ScrollView` dentro de otro ni se pone una lista virtualizada dentro de un scroll.
- En listas sencillas parte de margen horizontal 16 y padding vertical 12. Si la sección ya fija otro eje, respétalo. Un divisor de 1 en `outlineVariant` ayuda a distinguir filas densas. En selectores breves puede bastar la separación vertical.
- La fila completa abre el detalle cuando hay un único destino. La flecha indica navegación, el lápiz edición y el signo más creación. Una fila de lectura prescinde de esos indicadores. Para acciones distintas, separa los objetivos táctiles y sus etiquetas.
- El asistente usa una sola `List` con filas `intro`, `conversationHeader`, `historyDivider` y `turn`; el estado vacío no se separa en un `ScrollView` porque pierde el `refreshControl`.
- **Variante real:** las filas densas atenuadas de Línea temporal (radio `md`, opacidad 0.62 al pagarse/omitirse) son variante de feature — ver §7.

## 7. Tarjetas

**Prueba de decisión.** Retira mentalmente el borde, el fondo y la sombra. Si la relación entre los datos sigue clara gracias a la posición y los títulos, conserva una sección continua. Añade una superficie cuando aclare qué se manipula, qué se compara o qué requiere atención.

| Necesidad | Composición preferida | Ejemplo |
| --- | --- | --- |
| Recorrer elementos equivalentes | Una lista con ejes compartidos | Vencimientos de Mi moto |
| Leer una cifra y sus causas | Importe, contexto y desglose en el mismo flujo | Resultado y curva de Simulaciones |
| Manipular un valor con varios controles | Un panel tonal de bajo contraste alrededor del conjunto | Monto, lápiz y deslizador |
| Distinguir entidades independientes | Una tarjeta por entidad cuando sus límites ayudan a identificarla | Deuda en la billetera o bolsillo de un carrusel |
| Resolver un problema localizado | Mensaje junto al control afectado. Reserva el panel de alerta para un riesgo que afecta al conjunto | Error de importe frente a un escenario que requiere corrección |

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
| Botón subtle con punto de estado | `src/screens/receipts/ComprobantesScreen.tsx` (Auto/Manual) | `Button subtle sm` (no es chip propia) | Punto de 6 a la izquierda: `primary` si el registro automático está activo, `onSurfaceVariant` si no; la etiqueta accesible enuncia el estado |

## 9. Tiles de icono (inventario real)

Elige primero qué identifica el icono. Para parámetros y acciones basta el glifo. Usa un fondo tonal redondeado para distinguir opciones de un selector o un círculo para reconocer entidades en una lista. Mantén el mismo tratamiento entre filas hermanas. La tabla recoge referencias locales, sin una primitiva común de contenedor de icono.

| Tamaño | Forma | Sitio |
| --- | --- | --- |
| 28 | Círculo con borde hairline (`PanelCircle`, `CIRCLE_SIZE = 28`, ícono 14); affordance visual, no es target | Bolsillos (`PocketCarousel.tsx`) |
| 38 | Cuadrado tonal de radio `md`, icono 20 | Opciones de `ScenarioRow` en Simulaciones |
| 40 | Círculo tonal, icono 20 | Vencimientos de Mi moto con tono según estado y check de comprobante registrado |
| 44 | Cuadrado `radii.lg`, ícono 22, fondo por tono | Bandeja (`BandejaItemCard.tsx`) |
| 48 | Círculo `primaryContainer`, ícono 22 | Vacíos de comprobantes (`ComprobantesScreen.tsx`); mismo tamaño que el ícono de `EmptyStateCard` |
| 44 | Foto circular o icono de moto de 36 sin contenedor | Ficha de Mi moto |

## 10. Barras de progreso

| Implementación | Dónde | Cuándo |
| --- | --- | --- |
| `ProgressBar` (primitiva) | `src/components/ui/ProgressBar.tsx`: valor 0…1 con clamp, alto por defecto 6, track `outlineVariant`/`full`, tonos `primary`/`warning`/`error` | Un solo porcentaje sobre su track a ancho completo. Usos reales: onboarding (paso, alto 4), Hoy, Plan, Metas, `MetaFormSheet`, `ControlSheet`, Perfil y `DeudaDetalleScreen` |
| Ahorro y distribución en Mi moto | `MotoSavingsCards` usa `ProgressBar` para el ahorro de una obligación. `MotoGastos` reparte una barra entre categorías del mes. | Distingue avance hacia una meta de distribución de un total. Muestra los importes en texto. |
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
- Animación de vistas: métodos imperativos del `View` (`view.animate` / `view.animateSpring`); no se usa `Animated` ni bucles `requestAnimationFrame`/temporizadores para animar UI nueva (el `rAF` existente queda acotado a medición y a las excepciones de animación registradas —zoom de `ProjectionChart`, rotación del sparkle busy en `ChatComposer`, `AnimatedHeight`, tween de la muerta `ResumenScreen`—; ver 04/05).

### 13.3 Prohibiciones visuales

- **Sin gradientes nuevos: el que nazca se añade aquí en el mismo cambio.** Lista exhaustiva y verificada de los degradados existentes:

| Degradado | Dónde |
| --- | --- |
| Velo atmosférico superior | `src/components/ui/FloatingHeader.tsx` (`FloatingHeaderFade`, `linear-gradient`) |
| Degradado inferior detrás de «Perfil» | `src/components/ui/AppSidebar.tsx` (`linear-gradient` sin interacción) |
| Fundido de borde de menús de campo con scroll | `src/components/ui/FieldActionMenuHost.tsx` (superior e inferior) |
| Degradado raster de la wallet de deuda | WebP horneado por `scripts/generate-debt-card-assets.ts`, consumido en `src/screens/debts/DebtCard.tsx` |
| `LinearGradient` del área bajo la curva | `src/components/ProjectionChart.tsx` (TGFX, `primary` con alfa → transparente) |
| Fundido inferior de la tarjeta de Línea temporal | `src/screens/plan/PlanScreen.tsx` (`TimelinePreviewCard`, `surface` → transparente sobre la card) |
| Velo inferior del composer | `src/screens/assistant/AssistantScreen.tsx` (`background` → transparente tras la última fila) |
| Fundidos laterales del carrusel | `src/screens/assistant/components/BatchSuggestionCard.tsx` (izquierdo y derecho) |

- Usa las fuentes del tema según [01 §5](01-foundations.md#5-fuentes-y-cifras), incluido `fonts.textTabular` en Simulaciones. No pases `font` a un `TextInput`.
- Sin hex, radios, sombras ni duraciones hardcodeadas fuera de las primitivas y de las excepciones listadas: fondo de QR `#fff` en bolsillos (`PocketQrSection.tsx`) y presets wallet de deuda (`src/domain/debtCardPresets.ts`).
- Sin emojis como íconos: se usa el set de `src/assets/icons` con `tintColor`.
- Sin tarjetas dentro de tarjetas dentro de tarjetas; sin bordes decorativos dobles; sin fondos de color para bloques de texto.
- Contrastes texto/fondo: sobre `primary` solo `onPrimary`; sobre `warningContainer`, `onWarningContainer` u `onSurface`; sobre `errorContainer`, `onErrorContainer` u `onSurface`.

### 13.4 Checklist previo a entregar UI

- [ ] La respuesta principal y su acción se reconocen antes del detalle. Cada panel o tarjeta aporta una agrupación que se perdería al retirarlo.
- [ ] Los importes y títulos conservan sus ejes. La forma, el color y los iconos cumplen la misma función en filas equivalentes.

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
