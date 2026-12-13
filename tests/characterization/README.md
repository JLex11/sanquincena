# Pruebas de caracterización (red de seguridad)

> **Origen inferido en transferencias:** en el caso `acentos`, «transferí 500 mil al bolsillo remunerado» solo especifica el destino. Tanto `parse` como `interpret.parsed` exponen `handoff.fromAssumed: true` al proponer la cuenta operativa. Se verificaron ambas diferencias contra una copia limpia de `2c1b4a6`.

> **Re-baseline de chat (query lane):** el golden `chat.json` se regeneró desde el repo para el nuevo contrato de consultas: `movementKind` ya no se adjunta a kinds que no lo consumen (debts, balance, yields…; un verbo de gasto como «debo» no debe filtrarse a esas specs) y un registro con fecha futura explícita («anota arriendo… el 5 de enero») ya no promueve el candidato `mark_paid` contra la ocurrencia futura de la regla. `baseline.test.ts` lo excluye, igual que `receipt.json` y `storage.json`.

> **Re-baseline de receipts (perfiles de banco):** los perfiles Nequi, Nu, Daviplata,
> Davivienda, Banco de Bogotá y Sistecrédito identifican capturas que antes caían en
> `generic`. La confianza de esas capturas sube (p. ej. 0,54 → 0,84) y la clave de
> identidad usa el emisor. El golden `receipt.json` se regeneró desde el repo para ese
> cambio aprobado y `baseline.test.ts` lo excluye, igual que `storage.json`.

> **Re-baseline de inbox (procedencia de cuenta):** las observaciones de la bandeja
> llevan `accountLast4Provenance` (`credit`/`debit`/`account`/`masked`) para que solo el
> último-4 de la cuenta propia («desde tu cuenta») identifique un bolsillo; los finales de
> tarjeta o enmascarados sin etiqueta ya no preseleccionan bolsillo. El golden `inbox.json`
> se regeneró desde el snapshot del baseline más el parche de procedencia (diff aditivo de
> tres líneas) y `baseline.test.ts` lo excluye, igual que `chat.json`.

> **Re-baseline v3 (bolsillos dinámicos):** el contrato de datos cambió a propósito
> (`SCHEMA_VERSION = 3`, `pockets: Pocket[]` y `LedgerEntry.pocketDeltas`). Los goldens se
> regeneraron desde un snapshot v3 del árbol en `/tmp/opencode/sanquincena-baseline`. El snapshot v2
> anterior (`fe2e4c7`) ya no representa el comportamiento actual y no debe usarse para comparar.

> **Re-baseline v4 (metas):** el schema v4 agrega `goals`, así que el golden `storage.json`
> se regeneró desde el árbol v4 (`cafc21e`) y es divergencia aprobada frente al snapshot
> v3; `baseline.test.ts` lo excluye junto con `receipt.json`. Al regenerar en `cafc21e`
> quedó `savedBytes` sin actualizar (2894 → 2905 por `,"goals":[]`); el resto del golden
> ya era el de v4.

Congelan el comportamiento **observable actual** de las capas puras y de almacenamiento antes de que
las optimizaciones cambien el código. Comparan la salida del repo en edición contra **goldens JSON
generados desde el snapshot inmutable** `/tmp/opencode/sanquincena-baseline`, que corresponde al
commit `79dac72` (v3, bolsillos dinámicos; constante `BASELINE_COMMIT` en `support.ts`).

## Ejecutar

```bash
bun test tests/characterization
```

Bun descubre estos archivos aunque `tsconfig.json` solo incluya `src`; `bun run typecheck` no los
typechequea (igual que el resto de `tests/`). Para comprobar también el árbol completo:
`bun test`.

El snapshot del baseline vive fuera del repo (en `/tmp`), así que en un clon limpio
`baseline.test.ts` se **salta** (skip) en vez de fallar; el resto de la caracterización
(repo vs. goldens) corre siempre. Para ejecutarlo de verdad, recrea el snapshot
una vez (sin red ni dependencias: sale del historial git):

```bash
mkdir -p /tmp/opencode/sanquincena-baseline
git archive 79dac72 | tar -x -C /tmp/opencode/sanquincena-baseline
bun test tests/characterization/baseline.test.ts
```

También puedes apuntar `SANQUINCENA_BASELINE` a cualquier checkout de ese commit.

## Archivos

