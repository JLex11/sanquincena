# Animaciones — guía del proyecto

> Cómo se mueve SanQuincena y cómo agregar movimiento nuevo sin romper el sistema.
> Documentos hermanos: [design-system.md](design-system.md) (índice del DS; detalle en `design-system/01–05`),
> [project-map.md](project-map.md) (rutas de código). La fuente de verdad siempre es el código.

## 1. Principios

- **Imperativo y nativo.** Se usa `view.animate` / `view.animateSpring`. No hay `Animated`,
  CSS ni librerías de animación. Excepciones puntuales con `requestAnimationFrame`: tweens que
  escriben propiedades imperativamente (`AnimatedHeight` y el total del Resumen).
- **Solo tokens.** Duraciones y curvas salen de `useTheme().motion`; nunca números sueltos.
- **Entrar con spring, salir corto.** La entrada frena con spring; la salida es un ease-out breve.
  Se siente vivo al abrir y rápido al cerrar.
- **La superficie sobrevive a su salida.** Nada se desmonta en el mismo render en que se cierra:
  se anima, y al terminar se quita (timer de `surfaceExit` + ~30 ms). Si se reabre antes, se
  cancela el timer y se reanima desde el estado actual.
- **Sin sombras sobre lo que escala.** Una `boxShadow` sobre una superficie que cambia de escala o
  de variante se anima mal (el FAB lo demostró). Los menús y el FAB usan borde `outlineVariant` /
  color, y el scrim separa del fondo.
- **Filas escalonadas.** Los elementos de un menú entran uno tras otro (18 ms), no todos de golpe.
- **El estado pesado espera su turno.** Un cambio que repinta toda la app (tema, datos masivos)
  puede congelar el hilo y comerse una animación. Se aplica al terminar la salida
  (`onClosed`) o después del gesto, no en el mismo commit.

## 2. Tokens de movimiento

| Token                       | Valor     | Uso                                      |
| --------------------------- | --------- | ---------------------------------------- |
| `motion.stateChange`        | 0.12 s    | Presión y cambios de estado pequeños     |
| `motion.surfaceEnter`       | 0.24 s    | Entrada de superficies                   |
| `motion.surfaceExit`        | 0.16 s    | Salida de superficies                    |
| `motion.sharedElement`      | 0.36 s    | Vuelo de una tarjeta a su nueva posición |
| `motion.curve`              | EaseOut   | Curva base                               |
| `motion.sharedElementCurve` | EaseInOut | Solo shared elements                     |

## 3. Piezas reutilizables

| Pieza                         | Qué resuelve                                                                                                       | Archivo                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `PopupMenu`                   | Superficie flotante anclada: montaje durante la salida, spring desde el ancla, `origin`, `translateZ`, `onClosed`. | `src/components/ui/PopupMenu.tsx`           |
| `PopupScrim`                  | Velo que aparece/desaparece con el menú y lo cierra al tocar.                                                      | `src/components/ui/PopupMenu.tsx`           |
| `AppSidebar`                  | Panel lateral global de ancho completo con backdrop translúcido estático, entrada/salida y swipe de cierre; backdrop exit-mount y panel warm tras la primera apertura.                    | `src/components/ui/AppSidebar.tsx`          |
| `sidebarGesture`              | Matemática pura del pan del sidebar: umbrales de `shouldBegin` a nivel touchslop y progreso con ganancia 1.35 (el panel lidera al dedo). Probada en `__tests__/sidebarGesture.test.ts`.       | `src/components/ui/sidebarGesture.ts`       |
| `useMenuRowEntrance`          | Fade + lift de una fila, con delay por índice (18 ms).                                                             | `src/components/ui/PopupMenu.tsx`           |
| `usePressFeedback`            | Scale al mantener pulsado + spring al soltar.                                                                      | `src/components/ui/usePressFeedback.ts`     |
| `QuickAddFab` / `QuickAddRow` | Referencia canónica del menú del FAB (scrim, filas, rotación del icono).                                           | `src/components/ui/QuickAddFab.tsx`         |
| `QuickActionMenu`             | Menú de un campo: overlay anclado dentro de un sheet; fallback inline fuera de él.                                 | `src/components/ui/FieldQuickSelect.tsx`    |
| `FieldActionMenuHost`         | Host del sheet que mide el ancla, espera al teclado y pinta el menú del campo con scrim.                           | `src/components/ui/FieldActionMenuHost.tsx` |
| `useDisclosureChevron`        | Gira un chevron entre abajo (cerrado) y arriba (abierto) con spring/ease.                                          | `src/components/ui/useDisclosureChevron.ts` |
| `EnteringView`                | Fade + lift de contenido que entra una vez (disclosure, asistente).                                                | `src/components/ui/EnteringView.tsx`        |
| `useValuePulse`               | Pulso de escala cuando un valor cambia en el lugar, nunca en el primer render.                                     | `src/components/ui/useValuePulse.ts`        |
| `AnimatedBadge`               | Badge con entrada, salida que sobrevive un render y pulso de valor.                                                | `src/components/ui/AnimatedBadge.tsx`       |
| `PerfilPager`                 | Pager continuo de las tabs de Perfil: pan que sigue el dedo, rubber-band y settle con spring, sin scroll nativo horizontal. | `src/screens/profile/PerfilPager.tsx`       |
| `DebtCardPager` | Wallet vertical de tarjetas de deuda: pan que sigue el dedo, vecinas apiladas debajo interpoladas y settle nativo en dos fases con flip de z-order en el punto medio; matemática pura en `debtPagerGesture.ts`. La frontal asentada queda en layout real (anclada arriba) para que tap, shared element y accesibilidad funcionen. |

