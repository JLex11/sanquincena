# Plan de Optimización de Rendimiento — SanQuincena (NitroUI 0.3.0)

> **Estado:** FASE 3 completada · resultados en [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).
> **Fecha:** 2026-12-05 · **Base:** `main` @ `fe2e4c7` · árbol de trabajo limpio.

## 1. Línea base verificada

| Comprobación                         | Resultado                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `bun test`                           | **1129 pass / 0 fail**, 79 archivos, 1.392 s, 528 242 `expect()`                |
| `bun run typecheck` (`tsc --noEmit`) | **limpio**, 0 errores                                                           |
| `bun run nitro-ui upgrade --json`    | `status: current`, iOS/Android adoptedVersion 2, **sin migraciones pendientes** |
| `git status`                         | limpio; no hay trabajo del usuario que preservar                                |

### 1.1 Microbenchmarks de referencia (Bun 1.4.3, Linux x64)

Mediana de 20–30 iteraciones tras 3–5 de calentamiento. **Son cifras de escritorio**: en
dispositivo (Static Hermes + UI thread compartido) se espera un multiplicador de 5–10× que se
medirá con Perfetto en la FASE 3. Los fixtures quedan congelados por el Track D.

| Escenario                            | Fixture                                                                       | Mediana     |
| ------------------------------------ | ----------------------------------------------------------------------------- | ----------- |
| `projectCashFlow` 90 d               | muestra (7 reglas, 1 deuda, 1 cobro, 2 asientos)                              | 0,12 ms     |
| `projectCashFlow` 365 d              | muestra                                                                       | 0,34 ms     |
| `projectCashFlow` 90 d               | estrés (67 reglas, 21 deudas, 41 cobros, 802 asientos, 300 snapshots, 251 KB) | 1,26 ms     |
| `projectCashFlow` 365 d              | estrés                                                                        | **2,78 ms** |
| `projectCashFlow` 365 d              | 80 reglas + **400 excepciones**                                               | **2,90 ms** |
| `projectCashFlow` 365 d              | mismas 80 reglas, 0 excepciones                                               | 1,69 ms     |
| `interpretChatMessage` consulta      | muestra                                                                       | 0,13 ms     |
| `interpretChatMessage` registro      | muestra                                                                       | 0,05 ms     |
| `parseChatMessage` texto 1,86 KB     | 12 repeticiones de una frase                                                  | **0,74 ms** |
| `analyzeMessage` SMS bancario        | Bancolombia                                                                   | 0,05 ms     |
| `analyzeReceipt` 300 líneas OCR      | tirilla + encabezado de extracto                                              | **1,13 ms** |
| `detectRecurrencePatterns`           | 2 000 asientos de ledger                                                      | **5,26 ms** |
| `importBackupJson` (carga)           | estrés 251 KB                                                                 | 0,45 ms     |
| `JSON.stringify` (guardado)          | estrés 251 KB                                                                 | 0,16 ms     |
| `formatCOP` × 1 000                  | —                                                                             | 0,25 ms     |
| Formateo de los 2 356 eventos 12 m   | estrés                                                                        | 1,13 ms     |
| `generateDebtSchedule` × 20 deudas   | —                                                                             | 0,08 ms     |
| `summarizeLedger` 800 asientos, 12 m | —                                                                             | 0,02 ms     |

**Volumen por proyección:** 365 `DailyProjectionPoint` + **436 eventos** (muestra) o
**2 356 eventos** (estrés). Hoy se construyen los dos arreglos siempre, aunque la vista solo use uno.

### 1.2 Coste agregado por commit (evidencia de riesgo)

En el horizonte por defecto (365 d), cada acción que mueve dinero ejecuta **en el UI thread**:

1. `accruePastPocketYield` + `saveFinancialState` (serialización completa).
2. `projectCashFlow` 365 d (0,34–2,78 ms en escritorio; el proveedor además puede calcular una
   segunda proyección de 12 meses cuando el horizonte es 90 y una simulación si está activa).
