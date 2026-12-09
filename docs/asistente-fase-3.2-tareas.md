# Asistente · Fase 3.2: contexto de conversación

> Estado: completada · 2026-12-05 · Base: commit `bb7d614`.
> Objetivo: recordar las últimas consultas y resolver referencias cortas: «la anterior», «eso» y «compáralo con la anterior». Las acciones de deudas/cobros/transferencias quedan para 3.3.
>
> **Resultado:** 819 pruebas en 50 archivos. Suite Argent de 10 flujos, dos pasadas consecutivas en verde. Recall, detalle y comparación con la consulta anterior validados en emulador.

## 1. Contratos congelados

| Archivo                          | Cambio                                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `src/domain/chat/query/types.ts` | `QueryReferenceKind = 'recall' \| 'events' \| 'compare_previous'`.                                               |
| `Interpretation`                 | `reference?: QueryReferenceKind`; `InterpretOptions.queryHistory?: readonly QuerySpec[]` (más reciente primero). |
| `AssistantTurn.answer`           | `reference?: QueryReferenceKind` para etiquetar la tarjeta recordada/comparada.                                  |

## 2. Lanes

### Lane 0 · Integración, e2e y QA (principal)

- Plan y contratos.
- Flujo e2e de recall con etiqueta «Consulta anterior».
- Documentación, suite, QA, commit.

### Lane A · Dominio de referencias

**Archivos:** `query/reference.ts`, `query/engine.ts`, `interpret.ts` y pruebas.

- `resolveQueryReference(text, history, todayISO)` con frases exactas y guardas de registro.
- Recall de `history[1]`; `eso` convierte `history[0]` en lista; comparación de `history[0]` contra `history[1]`.
- `buildSpecComparison(current, previous, …)` reutiliza la tarjeta de comparación.

### Lane B · Sesión y etiqueta

**Archivos:** `useChatSession.ts`, `AssistantScreen.tsx`.

- Historial de hasta 5 consultas, sin duplicados, actualizado al responder y al usar chips.
- Se pasa `queryHistory` a `interpretChatMessage`.
- La tarjeta de una referencia muestra «Consulta anterior», «Detalle de la consulta» o «Comparación con la anterior».

## 3. Criterios de aceptación

- Consulta A → consulta B → «vuelve a la anterior» responde A y lo etiqueta.
- «muéstrame eso» lista los movimientos de la última consulta sin perder período/alcance.
- «compáralo con la anterior» compara la última consulta con la penúltima.
- «gasté 50 mil» sigue siendo registro, nunca referencia.
- La suite determinista sigue en verde y se añade el flujo de recall.