## 4. Recetas

### 4.1 Dropdown anclado (overlay)

El estado `open` vive en el padre; la superficie se renderiza **siempre** con `open`.

```tsx
const [open, setOpen] = useState(false)

<PopupScrim
  active={open}
  onDismiss={() => setOpen(false)}
/>

<PopupMenu
  open={open}
  origin="top-right"   // esquina de la superficie más cercana al disparador
  translateZ={12}      // por encima del scrim (10)
  layout={{ position: 'absolute', top: y, right: x, width: 248, padding: spacing.xs }}
  style={{ background: colors.surface, cornerRadius: radii.lg, ...border }}
>
  {items.map((item, index) => (
    <Row key={item.id} index={index} onPress={() => { setOpen(false); onSelect(item) }} />
  ))}
</PopupMenu>
```

- `origin` es la esquina desde la que crece: `top-right` cuelga de un disparador arriba a la
  derecha; `top-left`, de uno arriba a la izquierda; `bottom-*`, de uno abajo.
- La entrada usa escala 0.88 y 18/34 px desde el ancla; la salida 0.94 y 12/24 px.
- Si el repintado posterior es pesado, aplázalo con `onClosed` (ver 4.5).
- El scrim se renderiza antes del menú y en un componente compartido entre menús exclusivos.

### 4.2 Sección plegable con chevron

Un desplegable de sección (por ejemplo `AdvancedOptions`) gira su chevron y anima la entrada del
contenido. El alto del layout sigue siendo instantáneo; el contenido se revela con fade + lift.

```tsx
const chevronRef = useRef<ViewRef | null>(null)
useDisclosureChevron(chevronRef, expanded)

<View ref={chevronRef} layout={{ width: 14, height: 14 }}>
  <Image image={icons.arrow} ... />
</View>

{expanded ? <EnteringView layout={{ gap: spacing.md }}>{children}</EnteringView> : null}
```

### 4.3 Menú de un campo (overlay en el sheet)

Dentro de `SheetFormLayout` el panel no ocupa altura: `FieldActionMenuHost` envuelve el sheet, mide
el disparador y muestra el menú sobre el formulario con scrim. El sheet no cambia de detent ni
empuja el contenido.

```tsx
// En el campo
const triggerRef = useRef<ViewRef | null>(null)

<QuickActionTrigger ... triggerRef={triggerRef} />

<QuickActionMenu
  actions={actions}
  open={quickActionsOpen}
  anchorRef={triggerRef}
  onDismiss={() => {
    setQuickActionsOpen(false)
    onQuickActionsOpenChange?.(false)
  }}
  onSelect={(action) => {
    action.onPress()
    setQuickActionsOpen(false)
  }}
/>
```

- `SheetFormLayout` ya incluye el host; no se agrega por pantalla.
- El host espera a que el teclado termine de redimensionar antes de medir (`useAppKeyboardInset`),
  y abre arriba si no cabe abajo.
