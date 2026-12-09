# Asistente · Fase 3.4: respuestas vivas y pulido

> Estado: completada · 2026-12-05 · Base: commit `8fafae3`.
> Objetivo: marcar y actualizar respuestas obsoletas, filtrar rendimientos en Línea temporal, ampliar el léxico de handoffs y dejar la suite como red de seguridad.

## 1. Contratos

| Archivo                                        | Cambio                                                           |
| ---------------------------------------------- | ---------------------------------------------------------------- |
| `FinancialStoreContextValue`                   | `stateRevision` incrementa en cada cambio confirmado del estado. |
| `AssistantTurn.answer`                         | `stateRevision` de la respuesta congelada.                       |
| `TimelineFilterValue` / `TimelineFilterParams` | Nuevo filtro `yield`.                                            |

## 2. Lanes

### Lane 0 · Respuestas vivas y e2e (principal)

- `stateRevision` en el store, respuestas con revisión y botón «Actualizar respuesta».
- Flujo e2e de consulta → transferencia por handoff → respuesta obsoleta → refresco.
- Suite, QA, docs y commit.

### Lane A · Léxico de handoffs

- «debo 2 millones…» y «me debe Laura 350 mil» producen handoffs sin secuestrar consultas.
- «cuanto me deben» sigue siendo consulta; «pagué la tarjeta» sigue siendo movimiento.
- «ahorra 200 mil» se reconoce como transferencia.

### Lane B · Rendimientos en Línea temporal

- Chip «Rendimientos», predicado `yield` y deep link desde la tarjeta.
- «Todos» sigue mostrando rendimientos; «Pendientes» los excluye.

## 3. Resultado

- **864 pruebas en 51 archivos.**
- **13 flujos e2e, dos pasadas consecutivas en verde** (~6m por pasada).
- Respuestas obsoletas: se marcan con «Actualizar respuesta» y se recalculan con el estado actual.
- Rendimientos: filtro y deep link listos; sin datos de rendimiento en el seed, la validación de montos queda en unit tests.
- Handoffs: deuda directa («debo…»), cobro directo («me debe…») y transferencia («ahorra…»).

## 4. Pendiente siguiente

- Vista previa compacta en vivo (hoy sigue siendo tarjeta completa).
- Perfilado release con Perfetto y pasada en dispositivo físico/iOS.
- QA de tema claro de las tarjetas nuevas.
