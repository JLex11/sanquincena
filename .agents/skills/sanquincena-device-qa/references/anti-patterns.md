# Anti-patrones observados y su reemplazo

Estos son los patrones que ya costaron horas en las sesiones del 2026-12-04. Si te encuentras haciendo uno, detente y cambia de herramienta.

| Anti-patrón | Evidencia | Qué hacer en su lugar |
| --- | --- | --- |
| `describe` después de cada toque | 321 `describe`; 81 en el FAB y 117 en el chat | Las acciones ya devuelven árbol. Usa el árbol de la acción; `describe` solo al cambiar de pantalla o si no está en contexto. El guard lo marca. |
| Dos `describe` seguidos | 55 pares solo en el FAB | Detente: `bun run argent:guard` lo marca como error. Usa `await-ui-element` o el árbol anterior. |
| `sleep` para esperar | 192 `sleep` en el FAB; 52 en “Compositor” | `await-ui-element` para un elemento; `await-screen-idle` tras launch/navegación. |
| `paste` para todo | 53 `paste`; el mismo texto 8 veces | Toca el campo; `keyboard` es el default. Excepción documentada: el composer del asistente pierde caracteres con `keyboard`; usa `paste` y verifica el valor. |
| Confiar en `keyboard` en el composer | Se escribió “canto gaste este mesu” en vez de “cuanto gaste este mes” | Usa `paste`; si el valor no coincide, no continúes. |
| Cargar skills de dispositivo sin UI | “Motor global”: 5 skills de dispositivo, 0 acciones de UI | Carga solo si vas a tocar UI/dispositivo; para dominio/store no. |
| Cargar `argent-native-profiler` sin perfilar | “Chat” lo cargó y no hizo ninguna llamada de profiler | Carga el profiler solo si vas a medir rendimiento. |
| Home/back en bucle | 28 `button` en el FAB; 0 `launch-app` en las sesiones de UI | `launch-app`/`restart-app`; `home` solo para probar la burbuja fuera de la app. |
| 20+ capturas para geometría | 27 `screenshot` en “Pill”; parche nativo revertido | Baseline + `screenshot-diff`; para decidir estilo, `argent-lens` antes de tocar nativo. |
| Build por cada ajuste | 32 invocaciones de `bun run android`; 5 fallos visibles | Agrupa cambios nativos; JS por reload; `--build-only` para verificar. |
| Sesión monolítica | 2,7 M + 2,5 M tokens de entrada; ~1,2 M caracteres de tool output | Verificación de UI en una sesión/subagente aparte; una fase por sesión; no reenvíes árboles gigantes. |
| Repetir el paseo completo | 0 archivos en `.argent/e2e` | Graba el primer paseo; usa fragmentos para el prefijo y edita solo la cola. |
| `adb shell input tap` a píxeles | “Pill” usó taps crudos para el sheet | Usa `gesture-tap` con frames del árbol; si no hay árbol, `screenshot` + coordenadas normalizadas solo como excepción documentada. |
| Parche nativo antes de decidir el diseño | “Pill”: 49 min, 27 capturas y revert total | Presenta 2 variantes con `argent-lens` o pide confirmación antes de tocar `ModalSheet.kt`. |
| Medir el éxito por “verde” | Checks debilitados o capturas sin diff | Identidad + `idle`; `snapshot:` para píxeles; dos pasadas para QA; no cambies el check para pasar. |

## Regla de parada

Si llevas dos intentos del mismo paso sin avanzar:

1. Deja de tocar coordenadas y vuelve a `describe` una vez.
2. Si el árbol no ayuda, toma una captura y mira el estado real.
3. Si el problema es visual, cambia a baseline/`screenshot-diff` o `argent-lens`.
4. Si el problema es de estado, reinicia la app con `restart-app` y vuelve a un estado conocido.
5. Si el dispositivo se cayó, cambia al emulador y continúa; no reinicies la investigación.
