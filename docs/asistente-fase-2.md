# Asistente · Fase 2: consultas, tarjetas y gráficas

> Estado: planificado · 2026-12-04 · Base: commit `fbc1430` (fase 1 + fundamentos de historial).
> Motor actual: `src/domain/chat/` y `src/domain/ledger.ts`. UI actual: `src/screens/assistant/`.
>
> **Fase 1.5 cerrada (commit `fbc1430`):** esquema v2 con ledger append-only. Pagos, cobros,
> cuotas, transferencias, rendimientos y reconciliaciones tienen fecha efectiva y sobreviven al
> borrado de la regla. La migración v1→v2 rellena el ledger con `estimatedDate` cuando la fecha real
> no existe.
>
> **Cambio de semántica:** las preguntas en pasado responden por defecto con **hechos pagados**
> (ledger). Las preguntas de compromiso responden con **planes registrados** (proyección). Cuando el
> período tiene ambas cosas, la tarjeta muestra la segunda cifra aparte; nunca se suman en silencio.
>
> **Fase 2.2 implementada:** tendencia mensual, pestañas pagado/registrado en el desglose,
> minigráfica nativa de proyección y deep link con filtros a Línea temporal.
>
> **Fase 2.3 implementada:** seguimientos («y el mes pasado», «y en comida», «solo lo pagado»,
> «y los pendientes», «muéstrame los movimientos»), comparación con período anterior o mismo
> período del año pasado (delta y porcentaje) y listas de movimientos pagados/registrados.
>
> **Fase 2.4 implementada:** fecha efectiva y programada en eventos, «Marcar pagado» desde el
> recibo y desde filas registradas (con refresco y undo), «cuánto rendí» desde `yield_accrual` y
> `TurnRow` memoizado.

## 1. Objetivo

Convertir el asistente de «solo registro» en un asistente que **responde** preguntas sobre el
dinero con datos reales de la app, sin backend, sin LLM y sin cálculos de dinero en la UI.

Al cerrar la fase 2, el asistente debe poder responder, como mínimo:

- «¿cuánto tengo?» → saldo real por bolsillo.
- «¿cuánto gasté este mes?» / «¿cuánto ingresé la semana pasada?» → total del período.
- «¿en qué gasté este mes?» → desglose por categoría.
- «¿cómo voy?» / «¿cómo termino el mes?» → proyección, punto más bajo y alerta de piso.
- «¿qué pagos vienen?» → próximos pagos programados.
- «¿cuánto debo?» → deuda total y por deuda.
- «¿quién me debe?» / «¿cuánto me deben?» → cuentas por cobrar pendientes.
- Seguimientos: «y el mes pasado», «y en comida», «compáralo con el mes anterior».
- Gráficas: tendencia mensual y minigráfica de proyección.

La respuesta por defecto depende del tiempo verbal: **«gasté / ingresé / recibí / pagué»** usa el
ledger pagado; **«tengo que pagar / qué viene / cómo voy»** usa la proyección. Si el período tiene
movimientos registrados sin pagar, se muestran como línea secundaria con la opción de incluirlos.

## 2. Principios

1. **Determinista y auditable.** Cada respuesta sale de una función pura y tiene una fuente
   identificable. Nada de inferencias opacas.
2. **Nunca inventar.** Si falta un dato o el dato no existe, la respuesta es una aclaración, no un
   cero falso.
3. **La UI no calcula dinero.** Las tarjetas reciben montos, filas y etiquetas ya resueltos.
4. **Respuesta congelada.** La respuesta se calcula al enviar y se guarda en el turno. No se
   recalcula al cambiar el estado ni al hacer scroll.
5. **Pagado y registrado son distintos.** «Pagado» es lo que ya salió de la cuenta (ledger);
   «registrado» es lo que el usuario anotó o programó (proyección). Una respuesta usa una sola
   fuente para su cifra principal y muestra la otra aparte si aporta contexto.
