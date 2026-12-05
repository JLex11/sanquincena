# Guard de Argent

`scripts/argent-guard.mjs` lee la base de sesiones de OpenCode y marca los patrones que más retrabajo han costado en este proyecto. No toca el dispositivo ni la base: solo lee `session_part`.

## Qué detecta

| Patrón | Severidad | Por qué |
| --- | --- | --- |
| Dos `describe` seguidos sin cambio de pantalla | **Error** | La acción anterior ya devolvió árbol. |
| `sleep` explícito | Warning (error con `--strict`) | Debe ser `await-ui-element` o `await-screen-idle`. |
| `adb shell input tap/swipe` | Warning | Debe ser `gesture-tap`/`gesture-swipe` con frames del árbol. |
| `describe` inmediatamente después de una acción con árbol | Warning | Probablemente estás releyendo lo que ya tienes. |

## Uso

```sh
# Antes de cada bloque de UI: solo lo nuevo desde el último chequeo
bun run argent:guard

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

Si hay errores, el watermark **no avanza**: el mismo rango se vuelve a auditar hasta que corrijas. Eso evita que un error quede “tapado” por una segunda ejecución.

## Cómo interpretarlo

- **Error de `describe` doble**: no sigas. Usa el árbol que devolvió la última acción. Si el primer árbol estaba vacío o no exponía el target, documenta la excepción y repite con `--allow-describe-pair`.
- **Warning de `sleep`**: cámbialo por una espera de elemento. Si es una animación sin elemento estable, usa `screen-recording` o un `snapshot` de estado, no una pausa fija.
- **Warning de gesto crudo**: usa `gesture-tap`/`gesture-swipe` con el frame del árbol. Si no hay árbol, es una excepción documentada.
- **Warning de `describe` tras acción**: normalmente sobra. Si de verdad necesitas el árbol completo, hazlo una vez y sigue.

## Cuándo no aplica

- Trabajo de dominio, store o tests puros: no hay llamadas Argent y el guard no tiene nada que revisar.
- `sleep` dentro de un comando de build o de un script de shell que no toca UI: el guard lo marca como warning; ignóralo si no hay Argent en ese bloque.
- Una animación que necesita una pausa real: prefiere grabación y evidencia visual; si usas `sleep`, que sea una excepción consciente.

## Relación con la skill

El guard es el chequeo barato; la skill es el criterio. Si el guard falla, la skill ya dice qué hacer: `await-ui-element`, `run-sequence`, `screenshot-diff` o grabar e2e.