3. `detectRecurrencePatterns` en `RecurrenceProvider` (montado siempre): 1,92 ms con 802
   asientos y **5,26 ms con 2 000**.
4. Reconstrucción completa de la lista de Línea temporal si está montada (436–2 356 filas con
   formato y etiquetas de accesibilidad).
5. Re-render de **todos** los consumidores del contexto del store (37 llamadas a
   `useFinancialStore()`), porque el value del contexto cambia de identidad en cada commit.

Suma conservadora de trabajo JS síncrono: **>9 ms en escritorio** en el peor caso realista, es
decir, por encima del presupuesto de 8,3 ms a 120 Hz antes de contar layout/pintado nativo.

---

## 2. Hallazgos por dominio (con evidencia)

### 2.1 Datos y derivados (Track A)

| ID  | Hallazgo                                                                                                                                                                                                  | Evidencia                                                                   | Impacto                                                         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------- |
| A-1 | Un único objeto de contexto incluye `state`, las 3 proyecciones, preferencias, errores y ~40 acciones. Cambia de identidad en cada commit → todo consumidor se re-renderiza aunque solo use `upsertRule`. | `src/state/FinancialStore.tsx:858-940`; 37 llamadas a `useFinancialStore()` | Re-renders masivos; listas y tarjetas reconstruidas             |
| A-2 | `projection`, `fullYearProjection` y `simulatedProjection` se calculan siempre en el proveedor; las tres construyen puntos y eventos completos.                                                           | `FinancialStore.tsx:826-856`                                                | Trabajo evitable en cada commit y en pantallas que no los usan  |
| A-3 | `projectCashFlow` recorre **todas las excepciones por cada regla** (`Object.values(state.exceptions)` dentro del bucle de reglas) y expande fechas día a día desde `pendingSince - 32 d`.                 | `src/domain/projection.ts:195-240`; 2,90 ms vs 1,69 ms con 400 excepciones  | O(reglas × excepciones); crece con el uso real                  |
| A-4 | `detectRecurrencePatterns` se ejecuta en el proveedor raíz en cada `stateRevision`, incluso si la UI de recurrencia no está visible.                                                                      | `src/state/RecurrenceStore.tsx:69-72`, `src/App.tsx:196`                    | 1,9–5,3 ms síncronos por commit; bloqueo directo del UI thread  |
| A-5 | `loadFinancialState` valida el documento completo con `importBackupJson` en arranque y en **cada resume de Android** (`reloadFromStorage`), y vuelve a guardar si normaliza.                              | `src/storage/repository.ts:47-77`, `FinancialStore.tsx:257-290`             | Arranque/resume más lento de lo necesario en documentos grandes |
| A-6 | `ReceiptProvider` e `InboxProvider` se suscriben al `state` completo y copian `state.ledger` a refs; cualquier commit invalida sus consumidores.                                                          | `src/state/ReceiptStore.tsx:206-235`, `src/state/InboxStore.tsx:114`        | Re-render de Comprobantes/Bandeja sin cambios propios           |
| A-7 | Selección de la cola OCR: `filter().sort()[0]` sobre toda la cola en cada iteración del `while`.                                                                                                          | `src/state/ReceiptStore.tsx:460-470`                                        | O(n² log n) con muchas capturas (cola pequeña hoy)              |
| A-8 | El `ledger` es append-only sin retención: el documento crece indefinidamente y se parsea/serializa completo.                                                                                              | `src/domain/ledger.ts:56-80`                                                | Memoria y coste de persistencia crecientes (ver §9)             |

### 2.2 UI thread, render y listas (Track B)