- Sin host (un campo fuera de un sheet) `QuickActionMenu` cae en el panel inline.
- El panel conserva el montaje durante la salida y condiciona `open`; no se monta con
  `{open ? <QuickActionMenu/> : null}`.
- Si el menú no cabe, se elige el lado con más espacio, se limita su alto y las filas scrollean
  dentro de un `ScrollViewContent`; así el disparador queda visible y el formulario no se mueve.
  Mientras sea scrolleable, el panel lleva un fundido de borde arriba y abajo (excepción visual
  documentada en el design system).

### 4.4 Sidebar lateral (overlay propio)

El sidebar global es un overlay propio de ancho completo: un backdrop estático translúcido a pantalla completa (glass en iOS 26+; en Android, snapshot borroso estático del módulo `BackdropBlur` —`PixelCopy` + downscale + box blur, capturado *antes* de abrir para que el panel no salga en la foto—, con un tinte alfa como fallback inmediato; nunca se mueve, solo cambia su opacidad, coste de compositor) y encima el panel transparente que se desliza; no hay drawer en `nitro-ui-navigation` 0.3.0. Como en `PopupMenu`, el panel se renderiza siempre con `open` y el backdrop se desmonta al terminar la salida; el panel en cambio queda montado (warm, aparcado fuera de pantalla) tras su primera apertura para conservar los SVG decodificados, con las filas deshabilitadas en accesibilidad mientras está cerrado.

