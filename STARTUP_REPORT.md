# Análisis y optimización del arranque — SanQuincena

> **Fecha:** 2026-12-07 · **Base:** `ae6725e` · NitroUI 0.3.0 · Android release/debugBundled/debug
> Medido en `MobileDev_API_35` (x86_64, GPU **SwiftShader**, sin aceleración por hardware).
> Herramientas: `am start -W`, logcat, Perfetto (`trace_processor`), sondas JS temporales.

## 1. Resumen en una línea

El arranque en release tarda **~0,6–0,75 s** en el emulador; de ese tiempo, **~0,4 s es GPU de
SwiftShader** y el resto es proceso nativo + runtime + primer render. El mayor defecto real no era
el tiempo hasta el primer frame sino que, con tema oscuro, la app **recreaba la Activity** justo
después de aparecer (doble render, doble dibujo y parpadeo claro→oscuro). Eso ya está corregido.
Ya recortados además: **13–20 ms** de copia del bundle en cada arranque, ~42 líneas de log de MMKV
y el trabajo de sincronización posterior al primer frame. Reabrir en caliente (proceso vivo) tarda
**67–100 ms** en `debugBundled`. Los siguientes recortes grandes son las **sombras** (≈250 ms en
emulador, menos en GPU real) y el **bundle de desarrollo** (3,8 s), que no es representativo de
producción.

## 2. Línea base medida

`TotalTime` de `am start -W -n com.sanquincena/.MainActivity`, proceso forzado a detener entre
lanzamientos, 5–6 muestras:

| Variante                               | Qué incluye                                 | Muestras (ms)                |  Mediana |
| -------------------------------------- | ------------------------------------------- | ---------------------------- | -------: |
| `debug` (`bun run android`)            | Dev server, bundle sin minificar, dev tools | 3712, 3760, 3774, 3949, 5391 | **3774** |
| `debugBundled`                         | Bytecode Hermes embebido, debuggable        | 1273, 1318, 1328, 1508, 1577 | **1328** |
| `release` (firmado con la clave debug) | R8 + bytecode + runtime release             | 582, 621, 687, 718, 735, 757 | **~700** |

**La build de desarrollo no es la app.** El `debug` normal descarga y evalúa el bundle desde el dev
server (~3,8 s); `debugBundled` y `release` arrancan 3–5× más rápido con el mismo código.

## 3. Anatomía del arranque release

Traza Perfetto + sondas JS (`[STARTUP]` en logcat), tiempos desde el `fork` del proceso:

| Fase                                                         |       Tiempo | Evidencia                                                                   |
| ------------------------------------------------------------ | -----------: | --------------------------------------------------------------------------- |
| `bindApplication` + carga de clases/dex                      |      8–31 ms | `bindApplication` 23 ms; `OpenDexFilesFromOat` ~2 ms                        |
| `Activity` create + resume + primer layout vacío             |     31–63 ms | `performCreate` 13 ms, `activityResume` 12 ms, primer `traversal` 48 ms     |
| Runtime Hermes + evaluación del bundle + primer render React |   ~63–140 ms | sondas: módulo 8–16 ms, primer `App` 15–23 ms, primer `AppContent` 23–42 ms |
| Creación de vistas nativas + layout del Resumen              |  ~140–240 ms | commit + `inflate` + `StaticLayout`; frame de 332 ms                        |
| Primer frame con contenido (`tgfx.draw`)                     |  ~240–580 ms | `tgfx.draw` 332 ms, `tgfx.submit` ~320 ms                                   |
| `Displayed`                                                  |   580–760 ms | `ActivityTaskManager: Displayed … +606…757ms`                               |
| Primer frame compuesto real                                  | +1,0 s extra | `tgfx.submit` 984 ms en el frame siguiente                                  |

Desglose del trabajo JS (sondas, medianas):

| Punto                                                                     |                                                   Coste |
| ------------------------------------------------------------------------- | ------------------------------------------------------: |
| Evaluación del grafo de módulos (todas las pantallas/sheets)              |                                            **10–16 ms** |
| `FinancialStore` inicial (MMKV + `JSON.parse` + normalización)            |                                                **1 ms** |
| `RecurrenceStore` (decisiones)                                            |                               1–13 ms (primer apertura) |
| Primer render `App` → `RootNavigator`                                     |                                                18–37 ms |
| Efectos de arranque (`SystemAssistantSync`, `ReceiptStore`, `InboxStore`) |                                                25–40 ms |
| `safeBoxShadow`                                                           | 3 llamadas: 1 indicador (blur 3) + 2 píldoras (blur 12) |