| ID  | Hallazgo                                                                                                                                                                                   | Evidencia                                                                 | Impacto                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| B-1 | `LineaTemporalScreen` reconstruye **todas** las filas (montos, fechas, saldo, subtítulo y dos etiquetas de accesibilidad concatenadas) cuando cambia la identidad de `fullYearProjection`. | `src/screens/timeline/LineaTemporalScreen.tsx:772-924`                    | 1,13 ms de formateo + ~20 asignaciones/fila en cada commit (2 356 filas en estrés)                     |
| B-2 | `currentRevision={stateRevision}` cambia para **todas** las filas del chat en cada commit → `memo(TurnRow)` nunca puede omitir re-render.                                                  | `src/screens/assistant/AssistantScreen.tsx:88-105, 341-355`               | Hasta 30 turnos (tarjetas de respuesta, minigráficas, recibos) re-renderizados por pagar/cobrar/editar |
| B-3 | La pantalla se suscribe al store completo (`state` + proyección de 365 puntos) aunque solo usa eventos y `state.initialized`.                                                              | `LineaTemporalScreen.tsx:648`, `ResumenScreen.tsx:203`                    | Re-render por cambios ajenos (tema, perfil, simulación)                                                |
| B-4 | `DebtCardItem`, `ReceivableRowItem` y `RuleRow` no están memoizados y se renderizan dentro de `ScrollView` (todas las filas montadas).                                                     | `DeudasYPorCobrarScreen.tsx:66,327`, `MovimientosYBolsillosScreen.tsx:97` | Cada commit re-renderiza todas las tarjetas y sus ~50 props nativas                                    |
| B-5 | `ResumenScreen` resetea el scrub ante cualquier cambio de proyección y recalcula la geometría del gráfico con `Math.min(...values)` sobre hasta 730 valores.                               | `ResumenScreen.tsx:277-295`, `components/ProjectionChart.tsx:180-230`     | Trabajo por commit y pérdida del scrub activo                                                          |
| B-6 | El renderer del chat captura `stateRevision` en sus dependencias, así que el objeto `renderers` se recrea en cada commit.                                                                  | `AssistantScreen.tsx:358-372`                                             | Rebindeo de celdas visibles innecesario                                                                |
| B-7 | Las etiquetas de accesibilidad se recalculan aunque el contenido de la fila no cambie.                                                                                                     | `LineaTemporalScreen.tsx:900-920`                                         | Asignaciones y concatenaciones por fila en cada reconstrucción                                         |

### 2.3 Algoritmos y motores de texto (Track C)

| ID  | Hallazgo                                                                                                                                                                      | Evidencia                                                | Impacto                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------- |
| C-1 | `collectMatches` hace `.map()` de las ~100 categorías, ~40 verbos, frecuencias y bolsillos **en cada llamada**; `parseChatMessage` hace ~10 pasadas completas sobre el texto. | `src/domain/chat/lexicon.ts:387-398`, `parse.ts:252-280` | Asignaciones por tecla; 0,10 ms solo `findCategories` en 1,86 KB |
| C-2 | `selectLongest` ordena todos los matches y usa `selected.some(...)` dentro del bucle.                                                                                         | `lexicon.ts:401-411`                                     | O(n²) en matches y copias de arreglo                             |
| C-3 | `findFuzzyCategories` compara cada token ≥6 letras contra todos los alias, re-tokeniza el texto y crea arreglos de diferencias.                                               | `lexicon.ts:579-620`                                     | Coste por token × alias en cada tecla                            |
| C-4 | `stripPhrases` compila un `new RegExp` por frase en cada llamada (seguimientos del asistente).                                                                                | `src/domain/chat/query/followUp.ts:286-294`              | Decenas de compilaciones de regex por seguimiento                |
| C-5 | `looksLikeTransactionList` compila `new RegExp(DATE_RE.source, 'g')` **por línea** y aplica 3–4 regex por línea.                                                              | `src/domain/receipt/list.ts:70`                          | 300 líneas OCR = 300 compilaciones                               |
| C-6 | `detectRecurrencePatterns` reagrupa, ordena y recorre todo el ledger en cada ejecución.                                                                                       | `src/domain/recurrence/detect.ts:157-180`                | 5,26 ms con 2 000 asientos                                       |
| C-7 | `normalizeText` llama `stripAccents` + `toLowerCase` y 4 pruebas regex por carácter; luego se vuelve a tokenizar en cada motor.                                               | `src/domain/chat/normalize.ts:37-80`                     | Presión de GC en la ruta de teclado                              |

