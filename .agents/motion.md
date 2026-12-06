# Animaciones — guía del proyecto

> Cómo se mueve SanQuincena y cómo agregar movimiento nuevo sin romper el sistema.
> Documentos hermanos: [design-system.md](design-system.md) (tokens y componentes),
> [project-map.md](project-map.md) (rutas de código). La fuente de verdad siempre es el código.

## 1. Principios

- **Imperativo y nativo.** Se usa `view.animate` / `view.animateSpring`. No hay `Animated`,
  `requestAnimationFrame`, CSS ni librerías de animación.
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
| `useMenuRowEntrance`          | Fade + lift de una fila, con delay por índice (18 ms).                                                             | `src/components/ui/PopupMenu.tsx`           |
| `usePressFeedback`            | Scale al mantener pulsado + spring al soltar.                                                                      | `src/components/ui/usePressFeedback.ts`     |
| `QuickAddFab` / `QuickAddRow` | Referencia canónica del menú del FAB (scrim, filas, rotación del icono).                                           | `src/components/ui/QuickAddFab.tsx`         |
| `QuickActionMenu`             | Dropdown inline de un campo, con la misma entrada y salida; sin scrim.                                             | `src/components/ui/FieldQuickSelect.tsx`    |
| `useDisclosureChevron`        | Gira un chevron entre abajo (cerrado) y arriba (abierto) con spring/ease.                                          | `src/components/ui/useDisclosureChevron.ts` |
| `EnteringView`                | Fade + lift de contenido que entra una vez (disclosure, asistente).                                                | `src/components/ui/EnteringView.tsx`        |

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
- Si el repintado posterior es pesado, aplázalo con `onClosed` (ver 4.4).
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

### 4.3 Dropdown inline de un formulario

Para menús que ocupan altura dentro de un formulario no hay overlay ni scrim: el panel empuja el
contenido. Se renderiza siempre y se le pasa `open`; así la salida se ve y el espacio se libera al
terminar.

```tsx
;<QuickActionMenu
  actions={actions}
  open={quickActionsOpen}
  onSelect={(action) => {
    action.onPress()
    setQuickActionsOpen(false)
  }}
/>
```

- No se condiciona el padre con `{open ? <QuickActionMenu/> : null}`: eso elimina la animación de
  salida. El componente ya devuelve `null` cuando está cerrado y desmontado.
- No se usa `PopupScrim` dentro de un formulario: un `View` absoluto quedaría recortado por el
  scroll del sheet. Se cierra tocando el disparador, eligiendo una opción o escribiendo.
- El salto de altura al abrir es inherente al layout inline; la entrada spring disimula el cambio y
  la salida espera a que termine antes de liberar el espacio.

### 4.4 Cambio de estado pesado después de la animación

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

### 4.5 Filas y contenido que entra con la superficie

- Cada fila presionable llama `useMenuRowEntrance(rowRef, index)` con un índice estable
  (encabezado 0, opciones 1..n).
- Para contenido que solo entra (no menú), `EnteringView` hace fade + lift de 6 px.
- El panel también anima su opacidad; las filas suman su propio fade, así que el resultado se
  percibe escalonado sin brillos.

## 5. Trampas conocidas

- **Desmontar al cerrar** mata la salida. Usa `open` + `PopupMenu` o replica el patrón
  `mounted`/`open` + timer.
- **No limpiar el timer** al reabrir produce un desmontaje a mitad de la entrada. Cancélalo al abrir.
- **Perder el `translateZ`**: `setTranslation(x, y, 0)` anula el z del estilo. Pasa `translateZ`
  a `PopupMenu` si el menú debe quedar sobre el scrim.
- **Sombra + escala** = sombra deformada o saltada. Prohibido en menús y FAB.
- **Tema aplicado dentro del cierre** = el repintado global tapa la animación. Usa `onClosed`.
- **Índices inestables** en las filas reordenan el escalonado al re-renderizar.
- **Timers para animar** están prohibidos; solo para desmontar tras la salida.

## 6. Verificación

1. `bun run typecheck`, `bun test tests/e2e/tier1_ui_contracts.test.ts` y Biome.
2. En dispositivo: abre y cierra el menú, y graba con `screen-recording-start/stop`.
3. Extrae frames a 30 fps con `ffmpeg` y confirma que la superficie crece desde el ancla, que las
   filas se escalonan y que la salida se ve antes de desaparecer.
4. Borra las grabaciones de `.argent/recordings/` al terminar; no se versionan.
