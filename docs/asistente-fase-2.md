# Asistente · Fase 2: consultas, tarjetas y gráficas

> Estado: planificado · 2026-12-04 · Base: commit `692d874` (fase 1 cerrada).
> Motor actual: `src/domain/chat/`. UI actual: `src/screens/assistant/`.
>
> **Actualización (fase 1.5 implementada):** el esquema v2 y el ledger append-only ya registran
> pagos de reglas, cobros, cuotas, transferencias, rendimientos y reconciliaciones con fecha
> efectiva. Las consultas históricas pueden leer hechos exactos; «registrado» sigue disponible
> proyectando los planes. La migración v1→v2 rellena el ledger con `estimatedDate` cuando la fecha
> real no existe.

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

## 2. Principios

1. **Determinista y auditable.** Cada respuesta sale de una función pura y tiene una fuente
   identificable. Nada de inferencias opacas.
2. **Nunca inventar.** Si falta un dato o el dato no existe, la respuesta es una aclaración, no un
   cero falso.
3. **La UI no calcula dinero.** Las tarjetas reciben montos, filas y etiquetas ya resueltos.
4. **Respuesta congelada.** La respuesta se calcula al enviar y se guarda en el turno. No se
   recalcula al cambiar el estado ni al hacer scroll.
5. **Semántica explícita.** «Registrado» (lo que el usuario anotó o programó) no es lo mismo que
   «pagado» (lo que ya salió de la cuenta). La tarjeta lo dice.
6. **Cada frase nueva que falle se convierte en test** antes de tocar el parser.

## 3. Semántica de datos (lo más importante)

La app no tiene un libro de caja con fecha de pago para todo. La fase 2 debe responder con lo que
realmente existe y ser honesta con lo que no.

| Pregunta | Fuente | Precisión |
| --- | --- | --- |
| Saldo actual | `state.pockets.operatingBalance` + `remuneratedBalance` | Exacta. |
| Deuda total | `sum(max(0, debt.balance))` de deudas activas | Exacta. |
| Por cobrar | `sum(receivable.amount)` no cobradas | Exacta. |
| Próximos pagos | Proyección desde hoy, eventos no pagados | Exacta como proyección. |
| Cómo voy / fin de mes | Proyección desde hoy hasta el fin del período | Exacta como proyección. |
| Gastos/ingresos pagados en un rango | `state.ledger` con `effectiveDateISO` en el rango | Exacta como hecho. |
| Gastos/ingresos «registrados» en un rango | Proyección con `startDateISO = inicio del rango`, filtrada por `scheduledDateISO` | Incluye pendientes; se etiqueta. |
| Pagos de deuda históricos | `ledger` (`debt_payment`) y `debt.payments` | Exacta como registro. |
| Cobros históricos | `ledger` (`receivable_collection`) con `collectedAtISO` | Exacta desde v2; los v1 se marcan estimados. |
| Rendimientos históricos | `ledger` (`yield_accrual`) | Exacta desde v2; antes se omitía. |
| Transferencias | `state.transfers` y `ledger` (`pocket_transfer`) | Se excluyen de gasto/ingreso. |

### 3.1 Regla de oro para rangos

`projectCashFlow` recorta al inicio del rango cualquier evento anterior (`effectiveDateISO`), pero
conserva `scheduledDateISO`. Por eso **todo filtro de rango usa `scheduledDateISO`**, nunca
`dateISO`. Si se filtra por `dateISO`, un pago de noviembre aparece en diciembre.

Los saldos de `points`/`balanceAfter` de una proyección con inicio en el pasado **no son
históricos**: la proyección arranca con el saldo de hoy. Para consultas pasadas solo se usan los
eventos y sus montos, nunca el saldo resultante.

### 3.2 Deudas: registro vs. proyección

La proyección de deudas se regenera desde el saldo actual, así que no sirve para reconstruir pagos
pasados con abonos extra o montos modificados. Regla:

- Fechas **hasta hoy** → `debt.payments` reales.
- Fechas **después de hoy** → proyección programada.

Así no se duplican cuotas ni se inventa un historial.

### 3.3 Reglas y movimientos rápidos

