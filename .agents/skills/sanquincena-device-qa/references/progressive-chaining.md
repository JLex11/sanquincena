# De manual a encadenado

La idea es no volver a recorrer el mismo camino: la primera vez se descubre y se verifica; luego se graba, se reproduce y se actualiza solo la parte que cambió.

## Niveles

| Nivel | Herramienta | Cuándo | Persistencia |
| --- | --- | --- | --- |
| 0. Descubrimiento | `describe` + gestos sueltos | Primera vez, o pantalla nueva | Ninguna |
| 1. Cadena efímera | `run-sequence` | Ya conoces los pasos y los repites en esta sesión | Ninguna |
| 2. Flujo grabado | `e2e-*` + `.argent/e2e/*.yaml` | Se repetirá entre sesiones o hay que probarlo en CI | YAML |
| 3. Flujo compuesto | `run:` fragmentos + `suite.config.yaml` | Varios flujos comparten prefijo o estado | YAML reutilizable |

## Cuándo grabar

Graba si se cumple cualquiera:

- Vas a repetir 3+ interacciones.
- Es un flujo de aceptación o una regresión que debe quedar.
- Quieres actualizar solo la cola la próxima vez.
- Necesitas evidencia reproducible (dos pasadas) o CI.
- La animación/estado es difícil de describir y conviene un `snapshot:`.

No grabes para un chequeo de una sola vez; usa `run-sequence` o la interacción directa.

## Fase 1: primera vez manual

1. `list-devices` una vez y elige el dispositivo.
2. `launch-app` o `restart-app`; espera la primera pantalla real.
3. Descubre con `describe` solo cuando no tengas árbol fresco.
4. Toca el campo antes de `keyboard`; verifica el resultado con el árbol que devuelve la acción.
5. Si vas a grabar, **abre la grabación antes del primer `launch` o toque**.

## Fase 2: grabar el primer paseo

```text
# TEST = { name: "assistant-query", project_root: "/home/alexander/Proyectos/SanQuincena" }
# Repite name + project_root en cada llamada; aquí se abrevia como TEST.
e2e-start-recording { TEST, requires: { platform: "android" } }
e2e-add-step { TEST, command: "restart-app", args: "{\"udid\":\"HUQ8TK8DKZJBAQTW\",\"bundleId\":\"com.sanquincena\"}" }
# se graba como: - launch: com.sanquincena
e2e-add-step { TEST, command: "await-ui-element", args: "{\"udid\":\"HUQ8TK8DKZJBAQTW\",\"condition\":\"visible\",\"selector\":{\"text\":\"Resumen\"}}" }
e2e-add-echo { TEST, message: "En Resumen; abrir asistente" }
e2e-add-step { TEST, command: "gesture-tap", args: "{\"udid\":\"HUQ8TK8DKZJBAQTW\",\"x\":0.91,\"y\":0.92}" }
# el recorder lo convierte en: - tap: { text: "Abrir acciones rápidas" }
...
e2e-finish-recording { TEST }
```

Reglas del recorder:

- Graba la primera pantalla real, no el splash.
- Para cada navegación: identidad (`await visible` en un elemento único del destino) y luego `idle` en el pulido.
- Los taps se graban por frame; el recorder deriva `id` → `text` → `role`. Si queda un punto o solo `role`, corrígelo después con un selector estable.
- No grabes `describe` ni `debugger-*`.
- Al terminar, solo se permiten estas conversiones: focus tap + `keyboard` → `type:`; `await-ui-element` → `await/assert`; movimiento para buscar → `scroll-to:`; gesto que es la acción → `swipe:`; `snapshot:` planificado; `idle` tras identidad; launch de Chromium.
- Si el comportamiento cambió, re-graba esa parte; no la escribas de memoria.

## Fase 3: separar prefijo y cola

Los prefijos estables se vuelven fragmentos. La cola es lo que suele cambiar.

```text
.argent/e2e/
  fragments/
    open-assistant.yaml      # FAB → Asistente, termina en el composer
    ask-assistant.yaml       # escribe la consulta, termina en sugerencias
    open-quick-add.yaml      # FAB → menú, sin elegir acción
  flows/
    assistant-query.yaml     # run open-assistant + run ask-assistant + cola
    quick-add-expense.yaml   # run open-quick-add + elegir Gasto + guardar
  __baselines__/
```