- Entrada: monta desplazado al `-ancho` medido del host (`getFrame().width`, fallback 400) y entra con `animateSpring(motion.surfaceEnter, 0.82)` hasta `0`.
- Salida: `animate(motion.surfaceExit, motion.curve)` de vuelta a `-304`; patrón exit-mount: conserva el montaje durante la salida y desmonta al asentarse (timer `surfaceExit` + gracia). No desmontes al cerrar.
- Swipe de cierre (preview tipo predictive back): con el dedo abajo el panel solo se asoma hacia la izquierda, máx. 25 % del ancho con easing `1-(1-p)²` (`sidebarClosePreviewTranslationX`), mientras el contenido se des-zoomea con el progreso crudo del dedo; el progreso se mide contra la distancia que queda hasta el borde izquierdo desde el toque (inicio clampado a ≥30 % del ancho para acotar la ganancia), así un arrastre desde mitad de pantalla no tiene que llegar al borde. Al soltar, cierra si el progreso supera el 35 % o la velocidad horizontal es menor que `-400` (la salida anima el resto hasta `-ancho`); si no, vuelve a `0` con `animateSpring(motion.surfaceEnter, 0.82)`. Es reversible a mitad de gesto: arrastrar de vuelta a la derecha regresa el peek.
- Predictive back del sistema (Android, panel abierto): el módulo local `SidebarBack` (`Modules/SidebarBack`) registra su propio `OnBackPressedCallback` en el dispatcher de la Activity y reenvía `progress`/`swipeEdge` a JS (`src/native/sidebarBack.ts`); el provider lo habilita solo con `open` y en cada enable hace remove+add para ser el callback más reciente y ganar el arbitraje a los stacks (AndroidX 1.10 no tiene `dispatcher.removeCallback` pública: se usa `callback.remove()`). El progreso alimenta el **mismo** drive del swipe de arriba (`applySidebarCloseProgress`); al cancelar, spring de vuelta compartido (`springSidebarBack`); al confirmar (o con botón físico), `closeSidebar()`. `predictiveActiveRef` lo aparta del camino: mientras el gesto de sistema está en curso, `closePan` ignora el `ACTION_CANCEL` de borde que dispararía el spring en pelea. Sin preview del stack de por medio: con handler JS (`onAndroidBackPress`) la librería veta su preview (línea del veto en `HybridNavigationStack`), así que el handler queda solo como fallback (salida en curso, API < 34 sin progreso, Activity recreada). En iOS el módulo es no-op. El gesto de sistema con el panel **cerrado** no abre: en raíces de tab eso es salir de la app.
- Arrastre de apertura: el progreso se mide contra la distancia que queda hasta el borde derecho desde el toque (inicio clampado a ≤70 % del ancho; el panel viaja más que el dedo al empezar lejos del borde izquierdo, y llega a abierto cuando el dedo alcanza el borde) —panel, opacidad del backdrop y escala del contenido por progreso, todo imperativo sin re-renders—; al soltar abre si el progreso supera el 35 % o la velocidad supera `400`, si no regresa con spring. La captura del blur arranca en el `Began` (panel aún invisible) para que no salga en su propia foto.
- Zoom del contenido: host y backdrop se escalan a `0.96`/`1` con su propio animator en sincronía con el panel (entrada, salida, arrastres y springs de vuelta).
- Acción pendiente: al elegir un destino, guarda la intención, cierra el panel y navega solo tras la salida; no navagues en el mismo commit que el cierre (ver 4.5).
- Ciérralo con un tap en el área libre del panel (bajo las filas; `TapGestureRecognizer` junto al swipe de cierre), con el predictive back del sistema (arriba) y con el back de Android (`onAndroidBackPress`) mientras esté montado.
- Imágenes SVG: las montadas fuera de pantalla (o con opacidad 0 antes de la primera pintura) **nunca cargan** en Android aunque el panel luego entre animado, porque mover el panel solo cambia `translationX` en el RenderThread: no hay pasada de layout que reevalúe la visibilidad (`VisibleImageView`). Las filas se remontan (`key={contentEpoch}`) justo cuando la columna de iconos cruza a pantalla en **cada** vía de apertura: al 35 % de `surfaceEnter` en tap/fresco (el spring ya recorrió ~93 %), al cruzar el progreso 0,9 del arrastre con el dedo aún abajo (`DRAG_ICON_CROSSING_PROGRESS`, marca `dragEpochBumpedRef`), y como fallback al 35 % del spring tras soltar un arrastre que no llegó al cruce (fling). El callback de `animateSpring` corre al _inicio_ declarando el destino, no al final: por eso todo se programa con timers/`progress`, nunca con callbacks de animación. Además el parche de `dropImage` conserva el drawable cuando el loader retiene el bitmap en su caché: las vistas warm aparcadas ya no pierden el icono al cerrarse, así que el remontaje solo rescata las vistas recién montadas (primera apertura y la sección de resumen, que se monta en cada apertura). Y en Android `VisibleImageView` reevalúa la visibilidad en cada frame dibujado (`OnPreDrawListener`, solo con `onVisibility` activo): al cruzar la ventana durante el slide —spring o arrastre— la imagen se pide en ese frame y llega desde caché en 1–2 frames; los bumps de JS quedan como rescate para iOS y para cualquier vía sin frames. Para que ni la primera apertura pague el decode en frío, el provider monta tras el primer frame una tira oculta bajo el host con todos los iconos del sidebar, precargándolos en la caché de imágenes mientras el usuario está en el contenido. Tras la primera apertura el panel queda montado warm (solo aparcado a `-ancho`, filas deshabilitadas en accesibilidad); el backdrop sí se desmonta al cerrar. El resumen y los pendientes al pie del panel siguen la misma regla: su cálculo vive en refs del proveedor, fuera del `ScrollViewContent` remontado en cada apertura, y solo se reconstruye si cambian las identidades de sus entradas (`state/sidebarSummary.ts`); la sección ni siquiera se monta con el panel aparcado en warm, para no suscribir ni derivar en cerrado.
- Gesto de apertura: el recognizer del ancestro gana a los hijos horizontales. En `PlanHome` (scrub del gráfico) y `MovimientosHome` (carrusel) no se arma si el toque empieza sobre esa banda (desde `contentTop = insets.top + 64`, +340/+190 dp); en el resto de la pantalla el swipe derecho abre desde cualquier parte.

### 4.5 Cambio de estado pesado después de la animación

Si el cambio repinta toda la app (tema claro/oscuro), se guarda la intención y se aplica cuando la
superficie terminó de salir:

```tsx
const pendingRef = useRef<ThemeMode | null>(null)

<PopupMenu
  open={menuOpen}
  onClosed={() => {
    const mode = pendingRef.current
    if (!mode) return
    pendingRef.current = null
    setThemeMode(mode)
  }}
>
  ...
</PopupMenu>
```

En el handler se cierra el menú y se guarda el modo; no se llama al store en el mismo commit.

### 4.6 Filas y contenido que entra con la superficie

- Cada fila presionable llama `useMenuRowEntrance(rowRef, index)` con un índice estable
  (encabezado 0, opciones 1..n).
- Para contenido que solo entra (no menú), `EnteringView` hace fade + lift de 6 px.
- El panel también anima su opacidad; las filas suman su propio fade, así que el resultado se
  percibe escalonado sin brillos.