### 2.4 Cobertura (Track D)

Hay buena cobertura pura (proyección, amortización, ledger, chat, inbox, receipt, storage), pero
**no existe**: benchmark reproducible, prueba de caracterización del documento completo, prueba
del proveedor/selectores del store, ni contador de re-renders. Las pantallas solo tienen contratos
AST (tiers), no pruebas de comportamiento.

---

## 3. Contratos congelados (no cambian en ningún track)

1. `FinancialState`, `SCHEMA_VERSION` y claves de MMKV: **sin cambios**.
2. `useFinancialStore()` conserva su interfaz completa (compatibilidad para los 37 consumidores).
   Los hooks granulares son **aditivos**.
3. `ProjectionResult` mantiene su forma; las opciones nuevas de `projectCashFlow` son opcionales y
   el comportamiento por defecto sigue siendo la proyección completa.
4. Firmas públicas de `domain/**` solo cambian de forma aditiva (parámetros opcionales).
5. Sin cambios en `Modules/`, `android/`, `ios/`, `.nitro/`, `patches/` ni specs Nitro → no se
   regeneran bindings ni se recompila nativo en la FASE 1. Si un benchmark demuestra que hace falta
   offloading nativo, se propone con evidencia y **requiere aprobación aparte**.
6. Los contratos AST (`tests/e2e/tier*.test.ts`) deben seguir pasando sin editarlos. Los archivos
   enlazados por los tiers no se renombran.

---

## 4. Asignación exacta de archivos por track

> Regla: cada archivo tiene **un solo dueño**. `src/domain/projection.ts` y
> `src/state/FinancialStore.tsx` son de A; C nunca los toca. Las pantallas son de B; A no las toca.

### Track A — Datos, derivados y persistencia

**Archivos propios (puede editar):**

- `src/state/FinancialStore.tsx`
- `src/state/financialSelectors.ts` **(nuevo)**
- `src/state/RecurrenceStore.tsx`
- `src/state/ReceiptStore.tsx`
- `src/state/InboxStore.tsx`
- `src/storage/repository.ts`
- `src/storage/kv.ts` (solo si el benchmark lo justifica)
- `src/domain/projection.ts`
- `src/domain/ruleSchedule.ts`
- `src/domain/backup.ts` (solo helpers de validación rápida; la importación de respaldos conserva la validación estricta)
- `src/domain/types.ts` (solo campos opcionales de `ProjectionOptions`)
- `src/App.tsx` (solo cableado de proveedores)
- **Pruebas nuevas:** `src/state/__tests__/financialSelectors.test.ts`,
  `src/state/__tests__/recurrenceGating.test.ts`,
  `src/domain/__tests__/projection.index.test.ts`,
  `src/storage/__tests__/repository.fastPath.test.ts`

**Tareas y métrica objetivo**

| ID  | Tarea                                                                                                                                                                                   | Métrica                                                                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| A1  | Contrato de selectores (`useFinancialState`, `useFinancialActions`, `useFinancialProjection(kind)`, `usePreferences`, `useTodayISO`, `useStateRevision`) con `useFinancialStore` compat | Consumidores de solo acciones: **0 re-renders** por commit (medido con sonda del Track D) |
| A2  | Proyección por vista: `includePoints` / `includeTimelineEvents`; calcular 12 m solo si hay suscriptor; simulación bajo demanda                                                          | **≥30 %** menos asignaciones por commit; sin proyección duplicada                         |
| A3  | Índice de excepciones por `ruleId`, fechas de ocurrencia precomputadas, sin `Object.values` por regla                                                                                   | 365 d + 400 excepciones: **≤2,0 ms** (desde 2,90)                                         |
| A4  | Recurrencia perezosa: no detectar si no hay consumidor; cachear por `stateRevision` y día; invalidar solo con cambios del ledger/reglas                                                 | Commit sin UI de recurrencia: **0 ms de detección**                                       |
| A5  | Carga local con ruta rápida (JSON.parse + validación de forma) y resume que no re-valida ni re-guarda si el documento no cambió; corrupción sigue guardando recuperación                | Arranque/resume 251 KB: **≥30 %** menos (desde 0,45 ms + trabajo derivado)                |
| A6  | `ReceiptStore`/`InboxStore` con selectores atómicos; selección de cola O(n) con índice de creados                                                                                       | Sin re-render por commits ajenos; cola O(n)                                               |

