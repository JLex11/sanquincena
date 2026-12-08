# Reporte Final de Optimización — SanQuincena

> **Estado:** FASE 3 completada · **Fecha:** 2026-12-05 · **Base:** `fe2e4c7`
> Detalle del plan: [PERFORMANCE_PLAN.md](PERFORMANCE_PLAN.md) · Benchmarks: `benchmarks/` · Red de seguridad: `tests/characterization/`.
> Arranque y tiempo hasta el primer frame: [STARTUP_REPORT.md](STARTUP_REPORT.md).

## 1. Resultado en una línea

La app pasó de reconstruir toda la proyección, la lista de 12 meses y el contexto del store en
cada acción, a calcular por vista, reutilizar filas sin cambios y detectar recurrencia bajo
demanda: **−89 % en detección de recurrencia, −71 % en OCR, −53 % en parse del chat, −63 % en
carga del documento y −77…83 % en la reconstrucción incremental de la línea temporal**, con la
suite en **1 243 pruebas / 0 fallos**.

## 2. Verificación

| Comprobación                                                  | Resultado                                                                                                                                                      |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun test`                                                    | **1 243 pass / 0 fail** · 103 archivos · 546 015 `expect()`                                                                                                    |
| `bun run typecheck`                                           | limpio                                                                                                                                                         |
| Biome (`src`, `tests/characterization`, `benchmarks/track-*`) | limpio                                                                                                                                                         |
| `bun benchmark` reproducible                                  | `bun run bench` → `benchmarks/after.json`                                                                                                                      |
| Caracterización caja negra                                    | **22 pass / 0 fail**, 25 goldens generados desde el snapshot `fe2e4c7`                                                                                         |
| Build Android debug                                           | **BUILD SUCCESSFUL** (17 s incremental) → `android/app/build/outputs/apk/debug/app-debug.apk`                                                                  |
| Flujos en emulador `MobileDev_API_35`                         | Resumen, Línea temporal (filtros, pagar/deshacer), Asistente (registro y consulta), Movimientos, Comprobantes y Deudas funcionando con datos reales de ejemplo |
| Sin cambios nativos                                           | `Modules/`, `android/`, `ios/`, `.nitro/` y `patches/` intactos; sin migraciones pendientes                                                                    |

Biome a nivel de repositorio conserva **40 diagnósticos preexistentes en documentación** (idénticos
al baseline); los archivos nuevos se formatearon.

## 3. Qué se optimizó y cuánto

### Track A — Datos, derivados y persistencia

| Escenario (mismo fixture y máquina)     |     Antes |      Después |                 Δ |
| --------------------------------------- | --------: | -----------: | ----------------: |
| `projectCashFlow` 365 d · muestra       |  0,457 ms | **0,246 ms** |             −46 % |
| `projectCashFlow` 365 d · estrés        |  2,151 ms |     2,028 ms |              −6 % |
| 80 reglas + **400 excepciones**         |  1,311 ms | **0,955 ms** |         **−27 %** |
| Carga + validación del documento 251 KB |  1,439 ms | **0,538 ms** |         **−63 %** |
| Commit sintético con UI de recurrencia  | 10,087 ms | **3,065 ms** |         **−70 %** |
| Commit sin UI de recurrencia            |   ~1,9 ms |      ~2,0 ms | 0 ms de detección |
| Recurrencia 2 000 asientos (con C)      |  7,078 ms | **0,655 ms** |             −91 % |

Cambios: contexto del store dividido en 15 contextos con hooks granulares
(`src/state/financialSelectors.ts`) manteniendo `useFinancialStore()`; índice de excepciones por
`ruleId`; carga local sin revalidación completa ni reescritura; detección de recurrencia perezosa
con caché por revisión/día/ledger; cola OCR O(n); consumidores calientes (FloatingHeader, App,
filas de comprobantes, asistente) migrados a selectores atómicos.

### Track B — CPU, UI thread y render

| Escenario (2 376 eventos / 12 meses)      |    Antes |      Después |         Δ |
| ----------------------------------------- | -------: | -----------: | --------: |
| Construcción en frío (solo datos)         | 1,078 ms |     0,257 ms |     −76 % |
| Primer render visible (datos + 12 textos) | 1,078 ms | **0,236 ms** | **−78 %** |
| Commit incremental · 0 filas cambiadas    | 1,078 ms | **0,268 ms** | **−75 %** |
| Commit incremental · 1 fila               | 1,078 ms | **0,181 ms** | **−83 %** |
| Commit incremental · 2 filas              | 1,078 ms | **0,194 ms** | **−82 %** |
| Rango del gráfico (spread → bucle)        | 0,074 ms | **0,017 ms** |     −74 % |
| Filas del chat rebindeadas por commit     | hasta 30 |      **0–1** |     −97 % |

Cambios: `timelineListItems.ts` puro con caché incremental; el texto y las etiquetas de
accesibilidad se calculan en la fila visible (`timelineRowText`) en vez de para los 2 000+
eventos; `stale` booleano estable dentro del item del chat; `memo()` en tarjetas de
deuda/cobro/regla; callbacks estables; gráfico sin `Math.min(...spread)` sobre 730 valores.

### Track C — Algoritmos, extracción de texto y motor léxico

| Escenario                                 |     Antes |      Después |         Δ |
| ----------------------------------------- | --------: | -----------: | --------: |
| `parseChatMessage` 1,86 KB                |  0,681 ms | **0,320 ms** | **−53 %** |
| `parseChatMessage` 10 KB                  |  5,256 ms | **1,868 ms** | **−64 %** |
| `findFuzzyCategories`                     |  0,029 ms |     0,013 ms |     −55 % |
| `findFuzzyKind`                           |  0,018 ms |     0,005 ms |     −70 % |
| Seguimiento pesado                        |  0,061 ms |     0,028 ms |     −54 % |
| `analyzeReceipt` recibo 300 líneas        |  1,867 ms | **0,551 ms** | **−71 %** |
| `analyzeReceipt` recibo 600 líneas        |  3,600 ms | **0,903 ms** |     −75 % |
| `analyzeReceipt` extracto 300 líneas      |  0,699 ms |     0,447 ms |     −36 % |
| `detectRecurrencePatterns` 2 000 asientos | 14,454 ms | **1,596 ms** | **−89 %** |

Cambios: tablas léxicas precomputadas, una tokenización compartida, `selectLongest` con barrido
por intervalos, fuzzy con índice por longitud/inicial, regex de seguimiento y de líneas OCR
precompiladas, fold único por comprobante, detección de recurrencia con memo acotado y aritmética
de fechas sin `Date`.

### Track D — Red de seguridad

- 25 goldens JSON + 9 suites de caracterización (proyección, ledger, chat, inbox, receipt, storage,
  recurrencia) generadas **desde el snapshot**, no desde el árbol modificado.
- Arnés `benchmarks/lib.ts` + `fixtures.ts` + `run-all.ts` con mediana/p95 y salida JSON.
- Protocolo de sonda de re-renders documentado (`tests/characterization/renderProbe.md`).

## 4. Pruebas añadidas

| Track     | Archivos de prueba                                                                                                        |                    Casos |
| --------- | ------------------------------------------------------------------------------------------------------------------------- | -----------------------: |
| A         | `financialSelectors`, `recurrenceGating`, `receiptQueue`, `repository.fastPath`, `projection.index`, `projection.options` |                       27 |
| B         | `timelineListItems` (17), `turnStaleness` (6)                                                                             |                       23 |
| C         | `lexicon`, `parse`, `segment`, `followUp`, `receipt/list`, `cadence`, `detect` (performance)                              |                       42 |
| D         | Caracterización caja negra                                                                                                |                       22 |
| **Total** | 103 archivos en la suite                                                                                                  | **+114** (1 129 → 1 243) |

Todas las pruebas de rendimiento afirman **corrección**, no umbrales temporales; las cifras se
miden en los benchmarks.

## 5. Bloqueos del UI thread eliminados

| Antes (por acción)                                           | Después                                              |
| ------------------------------------------------------------ | ---------------------------------------------------- |
| Reconstrucción de 436–2 356 filas con formato y a11y         | Solo se reconstruyen las filas cuyo contenido cambió |
| `memo(TurnRow)` anulado: hasta 30 turnos por commit          | 0–1 filas (solo la que cambia de `stale`)            |
| Detección de recurrencia en el proveedor raíz                | 0 ms hasta que se pide; 0 ms en tabs ocultas         |
| Carga completa + validación + reescritura al reanudar        | Ruta rápida y sin reescritura si no cambió           |
| 3 proyecciones potenciales por commit                        | Una por vista suscrita; simulación solo si existe    |
| Filas de comprobante se re-renderizaban por cualquier commit | Solo dependen de `todayISO`                          |

## 6. Recomendaciones de offloading nativo

**Ninguna en esta fase.** Con los cambios, el peor commit medido en escritorio es **3,1 ms**
(proyección + recurrencia con 2 000 asientos) y el motor de texto más caro queda en **0,9–1,9 ms**
para entradas de estrés. Mover eso a un Nitro Module añadiría build nativo, bindings y riesgo de
regresión sin beneficio medido. Se reevalúa solo si el perfil release en dispositivo supera 8 ms.

## 6.1 Seguimiento de los tres puntos abiertos

### 6.1.1 Recurrencia en pestañas montadas — resuelto

NitroUI renderiza las tabs de forma perezosa la primera vez, pero **las deja montadas** después
(`createBottomTabNavigator` guarda `loaded` y sigue renderizando el elemento). Al visitar
Movimientos, su `useRecurrence` quedaba suscrito para siempre y detectaba en cada commit aunque
la pestaña estuviera oculta.

Solución: `src/navigation/useScreenFocused.ts` (suscripción a `focus`/`blur` de React
Navigation) y `useRecurrence({ enabled })`; cuando está deshabilitado, `getSnapshot` devuelve una
vista vacía estable y **no ejecuta la detección**. El resto de consumidores (asistente y hojas)
siguen activos porque solo existen mientras están visibles.

Verificación en dispositivo con sondas temporales (retiradas después):

```text
20:10:04 [detect]  abrir Movimientos
20:10:07 [commit]  pagar ocurrencia desde Línea temporal (Movimientos oculto)
20:10:10 [commit]  deshacer el pago (Movimientos oculto)
20:10:13 [detect]  volver a Movimientos
```

Cero detecciones durante los commits ocultos; una al volver. La sonda de foco también confirmó
`focus → blur → focus` en el tab.

### 6.1.2 Frío de la Línea temporal — resuelto por cambio de fase

Medición del coste frío con 2 534 eventos (script aislado):

| Componente                                   |    Coste |
| -------------------------------------------- | -------: |
| Construir solo datos crudos                  | 0,081 ms |
| Formatear el saldo de todas las filas        | 0,132 ms |
| Formatear fechas (sin caché)                 | 0,384 ms |
| Construir las dos etiquetas de accesibilidad | 0,314 ms |
| Builder completo actual (antes del cambio)   | 0,943 ms |

El texto de una fila es barato (~0,007 ms), pero multiplicado por 2 400 filas domina el arranque.
Se movió a `timelineRowText(data)`, que se ejecuta al enlazar la celda: solo las ~12 visibles.
Resultado medido: **0,236–0,38 ms** para el primer render visible frente a **1,078–1,428 ms** del
legacy (−73…81 %), superando el objetivo de −40 %. La caché incremental se mantiene y la paridad
de textos se verifica en el gate del benchmark y en dispositivo.

### 6.1.3 Ledger append-only — analizado, sin cambio de producto

Crecimiento medido (documento con asientos de 50 000 COP y títulos variados):

| Asientos |    JSON | Carga rápida | Import estricto | Guardado | Detección | Proyección 365 d |
| -------: | ------: | -----------: | --------------: | -------: | --------: | ---------------: |
|      500 |  112 KB |      0,17 ms |         0,92 ms |  0,49 ms |   1,20 ms |          0,27 ms |
|    1 000 |  221 KB |      0,35 ms |         1,49 ms |  1,01 ms |   1,92 ms |          0,24 ms |
|    2 000 |  441 KB |      0,69 ms |         2,80 ms |  1,88 ms |   2,58 ms |          0,32 ms |
|    5 000 | 1,10 MB |      1,80 ms |         6,72 ms |  4,84 ms |   6,93 ms |          0,30 ms |
|   10 000 | 2,20 MB |      3,59 ms |        12,43 ms |  8,12 ms |  11,73 ms |          0,16 ms |

Reproducible con `bun benchmarks/ledger-scaling.ts`.

La proyección **no lee el ledger**, así que el coste por commit no depende de su tamaño; el impacto
está en la carga/guardado del documento, en la detección de recurrencia (que ahora solo corre con
la pestaña visible) y en memoria (~13 MB de heap con 10 000 asientos, incluida la app base). Con
el uso normal (cientos por año) no es un cuello de botella. Si el producto quiere conservar una
década de historial, la opción correcta es **separar el ledger en un documento MMKV chunked por
año y cargarlo bajo demanda**, con migración de esquema y respaldo completo; agregarlo en resúmenes
mensuales perdería el detalle por categoría que usan las consultas del asistente. No se implementó
porque cambia el formato persistido y requiere decisión de producto.

## 6.2 Perfil release en dispositivo (gfxinfo)

Equipo: SM-A205G (Android 11, 60 Hz), APK release con R8 y JS empaquetado. Perfetto no fue viable:
el binario de Android 11 no soporta la opción `--app` que usa la herramienta y la release no es
`profileable`. Se midió el pipeline de frames con `dumpsys gfxinfo` + `framestats` (misma señal de
jank: frame > 16,7 ms a 60 Hz). Cada flujo se reinició con `gfxinfo reset`.

| Flujo                          | Frames |  Janky |   p50 |   p90 |   p95 |        p99 |
| ------------------------------ | -----: | -----: | ----: | ----: | ----: | ---------: |
| Scroll frío                    |    206 | 57,8 % | 17 ms | 26 ms | 29 ms |      34 ms |
| Scroll caliente                |    185 | 18,9 % |  9 ms | 19 ms | 20 ms |      53 ms |
| Pagar ocurrencia               |     28 | 28,6 % | 10 ms | 18 ms | 22 ms |      22 ms |
| Consultar (tecleo + Responder) |     79 |  5,1 % |  9 ms | 12 ms | 18 ms |      53 ms |
| Registrar (1.ª vez)            |    131 | 14,5 % | 11 ms | 23 ms | 31 ms | **125 ms** |
| Registrar (2.ª vez)            |    126 | 13,5 % | 10 ms | 19 ms | 38 ms | **117 ms** |

Hallazgos:

1. **Registrar produce un frame de ~120 ms repetible.** El `framestats` del frame lento muestra
   115,8 ms en la fase **Draw** (grabación del display list / `onDraw` nativo), no en la actualización
   de JS del store. Ocurre también en la segunda ejecución, así que no es JIT/cold start.
2. **Scroll caliente sigue en ~19 % de frames janky** con p95 20 ms; el primer scroll (creación de
   filas) llega al 58 %. El coste restante es de binding/draw de filas en hardware de gama baja.
3. **Consultar es el flujo más sano** (5 % janky, p95 18 ms); el p99 de 53 ms aparece una vez,
   probablemente al componer la respuesta.
4. **Pagar** queda en 29 % janky con p95 22 ms: aceptable para una acción puntual, pero fuera del
   presupuesto de 16,7 ms en el p95.

Atribución con Perfetto (build debug, emulador API 35, porque el Android 11 físico no admite la
herramienta): el hang de 129 ms del commit tiene la pila principal en
`HybridListView.applyPendingUpdates` → `ItemAnimator.isRunning` → `completeSnapshot` →
`JSCallback.callSync`. Es la **actualización animada de la lista del chat al insertar el recibo**,
no el cálculo de la proyección. El informe advierte que en el emulador el RenderThread está
dominado por `goldfish_pipe_read_write` (transporte GPU de QEMU), así que la duración absoluta no
es representativa; la ruta sí lo es.

Aislamiento del fondo (solo el commit, release físico, 23 frames por caso):

| Pantalla detrás del asistente |  Janky |   p95 |       p99 |
| ----------------------------- | -----: | ----: | --------: |
| Resumen (dashboard + gráfico) | 30,4 % | 34 ms | **81 ms** |
| Movimientos (sin gráfico)     | 26,1 % | 53 ms | **57 ms** |

El aislamiento inicial apuntaba a dos contribuyentes (el dashboard detrás del modal y el snapshot
animado de la lista). Los dos experimentos los descartaron:

- **(a) Ocultar el gráfico cuando Resumen no tiene foco:** el commit no mejoró (p99 109 ms frente a
  81 ms, dentro de la varianza) y **empeoró el cierre** (27 frames, 81,5 % janky, p50 38 ms, p99
  69 ms) por remontar el gráfico. Revertido.
- **(b) Desactivar el animador de lista y/o el vuelo del recibo:** sin animador, p99 150 y 61 ms; sin
  animador ni vuelo, 77 y 81 ms. El pico persiste, así que **la animación no es la causa**.
  Restaurados ambos comportamientos.

El coste restante está en el **snapshot/render síncrono de la lista** y en el layout/draw del commit,
no en las animaciones. Para atribuirlo con callstacks en hardware real hace falta una release con
`<profileable android:shell="true"/>` (el emulador mide la ruta, pero su GPU QEMU distorsiona la
duración).

### Callstacks en el físico (simpleperf)

Se añadió temporalmente `<profileable android:shell="true"/>`, se compiló release y se capturó el
commit con `simpleperf record --app com.sanquincena -g -f 1000`. La primera captura se descartó
porque Argent consultaba el árbol de accesibilidad durante la grabación (~46 % de muestras en
`AccessibilityInteractionController`). En la segunda se dejó la vista previa lista **antes** de
grabar y solo se tocó el check por coordenadas; 564 muestras:

|  Hijos | Símbolo                                                           | Lectura                                                                         |
| -----: | ----------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 36,8 % | `AccessibilityInteractionController.findAccessibilityNodeInfo...` | Servicio de accesibilidad de la automatización; efecto observador, se descuenta |
|  ~21 % | `android.view.View.layout` / `ViewGroup.layout`                   | Layout nativo del árbol                                                         |
|  ~20 % | `RecyclerView.onLayout` + `LinearLayoutManager`                   | Relayout de la lista del chat                                                   |
|  ~22 % | `_sh_ljs_call` (Hermes) + callback JSI                            | Render JS de la celda                                                           |
|  ~18 % | `JCallback_void_double_HybridViewSpec_string_double.callSync`     | Callback síncrono del renderer de celda de la List                              |

El commit se va en **layout del RecyclerView + render síncrono de la celda del recibo**, no en la
proyección, el guardado ni las animaciones. La optimización pendiente es de UI: simplificar el árbol
de la fila del recibo y evitar un relayout completo al insertar (inserción incremental o alturas más
estables). `profileable` se retiró después de la captura; la release instalada es la de producción.

### Optimización aplicada: fila del recibo + inserción incremental

Con la causa identificada se aplicaron dos cambios acotados:

1. **Fila del recibo:** `MetaLine` pasó de un `View` + separador + `Text` por parte a **un solo
   `Text`** con la línea completa. La fila del recibo se enlaza de forma síncrona al insertarse.
2. **Inserción incremental:** cuando el chat solo añade turnos al final y todos los anteriores
   conservan su contenido, se usa `insertItem` en vez de `replaceData`. Si cambia cualquier fila
   previa (p. ej. el flag `stale` de una respuesta congelada), hay recorte de `MAX_TURNS` o cambia
   el prefijo, se vuelve a `replaceData` completo. La animación de inserción y el vuelo del recibo
   se conservan.

Medición del mismo commit en release físico (3 corridas nuevas):

|                    |                 p99 |             p95 |   Janky |
| ------------------ | ------------------: | --------------: | ------: |
| Antes (referencia) |               89 ms |           42 ms |  26,1 % |
| Después            | **42 / 44 / 53 ms** | 30 / 40 / 44 ms | 28–32 % |

La mejora del p99 es direccional y consistente (~50 %), con varianza entre corridas; el p95 queda
igual o mejor. Se añadió una prueba para `appendedTurnIndexes` (append, prefijo distinto, stale
flip). Suite: **1 244 / 0**. La release final instalada mantiene las animaciones; los datos de
prueba se deshicieron y el saldo volvió a $6.050.000.

### Contenedor del chat y palancas descartadas

El asistente está montado como **sheet nativo a detente 100 %** (`sheetOptions` +
`presentation: 'modal'` + `sheetAllowedDetents: [1]`). Se evaluaron las dos palancas sin cambio
visual:

- `estimatedItemSize`: el setter nativo de Android es `Unit` (solo lo usa el Flow Layout de iOS).
  No aplica.
- `anchorItem`: el setter ya compara `type`, `key` y `alignment`; recrear el objeto en cada render
  no reancla. No aplica.

Se probó temporalmente el asistente como pantalla `card` (sin sheet), mismo commit:

| Presentación    |      p99 |      p95 |   Janky |
| --------------- | -------: | -------: | ------: |
| Sheet (actual)  | 42–53 ms | 30–44 ms | 28–32 % |
| Card (temporal) |    38 ms |    36 ms |  17,4 % |

El sheet aporta ~5–15 ms y algo más de jank, pero **no explica el pico**; el coste sigue en
`RecyclerView.onLayout` + render síncrono de la celda. Se mantiene el sheet y se revirtió el
cambio de navegación. La palanca restante sin tocar diseño sería un _fast-path_ de append en la
`HybridListView` de NitroUI (parche de framework), que requiere evaluación aparte.

Estas cifras no contradicen las optimizaciones de JS: la proyección, la lista y los motores ya no
dominan. Lo que queda es **dibujo nativo** (filas y árbol de vistas) y la reacción de la pantalla que
queda detrás de un modal. La atribución a una función concreta requiere Perfetto con callstacks:
haría falta una release con `<profileable android:shell="true"/>` o una build debug, y perfilear el
mismo gesto. También queda observado que la release x86_64 no pasaba del splash en el emulador API 35
(0 frames), mientras que la arm64 del dispositivo físico funcionaba. Corregido el 2026-12-05: el splash
se retenía por layout pendiente (ver `docs/patches.md`); release validada en POCO y emulador.

## 7. Riesgos y pendientes explícitos

1. **Perfil release en dispositivo pendiente.** El proyecto no tiene firma de release configurada
   (`signingConfig = null`), así que solo se validó el build/instalación debug. En debug, el aviso
   de desarrollo de NitroUI registró **10,2 ms** (cabecera de mes) y **21,2 ms** (primera fila) en
   el primer bind de la lista; el componente de fila no cambió, el texto ahora se calcula en el
   bind y el propio aviso pide perfilar en release. Es la única validación que falta para afirmar
   “ningún frame >8,3 ms” en dispositivo.
2. **Ruta rápida de carga.** Acepta documentos locales con forma válida aunque tengan
   inconsistencias semánticas menores (p. ej. ids de ledger duplicados). Respaldos, documentos
   viejos y recuperación siguen usando la validación estricta. Está documentado y probado con
   corruptos/parciales.
3. **Política de retención del ledger.** Sin definir; ver §6.1.3. Mientras no se decida, el
   documento crece y la carga/guardado lo acompañan, sin afectar la proyección.
4. **Consumidores de recurrencia en hojas.** El asistente y las hojas de formulario no usan el
   gate de foco porque su montaje ya coincide con la visibilidad; si en el futuro una hoja queda
   montada en segundo plano, debe recibir el mismo `enabled`.

## 8. Reproducir

```bash
bun test
bun run typecheck
bunx biome check src tests/characterization benchmarks/track-a.ts benchmarks/track-b.ts benchmarks/track-c.ts
bun run bench                       # referencia + tracks → benchmarks/after.json
bun benchmarks/track-a.ts           # detalle por track
bun benchmarks/track-b.ts
bun benchmarks/track-c.ts
bun benchmarks/ledger-scaling.ts
bun test tests/characterization     # goldens del baseline fe2e4c7
```

## 9. Archivos nuevos relevantes

- `src/state/financialSelectors.ts` — contextos y hooks granulares.
- `src/screens/timeline/timelineListItems.ts` — constructor puro con caché incremental.
- `src/screens/assistant/components/turnStaleness.ts` — staleness estable por turno.
- `src/navigation/useScreenFocused.ts` — foco real de pantalla para apagar trabajo de tabs ocultas.
- `benchmarks/` — arnés, fixtures, resultados y README.
- `tests/characterization/` — goldens y guía de regeneración.
- `scripts/bench.mjs` — wrapper del arnés.