6. **Cada frase nueva que falle se convierte en test** antes de tocar el parser.
7. **La acción dice lo que hace.** «Registrar y pagar» mueve caja; «Registrar» solo crea el plan.
   El botón nunca es ambiguo y el saldo no cambia sin una acción explícita.

## 3. Semántica de datos (lo más importante)

La app ya tiene dos fuentes: el ledger de hechos (v2) y la proyección de planes. La fase 2 elige
una según el tiempo verbal y muestra la otra como contexto, sin mezclarlas.

| Pregunta                                    | Fuente por defecto                                                                | Precisión                                           |
| ------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------- |
| Saldo actual                                | `state.pockets.operatingBalance` + `remuneratedBalance`                           | Exacta.                                             |
| Deuda total                                 | `sum(max(0, debt.balance))` de deudas activas                                     | Exacta.                                             |
| Por cobrar                                  | `sum(receivable.amount)` no cobradas                                              | Exacta.                                             |
| Próximos pagos                              | Proyección desde hoy, eventos no pagados                                          | Exacta como proyección.                             |
| Cómo voy / fin de mes                       | Proyección desde hoy hasta el fin del período                                     | Exacta como proyección.                             |
| Gastos/ingresos **pagados** en un rango     | `state.ledger` con `effectiveDateISO` en el rango                                 | Exacta como hecho.                                  |
| Gastos/ingresos **registrados** en un rango | Proyección con `startDateISO = inicio del rango`, filtrada por `scheduledDateISO` | Incluye pendientes; se etiqueta.                    |
| Pagos de deuda históricos                   | `ledger` (`debt_payment`)                                                         | Exacta como hecho; la proyección solo va al futuro. |
| Cobros históricos                           | `ledger` (`receivable_collection`) con `collectedAtISO`                           | Exacta desde v2; los v1 se marcan estimados.        |
| Rendimientos históricos                     | `ledger` (`yield_accrual`)                                                        | Exacta desde v2.                                    |
| Transferencias                              | `state.transfers` y `ledger` (`pocket_transfer`)                                  | Se excluyen de gasto/ingreso.                       |

**Regla de selección:** el verbo manda. Pasado («gasté», «recibí», «pagué») → `scope: 'paid'`.
Compromiso («tengo que pagar», «qué viene», «cómo voy») → `scope: 'registered'`. Si el usuario
dice «anotado», «registrado» o «incluye pendientes» → `scope: 'all'`, con desglose visible.

### 3.1 Regla de oro para rangos

Hay dos filtros distintos y no se mezclan:

- **Ledger (pagado):** filtrar por `effectiveDateISO`. Es la fecha real del hecho, incluida la
  fecha de pago o cobro. No usar `amount` para decidir el rango.
- **Proyección (registrado):** filtrar por `scheduledDateISO`. `projectCashFlow` recorta
  `dateISO` al inicio del rango, así que `dateISO` no sirve para decidir si un evento pertenece al
  período.

Los saldos de `points`/`balanceAfter` de una proyección con inicio en el pasado **no son
históricos**: la proyección arranca con el saldo de hoy. Para consultas pasadas solo se usan los
eventos y sus montos, nunca el saldo resultante.

### 3.2 Deudas: pagado vs. registrado

La proyección de deudas se regenera desde el saldo actual, así que no sirve para reconstruir pagos
pasados con abonos extra o montos modificados. Regla:

- `scope: 'paid'` → `ledger` (`debt_payment`), que a su vez refleja `debt.payments` reales.
- `scope: 'registered'` → proyección desde hoy; solo representa cuotas futuras.
- Nunca se suman una cuota pagada del ledger con la misma cuota regenerada por la proyección.

Así no se duplican cuotas ni se inventa un historial.

### 3.3 Reglas y movimientos rápidos

Un movimiento creado por el chat nace como regla. Según la acción elegida se queda como plan
(«Solo registrar») o se marca pagado en el mismo paso («Registrar y pagar»). Con la nueva semántica:

- La respuesta a «¿cuánto gasté?» usa **solo el ledger pagado**.
- Si en el período hay reglas registradas sin pagar, la tarjeta agrega una línea secundaria
  «Registrado sin pagar: $X (N)» y un chip «Incluir pendientes».
