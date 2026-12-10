# Parches de dependencias

Fecha de revisión: 2026-12-10. Versión instalada: NitroUI 0.5.0 (upgrade desde 0.3.0); `nitro-ui-tgfx` se queda en 0.4.0, su última versión.

## Estado

- **0.5.0 es la última release completa en GitHub** (2026-12-09). La 0.6.0 apareció en npm el 2026-12-10 sin release notes y con el tarball de `nitro-ui-renderer` aún en 404 al revisar: no instalar hasta que complete. Trae `SharedElementChangeBounds` y padding de system bars en tabs, que tocan hunks de navigation.
- El rebase 0.3.0 → 0.5.0 (2026-12-10): `navigation` y `mmkv` aplicaron limpios; `renderer` necesitó ajuste manual en 4 hunks (`dropImage` ×2, caché de `resourceId`, llamada a `blurEffect()`); `runtime` en 3 (`AndroidRuntime.hpp`, init de `JSRuntime.kt` y el hunk de bundle, retirado: desde la 0.4 upstream lee el bytecode directo del APK con `evaluateAsset`, sin copia en `filesDir`; ver la tabla de runtime).
- Los arreglos de estos parches **siguen sin estar en upstream** en 0.5.0 (verificado contra los tarballs npm: sin `AccessibilityActivationHost`, `locationInAttachedView`, `LazyNetworking`, `MMKV_MULTI_PROCESS` ni `onSheetDismissAttempt`; Hermes sigue con Intl activado por defecto).
- Hay ramas sin fusionar que podrían sustituir parte del trabajo:
  - `feat/gesture-location`: reemplazaría `locationInAttachedView`.
  - `feat/a11y-actions`, `feat/a11y-role`, `feat/a11y-label`: sustituirían el módulo local
    `AccessibilityControl` y el parche de `NativeContainerView`.

**Conclusión: los cuatro parches siguen siendo necesarios en 0.5.0; solo se retiró el hunk de extracción del bundle del runtime, resuelto upstream.**

## Qué cubre cada parche

### `nitro-ui-renderer@0.5.0.patch`

