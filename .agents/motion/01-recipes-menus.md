# Motion · 01 Recetas de menús y superficies

> Alcance: recetas §4.1 (dropdown anclado), §4.2 (sección plegable con chevron), §4.3 (menú de un campo), §4.4 (sidebar lateral) y §4.6 (filas y contenido que entra con la superficie). Sin tokens ni principios —esos viven en el índice— y sin valores animados, que están en [02](02-recipes-values.md).
> Fuentes: §4.1, §4.2, §4.3, §4.4 y §4.6 de la versión monolítica de `.agents/motion.md`, migrados tal cual —salvo la corrección de versión de §4.4, que apunta a `docs/patches.md`—. Si un dato de este doc no coincide con el código, gana el código.
> Relacionados: [índice](../motion.md) · [02 Recetas de valores](02-recipes-values.md) · [03 Hápticos](03-haptics.md)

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

El sidebar global es un overlay propio de ancho completo: un backdrop estático translúcido a pantalla completa (glass en iOS 26+; en Android, snapshot borroso estático del módulo `BackdropBlur` —`PixelCopy` + downscale + box blur, capturado *antes* de abrir para que el panel no salga en la foto—, con un tinte alfa como fallback inmediato; nunca se mueve, solo cambia su opacidad, coste de compositor) y encima el panel transparente que se desliza; no hay drawer en `nitro-ui-navigation` —la versión vigente y sus parches viven en `docs/patches.md`, fuente de verdad de versión—. Como en `PopupMenu`, el panel se renderiza siempre con `open` y el backdrop se desmonta al terminar la salida; el panel en cambio queda montado (warm, aparcado fuera de pantalla) tras su primera apertura para conservar los SVG decodificados, con las filas deshabilitadas en accesibilidad mientras está cerrado.