- El chat detecta el tiempo verbal: «gasté» ofrece **«Registrar y pagar»** como acción principal;
  «pagaré» o «tengo que pagar» ofrece «Registrar». «Solo registrar» queda como opción secundaria.
- Si el usuario elige «Solo registrar», el recibo dice «Quedó pendiente de pago» y ofrece
  «Marcar pagado».
- No se marca pagado sin que el usuario elija esa acción: cambiar el saldo sigue siendo explícito.

Así el registro recién creado no desaparece de la conversación, pero tampoco se presenta como dinero
ya debilitado.

### 3.4 Exclusiones

- Transferencias entre bolsillos: no son gasto ni ingreso.
- Rendimientos: no son ingreso ordinario; se muestran aparte si aportan contexto.
- Cobros v1 sin `collectedAtISO`: se marcan `estimatedDate` y no se presentan como fecha exacta.
- Eventos con `historicalAmountUnknown`: se cuentan como «monto desconocido», nunca como 0.
- Ajustes de reconciliación y saldo inicial: nunca entran en gasto/ingreso.

## 4. Contratos

### 4.1 Consulta

```ts
export type QueryPeriodId =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'last_year'
  | 'next_7_days'
  | 'next_30_days'
  | 'all_time'
  | 'custom'

export interface QueryPeriod {
  id: QueryPeriodId
  startISO: string
  /** Para períodos en curso se recorta a hoy en consultas de gasto. */
  endISO: string
  /** Etiqueta ya humanizada: «Diciembre», «1–15 dic», «Últimos 30 días». */
  label: string
  /** 'past' | 'current' | 'future' orienta el alcance por defecto. */
  direction: 'past' | 'current' | 'future'
}

export type QueryKind =
  | 'movements'
  | 'breakdown'
  | 'balance'
  | 'projection'
  | 'upcoming'
  | 'debts'
  | 'receivables'

export interface QuerySpec {
  kind: QueryKind
  period?: QueryPeriod
  movementKind?: 'income' | 'expense'
  category?: string
  pocketId?: 'operating' | 'remunerated'
  /** Solo para 'upcoming' y 'projection'. */
  horizonDays?: number
  grouping?: 'none' | 'category' | 'month'
  /**
   * 'paid' lee el ledger; 'registered' lee la proyección; 'all' muestra ambos
   * desglosados. Por defecto lo decide el tiempo verbal.
   */
  scope?: 'paid' | 'registered' | 'all'
  compare?: 'previous_period' | 'same_period_last_year'
}
```

`QuerySpec` se agrega a `ParseResult` como campo opcional. `interpretChatMessage` lo resuelve y
devuelve también la respuesta:

```ts
export interface Interpretation {
  parsed: ParseResult
  candidates: ChatCandidate[]
  query?: QuerySpec
  answer?: ChatAnswer
}
```

### 4.2 Respuesta

