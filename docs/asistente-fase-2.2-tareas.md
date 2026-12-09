# Asistente · Fase 2.2: tendencia, gráficas y detalle

> Estado: completada · 2026-12-04 · Base: commit `1c981db`.
> Objetivo: tendencia mensual, minigráfica de proyección, pestañas pagado/registrado y deep link a Línea temporal.

**Resultado:** 701 pruebas en 46 archivos. Tendencia, pestañas, minigráfica nativa y deep link con filtros pagado/registrado validados en emulador.

## 1. Contratos congelados

| Archivo                          | Cambio                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| `src/domain/chat/query/types.ts` | `QueryKind` incluye `trend`; `ChatAnswer.trend`; `breakdown.secondary` pagado/registrado. |
| `src/navigation/types.ts`        | `TimelineFilterParams` y `LineaTemporalHome` con filtros iniciales.                       |

Nadie fuera de la lane 0 edita estos archivos ni `query/engine.ts`/parseQuery sin coordinación.

## 2. Lanes

### Lane 0 · Contratos, integración y QA (principal)

- Contratos y params.
- Motor de tendencia y pestañas (si no lo cubre Lane A).
- `onOpenFilter` en `AssistantScreen`: navegación anidada a Línea temporal.
- Pruebas de integración, suite, QA de dispositivo, docs y commit.

### Lane A · Dominio de consultas

**Archivos:**

- `src/domain/chat/query/engine.ts`
- `src/domain/chat/query/parseQuery.ts`
- `src/domain/chat/query/__tests__/engine.test.ts`
- `src/domain/chat/query/__tests__/parseQuery.test.ts`
- `src/domain/chat/query/__tests__/trend.test.ts` (nuevo)

**Trabajo:**

- `buildTrend`: agrupa por mes, incluye meses en cero, separa ingreso/gasto, respeta `scope` pagado/registrado (para `all`, paid con nota).
- Período por defecto: últimos 6 meses; si el texto pide año, usa el período existente.
- Parser: «tendencia», «por mes», «mensual», «evolución», «gráfica de gastos/ingresos» → `kind:'trend'`, `grouping:'month'`.
- `breakdown` con `scope:'all'`: devuelve pagados en `rows` y registrados en `secondary`, sin sumarlos.
- Tests de barras, meses vacíos, reversos, scope y parser.

### Lane B · Gráficas y pestañas

**Archivos nuevos/edición:**

- `src/screens/assistant/components/answer/TrendAnswer.tsx`
- `src/screens/assistant/components/answer/ChatBarChart.tsx`
- `src/screens/assistant/components/answer/ProjectionSparkline.tsx`
- `src/screens/assistant/components/answer/ProjectionAnswer.tsx`
- `src/screens/assistant/components/answer/BreakdownAnswer.tsx`
- `src/screens/assistant/components/answer/AnswerCard.tsx`
- `src/screens/assistant/components/answer/answerLabels.ts`
- tests de helpers puros

**Trabajo:**

- `TrendAnswer`: barras nativas por mes, gasto/ingreso, etiquetas accesibles, sin TGFX pesado.
- `ProjectionSparkline`: línea/área ligera, sin gestos, altura ~96; integrarla en `ProjectionAnswer`.
- `BreakdownAnswer`: si hay `secondary`, `SegmentedControl` Pagado/Registrado y cambio de filas/total.
- `AnswerCard`: caso `trend` real, sin placeholder.
- Tokens, tema claro/oscuro, sin hex ni tamaños hardcodeados salvo constantes de chart.

### Lane C · Línea temporal con filtros

**Archivos:**

- `src/screens/timeline/LineaTemporalScreen.tsx`
- `src/screens/timeline/timelineFilter.ts` (nuevo helper puro)
- `src/screens/timeline/__tests__/timelineFilter.test.ts`

**Trabajo:**

- Leer `route.params` (prop o `useRoute`) y aplicar `initialFilter`, `initialMonthKey`, `initialCategory`, `initialRange`.
- Actualizar el filtro si llegan params nuevos.
- Filtrar por categoría y rango además de tipo/pendiente.
- Mostrar filtro activo y acción para limpiarlo.
- Extraer `matchesTimelineFilter(event, params)` puro y probarlo.
- No tocar `AssistantScreen`, `RootNavigator` ni el store.

## 3. Dependencias

```text
Lane 0 (contratos/params) ─┬─> Lane A (tendencia + breakdown)
                            ├─> Lane B (gráficas + tabs)
                            └─> Lane C (filtros timeline)
A + B + C ─────────────────────> integración onOpenFilter + QA
```

## 4. Reglas

1. Solo archivos de la lane.
2. No `git add/commit/reset/checkout`.
3. No tocar `query/types.ts`, `navigation/types.ts`, `interpret.ts`, `useChatSession.ts` ni `AssistantScreen.tsx` desde las lanes.
4. Cada lane corre sus tests, typecheck y Biome.
5. Si el contrato no alcanza, reportar antes de improvisar.

## 5. Criterios de 2.2

- «tendencia de gastos» / «por mes» muestra barras de 6 meses.
- La tarjeta de proyección incluye una minigráfica legible.
- «en qué gasté» con pendientes permite alternar pagado/registrado.
- «Ver detalle» y una fila del desglose abren Línea temporal con filtros.
- Si la navegación anidada de NitroUI no soporta params, se conserva la expansión inline y se reporta.
- Suite verde, typecheck, Biome y QA en dispositivo.
