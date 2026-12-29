# Guard de Argent

`scripts/argent-guard.mjs` lee la sesión actual de OpenCode o Codex y marca patrones que han costado retrabajo. En OpenCode consulta `session_part`; en Codex lee el rollout JSONL del hilo identificado por `CODEX_THREAD_ID`, verificando su metadata y directorio. No toca el dispositivo ni modifica el historial.

En Codex, `device:lock` y el guard usan el mismo `CODEX_THREAD_ID`. El guard identifica comandos `argent run` y `adb` pasados como literales de comillas dobles y primera propiedad a `tools.exec_command({cmd: ...})` en `functions.exec`. Rechaza expresiones dinámicas. Usa siempre serial explícito. Si no se encuentra el rollout de ese hilo, falla en lugar de usar otra conversación. `CODEX_SESSIONS_DIR` permite indicar otra raíz de rollouts.

## Qué detecta

| Patrón | Severidad | Por qué |
| --- | --- | --- |
| Dos `describe` seguidos sin cambio de pantalla | **Error** | La acción anterior ya devolvió árbol. |
| `sleep` explícito | Warning (error con `--strict`) | Debe ser `await-ui-element` o `await-screen-idle`. |
| `adb shell input tap/swipe` | Warning | Debe ser `gesture-tap`/`gesture-swipe` con frames del árbol. |
| `describe` inmediatamente después de una acción con árbol | Warning | Probablemente estás releyendo lo que ya tienes. |
| Llamadas Argent/`adb` a un serial sin `device-lock` propio (o con el serial equivocado) | **Error** | Dos sesiones sobre el mismo dispositivo se pisan: taps perdidos, pantallas ajenas y evidencia inválida. Cada agente usa un único serial asignado y con lock. |

## Uso

```sh
# Lock del dispositivo ANTES de la primera acción de UI (un serial por agente)
bun run device:lock acquire --serial emulator-5554
bun run device:lock status          # quién tiene cada serial
bun run device:lock release         # al terminar (tras release-device de Argent)
```

El lock vive en `/tmp/opencode/device-locks/<serial>/owner.json` (directorio atómico por serial, compartido entre sesiones). TTL por defecto 300 s: cada `argent:guard` renueva el heartbeat de los locks de tu sesión. Si tu lock caduca y otra sesión lo adquiere, tu guard empieza a fallar y debes parar. Si `acquire` sale `BLOQUEADO` (exit 3), reporta `blocked` con la sesión dueña y no toques ese dispositivo ni por `adb`.

```sh
# Antes de cada bloque de UI: solo lo nuevo desde el último chequeo
bun run argent:guard --serial emulator-5554

# Auditar toda una sesión (histórico o cierre)
bun run argent:guard --all --session ses_xxx

# Tratar los sleep como errores (auditoría estricta)
bun run argent:guard --strict

# Empezar de cero el watermark de esta sesión
bun run argent:guard --reset

# Salida para CI o para pegar en un reporte
bun run argent:guard --json
```

El guard guarda un watermark por sesión en `/tmp/opencode/argent-guard-<session>.json`. La primera ejecución audita los últimos 60 mensajes; las siguientes solo lo nuevo. Por eso sirve como chequeo de flujo, no solo como auditoría posterior.
`--serial` verifica también que el lock siga perteneciendo a esta sesión aunque no haya llamadas nuevas; cámbialo por el serial asignado. En Codex el watermark identifica además el archivo. Si el rollout cambia, el guard falla: revisa manualmente la actividad no auditada en el archivo anterior y la continuación antes de ejecutar `--reset`; ese reinicio descarta el watermark anterior y por sí mismo no comprueba la brecha.

Si hay errores, el watermark **no avanza**: el mismo rango se vuelve a auditar hasta que corrijas. Eso evita que un error quede “tapado” por una segunda ejecución.

## Cómo interpretarlo

- **Error de `describe` doble**: no sigas. Usa el árbol que devolvió la última acción. Si el primer árbol estaba vacío o no exponía el target, documenta la excepción y repite con `--allow-describe-pair`.
- **Warning de `sleep`**: cámbialo por una espera de elemento. Si es una animación sin elemento estable, usa `screen-recording` o un `snapshot` de estado, no una pausa fija.
- **Warning de gesto crudo**: usa `gesture-tap`/`gesture-swipe` con el frame del árbol. Si no hay árbol, es una excepción documentada.
- **Warning de `describe` tras acción**: normalmente sobra. Si de verdad necesitas el árbol completo, hazlo una vez y sigue.
- **Error de device-lock**: o no adquiriste el lock (haz `acquire` del serial asignado antes de seguir) o estás usando un serial que no es el tuyo. Nunca "tomo prestado" el emulador de otra sesión: reporta `blocked` y deja que el Lead reencole tu QA.

## Cuándo no aplica

- Trabajo de dominio, store o tests puros: no hay llamadas Argent y el guard no tiene nada que revisar.
- `sleep` dentro de un comando de build o de un script de shell que no toca UI: el guard lo marca como warning; ignóralo si no hay Argent en ese bloque.
- Una animación que necesita una pausa real: prefiere grabación y evidencia visual; si usas `sleep`, que sea una excepción consciente.

## Relación con la skill

El guard es el chequeo barato; la skill es el criterio. Si el guard falla, la skill ya dice qué hacer: `await-ui-element`, `run-sequence`, `screenshot-diff` o grabar e2e.
