# Motor de recurrencia — plan de tareas y propiedad de archivos

> Base compartida para implementar detección de movimientos recurrentes en paralelo.
> Revisión: 2026-12-05. No sustituye al [mapa del proyecto](./project-map.md).

## Estado

- W0 contratos y calendario: **hecho**.
- W1 detector de dominio: **hecho** (57 pruebas propias).
- W2 parser de frecuencias del chat: **hecho**.
- W3 store/proveedor global: **hecho**.
- W4 UI del formulario y fila global: **hecho**.
- W5 integración asistente: **hecho** (acción “Crear recurrente” en la vista previa). Bandeja y comprobantes se dejan fuera de v1 para no interrumpir la captura.
- W6 verificación cruzada: **hecho** (1.126 pruebas, typecheck y Biome verdes).

## Objetivo

Detectar series recurrentes en el historial, sugerirlas con evidencia y prellenar el
formulario existente. El motor nunca crea reglas ni mueve dinero solo. La UI aparece
solo en el momento adecuado: al pausar/salir de un campo, en una fila colapsada de
Movimientos o dentro de un recibo.

## Contratos congelados (los toca el lead)

| Archivo                               | Contrato                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `src/domain/types.ts`                 | `MovementFrequency` incluye `weekly` y `biweekly`.                                               |
| `src/domain/ruleSchedule.ts`          | `isRuleOccurrence`, `ruleOccurrenceDatesBetween`, `nextRuleOccurrence`.                          |
| `src/domain/recurrence/types.ts`      | `RecurrenceCadence`, `RecurrencePattern`, `RecurrenceMatch`, `DraftQuery`, `RecurrenceDocument`. |
| `src/storage/recurrenceRepository.ts` | Documento `sanquincena:recurrence`; no toca el estado financiero.                                |

Los agentes leen estos archivos, pero **no los modifican** salvo que el lead lo pida.

## Grafo de tareas

```text
W0 (lead, hecho)
  ├─ W1 detector de dominio ─────────────┐
  ├─ W2 parser de frecuencias del chat ──┤
  └─ W3 store/proveedor global ──────────┤
                                         ├─ W4 UI inline + fila global
                                         └─ W5 integración asistente/bandeja/recibo
W6 verificación cruzada (tests de tiers, typecheck, Biome)
```

W1, W2 y W3 pueden ejecutarse en paralelo. W4 depende de W3. W5 depende de W3 y W4.
W6 se ejecuta al final, con el lead.

## W1 — Detector de dominio

**Owner:** agente detector.

**Archivos propios:**

- `src/domain/recurrence/identity.ts`
- `src/domain/recurrence/cadence.ts` (reemplaza el stub)
- `src/domain/recurrence/detect.ts` (reemplaza el stub)
- `src/domain/recurrence/suggest.ts` (reemplaza el stub)
- `src/domain/recurrence/index.ts`
- `src/domain/recurrence/__tests__/**`

**Requisitos:**

- Leer solo `state.ledger`; excluir transferencias, rendimientos, aperturas, ajustes,
  reversos y pagos de deuda.
- Agrupar por identidad normalizada: título, tipo, categoría y bolsillo.
- Ordenar por `effectiveDateISO`; deduplicar el mismo día.
- Inferir `weekly`, `biweekly`, `monthly` y `semiannual` con tolerancia.
- Calcular `confidence`, `nextExpectedISO` y `evidence` (conteo, fechas, gap mediano,
  estabilidad de monto, regularidad y cobertura).
- Marcar `coveredByRuleId` cuando una regla activa ya cubre la serie; el proveedor
  filtra las cubiertas.
- `matchRecurrencePatterns(query, patterns, limit)` debe puntuar título, tipo y monto.
- `draftFromPattern` debe devolver un `MovementDraft` con procedencia `history`.
- No importar React, storage ni UI.

**Criterios de aceptación:**

- 3 pagos mensuales estables → patrón mensual con confianza suficiente.
- 4 pagos semanales → patrón semanal.
- 3 pagos quincenales → patrón quincenal.
- Series irregulares, montos dispersos o menos de 3 ocurrencias → sin patrón sólido.
- Reversos y pagos de deuda no contaminan.
- Pruebas unitarias propias y `bun test src/domain/recurrence` en verde.

## W2 — Parser de frecuencias del chat

**Owner:** agente chat.

**Archivos propios:**

- `src/domain/chat/lexicon.ts`
- `src/domain/chat/parse.ts`
- `src/domain/chat/segment.ts`
- `src/domain/chat/intent.ts` (solo si hace falta)
- `src/domain/chat/__tests__/parse.test.ts`
- `src/domain/chat/__tests__/adversarial.test.ts`
- `src/domain/chat/__tests__/resolve.test.ts` (solo casos de frecuencia)

**Requisitos:**

- Agregar marcadores: `cada semana`, `semanal`, `semanalmente`, `cada 7 dias`.
- Mover `quincenal`, `quincenalmente`, `cada quincena` y `cada 15 dias` de
  “no soportado” a frecuencia real `biweekly`.
- Actualizar el texto de `frequencyVariants` y las palabras fuertes de segmentación.
- No tocar el detector ni la proyección.

**Criterios de aceptación:**

- “pago Netflix 45 mil cada semana” produce `weekly`.
- “arriendo 800 mil quincenal” produce `biweekly`.
- “cada 15 días” produce `biweekly`.
- `bun test src/domain/chat` en verde.

