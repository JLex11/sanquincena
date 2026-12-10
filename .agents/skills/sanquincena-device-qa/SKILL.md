---
name: sanquincena-device-qa
description: Drive and verify SanQuincena on Android with Argent. Use before any Argent UI action in this project, when a UI path will be repeated, when recording or replaying e2e flows, or when updating an existing flow without redoing its prefix.
---

# SanQuincena device QA (Argent)

Esta skill es el envoltorio del proyecto. No sustituye las skills globales `argent-*`: las enruta y fija las reglas que ya costaron retrabajo.

## STOP (antes de la primera llamada)

1. Si la última acción devolvió árbol, **no llames `describe`**. Usa el árbol que ya tienes.
2. Si llevas **dos `describe` seguidos sin cambio de pantalla**, detente: usa `await-ui-element` o `await-screen-idle`.
3. Si vas a repetir **3+ pasos conocidos**, no los hagas uno por uno: usa `run-sequence`; si se repetirá entre sesiones, graba e2e.

Antes de cada bloque de UI: `bun run argent:guard`. Si sale con error, no sigas.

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
| Chequear describe/sleep/paste | `references/guard.md` |

No cargues todas: cada referencia es independiente.

## Carga de skills (no por si acaso)

| Situación | Carga |
| --- | --- |
| Vas a tocar UI o dispositivo | `sanquincena-device-qa` + `argent-device-interact` |
| No hay dispositivo listo | `argent-android-emulator-setup` |
| Vas a perfilar | `argent-native-profiler` |
| Vas a grabar/reproducir e2e | `argent-create-e2e` / `argent-qa-e2e` |
| Dominio, store o tests puros | **ninguna** skill de dispositivo |

No cargues skills de Argent para trabajo que no toca la UI. “Por si acaso” cuesta contexto y no cambia el resultado.

## Protocolo mínimo

1. `list-devices` una vez (solo lectura, sin lock). Usa **solo el serial asignado en tu encargo**; si no te asignaron uno, elige uno libre y adquiere su lock antes de tocar la UI: `bun run device:lock acquire --serial <serial>`. Si sale `BLOQUEADO` (exit 3), no toques ese dispositivo —ni por Argent ni por `adb`— y reporta `blocked` con la sesión dueña. No hay dispositivo "preferido" por defecto: dos agentes con el mismo serial se pisan siempre.
2. Carga `argent-device-interact` antes de la primera acción de UI (y solo si vas a tocar UI).
3. Abre o relanza con `launch-app` / `restart-app`; no uses `home`/`back` en bucle ni `adb shell am`.
4. Las acciones ya devuelven árbol: no llames `describe` después de cada toque.
5. Espera con `await-ui-element` / `await-screen-idle`; nunca `sleep`.
6. Toca el campo antes de escribir; `keyboard` por defecto. `paste` solo para OTP/textos largos o para el composer del asistente, que pierde caracteres con `keyboard` (verifica el valor).
7. Capturas: `includeImageInContext:false` + `out`; compara con `screenshot-diff` o `snapshot:`.
8. Si repites 3+ pasos, graba; si el flujo es estable, conviértelo en fragmento `run:`.
9. Un solo agente por serial, con lock: el heartbeat lo renueva cada `argent:guard` (antes de cada bloque de UI); si caduca (TTL 300 s) y otro agente adquiere el lock, tu siguiente guard fallará y debes parar. Pasa el serial explícito (`--device`/`deviceId`/`adb -s`) en cada llamada. Al terminar: `release-device` de Argent + `bun run device:lock release`. Para paralelizar QA, un serial por agente (emulador, POCO `HUQ8TK8DKZJBAQTW` o un AVD clonado).
10. No detengas el tool-server, el emulador ni un dev server del usuario.
11. Antes de cada bloque de UI, `bun run argent:guard`; si falla, para y corrige el flujo.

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
| Antes de un bloque de UI | `bun run argent:guard` |

## Cómo se actualiza un flujo

1. Lee el reporte de `e2e-execute` e identifica el primer paso que divergió.
2. Si cambió una pantalla intermedia, actualiza el fragmento que la navega.
3. Si cambió solo la cola, edita o graba la cola; no toques el prefijo.
4. Si cambió un selector, actualízalo en el fragmento dueño; todos los flujos lo heredan.
5. Replica el flujo completo; no debilites un check para obtener verde.

## Trampas de entorno

- **La app crashea al arrancar con `Call Application.registerRoot before creating the Android window`.** Casi siempre es una build empaquetada intentando cargar un dev server viejo: revisa `shared_prefs/NitroUIDev.xml`; si `lastServerURL` apunta a `localhost:8081`, bórralo con `adb shell run-as com.sanquincena rm shared_prefs/NitroUIDev.xml`, reinstala `debugBundled` con `adb install -r` (conserva datos) y relanza. No borres los datos de la app.
- **El emulador no arranca y el snapshot está corrupto** (`SIGABRT`, `-check-snapshot-loadable`). Arranca con `-no-snapshot-load` para conservar `userdata`; `-wipe-data` es el último recurso.
- **En el formulario de movimiento, el campo Monto no toma foco con `tap` por texto/rol mientras el teclado está abierto.** El flujo `movimiento-atras` se corre aparte del suite; para el resto usa el botón Next del IME o valida el campo con una prueba dedicada.
- **Un `tap` por `x/y` del runner no coincide con el centro que da `describe`.** El runner mide relativo a la ventana de la app; para campos, prefiere `tap: { text: ..., role: TextField }` o el valor del placeholder. Si un target queda al borde inferior, ancla primero una fila posterior o haz swipe al fondo; de lo contrario el toque cae en la barra de tabs.

## Referencias globales

Para sintaxis profunda: `argent-create-e2e` (`references/live-authoring.md`, `references/e2e-yaml.md`, `references/reliability-and-recovery.md`), `argent-qa-e2e`, `argent-device-interact`, `argent-screenshot-diff`, `argent-lens` y `argent-screen-recording`.