Conclusión: **el código JS no es el cuello de botella**. El tiempo se va en el trabajo nativo de
crear/pintar la primera pantalla, y en SwiftShader el `submit` de TGFX domina.

### 3.1 CPU real por hilo (primeros 1,2 s)

Perfetto `thread_state` sobre el proceso, en un arranque release:

| Hilo                                         |        CPU | Qué es                           |
| -------------------------------------------- | ---------: | -------------------------------- |
| `com.sanquincena` (main)                     | **180 ms** | proceso, Activity, JS, layout    |
| `RenderThread`                               |     935 ms | rasterizado GPU (SwiftShader)    |
| `TgfxRender`                                 |     840 ms | pinceladas TGFX (SwiftShader)    |
| `EmojiCompatInit`                            |      17 ms | inicializador AndroidX           |
| `NitroUILibrary`                             |      12 ms | carga del `.so` en segundo plano |
| `pool-4-thread-1` + `CronetInit`/`CronetNet` |      15 ms | motor Cronet que la app no usa   |
| JIT, binder, SharedPreferences, etc.         |     ~15 ms | —                                |

Dentro del hilo principal: `Choreographer` del primer frame vacío **37,5 ms**, `clientTransactionExecuted`
**19,7 ms**, `bindApplication` **14,8 ms**, `StaticLayout` **10,2 ms**, `inflate` **5,7 ms** y el frame
de la app solo **5,7 ms** de CPU (el resto era espera de GPU). En un dispositivo con GPU real esos
935/840 ms desaparecen y el arranque queda dominado por esos ~180 ms de CPU más la GPU.

## 4. Hallazgo principal: la app se recreaba al abrir con tema oscuro

Con `themeMode = dark` y sistema en claro, `ApplyTheme` ejecutaba
`Appearance.setColorScheme('dark')` en el primer render. AppCompat cambiaba el modo noche de una
Activity ya creada y **la recreaba**:

```text
[STARTUP] App-render t=18
[STARTUP] RootNavigator-render t=37
[STARTUP] apply-theme-call t=123
ActivityThread: Schedule relaunch activity: com.sanquincena.MainActivity
[STARTUP] AppContent-render t=569   ← segundo render completo
WindowManager: finishDrawing of relaunch ... 174ms
```

Efecto: segundo ciclo de create/resume, segundo render de toda la app, segundo dibujo completo y un
parpadeo splash claro → app oscura. En una GPU rápida eso es cientos de ms de trabajo tirado y un
defecto visual perceptible.

### Corrección implementada

- `android/app/src/main/java/com/sanquincena/MainActivity.kt` lee `sanquincena:preferences` del
  store MMKV `sanquincena.main` (mismo fichero que JS; se localiza por el SHA-256 que usa
  `nitro-mmkv`) y aplica `AppCompatDelegate.setDefaultNightMode(...)` **antes de `super.onCreate`**.
  La Activity, su ventana y el splash nacen ya con el tema correcto; AppCompat no tiene nada que
  recrear.
- `src/App.tsx` mantiene `Appearance.setColorScheme` solo para **cambios del usuario** (y para iOS,
  que no tiene el pre-aplicado nativo). Si el pre-aplicado nativo fallara, el contraste entre
  `useColorScheme()` y la preferencia lo corrige.
- `compileOnly("com.tencent:mmkv-shared:2.4.2")` en `android/app/build.gradle.kts`: la clase ya
  viaja en `:runtime`; solo se necesita para compilar la lectura temprana.

Verificación: `adb logcat | grep 'Schedule relaunch'` → **0** en release y en debug.

## 5. Hallazgo secundario: sombras GPU en el primer frame

En SwiftShader las sombras de `safeBoxShadow` son desproporcionadamente caras porque cada
`RenderEffect.createBlurEffect` compila un pipeline de blur la primera vez:

| Variante                                           | Mediana `am start -W` |
| -------------------------------------------------- | --------------------: |
| Con todas las sombras                              |           ~660–700 ms |
| Sin la sombra de la píldora flotante               |               ~625 ms |
| Sin la sombra del indicador del `SegmentedControl` |               ~600 ms |
| Sin ninguna sombra                                 |           **~400 ms** |

En un SoC real el blur es hardware y la diferencia será mucho menor (estimado 30–80 ms), pero sigue
siendo el mayor bloque GPU que controla la app. Opciones, de menor a mayor cambio visual:

1. Quitar solo la sombra del indicador deslizante (casi invisible): ~100 ms en emulador.
2. Quitar también la sombra de las píldoras flotantes y separarlas con borde `outlineVariant`
   (el design system ya usa borde + superficie tonal para el resto). ~250 ms en emulador.
3. Mantener el diseño y asumir el coste; medir primero en el POCO con GPU real.

No se cambió el diseño en esta iteración: la decisión es visual y conviene validarla en dispositivo.

## 6. Otros hallazgos

- **Copia del bundle en cada arranque (corregido).** `NitroActivity.startBundled()` copiaba
  `assets/main.js` (1,5 MB de bytecode Hermes) del APK a `filesDir` antes de crear Hermes.
  Instrumentado: **13–20 ms en el hilo principal en cada arranque**. Ahora se reutiliza la copia
  mientras el `lastUpdateTime` del APK no cambie, escribiendo en un temporal y renombrando para
  que el proceso `:quickadd` nunca lea un bundle a medias (`patches/nitro-ui-runtime@0.3.0.patch`).
- **MMKV escribía 47 líneas de log por arranque** (apertura de cada store, `mmap`, CRC). Ahora el
  nivel se desactiva después de `StorageModule.initialize` y quedan ~5 líneas de la inicialización.
- **Fuentes: 5 cargas, 6 ms en total.** El primer label de cada una de las 3 fuentes paga la carga;
  Android cachea el `Typeface` y las siguientes son ~0 ms. No merece un parche.
- **`EmojiCompat` (~17 ms) y Cronet (~15 ms) de CPU en segundo plano.** `EmojiCompatInitializer`
  consulta Google Play Services y `HybridNetworking.initialize` crea el motor Cronet (7 MB de
  librería) en cada arranque, aunque la app es 100 % local y nunca hace `fetch`. Son candidatos a
  diferir/desactivar, pero el trabajo está fuera del hilo principal y el beneficio en pared es
  pequeño en un SoC con varios núcleos; no se tocaron para no añadir parches de terceros.
- **Escritura de comprobantes en cada arranque.** `ReceiptStore` volvía a guardar el documento
  aunque no hubiera cambios. Ahora solo persiste si la carga normalizó algo (OCR interrumpido,
  expirados) y lo hace después del primer frame.
- **Publicación del snapshot del asistente.** `SystemAssistantSync` construía y publicaba el
  Read-Model en el primer commit (6–21 ms). Ahora el primer `publish` y el primer `drain` esperan
  al primer frame.
- **`process.env` de desarrollo.** `nitro-ui-runtime` fija `globalThis.process.env = "development"`
  incluso en release. El bundler compila React en modo producción, así que no afecta hoy, pero es
  una trampa si una librería consulta `process.env` en runtime.
- **Hermes con `Intl` activado.** El runtime crea Hermes con `.withIntl(true)` y la app no usa
  `Intl`. No se midió coste significativo (la inicialización es perezosa); solo lo tendría en
  cuenta si un perfil muestra ICU en el arranque.
- **Perfil de baseline.** El APK release trae solo el `baseline.prof` por defecto (~2 KB). Un
  perfil propio (Macrobenchmark) suele dar 10–20 % en dispositivo, no en este emulador
  (`cmd package compile -m speed` no cambió la mediana).
- **Splash y preferencia de tema.** La ventana de arranque la crea el sistema antes de que corra
  código de la app: si el usuario fuerza un tema distinto al del sistema, el splash usa el del
  sistema. Para eliminarlo haría falta un splash estático de marca (fondo oscuro/neutro).

## 7. Cambios en esta iteración

