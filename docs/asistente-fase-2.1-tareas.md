# Asistente · Fase 2.1: plan de trabajo paralelo

> Estado: en ejecución · 2026-12-04 · Base: commit `035f8d3`.
> Objetivo: consultas base pagado/registrado, tarjetas de respuesta y registro con pago.

**Estado de lanes**

| Lane                | Estado     | Nota                                                                  |
| ------------------- | ---------- | --------------------------------------------------------------------- |
| 0 · Integración     | Completada | Contratos, ledger, motor, parser, sesión, pantalla y QA.              |
| A · Períodos        | Completada | 50 pruebas; períodos relativos, meses, rangos y todo el historial.    |
| B · Motor           | Completada | 30 pruebas; métricas, desglose, deuda, cobros, próximos y proyección. |
| C · Parser          | Completada | 59 pruebas; alcance, tiempo verbal, guardas y `registrationMode`.     |
| D · Tarjetas        | Completada | 7 tipos de respuesta con tokens, accesibilidad y helpers probados.    |
| E · Registro y pago | Completada | «Registrar y pagar» atómico, rollback y undo compuesto.               |

**Resultado:** 648 pruebas en 42 archivos, typecheck limpio y QA en emulador con consultas pagadas/registradas, chips, proyección, deuda, cobros, próximos pagos, registro-y-pago y undo.

## 1. Contratos congelados

Antes de repartir el trabajo se dejaron estos contratos y esta implementación base:

| Archivo                           | Estado       | API                                                                                  |
| --------------------------------- | ------------ | ------------------------------------------------------------------------------------ |
| `src/domain/chat/query/types.ts`  | Congelado    | `QuerySpec`, `QueryPeriod`, `ChatAnswer`, `AnswerEvent`, `QueryLedger`, `QueryScope` |
| `src/domain/chat/query/ledger.ts` | Implementado | `buildQueryLedger(state, startISO, endISO, scope, todayISO)`                         |
| `src/domain/chat/types.ts`        | Congelado    | `ParseResult.query`, `DraftCandidate.registrationMode`                               |
| `src/domain/chat/interpret.ts`    | Congelado    | `Interpretation.query`, `Interpretation.answer`                                      |

Nadie fuera de la lane 0 edita estos archivos. Si una lane necesita un cambio de contrato, lo
reporta y espera; no lo improvista.

## 2. Lanes

### Lane 0 · Integración (agente principal)

**Archivos:** `query/ledger.ts` (hecho), `chat/interpret.ts`, `screens/assistant/useChatSession.ts`,
`screens/assistant/AssistantScreen.tsx`, `screens/assistant/chatSessionCopy.ts`, pruebas de
integración.

**Trabajo:**

- Conectar `parseQuerySpec`, `buildAnswer` y `buildQueryLedger` en `interpret.ts`.
- Turno `answer` congelado en la sesión; vista previa con alcance.
- Renderizar `AnswerCard` y chips de seguimiento.
- Acción combinada «Registrar y pagar» y undo compuesto.
- Integrar todo, correr suite completa y QA en dispositivo.

### Lane A · Períodos

**Subagente:** períodos en lenguaje natural.

**Archivos exclusivos:**

- `src/domain/chat/query/period.ts`
- `src/domain/chat/query/__tests__/period.test.ts`

**API:** `parseQueryPeriod(text, todayISO, defaultDirection)`.

**Casos:** hoy, ayer, esta semana, semana pasada, este mes, mes pasado, este año, año pasado,
últimos 7/30 días, próximos 7/30 días, meses por nombre, rangos explícitos, años opcionales,
cruce de año, febrero bisiesto, texto sin período.

**Salida:** rango inclusivo, etiqueta humana, `direction` y tests. No toca otros archivos.

### Lane B · Motor de respuestas

**Subagente:** respuestas puras.

**Archivos exclusivos:**

- `src/domain/chat/query/engine.ts`
- `src/domain/chat/query/__tests__/engine.test.ts`

**API:** `buildAnswer(spec, state, todayISO, projection)`.

**Casos:** métrica pagada/registrada, secundaria de pendientes, desglose por categoría, saldo,
deudas, cobros, próximos pagos, proyección, vacíos y `scope: 'all'` sin sumar fuentes.

