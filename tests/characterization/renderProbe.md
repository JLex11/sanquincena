# Protocolo de sonda de re-renders (temporal)

Objetivo: medir **antes vs después** cuántas veces se renderiza cada componente y cuántas filas se
rebindean por commit. La sonda es temporal: **se retira antes de entregar** y no debe quedar código
de medición en producción.

> Este track no ejecuta dispositivo ni Perfetto (D5 queda pendiente). Este documento es el
> protocolo reproducible para la Ola 1–2 y la integración.

## Qué medir

| Flujo                                   | Qué contar                                                                                             | Objetivo del plan §8                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| Pagar una ocurrencia                    | renders de `LineaTemporalScreen`, filas de `List` reconstruidas, renders de `TurnRow` del chat abierto | 0–1 filas/turnos ajenos                       |
| Registrar un movimiento                 | renders de consumidores que solo usan acciones, tarjetas de deudas/reglas                              | 0 re-renders de consumidores de solo acciones |
| Escribir una consulta                   | renders del composer, vista previa y turnos históricos                                                 | solo el composer/vista previa                 |
| Scroll de Línea temporal                | rebindeo de celdas visibles, recreación del `dataSource`                                               | sin rebindeo extra por commit                 |
| Cambio ajeno (tema, perfil, simulación) | renders de pantallas que no consumen esos datos                                                        | 0                                             |

Complementario: medir también la identidad del valor del contexto (`useFinancialStore()`) y de los
items de fila, porque un render barato con la misma identidad sigue siendo un rebindeo.

## Sonda propuesta (`tests/characterization/renderProbe.tsx`, temporal)

No se entrega en el árbol; se crea solo durante la medición y se borra al terminar.

1. Contador por componente sin tocar producción: un módulo de prueba con
   `const counts = new Map<string, number>()`, `renderCount(name)` y `resetCounts()` /
   `snapshotCounts()`.
2. Envolver temporalmente los componentes a medir con un HOC de instrumentación (o insertar una
   llamada `renderCount('Nombre')` en el cuerpo del componente) **solo en la copia de medición**.
   No dejar el HOC ni el import en el archivo de producción.
3. Para filas: instrumentar el renderer de `List`/`createListDataSource` contando llamadas por
   `key` y comparando la identidad del item entre commits. Registrar además cuántas veces se
   recrea el `dataSource` y los `renderers`.
4. Para consumidores: contar renders de un componente hoja que solo llama a una acción
   (equivalente a `useFinancialActions`) y de otro que solo lee `state.initialized`.
5. Volcar los contadores con un identificador de commit (`revision`) y limpiar entre acciones.

## Procedimiento

1. Build release con el fixture de estrés (`benchmarks/fixtures.ts`): 67 reglas, 802 asientos,
   300 ocurrencias pagadas.
2. Calentamiento: abrir cada tab y volver; descartar la primera pasada.
3. Para cada flujo, 10 repeticiones de la acción; registrar `counts` antes y después.
4. Anotar: renders por componente, filas reconstruidas, filas rebindeadas, recreaciones de
   `dataSource`/`renderers` y tiempo del commit.
5. Repetir en el árbol optimizado con el mismo dispositivo, build y datos.
6. Comparar tablas y conservar el volcado crudo junto a `benchmarks/results/<fecha>.json` (no en
   producción).

## Interpretación

- **Consumidor de solo acciones:** el valor esperado después de A1/B3 es **0 renders** por commits
  que no cambian datos. Si sigue renderizando, el contexto sigue cambiando de identidad o la pantalla
  no migró al selector.
- **Filas de Línea temporal:** un commit típico (0–2 eventos) debe reconstruir **≤2 filas**; en
  arranque en frío se permite la construcción completa una vez. Más filas indica que la clave de
  caché no cubre todos los campos o que el filtro/tema la invalida de más.
- **Chat:** pagar/editar no debe re-renderizar turnos ya obsoletos (0–1). Si todos los turnos se
  re-renderizan, `stateRevision` sigue en las dependencias de los renderers o en la identidad de la
  fila.
- **Tarjetas de deudas/reglas:** un commit ajeno debe producir **0** renders. Si hay renders,
  revisa memoización y callbacks estables (B4).
- **Gráfico/Resumen:** el scrub no debe perderse ni recalcular geometría si no cambian las entradas
  (B5).

Los conteos son diagnósticos: la puerta final sigue siendo el frame ≤8,3 ms en dispositivo y la
suite de caracterización verde.

## Retiro (checklist)

- [ ] Eliminar `renderProbe.tsx`, imports y llamadas `renderCount`.
- [ ] `rg "renderProbe|renderCount|__RENDER_COUNTS"` sin resultados en `src/`.
- [ ] `bun run typecheck` y `bunx biome check .` limpios.
- [ ] `bun test` verde (incluye `tests/characterization`).
- [ ] Guardar el volcado de medición fuera del árbol de producción.