Un movimiento creado por el chat es una regla, no un pago: la app lo trata como flujo comprometido.
Por eso «gasté 45 mil» aparece en el total del mes aunque no esté marcado como pagado. La tarjeta
muestra «N pendientes» y una nota «Incluye movimientos programados». No se presenta como dinero ya
debilitado.

### 3.4 Exclusiones

- Transferencias entre bolsillos: no son gasto ni ingreso.
- Rendimientos: no son ingreso ordinario; se muestran aparte si aportan contexto.
- Cuentas por cobrar ya cobradas: no se pueden fechar; se omiten del histórico y se avisa.
- Eventos con `historicalAmountUnknown`: se cuentan como «monto desconocido», nunca como 0.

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
  /** 'past' | 'current' | 'future' decide registro vs. proyección. */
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
  scope?: 'all' | 'pending' | 'paid'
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
      title: string        // «Gastos»
      overline: string     // «Diciembre · 1–4 dic»
      amount: number
      caption: string      // «5 movimientos · 2 pendientes»
      footnote?: string    // «No incluye transferencias»
      filter: AnswerFilter
    }
  | {
      kind: 'breakdown'
      title: string
      total: number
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
      rows: Array<{ receivableId: string; debtor: string; title: string; amount: number; expectedDateISO: string }>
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
  source?: 'rule' | 'debt' | 'receivable'
}

export interface AnswerEvent {
  key: string
  dateISO: string
  title: string
  category: string
  amount: number
  kind: 'income' | 'expense'
  source: 'rule' | 'debt' | 'receivable'
  paid: boolean
  pending: boolean
  /** El monto histórico no se conoce; no se suma. */
  unknownAmount: boolean
}
```

### 4.3 Libro de consulta

```ts
// src/domain/chat/query/ledger.ts
export interface LedgerEntry extends AnswerEvent {
  signedAmount: number // + ingreso, - gasto
}

export interface Ledger {
  startISO: string
  endISO: string
  entries: LedgerEntry[]
  /** Cobros históricos sin fecha, rendimientos y transferencias omitidos. */
  omissions: { transfers: number; yields: number; undatedCollections: number }
}

