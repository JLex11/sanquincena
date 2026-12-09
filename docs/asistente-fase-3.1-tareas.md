# Asistente · Fase 3.1: confianza en consultas

> Estado: completada · 2026-12-05 · Base: commit `fceee49`.
> Objetivo: que los pendientes atrasados se vean, que los chips ajusten su propia tarjeta y que la suite e2e parta de un estado determinista.
>
> **Resultado:** 799 pruebas en 49 archivos. Suite Argent de 9 flujos con `seed-sample` al inicio, dos pasadas consecutivas en verde. Pendientes atrasados visibles y chips contextuales validados en emulador.

## 1. Contrato congelado

| Archivo                          | Cambio                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------ |
| `src/domain/chat/query/types.ts` | `AnswerEvent.overdue?: boolean` para pendientes con fecha programada anterior a hoy. |

Nadie fuera de Lane A edita `query/engine.ts`, `query/ledger.ts`, `EventsAnswer.tsx` ni `answerLabels.ts`.

## 2. Lanes

### Lane 0 · Integración, e2e y QA (principal)

- Flujo `seed-sample`: Perfil → Respaldo y datos → Cargar datos de ejemplo → confirmar.
- Suite con seed al inicio y nuevo flujo de chip contextual.
- Documentación, QA de dispositivo, suite dos veces y commit.

### Lane A · Pendientes atrasados

**Archivos:** `query/engine.ts`, `query/ledger.ts`, `components/answer/EventsAnswer.tsx`, `answerLabels.ts` y pruebas.

- `buildUpcoming` incluye ocurrencias pendientes anteriores a hoy cuando el período empieza antes de hoy.
- `buildRegistered` y los eventos registrados marcan `overdue`.
- La fila muestra badge «Atrasado» en tono de error; «Pendiente» sigue para lo futuro.
- Orden por fecha programada, no por fecha efectiva recortada.

### Lane B · Chips contextuales

**Archivos:** `screens/assistant/AssistantScreen.tsx`, `useChatSession.ts`.

- `respond(patch, sourceQuery?)`: un chip de una tarjeta usa el `query` de esa tarjeta, no `lastQueryRef`.
- La vista previa sigue usando la interpretación actual.
- El resto de acciones (pagar, undo) no cambia.

## 3. Criterios de aceptación

- «cuánto tengo que pagar este mes» lista una ocurrencia pendiente del día 3 aunque hoy sea día 4, con badge «Atrasado».
- «y los pendientes» también la lista con «Atrasado».
- Consulta A → consulta B → chip de A: la respuesta nueva sale de A, no de B.
- La suite resiembra los datos de ejemplo al inicio y pasa dos veces seguidas sin acumular estados.
- `bun test`, typecheck y Biome limpios en lo tocado.
