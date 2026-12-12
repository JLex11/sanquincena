# Motion · 02 Recetas de valores y estado

> Alcance: recetas §4.5 (cambio de estado pesado tras la animación), §4.7 (altura animada del Resumen), §4.8 (segmento deslizante), §4.9 (badge y pulso de valor), §4.11 (conteo del héroe), §4.12 (zoom del gráfico) y §4.13 (`PerfilPager`).
> Fuentes: §4.5, §4.7, §4.8, §4.9, §4.11, §4.12 y §4.13 de la versión monolítica de `.agents/motion.md`, migradas tal cual. Si un dato de este doc no coincide con el código, gana el código.
> Relacionados: [índice](../motion.md) · [01 Recetas de menús](01-recipes-menus.md) · [03 Hápticos](03-haptics.md)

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