```ts
export type ChatAnswer =
  | {
      kind: 'metric'
      title: string // «Gastos»
      overline: string // «Diciembre · 1–4 dic»
      amount: number
      caption: string // «5 movimientos pagados»
      /** Cifra complementaria, nunca sumada a amount. */
      secondary?: {
        label: string // «Registrado sin pagar»
        amount: number
        caption?: string // «2 movimientos»
      }
      footnote?: string // «No incluye transferencias ni rendimientos»
      filter: AnswerFilter
    }
  | {
      kind: 'breakdown'
      title: string
      total: number
      scope: 'paid' | 'registered' | 'all'
      rows: Array<{ label: string; amount: number; share: number; filter: AnswerFilter }>
      caption: string
      footnote?: string
    }
  | {
      kind: 'events'
      title: string
      events: AnswerEvent[]
      total?: number
      hasMore: boolean
      filter: AnswerFilter
    }
  | {
      kind: 'projection'
      title: string
      endBalance: number
      endDateISO: string
      lowest: { dateISO: string; total: number }
      points: Array<{ dateISO: string; total: number }>
      breaches: number
      caption: string
    }
  | {
      kind: 'debts'
      title: string
      total: number
      rows: Array<{ debtId: string; name: string; balance: number; monthlyPayment: number }>
      nextPayment?: { dateISO: string; amount: number; debtName: string }
      caption: string
    }
  | {
      kind: 'receivables'
      title: string
      total: number
      rows: Array<{
        receivableId: string
        debtor: string
        title: string
        amount: number
        expectedDateISO: string
      }>
      caption: string
    }
  | {
      kind: 'clarify'
      title: string
      body: string
      suggestions: Array<{ label: string; patch: Partial<QuerySpec> }>
    }

export interface AnswerFilter {
  kind?: 'income' | 'expense'
  period?: { startISO: string; endISO: string }
  category?: string
  pocketId?: 'operating' | 'remunerated'
  source?: 'ledger' | 'rule' | 'debt' | 'receivable'
  scope?: 'paid' | 'registered' | 'all'
}

export interface AnswerEvent {
  key: string
  /** Fecha efectiva si es pagado; fecha programada si es registrado. */
  dateISO: string
  title: string
  category: string
  amount: number
  kind: 'income' | 'expense'
  source: 'ledger' | 'rule' | 'debt' | 'receivable'
  recordStatus: 'paid' | 'pending'
  /** La fecha real no se conoce; se muestra como estimada. */
  estimatedDate?: boolean
  /** El monto histórico no se conoce; no se suma. */
  unknownAmount: boolean
}
```

### 4.3 Libro de consulta

```ts
// src/domain/chat/query/ledger.ts
export interface QueryLedgerEntry extends AnswerEvent {
  /** + ingreso, - gasto, 0 transferencia/apertura. */
  signedAmount: number
  /** Solo en scope 'paid': fila del ledger que originó el evento. */
  ledgerEntryId?: string
}

export interface QueryLedger {
  startISO: string
  endISO: string
  scope: 'paid' | 'registered' | 'all'
  entries: QueryLedgerEntry[]
  /** Lo que se dejó fuera y por qué. */
  omissions: {
    transfers: number
    yields: number
    estimatedDates: number
    unknownAmounts: number
  }
}

export function buildQueryLedger(
  state: FinancialState,
  startISO: string,
  endISO: string,
  scope: 'paid' | 'registered' | 'all',
  todayISO: string,
): QueryLedger
```

`buildQueryLedger` es la única puerta para agregar movimientos:

- `scope: 'paid'` lee `state.ledger` y filtra por `effectiveDateISO`. Excluye apertura, ajustes,
  transferencias y rendimientos del gasto/ingreso; los rendimientos se exponen aparte.
- `scope: 'registered'` hace **una** proyección desde `startISO` y filtra por
  `scheduledDateISO`; las deudas usan la proyección solo desde hoy.
- `scope: 'all'` devuelve ambas listas por separado, nunca una suma única.

La UI decide qué cifra es principal y muestra la otra con `secondary` o con pestañas.

## 5. Fases de implementación

### 2.1 Consultas base (núcleo)

**Motor**

- `query/period.ts`: `parseQueryPeriod(text, todayISO)` con:
  - hoy, ayer, esta semana, semana pasada, este mes, mes pasado, este año, año pasado;
  - últimos 7/30 días, próximos 7/30 días;
  - nombres de mes («en noviembre»), rangos explícitos («del 1 al 15 de diciembre»);
  - `direction` y etiqueta humanizada;
  - **endISO recortado a hoy** para períodos en curso en consultas de gasto.
- `query/ledger.ts`: `buildQueryLedger` con `paid` (ledger v2), `registered`
  (proyección) y `all` (ambas listas separadas).
- `query/engine.ts`: `buildAnswer(spec, state, todayISO, projection)` para:
  - `movements` (cifra principal pagada, secundaria registrada, footnote de exclusiones);
  - `breakdown` (por categoría dentro del alcance elegido);
  - `balance` (total y bolsillos);
  - `debts` (total, filas, próximo pago);
  - `receivables` (total, filas);
  - `upcoming` (próximos 30 días, agrupados por fecha).
