# Animaciones — guía del proyecto

> Cómo se mueve SanQuincena y cómo agregar movimiento nuevo sin romper el sistema.
> Este archivo es **solo el índice** (principios, tokens, piezas, trampas y verificación); las recetas viven en `motion/01–03` (ver §4).
> Documentos hermanos: [design-system.md](design-system.md) (índice del DS; detalle en `design-system/01–05`),
> skill [`sanquincena-project-map`](skills/sanquincena-project-map/SKILL.md) (rutas de código). La fuente de verdad siempre es el código.

## 1. Principios

- **Imperativo y nativo.** Se usa `view.animate` / `view.animateSpring`. No hay `Animated`,
  CSS ni librerías de animación. Excepciones puntuales con `requestAnimationFrame`: tweens que
  escriben propiedades imperativamente (`AnimatedHeight` y el total del Resumen).
- **Solo tokens.** Duraciones y curvas salen de `useTheme().motion`; nunca números sueltos.
- **Movimiento reducido (`reducedMotion`).** `useTheme().reducedMotion` lee de forma defensiva `AccessibilityControl.isReduceMotionEnabled?.()` (fallback `false` si no está disponible). Cuando es `true`, los tokens de `useTheme().motion` colapsan sus duraciones a `0` y los tweens `requestAnimationFrame` (`MainTabBar.tsx`, `ProjectionChart.tsx`, `TimelineCalendar.tsx` y el parámetro opcional `reducedMotion` de `chatHeight.ts`) saltan directo al valor final.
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
- **Barras de progreso.** `ProgressBar` interpola cambios posteriores al montaje mediante rAF durante `stateChange`; el primer valor es inmediato y `animated={false}` evita interpolar valores continuos. `RepaymentSplitBar` permanece estática. Validar coste en listas y dispositivos antes de ampliar el patrón.


## 2. Tokens de movimiento

| Token                       | Valor     | Uso                                      |
| --------------------------- | --------- | ---------------------------------------- |
| `motion.stateChange`        | 0.12 s    | Presión y cambios de estado pequeños     |
| `motion.selectionSlide`     | 0.3 s     | Píldora de selección que viaja entre pestañas/segmentos |
| `motion.surfaceEnter`       | 0.24 s    | Entrada de superficies                   |
| `motion.surfaceExit`        | 0.16 s    | Salida de superficies                    |
| `motion.sharedElement`      | 0.36 s    | Vuelo de una tarjeta a su nueva posición |
| `motion.curve`              | EaseOut   | Curva base                               |
| `motion.sharedElementCurve` | EaseInOut | Solo shared elements                     |

> Nota: `motion.sharedElement` y `motion.sharedElementCurve` son solo para el vuelo de una tarjeta a su nueva posición; el resto de entradas y salidas usa `surfaceEnter`, `stateChange` o `surfaceExit` con `curve`. Con `useTheme().reducedMotion === true`, todas las duraciones de `motion` pasan a `0`.

## 3. Piezas reutilizables

