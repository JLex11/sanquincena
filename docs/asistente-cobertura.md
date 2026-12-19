# Cobertura del Asistente

Revisión del 13 de diciembre de 2026. Se contrastaron las [rutas de la aplicación](../src/navigation/types.ts) con los [tipos de consulta](../src/domain/chat/query/types.ts), el [motor de respuestas](../src/domain/chat/query/engine.ts) y el [registro de operaciones](../src/screens/assistant/useChatSession.ts). Las preguntas de prueba se pasaron por el intérprete local. La clasificación indica a qué cálculo llega una pregunta. No garantiza que todas sus variantes se entiendan.

## Qué se puede preguntar

| Área | Ejemplo | Alcance |
| --- | --- | --- |
| Mi moto | ¿Cuánto aparto para mi moto? | Faltante urgente, próximo cobro y desglose de las reservas por obligación. Distingue dinero listo de pago realizado. |
| Documentos y mantenimiento | ¿Cuándo vence el SOAT? ¿Y la técnico-mecánica? | Próximos pagos por fecha y cobertura. Reconoce gastos como impuesto, seguro, aceite, llantas y frenos. |
| Gastos de la moto | ¿Cuánto gasté en mi moto este mes? ¿Y el mes pasado? | Gasto por fecha efectiva, descontando reversiones. El presupuesto habitual y el promedio estimado tienen consultas separadas. |
| Metas | ¿Cómo van mis metas? ¿Cuánto me falta para mi meta de viaje? | Saldo de cada bolsillo, faltante, objetivo y ritmo. Si el nombre es ambiguo se puede elegir una meta. |
| Adelantar una meta | ¿Cómo puedo alcanzar mi meta de viaje antes? | Simula terminar un cobro antes. Mantiene el objetivo y los saldos originales. Una meta sin fecha necesita una fecha para calcular cuotas. |
| Hoy y Plan | ¿Cuánto puedo gastar ahora? ¿Qué pagos tengo pendientes? | Disponible, compromisos, proyecciones y escenarios simples de gasto, ingreso o abono. |
| Plata | ¿Cuánto gasté en comida? ¿Y el mes pasado? | Movimientos, filtros, tendencias, comparaciones, rendimientos, saldos y presupuestos por categoría. |
| Deudas y cobros | ¿Cuánto debo? ¿Cuánto me deben? | Saldos, cuotas y cuentas pendientes. Hay acciones para registrar pagos y cobros. |
| Captura | ¿Qué mensajes tengo en la bandeja? | Mensajes y comprobantes pendientes de revisión. |

## Registrar pagos y cobros

«Carlos me pagó un millón» busca una cuenta por cobrar. «Le pagué 300 mil a Carlos» busca una deuda propia. Si hay varias personas, elige una. Si no aparece la cuenta, puedes elegir otra, abrir el formulario de ingreso o gasto independiente, o cancelar.

- Prueba «Pagué la cuota de la moto», «Completé la cuota del carro», «Aboné 200 mil a capital», «Pagué el mínimo de Nu» o «Pagué todo lo de Bancolombia». El mínimo estimado se identifica y requiere revisión. Si no hay un importe disponible, escribe el valor real.
- Al enviar, la propuesta sigue abierta. Puedes corregirla con «fueron 900 mil» o «fue ayer y me llegó a Nequi». Revisa el bolsillo y desactiva **Afectar saldo del bolsillo** si el dinero ya está incluido. Las fechas anteriores se conservan cuando no hay operaciones posteriores incompatibles. La aplicación no recalcula rendimientos pasados.
- Puedes repartir un monto entre cuentas de la misma persona. Un excedente de cobro solo cuenta como ingreso si aceptas esa opción. Envía las operaciones independientes por separado.
- Solo **Confirmar cobro** o **Confirmar pago** guarda la operación. Si hay un posible duplicado o el bolsillo quedará en negativo, revisa el aviso antes de confirmar. **Deshacer** está disponible para la última operación durante la sesión, mientras el estado financiero siga intacto. Los recibos restaurados son de consulta.

## Consultas especializadas

| Área | Pregunta de ejemplo | Qué devuelve |
| --- | --- | --- |
| Prestaciones | ¿Cuánto me deben por horas extra? ¿Cuántos días de vacaciones tengo? | Estimaciones de horas extra por tipo, vacaciones, cesantías e intereses, liquidación y salario neto. Pide datos cuando faltan. |
| Tarjetas | ¿Cuándo corta mi tarjeta? | Fechas de corte y pago según la configuración de cada tarjeta. |
| Quincena y colchón | ¿Cómo cerré la quincena? ¿Cuánto tengo en mi colchón? | Último ciclo cerrado, colchón configurado y riesgo de quedar por debajo en la proyección. |
| Recurrencias | ¿Qué suscripciones tengo? ¿Hay movimientos recurrentes? | Distingue reglas activas y patrones detectados en movimientos. |
| Deudas | ¿Qué deuda debería pagar primero? Simula un abono de 200 mil a Nu. | Orden de pago por avalancha o bola de nieve y efecto estimado de abonos. |
| Créditos | Compara créditos de 5 millones al 18% y al 22% a 24 meses. | Una o dos ofertas con el mismo capital, tasas efectivas anuales, plazos de 1 a 120 meses y sin cargos adicionales. |
| Escenarios | ¿Qué pasa si se retrasa mi salario 7 días? | Proyección a 90 días. También permite simular un cambio de monto o la suspensión de una regla. |

## Borradores y confirmación

- **Ingreso extraordinario.** «Reparte un millón, 200 mil a la deuda y 300 mil a la meta». El formulario admite una deuda y una meta. El resto queda en la cuenta operativa. Si hay dudas sobre el destino, revisarlo antes de confirmar.
- **Metas.** «Crea una meta llamada Café por 2 millones al 30/04/2027», «Cambia la meta Viaje a 3 millones» o «Renombra mi meta Viaje a Perú». Las metas vinculadas a obligaciones de la moto se editan desde Mi moto.

La consulta prepara un borrador. El usuario puede corregirlo o descartarlo en el formulario. Restaurar el historial recupera la pregunta y su selección sin ejecutar operaciones. Los pagos desde bolsillos, el cambio de vencimientos y la gestión de documentos permanecen en sus pantallas.

## Verificación reproducible

Las [pruebas de herramientas](../src/domain/chat/__tests__/toolConversation.test.ts) cubren la clasificación con contexto previo, las propuestas de cambio y la ausencia de registros accidentales.

Ejecutar `bun test src/domain/chat src/screens/assistant src/storage/__tests__/chatHistoryRepository.test.ts src/navigation/__tests__/assistantStarters.test.ts`. El escenario de [Mi moto](../src/domain/chat/__tests__/vehicleAnswer.test.ts) separa los $162.393 del próximo cobro de los $50.000 habituales. Las [pruebas de conversación](../src/domain/chat/__tests__/savingsConversation.test.ts) cubren cambios de documento, consulta de otro periodo, simulación de un cobro antes y transición a un registro nuevo.