## W3 — Store y proveedor global

**Owner:** agente estado.

**Archivos propios:**

- `src/state/RecurrenceStore.tsx`
- `src/App.tsx` (solo montaje del provider)
- `src/quickadd/QuickAddOverlayApp.tsx` (solo montaje del provider)
- `src/storage/recurrenceRepository.ts` (si necesita ajustes)

**Contrato del hook:**

```ts
interface RecurrenceContextValue {
  patterns: RecurrencePattern[]
  suggestions: RecurrencePattern[]
  matchDraft(query: DraftQuery): RecurrenceMatch[]
  draftFor(pattern: RecurrencePattern): MovementDraft
  snooze(patternKey: string): void
  dismiss(patternKey: string): void
  accept(patternKey: string, ruleId: string): void
}
```

**Requisitos:**

- Calcular `detectRecurrencePatterns(state, todayISO)` una vez por `stateRevision`.
- Filtrar cubiertas, ignoradas y snoozed.
- Persistir decisiones en `sanquincena:recurrence`; no tocar `FinancialState`.
- Montar el provider dentro de `FinancialStoreProvider` en la app y en el overlay.
- No editar pantallas ni componentes.

**Criterios de aceptación:**

- El hook devuelve patrones y sugerencias.
- `snooze` oculta 7 días; `dismiss` oculta de forma persistente.
- `accept` registra el `ruleId` y oculta la sugerencia.
- `bun run typecheck` en verde.

## W4 — UI del formulario y fila global

**Owner:** agente UI. **Depende de W3.**

**Archivos propios:**

- `src/screens/movements/MovimientoFormSheet.tsx`
- `src/screens/movements/MovimientosYBolsillosScreen.tsx`
- `src/screens/movements/useRecurrenceHint.ts` (nuevo, si hace falta)

**Base ya creada (lead, read-only):**

- `src/components/ui/RecurrenceSuggestionRow.tsx` y su export en `components/ui/index.ts`.

**Requisitos:**

- En el formulario, consultar después de 500 ms de pausa o al salir del campo.
- Mostrar máximo una fila de baja prioridad; no dropdown, no overlay, no modal.
- “Usar” prellena frecuencia/día y solo completa monto/categoría/bolsillo si están vacíos
  o en el valor por defecto.
- Ocultar la fila si el usuario cambia la frecuencia manualmente o descarta.
- En Movimientos, fila colapsada “N patrones detectados” al final de “Ingresos y gastos”.
- “Crear” abre `MovimientoFormSheet` con `draftFromPattern`; “Ahora no” hace snooze.
- Sin animaciones ni colores de alerta; usar `Card variant="low"` y el icono `sparkle`.

**Criterios de aceptación:**

- La fila no aparece con formulario vacío ni mientras se escribe activamente.
- No tapa el footer del sheet ni el botón Guardar.
- Funciona con teclado abierto y cerrado.
- Etiquetas accesibles en español.

## W5 — Integración asistente/bandeja/recibo

**Owner:** agente integración. **Depende de W3 y W4.**

**Archivos propios:**

- `src/screens/assistant/AssistantScreen.tsx`
- `src/screens/assistant/components/SuggestionCard.tsx`

**Requisitos:**

- Mostrar una acción compacta “Crear recurrente” en la vista previa del asistente
  cuando el borrador coincida con un patrón.
- Abrir el formulario existente con `draftFromPattern`; nunca convertir ni pagar solo.
- No tocar bandeja ni comprobantes en v1: son superficies de captura y la sugerencia
  aparece después en Movimientos o al crear el siguiente movimiento.
- No interrumpir la confirmación; no crear nada sin confirmación.

## W6 — Verificación

**Owner:** lead.

- `bun run typecheck`
- `bun test`
- `bun run format:check`
- `bun run lint`
- Actualizar tiers de pruebas de frecuencia y proyección.
- QA en dispositivo con Argent: formulario con teclado, fila global, recibo.

### QA manual 2026-12-05

Dispositivo: `R58M50GWJWX` (SM-A205G, Android 11).

Datos sembrados temporalmente: 3 pagos mensuales de Netflix y 4 semanales de Mercado.
El estado se restauró con “Cargar datos de ejemplo” al terminar.

Verificado:

- La fila “2 patrones detectados” aparece al final de “Ingresos y gastos”.
- Al expandir, muestra monto, cadencia y número de pagos por patrón.
- En el formulario nuevo, la sugerencia aparece después de la pausa y no mientras se
  escribe; “Usar” prellena monto, frecuencia mensual y muestra “Detectado del historial”.
- “Crear” desde la fila global abre el formulario con título, monto, frecuencia y
  próxima fecha prellenados.
- En el asistente, “Crear recurrente” aparece con un borrador que coincide y abre el
  mismo formulario prellenado.
- Con los datos de ejemplo restaurados, la fila de patrones desaparece.

## Reglas de convivencia

- Un archivo, un owner. Si un agente necesita un cambio fuera de su lista, lo pide al lead.
- No editar `src/domain/recurrence/types.ts`, `src/domain/ruleSchedule.ts` ni
  `src/domain/types.ts` sin coordinación.
- No tocar `SCHEMA_VERSION` ni el documento financiero para persistir sugerencias.
- No agregar dependencias ni módulos nativos.
- Mantener la UI limpia: una sola sugerencia visible, baja prioridad y sin auto-scroll.