```yaml
# fragments/open-assistant.yaml
version: 2
executionPrerequisite: App installed and showing one of the four main tabs
steps:
  - tap: { text: 'Abrir acciones rápidas' }
  - await: { visible: { text: 'Asistente' } }
  - tap: { text: 'Asistente' }
  - await: { visible: { text: 'Cerrar asistente' } }
  - await: { idle: true }
```

```yaml
# fragments/ask-assistant.yaml
version: 2
executionPrerequisite: Assistant screen open and composer visible
vars:
  QUERY: cuanto gaste este mes
steps:
  # `type` reemplaza el tap de foco + keyboard; ajusta el await al texto real de la card.
  - type: { into: { text: 'Escribe un movimiento…' }, text: '{{var:QUERY}}', submit: true }
  - await: { visible: { text: 'Este mes' } }
  - await: { idle: true }
```

```yaml
# flows/assistant-query.yaml
version: 2
vars:
  QUERY: cuanto gaste este mes
steps:
  - launch: com.sanquincena
  - await: { visible: { text: 'Resumen' } }
  - await: { idle: true }
  - run: ../fragments/open-assistant.yaml
  - run: ../fragments/ask-assistant.yaml
  - snapshot: assistant-query
```

Si mañana cambia la tarjeta de sugerencia, editas solo `ask-assistant.yaml` o la cola de `assistant-query.yaml`; no vuelves a grabar el launch, las pestañas ni el FAB.

## Fase 4: actualizar sin rehacer

1. Reproduce con `e2e-execute`; lee el primer paso que divergió.
2. Si cambió una pantalla intermedia → actualiza el fragmento dueño.
3. Si cambió solo el final → edita la cola o graba un fragmento de cola **con nombre nuevo** y actualiza el `run:`.
4. Si cambió un label/selector → cámbialo en el fragmento dueño; todos los `run:` lo heredan.
5. Si cambió el comportamiento o el estado inicial → re-graba esa parte.
6. Reproduce el flujo completo; no debilites un check para obtener verde.

**Cuidado:** `e2e-start-recording` trunca el YAML con ese nombre. Nunca re-grabes encima de un flujo que ya funciona; usa un nombre nuevo (`-tail-v2`, `-2026-12`) y cambia el `run:` cuando esté validado.

## Suites para estado compartido

Si un flujo depende de lo que dejó otro, no los encadenes a mano: usa una suite.

```yaml
# .argent/e2e/assistant/suite.config.yaml
continueOnFailure: false
tests:
  - open-assistant
  - query-month
  - register-expense
```

Los tests de una suite son independientes en aislamiento, pero comparten estado y corren en orden. Si uno falla, los siguientes se saltan. No pongas aceptación dentro de `when:`.

## Vars, secretos y salidas

- `vars:` para montos, fechas y textos: `{{var:AMOUNT}}`.
- `{{secret:NAME}}` solo para credenciales; nunca las escribas en el YAML.
- `{{output:...}}` para valores que produce un `script:`.
- En un `run:`, el fragmento hereda las vars del llamador.

## Snapshots y baselines

- `snapshot:` es verificación visual ejecutable; `screenshot` es evidencia humana.
- Usa `cropOn` para un componente (pill, FAB, card) y pantalla completa para cambios globales.
- La baseline vive en `.argent/e2e/__baselines__/<name>/`; se revisa y se commitea con criterio.
- `--update-baselines` solo después de un cambio visual intencional; nunca para “hacer pasar” un diff.
- Para animaciones, graba video con `screen-recording-*` y revisa; no uses 20 capturas.

## Replay

```text
e2e-execute { name: "assistant-query", project_root: "/home/alexander/Proyectos/SanQuincena", device: "HUQ8TK8DKZJBAQTW" }
```

o por CLI:

```sh
argent e2e run assistant-query --device HUQ8TK8DKZJBAQTW --platform android
```

Lee el reporte por paso. Un fallo de un paso principal salta el resto y ejecuta `shutdown:`. Si falla la reproducción, sigue la guía de `argent-create-e2e/references/reliability-and-recovery.md`: clasifica el fallo, inspecciona la pantalla real, corrige la unidad más pequeña y reproduce el flujo completo. No rehagas todo el paseo por un fallo de cola.