- `parse.ts`: producir `querySpec` para los intents `query_*` existentes.
- `interpret.ts`: devolver `query` y `answer`.
- `chatSessionCopy.ts`: retirar la nota «todavía no puedo consultar» para los intents soportados.
- `state/chatActions.ts`: ejecución combinada `create_movement` + pago en un solo paso, con undo
  compuesto (desmarcar pago y borrar la regla). Debe ser atómica: la caja se mueve una sola vez.

**Parser**

- Derivar `movementKind` del verbo («gasté», «pagué», «compré» vs. «recibí», «ingresé», «cobré»)
  cuando el léxico no lo marque.
- Derivar `category` de `entities.categories` para «en comida», «en transporte».
- Derivar `pocketId` de «en la remunerada».
- Derivar el alcance por tiempo verbal:
  - «gasté», «ingresé», «recibí», «pagué», «cobré» → `scope: 'paid'` y acción principal
    «Registrar y pagar»;
  - «tengo que pagar», «voy a gastar», «qué viene», «cómo voy» → `scope: 'registered'` y acción
    «Registrar»;
  - «anotado», «registrado», «incluye pendientes» → `scope: 'all'`.
- Guardas contra falsos positivos:
  - «debo pagar el arriendo» no es `query_debts`;
  - «tengo que pagar» no es `query_movements`;
  - «me deben pagar» sí es `query_receivables`;
  - «cuánto gasté» con monto («gasté 50 mil») sigue siendo registro, no consulta.

**UI**

- `AnswerCard` como turno `answer` en `useChatSession`.
- Tarjetas: `MetricAnswerCard`, `DebtsAnswerCard`, `ReceivablesAnswerCard`, `EventsAnswerCard`,
  `ClarifyAnswerCard`.
- `MetricAnswerCard` muestra la cifra principal con su etiqueta («Pagado» o «Registrado») y, si
  existe, la línea secundaria con chip «Incluir pendientes» / «Ver solo pagados».
- Vista previa en vivo: mientras se escribe una consulta, una tarjeta compacta muestra el total
  («Este mes · −$1.234.000») y el botón «Responder». Se descarta al cambiar de intención.
- La respuesta se guarda congelada en el turno.

**Criterios de aceptación**

- 8 preguntas canónicas responden con montos correctos contra un estado de prueba.
- «cuánto gasté este mes» usa solo pagos del ledger; si hay pendientes, muestra «Registrado sin
  pagar» aparte y el chip para incluirlos.
- «gasté 50 mil» ofrece «Registrar y pagar»; si se elige, aparece en la cifra pagada. Con «Solo
  registrar», aparece como pendiente hasta que el usuario lo marque.
- El undo de «Registrar y pagar» revierte el pago y elimina la regla, sin dejar asientos huérfanos.
- «tengo que pagar este mes» usa la proyección registrada.
- «cuánto gasté» sin datos responde «No hay gastos pagados en diciembre» + chips, no `$0` a secas.
- Ninguna consulta muta el estado.
- Tests de período, ledger pagado/registrado y motor; typecheck y Biome limpios.

### 2.2 Desglose, gráficas y detalle

- `breakdown`: agrupar por categoría dentro del alcance elegido (pagado por defecto), ordenar
  descendente, top 5 + «Otros», barras nativas. Si hay pendientes, ofrecer pestaña «Registrado».
- `ChatBarChart`: barras con `View` (sin TGFX) para tendencia de 6–12 meses; etiquetas accesibles.
  La serie por defecto es pagada y se puede cambiar a registrada.
- `ChatProjectionSparkline`: componente TGFX ligero, sin gestos, con puntos arbitrarios (no reutilizar
  el tipado `90 | 365` de `ProjectionChart`).
- Tarjeta de proyección: saldo al final, punto más bajo, alerta de piso y minigráfica.
- `EventsAnswerCard`: top 5 y «Ver todos» que **expande en la misma tarjeta**; no navega.
- Deep link opcional: «Abrir en Línea temporal» con filtros. Requiere validar navegación anidada de
  NitroUI 0.3.0; si no funciona, se queda la expansión inline.