### 4.7 Panel del día con altura animada (Resumen)

El panel de movimientos del día aparece dentro de la tarjeta del gráfico cuando se selecciona
una fecha y crece empujando la leyenda y las tarjetas siguientes. No usa un transform: la altura
del layout sí cambia.

- La entrada combina `EnteringView` (fade + lift de 6 px) con una animación de altura por
  `requestAnimationFrame`: 0,24 s (`motion.surfaceEnter`) al abrir, 0,12 s
  (`motion.stateChange`) cuando el día cambia y 0,16 s (`motion.surfaceExit`) al cerrar.
- El cierre usa el patrón mounted/open: el panel se queda montado con `visible={false}`, anima su
  altura a 0 y solo se desmonta en `onSettled`. No lo desmontes condicionalmente al limpiar el
  scrub o la salida desaparece.
- El contenido vive en flujo con `flexShrink: 0` dentro de un contenedor con `overflow: hidden`;
  el contenedor recibe el alto animado y los hermanos se reflowan.
- La altura objetivo se calcula con los tokens del panel: padding, divisor, cabecera, filas
  visibles, botón de expansión y notas fijas a dos líneas. **No se mide un hijo colapsado**:
  algunos renderers devuelven 0 y el panel quedaría invisible. Las notas y el estado vacío usan
  dos líneas fijas y el botón la altura del control `sm` para que el cálculo sea determinista.
- Cuando el objetivo cambia, se anima; si el contenido cambia durante la animación, se cancela y
  se retargetea desde la altura actual. No incluyas la altura animada en el cálculo.
- El gráfico y el panel comparten un mismo hijo de la tarjeta para que el `gap` de la tarjeta no
  aparezca de golpe al montar; el espacio superior viaja dentro del alto animado del panel.
- El índice del scrub se publica con un debounce ligero de ~40 ms: el primer toque es
  inmediato y el último día se publica al pausar o soltar. El héroe sigue actualizándose cada
  frame de forma imperativa; la lista no se re-renderiza por frame.
- Cancela el `requestAnimationFrame` al desmontar y al cambiar de objetivo.
- El primitivo vive en `src/components/ui/AnimatedHeight.tsx` (compartido) y también lo usa el desglose de la tarjeta héroe de Hoy, de estructura fija (divisor + cinco filas) y alto calculable desde tokens; allí el espacio superior viaja dentro del alto animado y un `marginTop` negativo cancela el `gap` de la card para que no aparezca de golpe al montar/desmontar.

### 4.8 Segmento deslizante (SegmentedControl)

Con `fullWidth` y dos o más opciones, `SegmentedControl` pinta una sola píldora y la traslada; cada opción conserva el mismo ancho.

- Con anchos variables (sin `fullWidth`) el control mantiene el fondo por segmento: no hay píldora viajera.
- La píldora es hija absoluta de la fila interior (sin padding), así que `left: 0` no depende del padding del track.
- El ancho de cada segmento se deriva del ancho medido de la fila, los gaps y el número de opciones. Si el layout nativo aún no commiteó (ancho 0), se reintenta dos veces con `requestAnimationFrame`; es medición, no animación.
- El primer posicionamiento y un re-medido (rotación, `fontScale`) hacen snap; solo el cambio de índice viaja con `animateSpring(motion.stateChange, 0.85)`.
- La píldora no es interactiva y no escala, así que conserva la sombra del segmento activo sin caer en la trampa de sombra sobre superficie animada.

### 4.9 Badge de estado y pulso de valor

`AnimatedBadge` resuelve los contadores y estados que aparecen en el lugar. Se renderiza **siempre** y se controla con `visible`; alternar el elemento con `{visible ? <AnimatedBadge/> : null}` pierde la salida.

- Entrada: escala `0.82` → 1 y opacidad 0 → 1 con `animateSpring(motion.stateChange, 0.85)`. No corre en el primer montaje salvo `enterOnMount`, para no repetirse al reciclar filas.
- Salida: `motion.surfaceExit` y desmontaje con el timer de siempre.
- `pulseValue` pulsa al cambiar el dato sin entrada de superficie; `useValuePulse` expone el mismo pulso para cualquier vista. No lo uses sobre una vista con `usePressFeedback`: ambos escriben `scale`.

### 4.10 Hápticos

