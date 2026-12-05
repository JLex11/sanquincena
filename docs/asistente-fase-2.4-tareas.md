# Asistente · Fase 2.4: fechas reales, acciones y endurecimiento

> Estado: completada · 2026-12-04 · Base: commit `712ad88`.
> Objetivo: mostrar la fecha real de pago/cobro, permitir «Marcar pagado» desde el asistente, responder «cuánto rendí» y endurecer la lista.
>
> **Resultado:** 789 pruebas en 49 archivos. Fechas efectivas/programadas, pago desde recibo y fila con undo, rendimientos y `TurnRow` memoizado validados en emulador. Suite Argent de 6 flujos en verde (dos pasadas) y benchmark de 200 reglas: consulta de movimientos ~0.54 ms, desglose ~0.35 ms, eventos ~0.01 ms.

## 1. Contratos congelados

| Archivo                          | Cambio                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/domain/chat/query/types.ts` | `QueryKind` incluye `yields`; `AnswerFilter.source` incluye `yield`; `AnswerEvent.scheduledDateISO` opcional. |
| `src/state/chatActions.ts`       | `ChatReceipt.markPaid?: { ruleId, occurrenceKey }`.                                                           |
| `components/answer/types.ts`     | `AnswerHandlers.onMarkPaid?: (event: AnswerEvent) => void`.                                                   |

## 2. Lanes

### Lane 0 · Contratos, sesión y QA (principal)

- Tipos, recibo con «Marcar pagado», sesión con refresco de respuesta congelada y undo compuesto.
- `TurnRow` memoizado y handlers estables.
- Pruebas de integración, suite, QA de dispositivo, docs y commit.

### Lane A · Dominio de rendimientos y fechas reales

**Archivos:** `query/ledger.ts`, `query/engine.ts`, `query/parseQuery.ts`, `intent.ts` y pruebas.

- «cuánto rendí» lee solo `yield_accrual` del ledger y responde con tarjeta métrica.
- Las filas pagadas exponen `scheduledDateISO` cuando la fecha programada difiere de la efectiva.
- Deudas usan `dueDateISO`; cobros usan `expectedDateISO`; reglas usan el snapshot.

### Lane B · Filas de eventos

**Archivos:** `components/answer/EventsAnswer.tsx`, `answerLabels.ts` y pruebas.

- Fecha real primaria y «Programado …» cuando aplica.
- Acción «Marcar pagado» solo en eventos `pending` de reglas.
- Accesibilidad con fecha programada y acción.

## 3. Criterios de aceptación

- Una ocurrencia pagada tarde muestra fecha efectiva y fecha programada; una estimada sigue marcada.
- «Marcar pagado» desde el recibo registra el pago, cambia a «Registrado y pagado» y permite deshacer.
- «Marcar pagado» desde una tarjeta registrada actualiza la respuesta y deja un recibo con undo.
- «cuánto rendí este mes» suma solo rendimientos del ledger; no los mezcla con ingresos.
- Un pago o cobro histórico no se duplica ni se presenta como fecha exacta si es estimado.
- La lista mantiene el scroll fluido y las respuestas siguen congeladas.