| Archivo              | Cubre                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projection.test.ts` | `projectCashFlow`: muestra 90/365, estrés 90/365 y 80 reglas + 400 excepciones 365. Serializa `points` (fecha, saldos, total, `belowFloor`), `timelineEvents` completos en orden exacto (`key`, `dateISO`, `scheduledDateISO`, `originalDateISO`, `source`, `kind`, `title`, `category`, `amount`, `balanceAfter`, `paid`, `skipped`, `isException`, ids opcionales, interés/capital e históricos), `floorBreaches`, `lowestPoint`, `projectedEndTotal` y `projectedTotalInterestEarned`.                               |
| `ledger.test.ts`     | `summarizeLedger` (12 m y 1 semana), `ledgerEntriesInRange` (orden e ids), `nextLedgerEntryId`, `findOpenOccurrencePayment` para las 300 ocurrencias pagadas, `findOpenDebtPayment` para 21 deudas, `findOpenReceivableCollection` para 41 cobros y `ledgerBalanceDeltas`.                                                                                                                                                                                                                                              |
| `chat.test.ts`       | Corpus de 15 turnos: registro simple/futuro/ingreso, consultas (mes, deudas, proyección, rendimientos), seguimiento («y el mes pasado»), referencias («la anterior», «compáralo con la anterior»), typo, acentos, SMS bancario, vacío y 10 KB. Serializa `parseChatMessage` completo (`normalized`, entidades con spans, intención, confianza, candidatos, `missing`, handoff) y `interpretChatMessage` (candidatos resueltos, `query`, respuesta resumida: los puntos de proyección se guardan como count/first/last). |
| `inbox.test.ts`      | `analyzeMessage` sobre compra, transferencia, pago a tarjeta, OTP rechazado, formato `1,750,000.00` y cuerpo vacío.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `receipt.test.ts`    | `analyzeReceipt` sobre tirilla, captura bancaria, lista de movimientos, OCR con mes partido (`01 de ic / bre de 2026`) y texto vacío.                                                                                                                                                                                                                                                                                                                                                                                   |
| `storage.test.ts`    | `load/saveFinancialState` con documento válido, corrupto (con recuperación), v1→v2 con migración de ledger y recarga persistida; recuperación previa preservada; preferencias por defecto/inválidas/round-trip; perfil recortado y limpiado; `resetRepository`.                                                                                                                                                                                                                                                         |
| `recurrence.test.ts` | `detectRecurrencePatterns` con la muestra, 802 asientos y 2 000 asientos (patrones completos con ocurrencias y evidencia).                                                                                                                                                                                                                                                                                                                                                                                              |
| `fixtures.test.ts`   | Guarda los invariantes del arnés: conteos de muestra/estrés/excepciones, **256 793 bytes** del estrés, 60/300 líneas de texto y 1 905/10 240 bytes de chat.                                                                                                                                                                                                                                                                                                                                                             |
| `baseline.test.ts`   | Recalcula **todos** los goldens desde el snapshot. Si falla, un golden se regeneró desde el árbol equivocado.                                                                                                                                                                                                                                                                                                                                                                                                           |

## Regenerar goldens (sin enmascarar regresiones)

```bash
SANQUINCENA_BASELINE=/tmp/opencode/sanquincena-baseline \
  bun tests/characterization/generate-goldens.ts
```

Reglas obligatorias:

1. **Nunca** regeneres desde el árbol modificado. El script usa `loadBaselineModules()`, que importa
   de `SANQUINCENA_BASELINE` o de `/tmp/opencode/sanquincena-baseline`; si el snapshot no existe,
   falla con las instrucciones para recrearlo, en vez de caer al repo. El script **omite**
   `storage.json` y `receipt.json` (divergencias aprobadas: no los sobrescribe con salida v3).
2. Regenerar es la **última** opción: primero distingue entre (a) un cambio intencional y aprobado y
   (b) una regresión. Ante duda, no regeneres.
3. Para un cambio intencional, regenera desde un checkout/commit **sin optimizar** que contenga el
   nuevo contrato aprobado, o desde el snapshot más un parche revisado; deja el diff de goldens en
   la revisión.
4. Después de regenerar, ejecuta `bun test tests/characterization`. `baseline.test.ts` debe pasar:
   demuestra que los goldens siguen siendo reproducibles desde el snapshot.
5. Los goldens son JSON formateado por Biome y troceado por caso. No los edites a mano. La comparación
   ordena las claves de los objetos (el orden de inserción no es contrato) pero **conserva el orden de
los arreglos** (puntos, eventos, filas, ocurrencias), que sí lo es.

`goldens/_meta.json` registra la ruta del snapshot, su commit (`baselineCommit`), el origen y los archivos.

## Diagnóstico de un fallo

- Falla **solo el test del repo** y `baseline.test.ts` pasa → el repo cambió comportamiento. Es
  exactamente lo que la red debe detectar: revisa el track responsable; no edites el golden.
- Fallan **repo y baseline** → el golden está corrupto o se generó desde otro árbol. Regenera desde
  el snapshot correcto.
- Falla por una edición a medias de otro track (import roto, archivo en escritura) → no toques
  producción ni goldens; vuelve a ejecutar cuando el track termine y repórtalo.

## Fuera de alcance

No hay pruebas de proveedores/selectores del store ni de pantallas: los contratos AST siguen en
`tests/e2e/tier*`. La medición de re-renders es un protocolo temporal y vive en
[`renderProbe.md`](renderProbe.md).