| Área                               | Motivo                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AccessibilityActivationHost`      | `Modules/AccessibilityControl` lo usa; sin él iOS no compila y VoiceOver no activa controles.                                                                                                                                                                                                                                         |
| Caret de texto (iOS y Android)     | Los sanitizers de montos/fechas transforman el texto; sin el mapeo el caret salta al editar en medio.                                                                                                                                                                                                                                 |
| `locationInAttachedView` + codegen | `ProjectionChart` lo usa para el scrub por arrastre.                                                                                                                                                                                                                                                                                  |
| Colores de texto del input         | Sin ello, el texto es negro sobre fondo oscuro en modo noche.                                                                                                                                                                                                                                                                         |
| `invalidateLayout` del controller  | Fuerza medida al readjuntar la Activity (cambio de tema, tabs). Defensivo; validar en dispositivo antes de retirarlo.                                                                                                                                                                                                                 |
| Splash de Android 12+ en release   | Mismo fallo que nitro-ui#1098: un descendiente con `isLayoutRequested` que su padre nunca mide (Compose o una vista nativa) retenía el splash para siempre y la app quedaba en negro. Se aplica el fix de nitro-ui#1194 (aún abierto): solo cuenta el flag del root y `NitroViewGroup.hasPendingLayout` (celdas diferidas de listas). |
| Caché de `resourceId` en `ImageDecoding` | `resources.getIdentifier` recorría la tabla de recursos en cada imagen; los ids son estables en el proceso, así que se resuelven una vez por par (paquete, nombre) en un `ConcurrentHashMap`. Solo se cachean aciertos: un nombre inexistente sigue lanzando como antes. |
| Caché de `RenderEffect` en `BoxShadowRenderer` | Cada sombra creaba un `RenderEffect.createBlurEffect` nuevo en cada `record`. Los efectos son inmutables y compartibles entre `RenderNode`s: se cachean por radio de blur cuantizado a pasos de 0.5 px en un LRU acotado a 32 entradas (los radios < 0.25 px no se cachean). |
| Fast-path de append en `HybridListView` | Cuando el snapshot nuevo es un append puro (mismo descriptor —id, tipo, versión y tamaño—, mismo stable id y mismo viewType en todo el prefijo), se omite el diff de Myers y solo se notifica la inserción de la cola. La condición `oldItemPosition == newItemPosition` de `areContentsTheSame` **se mantiene**: una celda mudada cambia de índice y debe reenlazarse, porque el índice se pasa al renderer de JS en cada bind. |
| Listeners condicionales en `VisibleImageView` | `OnScrollChangedListener` y `OnGlobalLayoutListener` se registraban en cada `<Icon>`/`<Image>` montado aunque nadie escuchara visibilidad, corriendo `getGlobalVisibleRect` en cada frame de scroll. Ahora solo se adjuntan con `onVisibility` activo: el setter adjunta/desadjunta según haya callback (y entrega el estado actual a un listener nuevo), y `onAttachedToWindow` solo los registra si hay callback. |
| `OnPreDrawListener` en `VisibleImageView` | La visibilidad solo se reevaluaba en attach/layout/scroll; una imagen que cruza a la ventana movida solo con `translationX` (panel warm del sidebar en su spring o arrastre) nunca se pedía hasta una pasada de layout ajena (síntoma: iconos que aparecen tarde o solo al hacer scroll). Ahora `updateVisibility()` también corre en pre-draw de cada frame dibujado, con la misma puerta que los demás listeners (solo si hay `onVisibility`); sin frames dibujados no hay coste. |
| `dropImage` conserva la caché en `HybridImageLoader` | Al salir de pantalla, `VisibleImageView` (Android) / `willHide` (iOS) llamaban `dropImage`, que borraba el drawable aunque el loader ya retenía el bitmap en su caché —limpiar solo ahorra memoria si el bitmap muere con la vista—. Una vista aparcada fuera de pantalla y movida solo con `translationX` (panel warm del sidebar) perdía el icono y nunca recargaba: la animación no dispara layout ni attach para reevaluar visibilidad. Ahora `dropImage` solo limpia cuando `cached == null` (sin caché, el comportamiento anterior intacto); `dispose()` sigue limpiando explícito. |


### `nitro-ui-navigation@0.5.0.patch`

| Área                                      | Motivo                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tab bar iOS solo-icono                    | Deriva el label de accesibilidad y oculta títulos largos.                                                                                                                                                                                                                                                                                                         |
| Predictive back con shared elements       | Permite el preview de atrás en Detalle y restaura `transitionAlpha` al interrumpir.                                                                                                                                                                                                                                                                               |
| Tab bar Android sin etiquetas             | Barra con la altura nativa de Material (80 dp), iconos solo y velo de 28 dp; acoplada a `FloatingHeader.tsx` y a la paleta.                                                                                                                                                                                                                                       |
| Fondo transparente del overlay            | `OverlayNavigationMode` deja que la Activity translúcida de alta rápida muestre la app de fondo. Solo se activa en el proceso `:quickadd`.                                                                                                                                                                                                                        |
| Intento de cierre de sheets               | `onSheetDismissAttempt` intercepta el cierre interactivo para proteger borradores; no impide el cierre programático. Mantener los bindings Nitrogen sincronizados con el spec.                                                                                                                                                                                    |
| Esquinas redondeadas de sheets            | `ModalSheet` activa `clipToOutline` sobre la forma nativa. Sin el recorte, el fondo cuadrado del host de la pantalla tapa el redondeo de `sheetCornerRadius` al arrastrar el sheet.                                                                                                                                                                               |
| Altura dinámica e IME de sheets (Android) | `ModalSheet` observa el layout real del contenido (`ScrollViewContent` + header/footer/grabber) cuando `sheetAllowedDetents` no fija detents, anima los cambios de altura en GPU (`translationY`, sin re-renders JS por frame) y sincroniza el sheet con el teclado mediante `WindowInsetsAnimationCompat` manteniendo la altura de contenido hasta topar arriba. |

### `nitro-ui-runtime@0.5.0.patch`

| Área                             | Motivo                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ~~Extracción del bundle en Android~~ (retirado en 0.5.0) | Hasta 0.3.0, `startBundled` copiaba `main.js` del APK a `filesDir` en cada arranque y nuestro parche lo cacheaba por `lastUpdateTime`. Desde la 0.4.0 upstream evalúa el asset directo del APK (`evaluateAsset`, PR #989): sin copia, sin fichero compartido entre procesos. El hunk se retiró en el rebase a 0.5.0 y `NitroActivity.kt` quedó idéntico a upstream. |
| Cronet perezoso (Android)          | `JSRuntime(context)` llamaba `HybridNetworking.initialize(context)` al arrancar: cargaba `libcronet` (6.20 MiB), lanzaba el pool de 4 hilos y registraba `ConnectivityService.requestNetwork` en ambos procesos, en una app sin red. Ahora el arranque solo registra el contexto de aplicación (`LazyNetworking.register`) y la inicialización real ocurre en la primera llamada a `fetch`: `installGlobals` envuelve el global y dispara el trigger JSI `__nitroUIEnsureNetworking` que `AndroidRuntime` instala en la VM (JNI → `JSRuntime.ensureNetworkingInitialized()` → `HybridNetworking.initialize`). `WebSocket` no dependía de esa inicialización (es C++ sobre libwebsockets y su dispatcher se instala con la VM), así que sigue funcionando desde la primera construcción. El dev-server descarga con `HttpURLConnection`, sin Cronet: intacto en debug. Sin trigger (iOS), el envoltorio es un no-op y el arranque sigue inicializando como antes. |
| Hermes sin Intl (Android)          | La app no usa `Intl.*` ni `toLocaleLowerCase` (verificado en `src/`): se compila Hermes con `HERMES_ENABLE_INTL=OFF`, se pide `.withIntl(false)` al crear la VM, se omiten las fuentes Java de `com.facebook.hermes.intl` del sourceSet y se retira su `-keep` de `consumer-rules.pro`. Hermes se compila desde fuente vía CMake en este paquete (no hay `.so` precompilado), así que el flag manda. Solo afecta a Android: iOS (`Sources/NitroUIRuntimeCxx/JSRuntime.cpp`) conserva `.withIntl(true)`. |

### `nitro-mmkv@0.5.0.patch`

| Área                            | Motivo                                                                                                                                                                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MMKV_MULTI_PROCESS` en Android | El proceso `:quickadd` y el proceso principal comparten el estado financiero. Sin el modo multiproceso, las escrituras del overlay pueden quedar invisibles o pisarse. Solo se aplica en Android; iOS sigue en modo de un proceso. |