**Salida:** `ChatAnswer` puro, tests con estados reales. Usa `buildQueryLedger` sin modificarlo.

### Lane C · Parser de consultas

**Subagente:** texto → `QuerySpec`.

**Archivos exclusivos:**

- `src/domain/chat/query/parseQuery.ts`
- `src/domain/chat/parse.ts`
- `src/domain/chat/intent.ts`
- `src/domain/chat/query/__tests__/parseQuery.test.ts`

**API:** `parseQuerySpec(text, entities, todayISO, defaultScope)`, conectada desde
`parseChatMessage`.

**Casos:** alcance por tiempo verbal, tipo de movimiento, categoría, bolsillo, próximos N días,
«en qué gasté», guardas («debo pagar», «tengo que pagar», «gasté 50 mil» no es consulta), y
`registrationMode` del borrador.

**Salida:** `ParseResult.query` y tests canónicos + adversariales. No toca engine, ledger ni UI.

### Lane D · Tarjetas de respuesta

**Subagente:** UI presentacional.

**Archivos exclusivos:**

- `src/screens/assistant/components/answer/` (nuevo)
- `src/screens/assistant/components/answer/__tests__/` si agrega helpers puros

**API:** `AnswerCard({ answer, onSuggestion, onOpenFilter })`.

**Casos:** `metric`, `breakdown`, `events`, `projection`, `debts`, `receivables`, `clarify`;
cifra secundaria con chip, etiquetas «Pagado»/«Registrado», expansión inline, accesibilidad y
tema claro/oscuro.

**Salida:** componentes puros, sin tocar `AssistantScreen`, `useChatSession` ni dominio.

### Lane E · Registro y pago

**Subagente:** acción combinada.

**Archivos exclusivos:**

- `src/state/chatActions.ts`
- `src/state/__tests__/chatActions.test.ts` (o helper puro extraído)

**Trabajo:** si `registrationMode === 'register_and_pay'`, registrar la regla y marcar su ocurrencia
como pagada en un solo flujo; recibo «Registrado y pagado»; undo compuesto que desmarca el pago y
borra la regla. Debe usar las acciones existentes del store, sin tocar `FinancialStore.tsx`.

**Salida:** ejecución atómica y reversible; si el timing del store impide hacerlo sin tocar el
store, lo reporta antes de improvisar.

## 3. Dependencias

```text
Lane 0 (contratos + ledger) ─┬─> Lane A (períodos)
                             ├─> Lane B (engine)
                             ├─> Lane C (parser)
                             ├─> Lane D (UI)
                             └─> Lane E (registro y pago)
Lane A + B + C + D + E ─────────> integración final (Lane 0)
```

Las lanes A–E no se bloquean entre sí: cada una implementa contra la API congelada y prueba su
archivo. La integración resuelve los bordes.

## 4. Reglas de convivencia

1. Una lane solo edita sus archivos exclusivos.
2. No se hace `git add`, `git commit`, `git reset` ni `git checkout`.
3. No se toca `src/domain/chat/query/types.ts`, `src/domain/chat/query/ledger.ts`,
   `src/domain/chat/interpret.ts` ni `src/domain/chat/types.ts`.
4. No se cambia el esquema, el ledger v2, la proyección ni el store.
5. Cada lane corre su test y `bun run typecheck`; si el typecheck global falla por otra lane, lo
   reporta pero no arregla archivos ajenos.
6. Los textos de UI van en español y usan tokens existentes; nada de hex ni tamaños hardcodeados.
7. Si un caso no se puede resolver con el contrato, se detiene y lo reporta.

## 5. Criterios de aceptación de 2.1

- «cuánto gasté este mes» responde con pagos del ledger.
- «cuánto tengo que pagar este mes» responde con la proyección registrada.
- «gasté 50 mil» ofrece «Registrar y pagar»; «Solo registrar» deja el movimiento pendiente.
- La tarjeta muestra «Registrado sin pagar» cuando hay pendientes, sin sumarlo a la cifra pagada.
- «en qué gasté» agrupa por categoría y suma 100 %.
- «cuánto debo», «me deben», «qué pagos vienen» y «cómo voy» responden con tarjeta.
- Ninguna consulta muta el estado.
- Tests unitarios de período, ledger, engine y parser; suite completa verde; typecheck y Biome
  limpios en lo tocado; QA en dispositivo.
