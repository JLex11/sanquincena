---
name: sanquincena-device-qa
description: Drive and verify SanQuincena on Android with Argent. Use before any Argent UI action in this project, when a UI path will be repeated, when recording or replaying e2e flows, or when updating an existing flow without redoing its prefix.
---

# SanQuincena device QA (Argent)

Esta skill es el envoltorio del proyecto. No sustituye las skills globales `argent-*`: las enruta y fija las reglas que ya costaron retrabajo.

## Regla de oro

**Manual una vez → graba si se repite → reproduce → edita solo la cola.**

- Primera vez: explora y verifica paso a paso.
- Si vas a repetir 3+ interacciones: graba un e2e.
- Siguiente vez: `e2e-execute`; no vuelvas a hacer el paseo.
- Si cambia solo el final: edita la cola o graba un fragmento final; no rehagas el prefijo.

## Lee solo lo que necesitas

| Si vas a… | Lee |
| --- | --- |
| Dar el primer toque, escribir, esperar | `references/capabilities.md` (tabla de herramientas) |
| Repetir, grabar, encadenar o actualizar flujos | `references/progressive-chaining.md` |
| Usar comandos, labels y flujos de esta app | `references/recipes.md` |
| Evitar los errores de las sesiones anteriores | `references/anti-patterns.md` |
| Elegir selectores estables | `references/selectors.md` |

No cargues todas: cada referencia es independiente.

## Protocolo mínimo

1. `list-devices` una vez; prefiere `HUQ8TK8DKZJBAQTW` y usa `emulator-5554` como fallback.
2. Carga `argent-device-interact` antes de la primera acción de UI.
3. Abre o relanza con `launch-app` / `restart-app`; no uses `home`/`back` en bucle ni `adb shell am`.
4. Las acciones ya devuelven árbol: no llames `describe` después de cada toque.
5. Espera con `await-ui-element` / `await-screen-idle`; nunca `sleep`.
6. Toca el campo antes de escribir; `keyboard` por defecto y `paste` solo para OTP o textos largos.
7. Capturas: `includeImageInContext:false` + `out`; compara con `screenshot-diff` o `snapshot:`.
8. Si repites 3+ pasos, graba; si el flujo es estable, conviértelo en fragmento `run:`.
9. Un solo agente usa el dispositivo a la vez.
10. No detengas el tool-server, el emulador ni un dev server del usuario.

## Decisión rápida

| Situación | Herramienta |
| --- | --- |
| 1–2 pasos conocidos | `run-sequence` |
| Paseo que se repetirá | `e2e-start-recording` → `e2e-finish-recording` → `e2e-execute` |
| Prefijo reutilizable | fragmento `run:` + `executionPrerequisite` |
| Varios flujos con estado compartido | `suite.config.yaml` |
| Verificar píxeles | `snapshot:` o `screenshot-diff` |
| Elegir diseño | `argent-lens` |
| Grabar una animación | `screen-recording-start/stop` |

## Cómo se actualiza un flujo

1. Lee el reporte de `e2e-execute` e identifica el primer paso que divergió.
2. Si cambió una pantalla intermedia, actualiza el fragmento que la navega.
3. Si cambió solo la cola, edita o graba la cola; no toques el prefijo.
4. Si cambió un selector, actualízalo en el fragmento dueño; todos los flujos lo heredan.
5. Replica el flujo completo; no debilites un check para obtener verde.

## Referencias globales

Para sintaxis profunda: `argent-create-e2e` (`references/live-authoring.md`, `references/e2e-yaml.md`, `references/reliability-and-recovery.md`), `argent-qa-e2e`, `argent-device-interact`, `argent-screenshot-diff`, `argent-lens` y `argent-screen-recording`.