**Criterios**

- «en qué gasté» devuelve categorías correctas y suma 100 %.
- La tendencia mensual pagada no mezcla planes; la registrada se muestra aparte.
- Ninguna serie suma ledger + proyección de la misma cuota.
- La gráfica no bloquea el scroll ni dispara el warning de la `List`.
- Breakpoint de rendimiento: respuesta completa < 8 ms en un estado de 200 reglas.

### 2.3 Seguimiento y comparaciones

- `lastQuery` en la sesión; una frase que sea solo período, categoría o tipo se aplica a la última
  consulta:
  - «y el mes pasado», «y esta semana», «y ayer»;
  - «y en comida», «solo transporte»;
  - «y los ingresos»;
  - «solo lo pagado» / «incluye pendientes» / «y los pendientes»;
  - «compáralo con el mes anterior» → respuesta de comparación con delta y porcentaje.
- Chips de aclaración que parchean la consulta y vuelven a responder.
- «Muéstrame los movimientos» → `events`; «gráfica» → tendencia.
- Regla dura: un fragmento con monto o verbo de registro nunca se trata como seguimiento.
- «Actualizar respuesta» opcional para respuestas obsoletas.

**Criterios**

- «cuánto gasté este mes» → «y el mes pasado» conserva categoría y alcance pagado.
- «y los pendientes» cambia el alcance a registrado sin perder el período.
- «gasté 50 mil» después de una consulta no se convierte en seguimiento.
- Comparación correcta con período anterior y mismo período del año pasado.

### 2.4 Acciones, fechas reales y endurecimiento

- Mostrar la fecha real de pago/cobro (`paidAtISO`, `collectedAtISO`) en las filas de eventos;
  si es estimada, marcarla.
- Acción «Marcar pagado» desde el recibo del chat y desde una tarjeta de movimientos registrados,
  reutilizando `toggleOccurrencePaid`; la consulta se puede refrescar.
- Responder «cuánto rendí» usando `yield_accrual` del ledger.
- E2E Argent repetible:
  - registro → recibo → marcar pagado → consulta pagada;
  - consulta pagada → chip «incluir pendientes» → cifra secundaria;
  - consulta → tarjeta → expandir;
  - consulta → seguimiento;
  - consulta ambigua → chips.
- Perfilado de la `List` en release; memoizar `TurnRow` y congelar respuestas.
- Documentar en `.agents/project-map.md` y `.agents/design-system.md`.

## 6. UI y estados

- **Vacío:** la intro actual; añadir ejemplos de consulta («¿cuánto gasté este mes?»).
- **Vista previa:** tarjeta compacta con total y «Responder»; sin spinner, el cálculo es síncrono.
- **Respondida:** tarjeta con overline, monto, caption, footnote y acciones. La etiqueta dice
  «Pagado» o «Registrado»; la cifra secundaria va separada y con su propio chip.
- **Aclaración:** título, cuerpo y chips («Este mes», «El mes pasado», «Solo comida», «Incluir
  pendientes»).
- **Sin datos:** no mostrar `$0` seco; distinguir «No hay gastos pagados» de «Hay $X registrados
  sin pagar» y ofrecer el chip para cambiar de alcance.
- **Error de proyección:** nota honesta; no mostrar números parciales.
- **Accesibilidad:** cada tarjeta con un solo `accessibilityLabel` que resuma monto y período; las
  barras con etiqueta textual.
- **Tema:** tokens existentes; nada de colores nuevos fuera de `tokens.ts`.

## 7. Pruebas

- `period.test.ts`: hoy, ayer, semana ISO, mes, año, rangos, meses por nombre, recorte a hoy,
  direcciones, textos ambiguos.
- `query/ledger.test.ts`: pagado vs. registrado, cuota real vs. proyectada, transfers y yields
  excluidos, `estimatedDate`, `historicalAmountUnknown`, rango por `effectiveDateISO` y por
  `scheduledDateISO`, sin doble conteo.
