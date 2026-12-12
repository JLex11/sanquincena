# Recetas de SanQuincena

## Dispositivos

| Dispositivo | Serial | Uso |
| --- | --- | --- |
| POCO X8 Pro | `HUQ8TK8DKZJBAQTW` | Dispositivo real; overlay, permisos, rendimiento. |
| MobileDev_API_35 | `emulator-5554` | Fallback si el físico se desconecta; builds/QA. |

```sh
argent list-devices
adb devices
```

## Build e instalación

```sh
# Build + instalación en el físico
bun run android --device HUQ8TK8DKZJBAQTW

# Fallback en emulador
bun run android --device emulator-5554

# Solo verificar que compila, sin instalar
bun run android --device HUQ8TK8DKZJBAQTW --build-only
```

- Cambios de JS: recarga el dev server; no hace falta rebuild.
- Cambios de SVG, iconos, módulos nativos, patches o AndroidManifest: rebuild e instalación.
- Cambios de módulo Nitro: `bun run nitro-ui prepare` + rebuild.
- Agrupa cambios nativos; no hagas un build por cada ajuste visual.
- No detengas el tool-server, el emulador ni el dev server del usuario.

## Abrir, relanzar y verificar

```text
list-devices
launch-app { udid: "HUQ8TK8DKZJBAQTW", bundleId: "com.sanquincena" }
restart-app { udid: "HUQ8TK8DKZJBAQTW", bundleId: "com.sanquincena" }
foreground-app { udid: "HUQ8TK8DKZJBAQTW" }
```

No uses `home`/`back` en bucle para llegar a la app. `home` solo es correcto para probar la burbuja fuera de SanQuincena.

## Mapa de UI y labels

| Pantalla / control | Cómo llegar | Label / selector |
| --- | --- | --- |
| Tabs | `launch:` | `Hoy`, `Plan`, `Plata` (3 tabs; navegación e2e por los fragmentos `go-hoy`/`go-plan`/`go-plata`) |
| Perfil | Tab Hoy → header | `Ver perfil y configuración` |
| FAB | Cualquiera de las 3 tabs | `Abrir acciones rápidas` / `Cerrar menú de acciones` |
| Menú del FAB (app) | Tocar FAB | `Registrar gasto o ingreso`, `Escanear comprobante`, `Pregúntale a tu plata` (la burbuja overlay conserva sus 4 flujos: `Registrar movimiento`, `Nueva deuda`, `Cuenta por cobrar`, `Transferir entre bolsillos`) |
| Selector de plantillas | `Registrar gasto o ingreso` | `¿Qué vas a registrar?`, `Ingreso quincenal` (Salario), `Servicios públicos`, `Mercado`, `Otro movimiento` |
| Asistente | FAB → `Pregúntale a tu plata` | header `Cerrar asistente`; composer `Escribe un movimiento…`; enviar `Enviar mensaje`; más `Más opciones del asistente` |
| Menú del composer | `Más opciones del asistente` | `Abrir formulario`, `Limpiar conversación` |
| Cerrar sheet | Sheet abierto | `Cerrar` |
| Formulario de plantilla | Elegir una plantilla | Monto con pregunta propia (`¿Cuánto te pagan?`), chips de día/pago y CTA propio (`Registrar salario`, `Registrar servicio`) |
| Guardar movimiento genérico | `Otro movimiento` | `Cancelar`, `Guardar movimiento` / `Guardar cambios` |
| Overlay | Perfil → `Acceso rápido` | toggle `Botón flotante sobre otras apps`; botón `Conceder permiso para mostrarse sobre otras apps` |

Los labels son la fuente actual; si agregas un identificador estable, actualiza `references/selectors.md`.

## Flujos grabados (canónicos)

| Flujo | Archivo | Qué cubre |
| --- | --- | --- |
| `smoke-tabs` | `.argent/e2e/smoke-tabs.yaml` | launch → Hoy → Plan → Plata → Hoy (vía fragmentos `go-*`). |
| `quick-add-form` | `.argent/e2e/quick-add-form.yaml` | `go-hoy` + `open-movement-form` → monto 45.000 → Cerrar. |
| `movimiento-plantillas` | `.argent/e2e/movimiento-plantillas.yaml` | FAB → catálogo de plantillas → Salario 15/último día → volver → Cerrar. En la suite. |
| `assistant-query` | `.argent/e2e/assistant-query.yaml` | `run:` del fragmento → pegar consulta → “Este mes · Pagado” → cerrar. |
| `open-assistant` (fragmento) | `.argent/e2e/fragments/open-assistant.yaml` | Prefijo FAB → Asistente + nueva conversación; lo reutilizan los flujos `assistant-*`. `go-hoy`/`go-plan`/`go-plata`, `open-movement-form`, `prepare-composer` (tap + clear del composer; el `paste` con texto literal queda en el flujo), `close-assistant` y `scroll-chat-end` (doble swipe al final del chat) son los otros fragmentos compartidos. |

