# Asistente · Fase 2.3: seguimientos y comparaciones

> Estado: completada · 2026-12-04 · Base: commit `1a8ec03`.
> Objetivo: una frase corta («y el mes pasado», «y en comida», «compáralo con el mes anterior») patchea la última consulta y conserva período, alcance, tipo y categoría.
>
> **Resultado:** 763 pruebas en 49 archivos. Seguimientos, comparación y lista de movimientos validados en emulador; suite Argent de 4 flujos en verde (dos pasadas).

## 1. Contratos congelados

| Archivo                          | Cambio                                                                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `src/domain/chat/query/types.ts` | `QueryKind` incluye `events`; `ChatAnswer` incluye `comparison` con `current`/`previous`, `delta`, `deltaPercent` y `direction`. |
| `Interpretation`                 | `followUp?: Partial<QuerySpec>`; `InterpretOptions.lastQuery`.                                                                   |
| `parseFollowUp`                  | `(text, lastQuery, todayISO) => Partial<QuerySpec>                                                                               | null`. |

Nadie fuera de la lane 0 edita `types.ts`, `interpret.ts` ni `useChatSession.ts`.

## 2. Lanes

### Lane 0 · Contratos, sesión y QA (principal)

- Tipos, `interpret.ts` (follow-up antes de candidatos) y `useChatSession`.
- `lastQueryRef` se pasa a `interpretChatMessage`; el commit usa `interpretation.query`.
- Chips de comparación y etiquetas de patch.
- Pruebas de integración, suite, QA de dispositivo, docs y commit.

### Lane A · Parser de seguimientos

**Archivos:** `src/domain/chat/query/followUp.ts`, `__tests__/followUp.test.ts`.

- Fragmentos de período, categoría, tipo, alcance, vista (`events`/`trend`) y comparación.
- Rechazo duro con monto o verbo de registro; guarda de tokens sobrantes.
- La comparación se detecta antes de parsear el período y se elimina del texto.

### Lane B · Motor de comparación y eventos

**Archivos:** `src/domain/chat/query/comparison.ts`, `engine.ts`, `__tests__/comparison.test.ts`.

- `previousPeriodFor`, `samePeriodLastYearPeriod`, etiquetas de rango.
- Comparación de movimientos/desglose/eventos/tendencia con delta y porcentaje.
- `kind: 'events'` para «muéstrame los movimientos»: ledger pagado o proyección registrada, sin sumar fuentes.

### Lane C · Tarjeta de comparación

**Archivos:** `components/answer/ComparisonAnswer.tsx`, `AnswerCard.tsx`, `answerLabels.ts`, `MetricAnswer.tsx`, `__tests__/comparisonAnswer.test.ts`.

- Tarjeta actual vs anterior, delta, porcentaje y acciones.
- Chip «Comparar con el mes anterior» en métricas con período.
- Helpers puros probados; sin colores nuevos.

## 3. Criterios de aceptación

- «cuánto gasté este mes» → «y el mes pasado» conserva categoría y alcance pagado.
- «y los pendientes» cambia el alcance a registrado sin perder el período.
- «solo lo pagado» / «incluye pendientes» ajustan el alcance correcto.
- «compáralo con el mes anterior» responde con delta y porcentaje; también el mismo período del año pasado.
- «gasté 50 mil» después de una consulta sigue siendo registro, nunca seguimiento.
- «muéstrame los movimientos» produce una lista; «gráfica» produce tendencia.
- Nada de seguimiento cuando no hay última consulta.