| Archivo                                                     | Cambio                                                                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `android/app/src/main/java/com/sanquincena/MainActivity.kt` | Aplica el tema guardado antes de crear la Activity (lectura MMKV, sin recreación) y desactiva los logs de MMKV tras inicializar. |
| `android/app/build.gradle.kts`                              | `compileOnly("com.tencent:mmkv-shared:2.4.2")` para la lectura temprana.                                                         |
| `patches/nitro-ui-runtime@0.3.0.patch`                      | Cachea la extracción de `main.js` a `filesDir` (13–20 ms por arranque) con temporal + rename.                                    |
| `package.json` / `bun.lock`                                 | Registra el parche de `nitro-ui-runtime@0.3.0`.                                                                                  |
| `docs/patches.md`                                           | Documenta el parche nuevo y su motivo.                                                                                           |
| `android/app/src/main/res/values/styles.xml`                | `windowBackground` y `windowSplashScreenBackground` explícitos.                                                                  |
| `android/app/src/main/res/values-night/styles.xml`          | Fondo oscuro para ventana/splash cuando el tema resuelve en noche.                                                               |
| `src/App.tsx`                                               | `ApplyTheme` ya no reaplica el tema inicial en Android; solo cambios de usuario (iOS conserva el comportamiento).                |
| `src/state/afterFirstPaint.ts`                              | Helper de dos `requestAnimationFrame` para trabajo posterior al primer frame.                                                    |
| `src/state/SystemAssistantSync.tsx`                         | Primer `publish` y primer `drain` después del primer frame.                                                                      |
| `src/state/ReceiptStore.tsx`                                | Sin reescritura del documento si la carga no cambió nada; persistencia diferida.                                                 |
| `src/state/__tests__/afterFirstPaint.test.ts`               | 2 pruebas del helper.                                                                                                            |

Verificación: **1496 pruebas / 0 fallos**, `tsc --noEmit` limpio, Biome limpio en los archivos
tocados, release y debug arrancan sin `Schedule relaunch`, captura en tema oscuro correcta. La
caché del bundle se verificó con `debugBundled`: `main.js` + `main.js.stamp` en `files/` y el
`mtime` del bundle **no cambia** entre arranques forzados.

## 8. Siguientes pasos recomendados (por impacto)

1. **Usar `debugBundled` (o release) para QA diario.** El `debug` con dev server tarda ~3,8 s por
   diseño; no es una regresión de la app.
2. **Decidir sombras en Android.** Si se acepta el cambio visual, empezar por el indicador del
   `SegmentedControl` y medir en el POCO antes de tocar las píldoras flotantes.
3. **Primer frame progresivo.** Pintar cabecera + tabs + fondo, dejar que el splash salga, y montar
   el contenido del scroll en el frame siguiente. Es el único recorte grande que queda en CPU nativa
   (~100 ms de creación/layout) sin tocar el renderer.
4. **Diferir `EmojiCompat` y Cronet** (17 ms + 15 ms de CPU en segundo plano, ambos innecesarios
   para una app local) si aparecen en un perfil del POCO. Requieren tocar `AndroidManifest` y
   `nitro-networking`; no se hicieron por mantenimiento.
5. **Perfil de baseline propio** para release (Macrobenchmark) y validar en el POCO.

## 9. Cómo reproducir

```bash
# Liberar el proceso y medir 5 arranques en frío
adb shell am force-stop com.sanquincena
for i in 1 2 3 4 5; do
  adb shell am force-stop com.sanquincena
  adb shell am start -W -n com.sanquincena/.MainActivity | grep TotalTime
done

# Build representativa (sin dev server)
bun run android --variant debugBundled --device emulator-5554
# o release firmada con la clave dev para QA
bun run android --release --abi x86_64 --build-only
```

Traza:

```bash
adb shell 'perfetto --background --txt -c /data/misc/perfetto-configs/startup.pbtxt \
  -o /data/misc/perfetto-traces/startup.perfetto-trace'
# config: linux.ftrace (sched + gfx/view/wm/am), surfaceflinger.frametimeline, 6 s
adb pull /data/misc/perfetto-traces/startup.perfetto-trace
trace_processor query startup.perfetto-trace \
  "select name, round(dur/1e6,1) ms from slice where name like 'tgfx.%' order by ts"
```

> **Nota:** este emulador usa SwiftShader. Los valores absolutos de GPU (y el peso de las sombras)
> son pesimistas; las fases de CPU y la comparación entre variantes sí son representativas.