`src/native/haptics.ts` expone `hapticImpact(kind)`, `hapticNotification(kind)` y `hapticSelection()` sobre el módulo `Modules/Haptics`. Son best-effort: si el módulo no está registrado o el dispositivo no vibra, no hacen nada; nunca hay que envolverlas en `try/catch`.

- `impact('light')`: abrir una superficie (FAB, menú) y entrar al scrub.
- `impact('medium')`: cambiar un estado de datos desde una fila (marcar pagado).
- `notification('success')`: una operación que mueve dinero terminó bien (guardar movimiento, registrar pago).
- `notification('warning' | 'error')`: confirmación destructiva o fallo.
- `selection()`: cambio discreto entre valores (segmento, día del scrub).
- Nunca en bucle ni por frame: el scrub emite un impacto al entrar, no uno por día. Android respeta el feedback táctil del sistema; iOS deja que el sistema silencie sus generadores.

### 4.11 Conteo de una cifra en el héroe

El saldo del Resumen cuenta cuando cambia por datos (reconciliación, un pago, un escenario) en vez de saltar. El saldo proyectado sigue el mismo patrón cuando lo necesite.

- El tween escribe `text` y `color` sobre el `TextRef` del héroe con `requestAnimationFrame` y ease-out; **no** usa estado, porque re-renderizar el Resumen completo por frame es caro.
- Dura `motion.surfaceEnter` y parte del último objetivo, no del frame actual.
- Mientras el tween está activo, `updateScrubLabels` no escribe el total: el tween es dueño del ref. Al empezar un scrub se cancela, porque el gesto manda.
- Si el tween se interrumpe con un valor nuevo, vuelve a partir del objetivo anterior; es aceptable porque los totales no cambian dos veces en el mismo frame.

### 4.12 Zoom de horizonte en el gráfico de proyección

Cambiar entre Corto plazo y 12 meses es un zoom sobre la misma línea, anclado en su inicio (hoy):
la ventana de días se expande o contrae en escala logarítmica mientras el rango Y se interpola
hasta el del nuevo horizonte. No se escala la vista (deformaría el trazo): se redibuja la
geometría TGFX por frame con `requestAnimationFrame` durante `motion.surfaceEnter`, como el
conteo del héroe, y el grosor de línea se mantiene.

- El primer frame (progreso 0) se aplica en un `useLayoutEffect` antes del paint: el gráfico
  nunca se ve sin zoomear ni parpadea al nuevo slice.
- La serie dibujada es la más larga de las dos (comparten fecha de inicio); los puntos fuera de
  la ventana se recortan al borde derecho del plot (`clipCoordsToRight`).
- Si se vuelve a tocar el toggle a mitad de camino, el nuevo zoom parte del frame interpolado.
- El scrub se ignora durante el zoom: sus índices apuntan a la serie destino, aún no dibujada.
- La matemática pura vive en `chartGeometry.ts` (`zoomWindowDays`, `lerpChartRange`,
  `chartRangeFor`) y se prueba en `tests/chartGeometry.test.ts`.

### 4.13 Pager continuo de Perfil (`PerfilPager`)

Las tabs de Perfil se desplazan siguiendo el dedo con un pan manual, no con un scroll nativo: el `ScrollView` de NitroUI no tiene eje horizontal y la `List` horizontal no expone snap ni scroll programático, además de reciclar celdas (perdería foco y scroll de cada página). La fila de páginas se traduce con `setTranslation` por frame, sin re-render.

- El pan solo se reclama con dominancia horizontal clara (`shouldBeginTabSwipe`: ≥16 dp y velocidad/traslación horizontales dominantes), lejos de los bordes (24 dp protegen el back predictivo); el scroll vertical de cada página conserva su gesto. Con el teclado abierto el pan se reclama igual y el host cierra el teclado al cambiar de página (`blur()` del campo): `MainActivity` no usa `adjustResize` y el inset de IME no es confiable ahí.
- Pasarse de los extremos amortigua (`rubberBandOffset`, factor 0.35); el segmented cambia cuando la página cruza el 50 % (`pagerIndexForOffset`).
- Al soltar, `resolvePagerTarget` proyecta el offset con la velocidad (0.18 s) y el spring lleva la fila al índice destino con `animateSpring(motion.surfaceEnter, 0.9)`. La matemática pura vive en `perfilTabs.ts` y se prueba en `__tests__/perfilTabs.test.ts`.
- Agarrar la fila a mitad de spring detiene el `Animator` (`stopAnimation(true)`) y lee la `translation` viva como base del nuevo drag: sin salto. Tocar el segmented a mitad de camino reutiliza la misma vía.
- El hit-testing de toques y el árbol de accesibilidad de este renderer usan los frames de **layout** e ignoran la traducción de ancestros (verificado en dispositivo: una página bajo traducción no recibe toques ni aparece en el árbol, aunque esté habilitada). Por eso, al asentar, el offset se **hornea en el layout**: tras el spring, la fila se remonta con `marginLeft` en la página asentada y traducción 0, y el frame de layout de esa página es el que está en pantalla. Durante el drag manda la traducción; el scroll de las páginas se reinicia en cada bake.
- El ancho de página se mide del contenedor tras cada commit (sin listener de layout en `View`); un cambio de ancho hace snap a la página asentada.

