# Capacidades de Argent útiles en SanQuincena

Tabla de bolsillo. No es la referencia completa: para sintaxis profunda abre la skill global correspondiente.

## 1. Preparar el dispositivo

| Herramienta | Para qué | Nota |
| --- | --- | --- |
| `list-devices` | Obtener `udid`, plataforma y tipo | Una vez por sesión; no lo repitas en cada paso. |
| `boot-device` | Arrancar un AVD si no hay ninguno | Solo si no hay dispositivo listo. |
| `launch-app` | Abrir la app instalada | Preferido sobre tocar el launcher. |
| `restart-app` | Matar y relanzar con estado limpio | Preferido sobre `adb shell am force-stop/start`. |
| `reinstall-app` | Reinstalar el APK | En Android instala con `-g` y pre-concede permisos. |
| `foreground-app` | Confirmar qué app está al frente | Útil tras `home`, overlays o diálogos. |
| `settings-permissions` | Pre-conceder o resetear permisos | Overlay, notificaciones, etc. |
| `system-settings` | Tema claro/oscuro, tamaño de texto | En e2e va antes de `launch:`. |

## 2. Interactuar

| Herramienta | Para qué | Regla |
| --- | --- | --- |
| `describe` | Leer el árbol y obtener frames | Solo si no tienes un árbol fresco. |
| `gesture-tap` | Tocar un elemento | Usa el frame normalizado del árbol. |
| `gesture-swipe` | Gesto con dirección | Para pager, dismiss, drawer; no para “buscar” un elemento. |
| `gesture-scroll` | Scroll de rueda (Chromium) | No aplica a Android nativo. |
| `gesture-drag` | Arrastrar (Chromium) | No aplica a Android nativo. |
| `gesture-custom` | Secuencia no lineal | Long press, drag & drop, trayectorias. |
| `gesture-pinch` / `gesture-rotate` | Pellizco / rotación | Casos específicos. |
| `button` | Home, back, power, volume, appSwitch | Para salir de la app o probar back. |
| `keyboard` | Escribir texto o una tecla | **Default** para texto; requiere foco. |
| `paste` | Pegar texto real | Solo OTP, tokens o probar pegado; excepción: el composer del asistente pierde caracteres con `keyboard`, ahí sí `paste` (y verificar el texto pegado); no es un atajo de `keyboard`. |
| `rotate` / `shake` / `fold` | Orientación, shake, foldable | No son parte del flujo normal de SanQuincena. |

Las herramientas de interacción ya devuelven una captura y un árbol. No encadenes un `describe` después de cada toque.

## 3. Esperar

| Herramienta | Para qué | Nota |
| --- | --- | --- |
| `await-ui-element` | Esperar a que un elemento exista, sea visible, desaparezca o tenga cierto texto | Bloquea del lado del servidor; conditions `exists`, `visible`, `hidden`, `text`. |
| `await-screen-idle` | Esperar a que la pantalla se estabilice | Úsalo tras launch/navegación; no identifica la pantalla por sí solo. |
| `run-sequence` | Ejecutar varios pasos conocidos en una llamada | Una captura/árbol al final; se detiene en el primer fallo. |

Regla: identidad primero (`await-ui-element visible` en un elemento único del destino), luego `await: { idle: true }` en e2e o `await-screen-idle` en vivo. `idle` nunca falla, pero puede pasar con warnings; léelos.

## 4. Evidencia

| Herramienta | Para qué | Nota |
| --- | --- | --- |
| `screenshot` | Ver el estado actual | Por defecto adjunta imagen al contexto. Para baseline: `scale:1.0`, `includeImageInContext:false`, `out`. |
| `screenshot-diff` | Comparar baseline vs actual | Mismas dimensiones; una baseline por modelo de dispositivo; ignora la status bar. |
| `snapshot:` (e2e) | Check visual ejecutable | Falla si falta baseline o hay demasiada diferencia; `cropOn` para un componente. |
| `screen-recording-start/stop` | Grabar una animación o transición | Útil para sombras, springs, menús. |
| `native-profiler-*` | Perf nativo (Perfetto/Instruments) | No es un profiler de React Native. |

## 5. Encadenar y automatizar

| Herramienta | Para qué |
| --- | --- |
| `run-sequence` | Cadena efímera de pasos conocidos; no crea archivo. |
| `e2e-start-recording` | Abre una grabación viva en `.argent/e2e/<name>.yaml`. Es destructiva. |
| `e2e-add-step` | Ejecuta una herramienta y la agrega al YAML; `shutdown:true` para limpieza. |
| `e2e-add-echo` | Etiqueta humana entre pasos. |
| `e2e-add-script` | Agrega un script de setup/cleanup; recibe vars por entorno. |
| `e2e-set-vars` | Define variables antes de grabar pasos que las usan. |
| `e2e-finish-recording` | Cierra la grabación; luego se pule el YAML. |
| `e2e-check` | Valida el YAML sin dispositivo. |
| `e2e-execute` | Reproduce un flujo guardado; reporte por paso. |
| `argent e2e run <name>` | Replay por CLI, sin LLM; útil para CI. |

El YAML entiende: `launch`, `tap`, `long-press`, `swipe`, `type`, `scroll-to`, `pinch`, `rotate`, `fold`, `system-settings`, `await`, `assert`, `wait`, `snapshot`, `run`, `script`, `when`, `echo` y `tool`.

Composición:

- **Fragmento**: YAML sin `launch` que declara `executionPrerequisite`; se reutiliza con `run:`.
- **Suite**: `suite.config.yaml` en un directorio; los tests comparten estado y corren en orden.
- **Vars**: `vars:` + `{{var:NAME}}`; secretos con `{{secret:NAME}}`; salidas de scripts con `{{output:...}}`.
- **Shutdown**: limpieza que corre aunque el flujo falle.
- Límites: 20 niveles de `run:`, sin ciclos, sin `else` ni pasos opcionales por paso.

## 6. Diseño y diagnóstico

| Herramienta | Para qué | Nota |
| --- | --- | --- |
| `argent-lens` | Proponer variantes visuales y que el usuario elija | Requiere `argent enable argent-lens`; útil antes de parchear nativo. |
| `adb logcat` | Logs de Android | Filtra por `com.sanquincena`; ignora ruido de MIUI/HyperOS. |
| `native-profiler-*` | CPU/memoria/arranque nativo | Para problemas de rendimiento nativo. |
| `network-capture-*` | Tráfico HTTP | La app es local; solo si se agrega red. |

No uses las skills `argent-react-native-*`, Metro ni `debugger-*`: SanQuincena es NitroUI, no React Native.

## 7. Límites que importan

- El YAML no guarda `udid`; el runner enlaza el dispositivo.
- `launch:` reinicia el proceso pero no borra datos de app/cuenta.
- Una Activity que no es launcher (por ejemplo `QuickAddActivity`) no tiene forma `launch:`; graba `restart-app` con `activity` y queda como fragmento.
- `snapshot:` prueba píxeles, no comportamiento; para navegación usa `await/assert`.
- `idle` nunca falla; sus warnings hay que leerlos, no ignorarlos.
- Dos grabaciones concurrentes en el mismo dispositivo se pisan; usa un dispositivo por grabación.
- No reemplaces navegación por `open-url` ni grabes llamadas de descubrimiento (`describe`, `debugger-*`).