export function buildLedger(
  state: FinancialState,
  startISO: string,
  endISO: string,
  todayISO: string,
): Ledger
```

`buildLedger` es la única puerta para agregar movimientos. Para hechos usa `state.ledger`
(pagos, cobros, cuotas, transferencias, rendimientos y ajustes). Para planes pendientes hace **una**
proyección desde `startISO` y filtra por `scheduledDateISO`. Las deudas usan pagos reales hasta hoy
y proyección después de hoy.

## 5. Fases de implementación

### 2.1 Consultas base (núcleo)

**Motor**

- `query/period.ts`: `parseQueryPeriod(text, todayISO)` con:
  - hoy, ayer, esta semana, semana pasada, este mes, mes pasado, este año, año pasado;
  - últimos 7/30 días, próximos 7/30 días;
  - nombres de mes («en noviembre»), rangos explícitos («del 1 al 15 de diciembre»);
  - `direction` y etiqueta humanizada;
  - **endISO recortado a hoy** para períodos en curso en consultas de gasto.
- `query/ledger.ts`: entradas de reglas + pagos reales de deuda, exclusiones y omisiones.
- `query/engine.ts`: `buildAnswer(spec, state, todayISO, projection)` para:
  - `movements` (total, caption con pendientes, footnote de exclusiones);
  - `balance` (total y bolsillos);
  - `debts` (total, filas, próximo pago);
  - `receivables` (total, filas);
  - `upcoming` (próximos 30 días, agrupados por fecha).
- `parse.ts`: producir `querySpec` para los intents `query_*` existentes.
- `interpret.ts`: devolver `query` y `answer`.
- `chatSessionCopy.ts`: retirar la nota «todavía no puedo consultar» para los intents soportados.

**Parser**

- Derivar `movementKind` del verbo («gasté», «pagué», «compré» vs. «recibí», «ingresé», «cobré»)
  cuando el léxico no lo marque.
- Derivar `category` de `entities.categories` para «en comida», «en transporte».
- Derivar `pocketId` de «en la remunerada».
- Detectar futuro: «voy a gastar», «gastaré», «cómo termino el mes» → proyección.
- Guardas contra falsos positivos:
  - «debo pagar el arriendo» no es `query_debts`;
  - «tengo que pagar» no es `query_movements`;
  - «me deben pagar» sí es `query_receivables`;
  - «cuánto gasté» con monto («gasté 50 mil») sigue siendo registro, no consulta.

**UI**

- `AnswerCard` como turno `answer` en `useChatSession`.
- Tarjetas: `MetricAnswerCard`, `DebtsAnswerCard`, `ReceivablesAnswerCard`, `EventsAnswerCard`,
  `ClarifyAnswerCard`.
- Vista previa en vivo: mientras se escribe una consulta, una tarjeta compacta muestra el total
  («Este mes · −$1.234.000») y el botón «Responder». Se descarta al cambiar de intención.
- La respuesta se guarda congelada en el turno.

**Criterios de aceptación**

- 8 preguntas canónicas responden con montos correctos contra un estado de prueba.
- «cuánto gasté» sin datos responde «No hay gastos registrados en diciembre» + chips, no `$0` a secas.
- Las tarjetas muestran «Incluye movimientos programados» cuando hay pendientes.
- Ninguna consulta muta el estado.
- Tests de período, ledger y motor; typecheck y Biome limpios.

### 2.2 Desglose, gráficas y detalle

- `breakdown`: agrupar por categoría, ordenar descendente, top 5 + «Otros», barras nativas.
- `ChatBarChart`: barras con `View` (sin TGFX) para tendencia de 6–12 meses; etiquetas accesibles.
- `ChatProjectionSparkline`: componente TGFX ligero, sin gestos, con puntos arbitrarios (no reutilizar
  el tipado `90 | 365` de `ProjectionChart`).
- Tarjeta de proyección: saldo al final, punto más bajo, alerta de piso y minigráfica.
- `EventsAnswerCard`: top 5 y «Ver todos» que **expande en la misma tarjeta**; no navega.
- Deep link opcional: «Abrir en Línea temporal» con filtros. Requiere validar navegación anidada de
  NitroUI 0.3.0; si no funciona, se queda la expansión inline.

**Criterios**

- «en qué gasté» devuelve categorías correctas y suma 100 %.
- La tendencia mensual excluye transferencias, rendimientos y deudas duplicadas.
- La gráfica no bloquea el scroll ni dispara el warning de la `List`.
- Breakpoint de rendimiento: respuesta completa < 8 ms en un estado de 200 reglas.

### 2.3 Seguimiento y comparaciones

- `lastQuery` en la sesión; una frase que sea solo período, categoría o tipo se aplica a la última
  consulta:
  - «y el mes pasado», «y esta semana», «y ayer»;
  - «y en comida», «solo transporte»;
  - «y los ingresos»;
  - «compáralo con el mes anterior» → respuesta de comparación con delta y porcentaje.
- Chips de aclaración que parchean la consulta y vuelven a responder.
- «Muéstrame los movimientos» → `events`; «gráfica» → tendencia.
- Regla dura: un fragmento con monto o verbo de registro nunca se trata como seguimiento.
- «Actualizar respuesta» opcional para respuestas obsoletas.

**Criterios**

- «cuánto gasté este mes» → «y el mes pasado» conserva la categoría y cambia el período.
- «gasté 50 mil» después de una consulta no se convierte en seguimiento.
- Comparación correcta con período anterior y mismo período del año pasado.

### 2.4 Precisión histórica y endurecimiento

- Añadir `paidAtISO` a `paidOccurrenceSnapshots` y `collectedAtISO` a `Receivable`, con migración.
- Con eso, ofrecer `scope: 'paid'` («solo lo pagado») y cobros históricos.
- Ledger de rendimientos si se quiere responder «cuánto rendí».
- E2E Argent repetible:
  - registro → recibo → deshacer;
  - consulta → tarjeta → expandir;
  - consulta → seguimiento;
  - consulta ambigua → chips.
- Perfilado de la `List` en release; memoizar `TurnRow` y congelar respuestas.
- Documentar en `.agents/project-map.md` y `.agents/design-system.md`.

## 6. UI y estados

- **Vacío:** la intro actual; añadir ejemplos de consulta («¿cuánto gasté este mes?»).
- **Vista previa:** tarjeta compacta con total y «Responder»; sin spinner, el cálculo es síncrono.
- **Respondida:** tarjeta con overline, monto, caption, footnote y acciones.
- **Aclaración:** título, cuerpo y chips («Este mes», «El mes pasado», «Solo comida»).
- **Sin datos:** no mostrar `$0` seco; decir «No hay gastos registrados» y ofrecer período alterno.
- **Error de proyección:** nota honesta; no mostrar números parciales.
- **Accesibilidad:** cada tarjeta con un solo `accessibilityLabel` que resuma monto y período; las
  barras con etiqueta textual.
- **Tema:** tokens existentes; nada de colores nuevos fuera de `tokens.ts`.

## 7. Pruebas

- `period.test.ts`: hoy, ayer, semana ISO, mes, año, rangos, meses por nombre, recorte a hoy,
  direcciones, textos ambiguos.
- `ledger.test.ts`: reglas pagadas/pendientes, deuda real vs. proyectada, transfers y yields
  excluidos, `historicalAmountUnknown`, rango con eventos recortados.
- `engine.test.ts`: totales, desglose, saldo, deudas, cobros, próximos, proyección, vacíos.
- `queryParse.test.ts`: frases canónicas y adversariales; «debo pagar», «tengo que pagar»,
  «me deben pagar», montos que no son períodos, «3 meses» como rango.
- `followUp.test.ts`: período/categoría/tipo, comparaciones, no secuestro de registros.
- `fuzz`: consultas aleatorias no lanzan, no producen `NaN` ni montos negativos donde no toca.
- E2E Argent: un YAML por flujo crítico.
- Rendimiento: benchmark de `interpretChatMessage` con consulta y de `buildAnswer`.

## 8. Riesgos y mitigaciones

| Riesgo | Mitigación |
| --- | --- |
| Histórico sin fecha de pago | Etiqueta «registrado»; `paidAtISO` en 2.4. |
| Deuda retrodicha por la proyección | Pagos reales hasta hoy; proyección solo al futuro. |
| Eventos recortados al inicio del rango | Filtrar por `scheduledDateISO`. |
| Reglas recurrentes inflan el pasado | Mostrar pendientes y nota; no afirmar «pagado». |
| Costo de la vista previa | Debounce, caché por `(spec, stateRevision)`, respuesta congelada al enviar. |
| Warning de la `List` | Filas memoizadas, respuestas congeladas, perfilado release. |
| Deep link entre tabs | Spike de navegación anidada; fallback inline. |
| Falsos positivos («debo pagar») | Guardas gramaticales + corpus adversarial. |

## 9. Decisiones

1. **Semántica histórica (confirmada):** total «registrado» (incluye pendientes), con caption y
   nota; no fingir «pagado» hasta 2.4.
2. **Período por defecto:** este mes hasta hoy para «gasté/ingresé»; 30 días para «qué viene»; todo
   para deudas y cobros.
3. **Vista previa en vivo:** sí, solo total compacto; la respuesta completa se calcula al enviar.
4. **Detalle (confirmada):** expansión inline en 2.1; deep link a Línea temporal en 2.2 solo si
   la navegación anidada de NitroUI lo permite. Si no, queda la expansión inline.
5. **Gráficas:** barras nativas para tendencia; TGFX ligero solo para la minigráfica de proyección.
6. **Quincena:** opcional en 2.3 como período calendario (1–15 / 16–fin de mes), con etiqueta
   explícita; no cambiar el modelo de datos.
7. **Alcance 2.1:** sin comparaciones, sin follow-ups, sin `paidAtISO`; solo consultas base y
   tarjetas.

## 10. Definición de terminado (fase 2 completa)

- Todas las preguntas del §1 responden con tarjeta y datos correctos.
- Seguimientos y comparaciones funcionan sin secuestrar registros.
- Gráficas de tendencia y proyección integradas y accesibles.
- Tests unitarios, adversariales, fuzz y e2e en verde.
- `bun test`, `bun run typecheck` y Biome limpios en lo tocado.
- QA en dispositivo de los flujos críticos.
- `.agents/project-map.md` actualizado con `query/`, tarjetas y rutas.