- Entrada: monta desplazado al `-ancho` medido del host (`getFrame().width`, fallback 400) y entra con `animateSpring(motion.surfaceEnter, 0.82)` hasta `0`.
- Salida: `animate(motion.surfaceExit, motion.curve)` de vuelta a `-304`; patrón exit-mount: conserva el montaje durante la salida y desmonta al asentarse (timer `surfaceExit` + gracia). No desmontes al cerrar.
- Swipe de cierre (preview tipo predictive back): con el dedo abajo el panel solo se asoma hacia la izquierda, máx. 25 % del ancho con easing `1-(1-p)²` (`sidebarClosePreviewTranslationX`), mientras el contenido se des-zoomea con el progreso crudo del dedo; el progreso se mide contra la distancia que queda hasta el borde izquierdo desde el toque (inicio clampado a ≥30 % del ancho para acotar la ganancia), así un arrastre desde mitad de pantalla no tiene que llegar al borde. Al soltar, cierra si el progreso supera `SIDEBAR_COMMIT_PROGRESS` (0,35) o la velocidad horizontal es menor que `-400` (la salida anima el resto hasta `-ancho`); si no, vuelve a `0` con `animateSpring(motion.surfaceEnter, 0.82)`. El arrastre alimenta su propia instancia de la rampa háptica (ver «Rampa háptica» abajo). Es reversible a mitad de gesto: arrastrar de vuelta a la derecha regresa el peek.
- Predictive back del sistema (Android, panel abierto): el módulo local `SidebarBack` (`Modules/SidebarBack`) registra su propio `OnBackPressedCallback` en el dispatcher de la Activity y reenvía `progress`/`swipeEdge` a JS (`src/native/sidebarBack.ts`); el provider lo habilita solo con `open` y en cada enable hace remove+add para ser el callback más reciente y ganar el arbitraje a los stacks (AndroidX 1.10 no tiene `dispatcher.removeCallback` pública: se usa `callback.remove()`). El progreso alimenta el **mismo** drive del swipe de arriba (`applySidebarCloseProgress`); al cancelar, spring de vuelta compartido (`springSidebarBack`); al confirmar (o con botón físico), `closeSidebar()`. `predictiveActiveRef` lo aparta del camino: mientras el gesto de sistema está en curso, `closePan` ignora el `ACTION_CANCEL` de borde que dispararía el spring en pelea. Sin preview del stack de por medio: con handler JS (`onAndroidBackPress`) la librería veta su preview (línea del veto en `HybridNavigationStack`), así que el handler queda solo como fallback (salida en curso, API < 34 sin progreso, Activity recreada). En iOS el módulo es no-op. El gesto de sistema con el panel **cerrado** no abre: en raíces de tab eso es salir de la app.
- Arrastre de apertura: el progreso se mide contra la distancia que queda hasta el borde derecho desde el toque (inicio clampado a ≤70 % del ancho; el panel viaja más que el dedo al empezar lejos del borde izquierdo). Ese progreso crudo se convierte en **fracción visible** con `sidebarOpenPanelFraction` (`0,9·(1-(1-p)²)`), el espejo del ease-out del preview de cierre: el panel lidera al dedo y frena hasta quedarse con el **10 % del ancho aún oculto** (`sidebarOpenPreviewTranslationX`). A diferencia del cierre, la apertura mapea el dedo **1:1** (`SIDEBAR_OPEN_DRAG_GAIN = 1`): con la ganancia 1.35 el panel llegaba al tope cuando al dedo le faltaba ~25 % para el borde y el resto del arrastre era zona muerta, lo que se sentía como un frenazo; a 1:1 el tope cae justo al llegar al borde y la resistencia se reparte por todo el tramo final. Ese 10 % restante lo cubre el spring de apertura al soltar, así que no hace falta arrastrar hasta el final. Panel, opacidad del backdrop y escala del contenido usan esa misma fracción, todo imperativo sin re-renders. Al soltar abre si el progreso supera `SIDEBAR_COMMIT_PROGRESS` (0,35) o la velocidad supera `400`, si no regresa con spring. La captura del blur arranca en el `Began` (panel aún invisible) para que no salga en su propia foto.
- Rampa háptica: abrir y cerrar comparten `createHapticRamp` (`src/native/hapticRamp.ts`). La entrada está normalizada (1 en el punto de commit) y cada gesto la reajusta con `sidebarOpenRampTuning`/`sidebarCloseRampTuning`: ventana de como máximo `SIDEBAR_HAPTIC_RAMP_TRAVEL` = 96 pt recortada al recorrido real, ticks separados al menos 6 pt entre sí y respecto al detent (si no cabe ninguno, solo suena el detent; la escalera máxima real es de tres ticks) y rearme a 3 pt de retroceso. Se rearma en el primer frame del gesto y se actualiza en `Changed`/`Ended`; al acercarse suenan ticks con intensidad creciente (en Android, tres niveles reales: tick → click → heavy click) y al cruzar el umbral un detent `rigid` que gana el frame. Ese detent marca el punto de commit, no el borde visual. Si al soltar la rampa ya hizo detent, la confirmación usa `openSidebar({ haptic: false })` / `closeSidebar({ haptic: false })` para no encadenar dos vibraciones; el tap del header y el tap/back conservan `light` / `selection`.
- Zoom del contenido: host y backdrop se escalan a `0.96`/`1` con su propio animator en sincronía con el panel (entrada, salida, arrastres y springs de vuelta).
- Acción pendiente: al elegir un destino, guarda la intención, cierra el panel y navega solo tras la salida; no navagues en el mismo commit que el cierre (ver 4.5).
- Ciérralo con un tap en el área libre del panel (bajo las filas; `TapGestureRecognizer` junto al swipe de cierre), con el predictive back del sistema (arriba) y con el back de Android (`onAndroidBackPress`) mientras esté montado.
- Imágenes SVG: las montadas fuera de pantalla (o con opacidad 0 antes de la primera pintura) **nunca cargan** en Android aunque el panel luego entre animado, porque mover el panel solo cambia `translationX` en el RenderThread: no hay pasada de layout que reevalúe la visibilidad (`VisibleImageView`). Las filas se remontan (`key={contentEpoch}`) al 35 % de `surfaceEnter` en **cada** vía de apertura (el spring ya recorrió ~93 %). El preview de apertura se detiene con el 10 % del ancho oculto; la columna de iconos queda casi en el borde y el cruce definitivo ocurre en el spring de release, donde el timer remonta las filas. El callback de `animateSpring` corre al _inicio_ declarando el destino, no al final: por eso todo se programa con timers/`progress`, nunca con callbacks de animación. Además el parche de `dropImage` conserva el drawable cuando el loader retiene el bitmap en su caché: las vistas warm aparcadas ya no pierden el icono al cerrarse, así que el remontaje solo rescata las vistas recién montadas (primera apertura y la sección de resumen, que se monta en cada apertura). Y en Android `VisibleImageView` reevalúa la visibilidad en cada frame dibujado (`OnPreDrawListener`, solo con `onVisibility` activo): al cruzar la ventana durante el spring la imagen se pide en ese frame y llega desde caché en 1–2 frames; los bumps de JS quedan como rescate para iOS y para cualquier vía sin frames. Para que ni la primera apertura pague el decode en frío, el provider monta tras el primer frame una tira oculta bajo el host con todos los iconos del sidebar, precargándolos en la caché de imágenes mientras el usuario está en el contenido. Tras la primera apertura el panel queda montado warm (solo aparcado a `-ancho`, filas deshabilitadas en accesibilidad); el backdrop sí se desmonta al cerrar. El resumen y los pendientes al pie del panel siguen la misma regla: su cálculo vive en refs del proveedor, fuera del `ScrollViewContent` remontado en cada apertura, y solo se reconstruye si cambian las identidades de sus entradas (`state/sidebarSummary.ts`); la sección ni siquiera se monta con el panel aparcado en warm, para no suscribir ni derivar en cerrado.
- Gesto de apertura: el recognizer del ancestro gana a los hijos horizontales. En `PlanHome` (scrub del gráfico) y `MovimientosHome` (carrusel) no se arma si el toque empieza sobre esa banda (desde `contentTop = insets.top + 64`, +340/+190 dp); en el resto de la pantalla el swipe derecho abre desde cualquier parte.


### 4.6 Filas y contenido que entra con la superficie

- Cada fila presionable llama `useMenuRowEntrance(rowRef, index)` con un índice estable
  (encabezado 0, opciones 1..n).
- Para contenido que solo entra (no menú), `EnteringView` hace fade + lift de 6 px.
- El panel también anima su opacidad; las filas suman su propio fade, así que el resultado se
  percibe escalonado sin brillos.