**Solo lectura:** `src/domain/chat/**`, `src/domain/inbox/**`, `src/domain/receipt/**`,
`src/domain/recurrence/**`, `src/domain/ledger.ts`, `src/screens/**`, `src/components/**`.

### Track B — CPU, UI thread y render

**Archivos propios:**

- `src/screens/timeline/LineaTemporalScreen.tsx`
- `src/screens/timeline/timelineListItems.ts` **(nuevo)**
- `src/screens/timeline/timelineFilter.ts` (solo si el benchmark lo justifica)
- `src/screens/assistant/AssistantScreen.tsx`
- `src/screens/assistant/useChatSession.ts`
- `src/screens/assistant/components/**`
- `src/screens/resumen/ResumenScreen.tsx`
- `src/screens/resumen/WhatIfSheet.tsx`
- `src/screens/resumen/EditarPisoSheet.tsx`
- `src/screens/movements/MovimientosYBolsillosScreen.tsx`
- `src/screens/debts/DeudasYPorCobrarScreen.tsx`
- `src/components/ProjectionChart.tsx`
- `src/components/ui/FloatingHeader.tsx` (solo si la sonda demuestra coste)
- **Pruebas nuevas:** `src/screens/timeline/__tests__/timelineListItems.test.ts`,
  `src/screens/assistant/__tests__/turnStaleness.test.ts`

**Tareas y métrica objetivo**

| ID  | Tarea                                                                                                                                       | Métrica                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| B1  | Extraer `buildTimelineItems` puro con caché por clave de evento: recalcular solo filas cuyo contenido cambió (comparación barata de campos) | Commit típico (0–2 eventos): **≥70 %** menos tiempo de construcción; arranque en frío **≥40 %** |
| B2  | Estabilidad de filas del chat: `stale` booleano dentro del item y `renderers` sin `stateRevision`                                           | Filas ya obsoletas: **0 re-renders**; commit normal: 0–1 filas                                  |
| B3  | Migrar pantallas a selectores de A1 (state/actions/proyección mínima)                                                                       | Consumidores de acciones: 0 re-renders; sin proyecciones no usadas                              |
| B4  | Memoizar `DebtCardItem`, `ReceivableRowItem`, `RuleRow`; callbacks estables; no crear objetos por fila en render                            | Commit ajeno: **0 re-renders** de tarjetas; mismo resultado visual                              |
| B5  | Resumen: geometría y reinicio de scrub solo con entradas relevantes; evitar `Math.min(...spread)` en 730 valores                            | Sin pérdida de scrub; **≥50 %** menos trabajo de gráfico por commit                             |
| B6  | Filas baratas: etiquetas de accesibilidad y subtítulos memoizados por identidad de contenido                                                | **≥30 %** menos asignaciones por reconstrucción                                                 |
| B7  | Verificación en dispositivo (con el orquestador)                                                                                            | Ningún frame >8,3 ms en las 4 interacciones medidas                                             |

**Solo lectura:** `src/state/**`, `src/domain/**`, `src/theme/tokens.ts` (salvo aprobación),
`src/navigation/**`, `tests/e2e/**`.

### Track C — Algoritmos, extracción de texto y motor léxico

**Archivos propios:**