## Reglas de mantenimiento

1. **No actualizar el SDK sin revalidar los parches.** `patchedDependencies` fija la versión
   exacta (`@0.5.0`). Al saltar a 0.6.0 la clave deja de coincidir y el parche **no se
   aplica, sin error visible**: se perderían accesibilidad, caret, modo oscuro, scrub y el
   estilo de tabs. Ojo al flujo con `bun patch --commit`: deja el paquete como copia real en
   `node_modules` (sin los symlinks de hermanos de la store de Bun) y rompe la resolución de
   tipos (`nitro-core`, `@react-navigation/*`) hasta hacer una reinstalación limpia
   (`rm -rf node_modules && bun install`), que además valida que los parches aplican desde cero.
2. Tras un upgrade, comparar cada hunk con la nueva versión y ejecutar build Android, build iOS
   y pruebas manuales de: edición de montos, modo oscuro, scrub del gráfico, predictive back
   desde Detalle, cambio de tema con la app abierta y tab bar. Incluye el arranque de release en dispositivo y emulador, que debe pasar del splash a la primera pantalla.
3. La altura 80 dp y el velo 28 dp están duplicados en el parche de navegación y en
   `src/components/ui/FloatingHeader.tsx`. Si cambia el diseño, actualizar ambos.
4. Los hunks `.bun-tag-...` eran artefactos vacíos de `bun patch`; los parches regenerados en
   el rebase a 0.5.0 ya no los incluyen (borrarlos del árbol editable antes de `bun patch --commit`).
5. El parche de `nitro-mmkv` es obligatorio mientras exista la burbuja flotante. Al actualizar
   MMKV, conserva `MMKV_MULTI_PROCESS` en Android y valida que el overlay y la app principal
   sigan viendo los mismos datos.