Suite: `.argent/e2e/suite.config.yaml`.

```sh
argent e2e run .argent/e2e --device emulator-5554
```

Notas de implementación:

- Las coordenadas de la barra de tabs viven SOLO en `fragments/go-hoy.yaml`, `go-plan.yaml` y `go-plata.yaml` (3 columnas iguales, y=0.9455); el resto de flujos navega con `run:`. Como identidad de llegada a cada tab se usa `Lo que viene` en Hoy (identidad fuerte, propia de esa pantalla), la fila `Línea temporal. Ver movimientos próximos` en Plan y `Bolsillos` en Plata; los títulos antiguos «Tu quincena»/«Tu futuro» ya no existen.
- `quick-add-form` usa el frame del campo Monto porque el label `Monto` y el campo comparten texto; es una excepción de coordenada documentada.
- Los flujos `assistant-*` escriben con `paste` vía `fragments/prepare-composer.yaml` (tap + clear) porque el composer controlado pierde caracteres con `keyboard` en Android. El texto literal del `paste` queda en cada flujo. Verifica el valor antes de enviar.
- La suite tiene 21 tests en orden (`suite.config.yaml`): comparten proceso y estado, y solo `seed-sample`/`smoke-tabs`/`analyze-message` relanzan la app. Un test suelto de la suite necesita la app abierta en una tab principal y el seed ya cargado.
- **`seed-sample` reemplaza TODOS los datos por el ejemplo**: corre la suite en el emulador, no en el POCO con datos reales, salvo que pongas el ejemplo a propósito.
- Si el bundle está roto, no sigas grabando UI: primero resuelve el error de build ajeno.

### Overlay

1. Perfil → `Botón flotante sobre otras apps`.
2. Si falta permiso: `Conceder permiso para mostrarse sobre otras apps` (o `settings-permissions`).
3. Vuelve a la app; activa el toggle.
4. `button home` para salir; verifica la burbuja.
5. Toca la burbuja; verifica el menú y una hoja.
6. Vuelve a SanQuincena; la burbuja debe ocultarse.

## Guard

```sh
bun run argent:guard              # solo lo nuevo desde el último chequeo
bun run argent:guard --all        # auditoría completa de la sesión
bun run argent:guard --strict     # sleep como error
bun run argent:guard --reset      # reiniciar el watermark de la sesión
bun run argent:guard --json       # para CI/reportes

# Excepción documentada: primer árbol vacío o target no expuesto
bun run argent:guard --all --allow-describe-pair --session ses_xxx
```

El guard marca `describe` dobles, `sleep`, gestos crudos y `describe` después de una acción con árbol. Si falla, no sigas: cambia a `await-ui-element`/`run-sequence` o documenta la excepción.

## Logs

```sh
adb -s HUQ8TK8DKZJBAQTW logcat -d -v brief -t 1200 | rg -i 'com.sanquincena|QuickAdd|AndroidRuntime'
```

- Ignora `DynamicIslandEventCoordinator` de MIUI/HyperOS.
- Para el proceso overlay, filtra `:quickadd` y `QuickAdd`.
- Para arranque nativo, usa `native-profiler-*` (Perfetto), no el profiler de RN.

## Problemas conocidos

| Síntoma | Causa | Qué hacer |
| --- | --- | --- |
| Dos iconos se ven en JS pero en la app están en blanco | El APK no tiene los SVG nuevos | Rebuild con `bun run android` y reinstalar. |
| El dispositivo físico se desconecta | Cable/USB | Continúa en `emulator-5554`; no reinicies la investigación. |
| Aparece “Dev Servers” en debug | `QuickAddActivity` sin `NitroUIDevServerURL` | Elige “This computer” o lanza con el extra del CLI. |
| La burbuja no aparece | Servicio iniciado antes de que la Activity tenga foco | Inicia desde `MainActivity.onResume`; revisa permiso de overlay. |
| La app muestra datos viejos tras el overlay | MMKV multi-proceso | `reloadFromStorage` al reanudar; no asumas que el estado se actualizó. |
| El sheet no llega bajo la status bar | Grabber nativo reserva 48 dp | Píldora propia + clip; no actives el grabber nativo. |
| La build release se quedaba en splash | NitroUI retenía el splash por layout pendiente; corregido en el parche de `nitro-ui-renderer` el 2026-12-05 | Release validada en POCO y emulador API 35; úsala también para QA/perfil si necesitas el bundle empaquetado. |