### 4.14 Haptics: cuándo sí, cuándo no

Un solo módulo (`src/native/haptics.ts`, best-effort: se auto-apaga sin soporte o con el feedback táctil del sistema desactivado). Tres verbos, tres momentos:

- **`hapticImpact('light')`** — una superficie se abre: FAB de alta rápida, menú del composer, sidebar (`openSidebar`, al confirmar el gesto o el toque, antes de la captura del backdrop). `medium` solo en confirmar acciones con consecuencia (pagar cuota, marcar pagada en la línea temporal).
- **`hapticSelection()`** — cambia un valor discreto ya seleccionado: segmento distinto en `SegmentedControl`, `ToggleSwitch`, página nueva al soltar el `PerfilPager`, punto nuevo durante el scrub del Resumen (el inicio del scrub ya disparó `light`), y al cerrar el sidebar (`closeSidebar`: swipe, fondo o back; navegar desde una fila no suena, la navegación es el feedback).
- **`hapticNotification`** — resultado, no intención: `success` al guardar/pagar/borrar confirmado, `error` si la operación falla, `warning` al armar una acción destructiva.

No suenan: botones genéricos (`usePressFeedback` no lleva haptic a propósito), tabs principales, ni `PopupMenu` genérico (sus aperturas concretas —FAB, composer— ya suenan; un haptic en la primitiva duplicaría). Re-tocar el segmento ya activo tampoco suena. Si una primitiva nueva se abre con frecuencia, decide si es superficie (light) o valor (selection) y documéntalo aquí en vez de disparar desde cada pantalla.

## 5. Trampas conocidas

- **Desmontar al cerrar** mata la salida. Usa `open` + `PopupMenu` o replica el patrón
  `mounted`/`open` + timer.
- **No limpiar el timer** al reabrir produce un desmontaje a mitad de la entrada. Cancélalo al abrir.
- **Perder el `translateZ`**: `setTranslation(x, y, 0)` anula el z del estilo. Pasa `translateZ`
  a `PopupMenu` si el menú debe quedar sobre el scrim.
- **Sombra + escala** = sombra deformada o saltada. Prohibido en menús y FAB.
- **Tema aplicado dentro del cierre** = el repintado global tapa la animación. Usa `onClosed`.
- **Índices inestables** en las filas reordenan el escalonado al re-renderizar.
- **Medir con el teclado abierto** deja el ancla vieja cuando el sheet baja de detent. El host espera
  a que `useAppKeyboardInset()` llegue a 0.
- **El `ScrollView` de NitroUI no expone offset ni `scrollTo`**: no se puede recordar la posición ni
  condicionar los fundidos al scroll sin ampliar el renderer. Los fundidos son estáticos mientras
  el menú sea scrolleable.
- **Montar el menú en el flujo dentro de un sheet** cambia el detent y salta el formulario; usa
  `FieldActionMenuHost`.
- **Timers para animar** están prohibidos; solo para desmontar tras la salida o medir el sheet.

## 6. Verificación

1. `bun run typecheck`, `bun test tests/e2e/tier1_ui_contracts.test.ts` y Biome.
2. En dispositivo: abre y cierra el menú, y graba con `screen-recording-start/stop`.
3. Extrae frames a 30 fps con `ffmpeg` y confirma que la superficie crece desde el ancla, que las
   filas se escalonan y que la salida se ve antes de desaparecer.
4. Borra las grabaciones de `.argent/recordings/` al terminar; no se versionan.