- `src/domain/chat/**` (lexicon, normalize, segment, parse, amounts, dates, intent, resolve, interpret, query/**)
- `src/domain/inbox/**`
- `src/domain/receipt/**`
- `src/domain/recurrence/detect.ts`, `cadence.ts`, `suggest.ts`
- `src/domain/ledger.ts`
- `src/domain/amortization.ts` (solo si el benchmark demuestra coste)
- `src/domain/format.ts` (solo si el benchmark demuestra coste; hoy 0,25 ms/1 000 llamadas)
- **Pruebas nuevas (junto a cada módulo):** `lexicon.performance.test.ts`,
  `parse.performance.test.ts`, `followUp.performance.test.ts`,
  `receipt/list.performance.test.ts`, `recurrence/detect.performance.test.ts`,
  `ledger.performance.test.ts` + casos borde (vacío, 1 carácter, 10 KB, acentos, emoji,
  OCR con meses partidos, líneas duplicadas).

**Tareas y métrica objetivo**

| ID  | Tarea                                                                                                  | Métrica                                                |
| --- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| C1  | Tablas de entradas precomputadas a nivel de módulo; una sola tokenización compartida por pase          | `parseChatMessage` 1,86 KB: **≤0,52 ms** (desde 0,74)  |
| C2  | `selectLongest` con barrido por intervalos (sin `.some` anidado ni copias)                             | `findCategories`: **≤0,07 ms** (desde 0,10)            |
| C3  | Fuzzy: índice por longitud/inicial, salida temprana, sin arreglos de diferencias                       | Fuzzy léxico **≥40 %** más rápido; misma salida exacta |
| C4  | Seguimientos: patrones regex precompilados; reducir pasadas de `normalizeText`/`segment`               | Seguimiento **≥50 %**; 0 compilaciones por llamada     |
| C5  | Receipt/inbox: regex fuera de bucles, menos `foldLine` repetidos, sin concatenaciones intermedias      | `analyzeReceipt` 300 líneas: **≤0,90 ms** (desde 1,13) |
| C6  | Recurrencia: agrupar en una pasada con `Map`, evitar reordenar series ya ordenadas                     | 2 000 asientos: **≤3,2 ms** (desde 5,26)               |
| C7  | Ledger: rangos por búsqueda binaria sobre fechas efectivas ordenadas (si los benchmarks lo justifican) | Rango 12 m: sin regresión y O(log n + k)               |

**Solo lectura:** `src/domain/projection.ts`, `src/domain/types.ts`, `src/state/**`,
`src/screens/**`.

### Track D — Cobertura, benchmarks y red de seguridad

**Archivos propios:**

- `benchmarks/**` **(nuevo)**: `lib.ts`, `fixtures.ts`, `run-all.ts`, `baseline.json`. Los archivos `benchmarks/track-a.ts`, `track-b.ts` y `track-c.ts` son propiedad de su track (autocontenidos) y D no los edita.
- `scripts/bench.mjs` **(nuevo)** (wrapper; el script de `package.json` lo agrega el orquestador en la integración)
- `tests/characterization/**` **(nuevo)**
- `tests/e2e/**` **solo con aprobación del orquestador** (si un contrato debe ajustarse)
- Sonda temporal de renders: `tests/characterization/renderProbe.tsx` (se retira antes de entregar)

**Tareas**

| ID  | Tarea                                                                                                                                                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Arnés de benchmark (`benchmarks/lib.ts` + `fixtures.ts` + `run-all.ts`) con fixtures congelados (muestra y estrés idénticos a §1.1), 3–5 warmups, mediana + p95, salida JSON |
| D2  | Pruebas de caracterización caja negra **antes** de optimizar: proyección, ledger, chat (parse/interpret/followUp), inbox, receipt, repository, recurrencia                   |
| D3  | Puertas: `bun test`, `bun run typecheck`, `bunx biome check .`, tiers AST                                                                                                    |
| D4  | Protocolo de re-renders: sonda temporal + conteo por pantalla/fila; se retira al integrar                                                                                    |
| D5  | Baseline de dispositivo (Perfetto) de 4 flujos: pagar ocurrencia, registrar movimiento, escribir consulta, scroll de Línea temporal                                          |

---

## 5. Secuencia y dependencias (paralelismo real)

```text
D1+D2 (arnés + caracterización)  ──►  A1 (contrato de selectores)  ──►  B3 (migración de pantallas)
        │                                   │
        ├──► C1..C7 (motores, independiente)│
        ├──► A2..A6 (datos/persistencia)    │
        └──► B1,B2,B4,B5,B6 (listas/render, sin tocar store)
                                             └──►  FASE 3: integración + Perfetto + reporte
```

- **Ola 0 (D, 1 unidad):** arnés + goldens. Ningún track toca producción hasta que D2 esté en verde.
- **Ola 1 (A1):** contrato de selectores y compatibilidad. Se congela y se publica en el plan de
  trabajo; B consume solo ese contrato.
- **Ola 2 (A2–A6 ∥ B1,B2,B4–B6 ∥ C1–C7):** archivos disjuntos. B no edita `src/state/**`.
- **Ola 3 (integración):** orquestador resuelve conflictos, ejecuta suite completa, Perfetto antes/después
  y escribe el reporte.

**Restricción de dispositivo:** solo un agente usa el emulador/dispositivo a la vez. La verificación
Perfetto la ejecuta el orquestador en la Ola 3 (y una captura de baseline al inicio de la Ola 0), no
los subagentes en paralelo.

---

## 6. Protocolo de medición

1. **Bun (cada track):** mismo fixture congelado, 5 warmups, 30 iteraciones, mediana y p95; se
   registra en `benchmarks/baseline.json` y `benchmarks/after.json`.
2. **Dispositivo (integración):** `MobileDev_API_35` o POCO X8 Pro, build release, mismos datos de
   ejemplo; Perfetto con `argent-native-profiler`; se comparan duración de frame y slices del main
   thread para las 4 interacciones.
3. **Re-renders (Ola 1–2):** sonda temporal que cuenta renders por componente y rebindeo de filas;
   se compara antes/después y se elimina del árbol antes de la entrega (no queda código de medición
   en producción).
4. **Corrección:** toda optimización debe conservar las 1 129 pruebas actuales + los goldens de D2.

---

## 7. Puertas de calidad (obligatorias por track y en integración)

- `bun test` → 0 fallos (≥1 129 pruebas + nuevas).
- `bun run typecheck` → 0 errores.
- `bunx biome check .` → limpio (formato/lint del repo).
- `tests/e2e/tier1..4` → sin cambios de contrato.
- Revisión manual de invariantes de `.agents/project-map.md` (§8) y de `AGENTS.md`.
- Sin cambios en `Modules/`, `android/`, `ios/`, `.nitro/`, `patches/`.

---

## 8. Criterios de aceptación (antes → después)

| Área                    | Métrica                                | Objetivo                                                |
| ----------------------- | -------------------------------------- | ------------------------------------------------------- |
| Proyección              | 365 d, 80 reglas + 400 excepciones     | 2,90 ms → **≤2,0 ms**                                   |
| Proyección              | trabajo por commit                     | 1 proyección por vista; **0** proyecciones no suscritas |
| Recurrencia             | 2 000 asientos, UI no visible          | 5,26 ms → **0 ms** (perezoso)                           |
| Recurrencia             | 2 000 asientos, UI visible             | 5,26 ms → **≤3,2 ms**                                   |
| Lista temporal          | reconstrucción por commit típico       | **≥70 %** menos tiempo                                  |
| Lista temporal          | filas reconstruidas por commit         | de 2 356 a **≤2**                                       |
| Chat                    | filas re-renderizadas por pago/edición | de N turnos a **0–1**                                   |
| Chat                    | `parseChatMessage` 1,86 KB             | 0,74 ms → **≤0,52 ms**                                  |
| OCR                     | `analyzeReceipt` 300 líneas            | 1,13 ms → **≤0,90 ms**                                  |
| Persistencia            | arranque/resume 251 KB                 | **≥30 %** menos                                         |
| UI thread (dispositivo) | frame máximo en 4 flujos               | **≤8,3 ms** (120 Hz)                                    |
| Cobertura               | pruebas/goldens                        | suite actual + caracterización + benchmarks             |
| Contratos               | `tsc`, Biome, tiers                    | **0 errores**                                           |

---

## 9. Riesgos y mitigaciones

| Riesgo                                                              | Mitigación                                                                                                                                              |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Los selectores rompen actualizaciones (pantalla que no reacciona)   | `useFinancialStore` queda como fallback; pruebas de caracterización por acción + verificación en dispositivo de cada flujo                              |
| React Compiler ya memoiza: añadir memo manual redundante            | Solo se añade memo en fronteras de lista/celda y cuando la sonda demuestra re-render; nunca se retira memo existente sin medición                       |
| La ruta rápida de carga acepta datos corruptos                      | Solo para el documento local escrito por la app; se conserva `importBackupJson` para respaldos y la ruta de recuperación; fixtures corruptos en pruebas |
| Índice de excepciones cambia el orden de eventos                    | Se conserva el orden actual y se compara 1:1 contra la proyección vieja en caracterización (goldens por fecha y `key`)                                  |
| Extraer `buildTimelineItems` rompe contratos AST                    | El builder vive en archivo nuevo; `LineaTemporalScreen` conserva `List`, `createListDataSource` e `isContentEqualByType`                                |
| Caché de filas conserva datos obsoletos (pago, filtro, tema)        | La clave de caché incluye `stateRevision`/campos comparados y `scheme`; se invalida por filtro y por tema                                               |
| `detectRecurrencePatterns` perezoso no aparece al abrir Movimientos | El consumidor dispara la detección al montarse (suscripción), con cache por revisión; prueba de comportamiento                                          |
| El dispositivo no está disponible para Perfetto                     | Se entrega con benchmarks Bun + sonda de re-renders y se marca la verificación de dispositivo como pendiente explícita (no se inventan métricas)        |

---

## 10. Recomendaciones fuera del alcance de la FASE 1 (requieren decisión de producto)

1. **Retención del ledger:** el arreglo append-only crece sin límite (~600 KB de JSON con 2 000
   asientos). Compactar asientos antiguos en resúmenes mensuales conservando totales bajaría
   memoria, arranque y coste de recurrencia. Cambia datos históricos → no se implementa sin pedido.
2. **Listas en Deudas y Movimientos:** hoy usan `ScrollView` con todas las filas montadas. Si el
   usuario supera ~50 deudas/reglas, conviene migrar a `List` reciclada (hoy no es el cuello de
   botella).
3. **Offloading nativo:** con las optimizaciones de C y A, la proyección y los motores de texto
   quedan por debajo del presupuesto de frame en JS. No se recomienda mover lógica a un Nitro Module
   en esta fase: añade build nativo, bindings y riesgo de regresión sin beneficio medido. Se
   reevaluará solo si el estrés en dispositivo supera 8 ms después de optimizar.
4. **Instrumentación permanente:** un contador de frames/renders en debug podría quedar detrás de
   `__DEV__`; se decide en integración para no añadir código muerto a producción.

---

## 11. Entregables

1. `PERFORMANCE_PLAN.md` (este documento) aprobado.
2. Cambios por track con pruebas y benchmarks.
3. `benchmarks/baseline.json` + `benchmarks/after.json` reproducibles.
4. Reporte final: tabla por track (qué se optimizó, pruebas añadidas, métricas antes/después,
   re-renders y bloqueos eliminados) + veredicto de offloading nativo.
5. Actualización de `.agents/project-map.md` si se agregan archivos o se mueven responsabilidades.
