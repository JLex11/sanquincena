# Asistente · Fase 3.3: acciones completas

> Estado: completada · 2026-12-05 · Base: commit `9d02890`.
> Objetivo: llevar deudas, cobros, transferencias y edición al asistente sin meter nueva matemática de dinero en la UI. Los formularios existentes siguen siendo la confirmación.
>
> **Resultado:** 840 pruebas en 51 archivos. Suite Argent de 12 flujos, dos pasadas en verde. Handoffs con prefill, cobro/pago de cuota con undo y edición de recibos validados en emulador.

## 1. Contratos congelados

| Archivo                      | Cambio                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| `domain/chat/types.ts`       | `ChatHandoff` + prefills de deuda, cobro y transferencia; `ParseResult.handoff`.           |
| `navigation/types.ts`        | `prefill` opcional en `DeudaFormSheet`, `PorCobrarFormSheet` y `TransferirBolsillosSheet`. |
| `query/types.ts`             | `nextPayment.debtId` para pagar la cuota desde la tarjeta.                                 |
| `components/answer/types.ts` | `onCollectReceivable`, `onPayDebt`.                                                        |

## 2. Lanes

### Lane 0 · Integración, e2e y QA (principal)

- `AssistantScreen`: HandoffCard, acciones de cobro/pago y «Editar» del recibo.
- Flujos e2e de handoffs y acciones.
- Documentación, suite y commit.

### Lane A · Handoffs con formularios

**Archivos:** `domain/chat/handoff.ts`, `parse.ts`, pruebas, `DeudaFormSheet`, `PorCobrarFormSheet`, `TransferirBolsillosSheet`, `HandoffCard`.

- El parser produce `handoff` para `create_debt`, `create_receivable` y `transfer_pockets`.
- El formulario se abre con nombre/monto/fecha/bolsillo inferidos; el usuario confirma.
- No se ejecuta ninguna mutación desde el parser.

### Lane B · Cobrar, pagar cuota y editar

**Archivos:** `query/engine.ts` (debtId), `AnswerCard`, `DebtsAnswer`, `ReceivablesAnswer`, `ReceiptCard`, `chatActions.ts`, `useChatSession.ts`, pruebas.

- «Marcar cobrado» en una fila por cobrar, con recibo y undo.
- «Pagar cuota» en el próximo pago de deuda, con recibo y undo.
- «Editar» en recibos de movimientos; «Deshacer» sigue cubriendo eliminar.

## 3. Criterios de aceptación

- «deuda 2 millones de la tarjeta Nu» abre Nueva deuda con nombre y saldo.
- «presté 350 mil a Laura» abre Nuevo por cobrar con monto y fecha.
- «pasa 200 mil a la remunerada» abre Transferir con monto y origen operativa.
- «cuánto me deben» → «Marcar cobrado» mueve caja, refresca la respuesta y deja undo.
- «cuánto debo» → «Pagar cuota» registra la cuota, refresca y deja undo.
- Un recibo registrado ofrece «Editar» y abre el formulario existente.
- Ninguna acción se ejecuta sin tocar un botón; nada de dinero automático desde el parser.
