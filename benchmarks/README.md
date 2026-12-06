# Arnés de benchmarks — SanQuincena

Medición reproducible **antes vs después** de la optimización de rendimiento. Este directorio es
propiedad del Track D; los archivos `track-a.ts`, `track-b.ts` y `track-c.ts` los escriben sus
propios tracks y aquí solo se ejecutan como subprocesos.

## Comandos

| Comando                                                                | Qué hace                                                                                                        |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `bun benchmarks/run-all.ts`                                            | Suite de referencia (snapshot congelado) + `track-a/b/c` si existen. Escribe `benchmarks/results/<fecha>.json`. |
| `bun scripts/bench.mjs`                                                | Envoltorio equivalente; el orquestador puede añadir `"bench": "bun scripts/bench.mjs"` a `package.json`.        |
| `bun benchmarks/run-all.ts --reference --out benchmarks/baseline.json` | Solo la tabla de referencia contra el snapshot inmutable.                                                       |
| `bun benchmarks/run-all.ts --no-reference`                             | Solo los tracks (medición del repo actual).                                                                     |
| `bun benchmarks/run-all.ts --out benchmarks/after.json`                | Resultado con nombre explícito para comparar contra `baseline.json`.                                            |
| `bun benchmarks/ledger-scaling.ts`                                     | Crecimiento del ledger: JSON, carga, guardado, recurrencia y proyección a 500–10 000 asientos.                  |

Flags: `--reference`/`--reference-only`, `--no-reference`, `--no-tracks`, `--out <ruta>`,
`--date YYYY-MM-DD`.

## Criterio de medición

- `timeIt(nombre, fn, { warmup, iterations })` en `benchmarks/lib.ts`.
- Por defecto: **5 warmups y 30 iteraciones** (la tabla de §1.1 usó 3–5 / 20–30).
- Se reporta **mediana** como cifra principal y **p95** como guarda de cola; también min/max y las
  muestras crudas en JSON.
- p95 = percentil por rango más cercano sobre las muestras ordenadas.
- Comparación válida solo en la **misma máquina y con la misma carga**. Una regresión se declara
  cuando la mediana empeora >10 % y el p95 también empeora; una mejora solo cuenta si la mediana
  baja y el mínimo no sube.
- Los benchmarks de Bun son de escritorio. En dispositivo (Static Hermes + UI thread compartido) se
  espera un multiplicador de 5–10×; el baseline de dispositivo queda **pendiente** (ver abajo).

## Fixtures congelados (`benchmarks/fixtures.ts`)

Todo es determinista: `TODAY_ISO = '2026-12-05'`, sin `Date.now()` ni aleatoriedad. La muestra se
crea con `createSampleFinancialState` del snapshot `/tmp/opencode/sanquincena-baseline`
(`SANQUINCENA_BASELINE` permite otra ruta). Si el snapshot no existe, hay un fallback al repo solo
para portabilidad; **nunca uses ese fallback para generar goldens o baseline**.

### `sampleState`

7 reglas, 1 deuda, 1 cobro, 1 transferencia y 2 asientos de ledger (apertura + rendimiento
histórico), exactamente el estado de ejemplo de la app.

### `stressState`

- 60 reglas añadidas (`s1`…`s60`): 20 semanales, 20 quincenales y 20 mensuales con `dayOfMonth`
  1–28; `startDateISO` = hoy − 400 días; una de cada tres es ingreso; bolsillo remunerado cada 5.
  Total: **67 reglas**.
- 20 deudas añadidas (`d1`…`d20`, 10 tarjeta / 10 crédito) → **21 deudas**.
- 40 cobros añadidos (`r1`…`r40`) → **41 cobros**.
- 800 asientos añadidos al ledger de la muestra → **802 asientos**. El generador recorre
  `i % 10`: pago de regla, pago de deuda, cobro, transferencia, rendimiento, ajuste y los tres
  reversos; la fecha efectiva es `start + floor(i/2)` días. Los pagos de regla usan series
  recurrentes (`Mercado`/`Transporte`/`Cafe`) y los cobros `Cobro A/B` para que
  `detectRecurrencePatterns` tenga patrones reales.
- 300 ocurrencias pagadas + 300 snapshots (5 por regla añadida, una cada 30 días hacia atrás).
- **Tamaño exacto: 256 793 bytes UTF-8** de `JSON.stringify(state)`. El generador deja
  `lastReconciledAt` con un relleno ASCII determinista para cuadrar el tamaño sin tocar saldos,
  reglas, eventos ni validación; el JSON sin ese campo queda por debajo del objetivo (~252 KB) y
  `fixtures.test.ts` verifica el tamaño final exacto.

### `exceptionsState` (hallazgo A-3)

Muestra + 73 reglas mensuales (total **80 reglas**) y **400 excepciones** repartidas en 6 meses
hacia atrás: una de cada cuatro es `skipped`, `overrideAmount`, `overrideDateISO` u
`overrideTitle`. Se usa para medir el recorrido de `Object.values(exceptions)` por regla.

### Textos

- SMS Bancolombia canónico (compra con `COP3.200,00`, tarjeta `*1234`).
- Tirilla de **60 líneas** (7 de encabezado + 47 ítems + 6 de totales).
- OCR de **300 líneas** (10 de encabezado + 285 ítems + 5 de totales).
- Chat de **1 905 bytes** (1,86 KiB) y **10 240 bytes** (10 KiB), repitiendo una frase y rellenando
  con espacios ASCII.

Las constantes del módulo verifican conteos y tamaños al importarse: si un fixture se rompe, falla
antes de medir.

## Suite de referencia

`runReferenceSuite()` en `benchmarks/lib.ts` importa **solo del snapshot** y reproduce la tabla de
`PERFORMANCE_PLAN.md` §1.1: proyección 90/365 (muestra, estrés, 80+400, 80+0), chat (consulta,
registro, 1,86 KB), SMS, OCR 300, recurrencia 2 000, importación y guardado del estrés, `formatCOP`,
formateo de eventos 12 m, `generateDebtSchedule` ×20 y `summarizeLedger`.

`benchmarks/baseline.json` es la última ejecución congelada. Las cifras pueden variar respecto a
§1.1 porque el generador documentado aquí no es idéntico al fixture puntual del plan y porque la
máquina/carga cambia; `baseline.json` incluye `notes` con esa salvedad.

## Baseline de dispositivo (pendiente)

D5 queda **pendiente de integración** y no se ejecutó en este track: no se usó emulador, Argent ni
Perfetto. Cuando el orquestador lo haga (Ola 3), debe medir en build release, con estos datos, los
cuatro flujos del plan:

1. Pagar una ocurrencia desde Línea temporal.
2. Registrar un movimiento desde el FAB.
3. Escribir una consulta en el asistente (por pulsación).
4. Hacer scroll de la Línea temporal con el estrés.

Captura sugerida: `argent-native-profiler` (Perfetto) sobre `MobileDev_API_35` o POCO X8 Pro,
mismos datos de ejemplo, comparando duración de frame y slices del main thread. Sin esas capturas no
se deben inventar métricas de dispositivo.

## Resultados

`benchmarks/results/<fecha>.json` contiene metadatos (versión de Bun, plataforma, tamaños del
fixture), la suite de referencia y el estado de cada `track-*.ts` (ok/fallido/ausente, duración,
stdout/stderr). `baseline.json` es la referencia congelada; `after.json` se genera al integrar.
