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

## Composición de respuestas

### Preguntas compuestas

Una pregunta con dos a cuatro consultas independientes genera un único turno y una tarjeta. El intérprete produce una consulta `compound` con una lista `queries`. El motor evalúa cada consulta con el mismo estado, fecha y proyección. `queryFacts.ts` extrae cifras, filas y avisos. `compound.ts` elige los bloques según los datos disponibles y registra las fuentes de cada uno (`query.1` a `query.4`).

- «¿Cuánto tengo y cuánto puedo gastar?» destaca el disponible, agrupa saldo y límite diario en una cuadrícula y muestra las deducciones una vez. El bloque `metricGrid` usa `inputs: ["query.1", "query.2"]`.
- «¿Cuánto gasté en comida y cuánto en transporte el mes pasado?» compara los importes con barras. Si cada parte especifica fechas diferentes, conserva ambas.
- «¿Cuánto gasté y recibí este mes?» permite calcular ingresos menos gastos cuando ambos totales corresponden al mismo período pagado, sin filtros, medidas derivadas ni omisiones.
- «¿Cuánto debo y cuánto me deben?» compara ambos saldos y muestra la próxima cuota y el primer cobro disponible.

La receta solo admite los bloques y referencias del turno. Las cifras provienen de los resultados. Los avisos y aclaraciones se muestran en la tarjeta y se puede abrir un detalle de solo lectura a la vez. Un seguimiento como «¿y el mes pasado?» se refiere a la última consulta en el orden original. Recuperar el turno completo reconstruye la composición. Más de cuatro consultas generan una aclaración. Las comparaciones explícitas, las operaciones de registro y las herramientas conservan sus flujos específicos.

La prueba `argent e2e run assistant-compound --device <serial>` parte de Hoy con datos de ejemplo.

### Contrato de presentación

El motor calcula `ChatAnswer`. Cada vez que se monta una tarjeta, `AnswerCard` resuelve su vista y compone una receta con los datos disponibles y las capacidades de la sesión. El historial conserva la consulta y vuelve a calcular la respuesta al abrirla. Las simulaciones locales se reinician al reconstruir la tarjeta.

Por ejemplo, la consulta «¿Cómo se reparte mi salario?» produce esta presentación.

```json
{
  "version": 1,
  "view": "answer.metric.income_split",
  "blocks": [
    { "type": "financialHero", "source": "income.monthly" },
    { "type": "shareBar", "source": "income.distribution" },
    { "type": "breakdownList", "source": "income.rows" },
    { "type": "surplus", "source": "income.surplus" }
  ]
}
```

Cada fuente se resuelve dentro de la tarjeta con los datos del turno. La barra y las filas comparten el estado de la simulación. La receta admite reordenar bloques, omitir la barra o los atajos y presentar en lista una cuadrícula de filas de métricas. La selección de saldo va primero y las acciones van al final. Los controles especializados, como el simulador de compra, usan `answer.native`.

Para generar el catálogo completo, ejecuta `bun run assistant:schema > assistant.schema.json`. Para un turno concreto usa el esquema reducido.

```ts
import { resolveAnswerView, resolvePresentation } from '../src/domain/assistantViews'
import { presentationSchema } from '../src/domain/assistantViews/schema'

const view = resolveAnswerView(answer)
const recipe = resolvePresentation(view, capabilities)
const schema = presentationSchema(recipe)
const presentation = resolvePresentation(view, capabilities, proposal)
```

El esquema general describe las combinaciones posibles. Valida siempre la propuesta contra la receta del turno. Si falla una fuente, una versión, el orden obligatorio o la forma del objeto, se usa la receta completa del turno. Los importes, rutas, funciones y parámetros de operaciones quedan fuera del contrato. Los metadatos `x-session-actions` del esquema general documentan acciones que la sesión puede habilitar. Una propuesta no puede invocarlas.

Para añadir una vista, define su variante de respuesta, registra la receta y completa los registros de renderizado y previsualización. Si requiere una fuente nueva, declara el par bloque y fuente en `presentationSpec.ts`, añade la regla en `presentation.ts` y conecta el contenido en el componente dueño de los datos. Para una consulta nueva revisa también la normalización del historial, su clave de deduplicación y las pruebas de ida y vuelta.

## Verificación reproducible

Las [pruebas de herramientas](../src/domain/chat/__tests__/toolConversation.test.ts) cubren la clasificación con contexto previo, las propuestas de cambio y la ausencia de registros accidentales.

Ejecutar `bun test src/domain/chat src/screens/assistant src/storage/__tests__/chatHistoryRepository.test.ts src/navigation/__tests__/assistantStarters.test.ts`. El escenario de [Mi moto](../src/domain/chat/__tests__/vehicleAnswer.test.ts) separa los $162.393 del próximo cobro de los $50.000 habituales. Las [pruebas de conversación](../src/domain/chat/__tests__/savingsConversation.test.ts) cubren cambios de documento, consulta de otro periodo, simulación de un cobro antes y transición a un registro nuevo.