- `engine.test.ts`: totales, secundaria de pendientes, desglose por alcance, saldo, deudas,
  cobros, próximos, proyección, vacíos.
- `queryParse.test.ts`: frases canónicas y adversariales; tiempo verbal → alcance; «debo pagar»,
  «tengo que pagar», «me deben pagar», montos que no son períodos, «3 meses» como rango.
- `followUp.test.ts`: período/categoría/tipo, comparaciones, no secuestro de registros.
- `fuzz`: consultas aleatorias no lanzan, no producen `NaN` ni montos negativos donde no toca.
- E2E Argent: un YAML por flujo crítico.
- Rendimiento: benchmark de `interpretChatMessage` con consulta y de `buildAnswer`.

## 8. Riesgos y mitigaciones

| Riesgo                                              | Mitigación                                                                         |
| --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Fechas v1 estimadas                                 | Marcar `estimatedDate`; no presentarlas como exactas.                              |
| Deuda retrodicha por la proyección                  | Pagado desde ledger; registrado solo desde hoy.                                    |
| Eventos recortados al inicio del rango              | Ledger por `effectiveDateISO`; proyección por `scheduledDateISO`.                  |
| Reglas recurrentes inflan el pasado                 | Solo aparecen en alcance registrado, nunca en la cifra pagada.                     |
| Movimiento del chat sin pagar no aparece en «gasté» | Línea secundaria «Registrado sin pagar» + acción «Marcar pagado».                  |
| Sumar pagado + registrado                           | `scope` único por cifra; `all` devuelve listas separadas.                          |
| Costo de la vista previa                            | Debounce, caché por `(spec, scope, stateRevision)`, respuesta congelada al enviar. |
| Warning de la `List`                                | Filas memoizadas, respuestas congeladas, perfilado release.                        |
| Deep link entre tabs                                | Spike de navegación anidada; fallback inline.                                      |
| Falsos positivos («debo pagar»)                     | Guardas gramaticales + corpus adversarial.                                         |

## 9. Decisiones

1. **Semántica histórica (confirmada):** pagado como cifra principal en pasado; registrado como
   cifra principal en compromisos; la otra cifra se muestra aparte y nunca se suma.
2. **Período por defecto:** este mes hasta hoy para «gasté/ingresé»; 30 días para «qué viene»; todo
   para deudas y cobros.
3. **Vista previa en vivo:** sí, total compacto con su alcance («Pagado» / «Registrado»); la
   respuesta completa se calcula al enviar.
4. **Detalle (confirmada):** expansión inline en 2.1; deep link a Línea temporal en 2.2 solo si
   la navegación anidada de NitroUI lo permite. Si no, queda la expansión inline.
5. **Gráficas:** barras nativas para tendencia; TGFX ligero solo para la minigráfica de proyección.
6. **Quincena:** opcional en 2.3 como período calendario (1–15 / 16–fin de mes), con etiqueta
   explícita; no cambiar el modelo de datos.
7. **Alcance 2.1:** sin comparaciones ni follow-ups; sí `scope` pagado/registrado, cifra
   secundaria de pendientes y consultas base con tarjetas.
8. **Registro en pasado (confirmada):** un borrador con verbo pasado ofrece «Registrar y pagar» como
   acción principal; «Solo registrar» queda secundaria y el recibo ofrece «Marcar pagado».

## 10. Definición de terminado (fase 2 completa)

- Todas las preguntas del §1 responden con tarjeta y datos correctos.
- Pagado y registrado nunca se suman en una misma cifra; la etiqueta y la cifra secundaria son
  visibles.
- Seguimientos y comparaciones funcionan sin secuestrar registros y conservan el alcance.
- Gráficas de tendencia y proyección integradas y accesibles.
- Tests unitarios, adversariales, fuzz y e2e en verde.
- `bun test`, `bun run typecheck` y Biome limpios en lo tocado.
- QA en dispositivo de los flujos críticos.
- `.agents/project-map.md` actualizado con `query/`, tarjetas y rutas.