| Pieza | Qué resuelve | Archivo | Receta |
| ----- | ------------ | ------- | ------ |
| `PopupMenu` | Superficie flotante anclada: montaje durante la salida, spring desde el ancla, `origin`, `translateZ`, `onClosed`. | `src/components/ui/PopupMenu.tsx` | [01 §4.1](motion/01-recipes-menus.md#41-dropdown-anclado-overlay) |
| `PopupScrim` | Velo que aparece/desaparece con el menú y lo cierra al tocar. | `src/components/ui/PopupMenu.tsx` | [01 §4.1](motion/01-recipes-menus.md#41-dropdown-anclado-overlay) |
| `AppSidebar` | Panel lateral global de ancho completo con backdrop translúcido estático, entrada/salida y swipe de cierre; backdrop exit-mount y panel warm tras la primera apertura. | `src/components/ui/AppSidebar.tsx` | [01 §4.4](motion/01-recipes-menus.md#44-sidebar-lateral-overlay-propio) |
| `sidebarGesture` | Matemática pura del pan del sidebar: umbrales de `shouldBegin` a nivel touchslop, progreso de cierre con ganancia 1.35 y de apertura 1:1 (`SIDEBAR_OPEN_DRAG_GAIN`, para que el tope caiga justo al llegar al borde), fracción de apertura con ease-out y tope al 90 % (`sidebarOpenPanelFraction` / `sidebarOpenPreviewTranslationX`: el 10 % restante lo cubre el spring) para panel, backdrop y escala, y entrada/tuning en puntos de la rampa háptica; commit en `SIDEBAR_COMMIT_PROGRESS`. Probada en `src/components/ui/__tests__/sidebarGesture.test.ts`. | `src/components/ui/sidebarGesture.ts` | [01 §4.4](motion/01-recipes-menus.md#44-sidebar-lateral-overlay-propio) |
| `hapticRamp` | Rampa háptica de un arrastre que confirma al umbral: entrada normalizada (0→1 en el commit) con ventana en puntos recortada al recorrido real, escalera que descarta bandas demasiado juntas entre sí o respecto al detent (puede quedarse sin ticks), detent `rigid` que gana el frame y rearme con histéresis también en puntos; nunca emite por frame. | `src/native/hapticRamp.ts` | [03 Rampas progresivas](motion/03-haptics.md#rampas-progresivas) |
| `useMenuRowEntrance` | Fade + lift de una fila, con delay por índice (18 ms). | `src/components/ui/PopupMenu.tsx` | [01 §4.6](motion/01-recipes-menus.md#46-filas-y-contenido-que-entra-con-la-superficie) |
| `usePressFeedback` | Scale al mantener pulsado + spring al soltar. | `src/components/ui/usePressFeedback.ts` | [02 §4.9](motion/02-recipes-values.md#49-badge-de-estado-y-pulso-de-valor) (no combinar con pulso: ambos escriben `scale`) |
| `QuickAddFab` / `QuickAddRow` | Referencia canónica del menú del FAB (scrim, filas, rotación del icono). | `src/components/ui/QuickAddFab.tsx` | [01 §4.1](motion/01-recipes-menus.md#41-dropdown-anclado-overlay) |
| `QuickActionMenu` | Menú de un campo: overlay anclado dentro de un sheet; fallback inline fuera de él. | `src/components/ui/FieldQuickSelect.tsx` | [01 §4.3](motion/01-recipes-menus.md#43-menú-de-un-campo-overlay-en-el-sheet) |
| `FieldActionMenuHost` | Host del sheet que mide el ancla, espera al teclado y pinta el menú del campo con scrim. | `src/components/ui/FieldActionMenuHost.tsx` | [01 §4.3](motion/01-recipes-menus.md#43-menú-de-un-campo-overlay-en-el-sheet) |
| `useDisclosureChevron` | Gira un chevron entre abajo (cerrado) y arriba (abierto) con spring/ease. | `src/components/ui/useDisclosureChevron.ts` | [01 §4.2](motion/01-recipes-menus.md#42-sección-plegable-con-chevron) |
| `EnteringView` | Fade + lift de contenido que entra una vez (disclosure, asistente). | `src/components/ui/EnteringView.tsx` | [01 §4.2](motion/01-recipes-menus.md#42-sección-plegable-con-chevron) |
| `useValuePulse` | Pulso de escala cuando un valor cambia en el lugar, nunca en el primer render. | `src/components/ui/useValuePulse.ts` | [02 §4.9](motion/02-recipes-values.md#49-badge-de-estado-y-pulso-de-valor) |
| `AnimatedBadge` | Badge con entrada, salida que sobrevive un render y pulso de valor. | `src/components/ui/AnimatedBadge.tsx` | [02 §4.9](motion/02-recipes-values.md#49-badge-de-estado-y-pulso-de-valor) |
| `DebtCardPager` | Wallet vertical de tarjetas de deuda: pan que sigue el dedo, vecinas apiladas debajo interpoladas y settle nativo en dos fases con flip de z-order en el punto medio; matemática pura en `debtPagerGesture.ts`. La frontal asentada queda en layout real (anclada arriba) para que tap, shared element y accesibilidad funcionen. | — | — (sin receta §4.x en el monolito; su ficha es esta fila) |

## 4. Recetas

Las recetas §4.1–§4.14 ya no viven en este archivo; cada una conserva su número original en su subdocumento:

- [01 · Recetas de menús y superficies](motion/01-recipes-menus.md) — §4.1 dropdown anclado, §4.2 sección plegable, §4.3 menú de campo, §4.4 sidebar, §4.6 filas que entran.
- [02 · Recetas de valores y estado](motion/02-recipes-values.md) — §4.5 estado pesado tras la animación, §4.7 altura animada (Resumen), §4.8 segmento deslizante, §4.9 badge/pulso, §4.11 conteo del héroe, §4.12 zoom del gráfico.
- [03 · Hápticos](motion/03-haptics.md) — fusión de §4.10 y §4.14 en una sola guía.

## 5. Trampas conocidas

Resumen; el detalle vive en la receta o principio enlazado.

| Trampa | Qué hacer | Detalle |
| ------ | --------- | ------- |
| **Desmontar al cerrar** | Mata la salida. Usa `open` + `PopupMenu` o replica el patrón `mounted`/`open` + timer. | [01 §4.1](motion/01-recipes-menus.md#41-dropdown-anclado-overlay) |
| **No limpiar el timer** | Al reabrir produce un desmontaje a mitad de la entrada. Cancélalo al abrir. | [01 §4.4](motion/01-recipes-menus.md#44-sidebar-lateral-overlay-propio) |
| **Perder el `translateZ`** | `setTranslation(x, y, 0)` anula el z del estilo. Pasa `translateZ` a `PopupMenu` si el menú debe quedar sobre el scrim. | [01 §4.1](motion/01-recipes-menus.md#41-dropdown-anclado-overlay) |
| **Sombra + escala** | Sombra deformada o saltada. Prohibido en menús y FAB. | [§1 Principios](#1-principios) |
| **Tema aplicado dentro del cierre** | El repintado global tapa la animación. Usa `onClosed`. | [02 §4.5](motion/02-recipes-values.md#45-cambio-de-estado-pesado-después-de-la-animación) |
| **Índices inestables** | En las filas reordenan el escalonado al re-renderizar. | [01 §4.6](motion/01-recipes-menus.md#46-filas-y-contenido-que-entra-con-la-superficie) |
| **Medir con el teclado abierto** | Deja el ancla vieja cuando el sheet baja de detent. El host espera a que `useAppKeyboardInset()` llegue a 0. | [01 §4.3](motion/01-recipes-menus.md#43-menú-de-un-campo-overlay-en-el-sheet) |
| **El `ScrollView` de NitroUI no expone offset ni `scrollTo`** | No se puede recordar la posición ni condicionar los fundidos al scroll sin ampliar el renderer. Los fundidos son estáticos mientras el menú sea scrolleable. | [01 §4.3](motion/01-recipes-menus.md#43-menú-de-un-campo-overlay-en-el-sheet) |
| **Montar el menú en el flujo dentro de un sheet** | Cambia el detent y salta el formulario; usa `FieldActionMenuHost`. | [01 §4.3](motion/01-recipes-menus.md#43-menú-de-un-campo-overlay-en-el-sheet) |
| **Timers para animar** | Están prohibidos; solo para desmontar tras la salida o medir el sheet. | [01 §4.4](motion/01-recipes-menus.md#44-sidebar-lateral-overlay-propio) |
| **Ignorar `reducedMotion`** | Un tween rAF o animación nueva debe respetar `useTheme().reducedMotion` y saltar al estado final cuando es `true`. | [§1 Principios](#1-principios) |

## 6. Verificación

1. `bun run typecheck`, `bun test tests/e2e/tier1_ui_contracts.test.ts` y Biome.
2. En dispositivo: abre y cierra el menú, y graba con `screen-recording-start/stop`.
3. Extrae frames a 30 fps con `ffmpeg` y confirma que la superficie crece desde el ancla, que las
   filas se escalonan y que la salida se ve antes de desaparecer.
4. Borra las grabaciones de `.argent/recordings/` al terminar; no se versionan.
